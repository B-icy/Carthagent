import { Plugin, Integration } from '@opencode/plugin';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { hostname } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import { cloudRequest, cloudUrl, oauthCredentials, sleep as defaultSleep } from './cloud.js';
import { addProgress, readProgress, toolGoalProgress, utcDay } from './goals.js';
import { readJson, rewardsStateFile, withFileLock, writeJson } from './state.js';

export const INTEGRATION_ID = 'carthagent-voyages';
export const METHOD_ID = 'carthagent-device';
export const VOYAGES_SCOPES = Object.freeze(['voyages:read', 'voyages:write']);
const MAX_PREVIOUS_BYTES = 2_000_000;

function clientName() {
  return `OpenCode rewards (${hostname()})`.slice(0, 120);
}

export async function authorizeDevice({ baseUrl, fetchImpl = globalThis.fetch, now = Date.now, sleepImpl = defaultSleep } = {}) {
  const authorization = await cloudRequest(baseUrl, '/v1/device/authorizations', {
    method: 'POST',
    body: { clientName: clientName(), scopes: [...VOYAGES_SCOPES] },
    fetchImpl,
  });
  const expiresAt = now() + Math.max(1, Number(authorization.expiresIn) || 600) * 1000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('expired_token')), Math.max(1, expiresAt - now()));
  timer.unref?.();
  const callback = (async () => {
    try {
      const interval = Math.max(1000, Number(authorization.interval || 5) * 1000);
      while (now() < expiresAt) {
        controller.signal.throwIfAborted();
        try {
          const tokens = await cloudRequest(baseUrl, '/v1/device/token', {
            method: 'POST',
            body: { deviceCode: authorization.deviceCode },
            signal: controller.signal,
            fetchImpl,
          });
          return { type: 'oauth', methodID: Integration.MethodID.make(METHOD_ID), ...oauthCredentials(tokens, now()) };
        } catch (error) {
          if (error?.code !== 'authorization_pending') throw error;
        }
        await sleepImpl(interval, controller.signal);
      }
      throw new Error('expired_token');
    } finally {
      clearTimeout(timer);
    }
  })();
  void callback.catch(() => {});
  return {
    mode: 'auto',
    url: authorization.verificationUriComplete || authorization.verificationUri,
    instructions: `Sign in and connect Carthagent Voyages using code ${authorization.userCode}. Check the account and access shown in your browser, then return here.`,
    expiresAt,
    callback,
  };
}

export async function refreshDevice(credential, { baseUrl, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  const tokens = await cloudRequest(baseUrl, '/v1/token/refresh', {
    method: 'POST',
    body: { refreshToken: credential.refresh },
    signal: AbortSignal.timeout(10_000),
    fetchImpl,
  });
  return {
    type: 'oauth',
    methodID: Integration.MethodID.make(METHOD_ID),
    ...oauthCredentials(tokens, now()),
    ...(credential.metadata ? { metadata: credential.metadata } : {}),
  };
}

export function createRewardsTracker(ctx, options = {}) {
  const baseUrl = (options.baseUrl ?? cloudUrl(ctx.options ?? {})).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const file = options.file ?? rewardsStateFile();
  const syncDelayMs = options.syncDelayMs ?? 3000;
  const previous = new Map();
  const changedSessions = new Set();
  const reviewSessions = new Set();
  let timer;
  let syncing;
  let disposed = false;

  function schedule() {
    if (disposed || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void sync().catch(() => {});
    }, syncDelayMs);
    timer.unref?.();
  }

  async function readLocal() {
    return withFileLock(file, async () => readProgress(await readJson(file), utcDay(now())));
  }

  async function activeCredentialID() {
    const active = await ctx.integration.connection.active(INTEGRATION_ID).catch(() => undefined);
    return active?.type === 'credential' && typeof active.id === 'string' ? active.id : undefined;
  }

  async function add(increments) {
    if (!Object.values(increments).some(value => value > 0)) return;
    const credentialID = await activeCredentialID();
    await withFileLock(file, async () => {
      const raw = await readJson(file);
      const day = utcDay(now());
      if (!credentialID) {
        const current = readProgress(raw, day);
        await writeJson(file, { ...(raw && typeof raw === 'object' ? raw : {}), ...addProgress(current, increments, day) });
        return;
      }
      const accounts = raw?.accounts && typeof raw.accounts === 'object' ? { ...raw.accounts } : {};
      const existing = accounts[credentialID] ?? (raw?.credentialID === credentialID ? raw : undefined);
      accounts[credentialID] = addProgress(readProgress(existing, day), increments, day);
      await writeJson(file, { ...(raw && typeof raw === 'object' ? raw : {}), accounts });
    });
    schedule();
  }

  async function accessToken() {
    const active = await ctx.integration.connection.active(INTEGRATION_ID);
    if (!active || active.type !== 'credential' || active.method !== 'oauth') throw new Error('authentication_required');
    const credential = await ctx.integration.connection.resolve(active).catch(() => undefined);
    if (credential?.type !== 'oauth' || credential.methodID !== METHOD_ID || !credential.access) throw new Error('authentication_required');
    return { token: credential.access, credentialID: active.id };
  }

  async function sync(signal = AbortSignal.timeout(15_000)) {
    if (syncing) return syncing;
    const run = (async () => {
      const auth = await accessToken();
      const local = await withFileLock(file, async () => {
        const raw = await readJson(file);
        const accounts = raw?.accounts && typeof raw.accounts === 'object' ? { ...raw.accounts } : {};
        const existing = accounts[auth.credentialID] ?? (raw?.credentialID === auth.credentialID ? raw : undefined);
        const day = utcDay(now());
        let progress = readProgress(existing, day);
        const disconnected = raw?.metrics && typeof raw.metrics === 'object' ? readProgress(raw, day) : undefined;
        if (disconnected && Object.values(disconnected.metrics).some(value => value > 0)) {
          progress = existing ? addProgress(progress, disconnected.metrics, day) : disconnected;
        }
        accounts[auth.credentialID] = progress;
        const stored = { ...(raw && typeof raw === 'object' ? raw : {}), accounts };
        delete stored.day;
        delete stored.metrics;
        delete stored.credentialID;
        await writeJson(file, stored);
        return progress;
      });
      if (!Object.values(local.metrics).some(value => value > 0)) return { synced: false, local };
      await cloudRequest(baseUrl, '/v1/voyages/daily-goals/progress', {
        method: 'POST',
        accessToken: auth.token,
        body: { day: local.day, metrics: local.metrics },
        signal,
        fetchImpl,
      });
      return { synced: true, local };
    })();
    syncing = run;
    try {
      return await run;
    } finally {
      syncing = undefined;
    }
  }

  async function before(event) {
    if (event.tool !== 'write') return;
    const input = event.input;
    const target = typeof input?.filePath === 'string' ? input.filePath : typeof input?.path === 'string' ? input.path : undefined;
    if (!target) return;
    let path = target;
    if (!isAbsolute(path)) {
      const session = await ctx.session.get({ sessionID: event.sessionID });
      path = resolve(session.location.directory, target);
    }
    let text = '';
    try {
      const info = await lstat(path);
      if (!info.isFile() || info.size > MAX_PREVIOUS_BYTES) throw new Error('not_countable');
      const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const info = await handle.stat();
        text = await handle.readFile('utf8');
      } finally {
        await handle.close();
      }
    } catch {
      /* New files start empty. */
    }
    previous.set(event.id, text);
  }

  async function after(event) {
    const prior = previous.get(event.id);
    previous.delete(event.id);
    const result = event.status === 'completed' ? event.result : undefined;
    const increments = toolGoalProgress({ tool: event.tool, input: event.input, status: event.status, result, previous: prior });
    if ((increments.lines ?? 0) > 0) changedSessions.add(event.sessionID);
    await add(increments);
  }

  const safely = work => async event => {
    try {
      await work(event);
    } catch {
      /* Counting never affects the session. */
    }
  };

  return {
    before: safely(before),
    after: safely(after),
    async succeeded(sessionID) {
      const increments = {};
      if (changedSessions.delete(sessionID)) increments.tasks = 1;
      if (reviewSessions.delete(sessionID)) increments.reviews = 1;
      await add(increments).catch(() => {});
    },
    reviewStarted(sessionID) {
      if (sessionID) reviewSessions.add(sessionID);
    },
    add,
    readLocal,
    sync,
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
      previous.clear();
      changedSessions.clear();
      reviewSessions.clear();
    },
  };
}

export async function setupRewards(ctx, setupOptions = {}) {
  const cleanups = [];
  const dispose = async () => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      if (typeof cleanup === 'function') await cleanup();
      else await cleanup.dispose();
    }
  };
  const baseUrl = cloudUrl(ctx.options ?? {});
  try {
    cleanups.push(
      await ctx.integration.transform(editor => {
        editor.update(INTEGRATION_ID, integration => {
          integration.name = 'Carthagent Voyages';
        });
        editor.method.update({
          integrationID: Integration.ID.make(INTEGRATION_ID),
          method: { id: METHOD_ID, type: 'oauth', label: 'Connect Carthagent Voyages' },
          authorize: () => authorizeDevice({ baseUrl }),
          refresh: credential => refreshDevice(credential, { baseUrl }),
          label: () => 'Carthagent Voyages',
        });
      }),
    );
    const tracker = createRewardsTracker(ctx, { baseUrl, ...setupOptions });
    cleanups.push(() => tracker.dispose());
    cleanups.push(await ctx.tool.hook('execute.before', tracker.before));
    cleanups.push(await ctx.tool.hook('execute.after', tracker.after));
    cleanups.push(
      await ctx.command.transform(editor => {
        editor.add({
          name: 'carthagent-review',
          description: 'Review current changes and count the Voyages review goal',
          execute: async ({ sessionID, prompt, delivery }) => {
            tracker.reviewStarted(sessionID);
            await ctx.session.prompt({
              ...prompt,
              sessionID,
              text: `Review the current changes for correctness, regressions, security issues, and missing tests. Report findings in severity order with file and line references. Do not edit files.\n\n${prompt.text || ''}`,
              delivery,
            });
          },
        });
      }),
    );
    const abort = new AbortController();
    cleanups.push(() => abort.abort());
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: abort.signal })) {
          const sessionID = event.data?.sessionID;
          if (event.type === 'session.execution.succeeded' && sessionID) await tracker.succeeded(sessionID);
        }
      } catch {
        /* Disposal aborts the stream. */
      }
    })();
    const startup = setTimeout(() => void tracker.sync().catch(() => {}), 1000);
    startup.unref?.();
    cleanups.push(() => clearTimeout(startup));
    return dispose;
  } catch (error) {
    await dispose();
    throw error;
  }
}

export default Plugin.define({ id: 'carthagent-rewards', setup: setupRewards });
