import { Plugin, Integration } from '@opencode/plugin';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { hostname } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import { cloudRequest, cloudUrl, oauthCredentials, sleep as defaultSleep, voyagesWebUrl } from './cloud.js';
import { addProgress, emptyMetrics, readProgress, toolGoalProgress, utcDay, DAILY_GOAL_METRICS } from './goals.js';
import { Rewards } from './rpc.js';
import { readJson, rewardsStateFile, withFileLock, writeJson } from './state.js';

export const INTEGRATION_ID = 'carthagent-voyages';
export const METHOD_ID = 'carthagent-device';
export const VOYAGES_SCOPES = Object.freeze(['voyages:read', 'voyages:write']);
const MAX_PREVIOUS_BYTES = 2_000_000;

function goalCount(value, maximum = 100000) {
  return Number.isSafeInteger(value) ? Math.max(0, Math.min(maximum, value)) : 0;
}

function normalizeGoal(goal) {
  if (!goal || typeof goal !== 'object') return undefined;
  const metric = DAILY_GOAL_METRICS.includes(goal.metric) ? goal.metric : undefined;
  const target = Number.isSafeInteger(goal.target) && goal.target > 0 ? Math.min(100000, goal.target) : undefined;
  if (!metric || !target || typeof goal.id !== 'string' || !goal.id || typeof goal.title !== 'string' || !goal.title) return undefined;
  return {
    id: goal.id.slice(0, 128),
    metric,
    tier: ['normal', 'bigger', 'stretch'].includes(goal.tier) ? goal.tier : 'normal',
    title: goal.title.slice(0, 256),
    target,
    progress: Math.min(target, goalCount(goal.progress)),
    completed: goal.completed === true,
    coins: goalCount(goal.coins),
    xp: goalCount(goal.xp),
  };
}

function normalizeMetrics(metrics) {
  const normalized = emptyMetrics();
  for (const key of DAILY_GOAL_METRICS) normalized[key] = goalCount(metrics?.[key]);
  return normalized;
}

export function rewardsSnapshot({ remote, local, connected, available, webUrl, fallbackDay = utcDay() }) {
  return {
    connected: connected === true,
    available: available === true,
    day: typeof remote?.day === 'string' && remote.day ? remote.day : local?.day || fallbackDay,
    endsAt: typeof remote?.endsAt === 'string' ? remote.endsAt : '',
    voyagesUrl: webUrl,
    goals: (Array.isArray(remote?.goals) ? remote.goals : []).map(normalizeGoal).filter(Boolean).slice(0, 10),
    local: normalizeMetrics(local?.metrics),
  };
}

function completedGoals(value) {
  return (Array.isArray(value) ? value : [])
    .map(goal => {
      if (!goal || typeof goal.id !== 'string' || typeof goal.title !== 'string' || !goal.id || !goal.title) return undefined;
      return {
        id: goal.id.slice(0, 128),
        tier: ['normal', 'bigger', 'stretch'].includes(goal.tier) ? goal.tier : 'normal',
        title: goal.title.slice(0, 256),
        coins: goalCount(goal.coins),
        xp: goalCount(goal.xp),
      };
    })
    .filter(Boolean)
    .slice(0, 10);
}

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
  const webUrl = options.voyagesUrl ?? voyagesWebUrl(baseUrl);
  const previous = new Map();
  const changedSessions = new Set();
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

  async function readCredentialProgress(credentialID) {
    return withFileLock(file, async () => {
      const raw = await readJson(file);
      const day = utcDay(now());
      if (!credentialID) return readProgress(raw, day);
      const accounts = raw?.accounts && typeof raw.accounts === 'object' ? raw.accounts : {};
      const existing = accounts[credentialID] ?? (raw?.credentialID === credentialID ? raw : undefined);
      let progress = readProgress(existing, day);
      const disconnected = raw?.metrics && typeof raw.metrics === 'object' ? readProgress(raw, day) : undefined;
      if (disconnected && Object.values(disconnected.metrics).some(value => value > 0)) {
        progress = existing ? addProgress(progress, disconnected.metrics, day) : disconnected;
      }
      return progress;
    });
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
      const response = await cloudRequest(baseUrl, '/v1/voyages/daily-goals/progress', {
        method: 'POST',
        accessToken: auth.token,
        body: { day: local.day, metrics: local.metrics },
        signal,
        fetchImpl,
      });
      const result = { synced: true, local, response };
      try {
        await options.onSync?.(result);
      } catch {
        /* Reward display never affects synchronization. */
      }
      return result;
    })();
    syncing = run;
    try {
      return await run;
    } finally {
      syncing = undefined;
    }
  }

  function snapshotFor(remote, local, overrides = {}) {
    return rewardsSnapshot({ remote, local, connected: true, available: true, webUrl, fallbackDay: utcDay(now()), ...overrides });
  }

  async function snapshot() {
    let auth;
    try {
      auth = await accessToken();
    } catch {
      const local = await readCredentialProgress();
      return rewardsSnapshot({ connected: false, available: false, local, webUrl, fallbackDay: utcDay(now()) });
    }
    const local = await readCredentialProgress(auth.credentialID);
    try {
      const remote = await cloudRequest(baseUrl, '/v1/voyages/daily-goals', {
        accessToken: auth.token,
        signal: AbortSignal.timeout(15_000),
        fetchImpl,
      });
      return snapshotFor(remote, local);
    } catch {
      return rewardsSnapshot({ connected: true, available: false, local, webUrl, fallbackDay: utcDay(now()) });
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
      await add(increments).catch(() => {});
    },
    add,
    snapshot,
    snapshotFor,
    sync,
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
      previous.clear();
      changedSessions.clear();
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
    let rpcRegistration;
    const tracker = createRewardsTracker(ctx, {
      baseUrl,
      ...setupOptions,
      onSync: async result => {
        if (!rpcRegistration || !result.response) return;
        const snapshot = tracker.snapshotFor(result.response, result.local);
        await rpcRegistration.events.emit('updated', { snapshot }).catch(() => {});
        const completed = completedGoals(result.response.completed);
        if (completed.length) await rpcRegistration.events.emit('completed', { goals: completed, voyagesUrl: snapshot.voyagesUrl }).catch(() => {});
      },
    });
    cleanups.push(() => tracker.dispose());
    rpcRegistration = await ctx.rpc.register(Rewards, {
      snapshot: async () => await tracker.snapshot(),
    });
    cleanups.push(rpcRegistration);
    cleanups.push(await ctx.tool.hook('execute.before', tracker.before));
    cleanups.push(await ctx.tool.hook('execute.after', tracker.after));
    const abort = new AbortController();
    cleanups.push(() => abort.abort());
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: abort.signal })) {
          const sessionID = event.data?.sessionID;
          if (['integration.updated', 'credential.updated', 'credential.switched'].includes(event.type)) await tracker.sync().catch(() => {});
          if (event.type === 'session.execution.succeeded' && sessionID) await tracker.succeeded(sessionID);
        }
      } catch {
        /* Disposal aborts the stream. */
      }
    })();
    await tracker.add({ signins: 1 }).catch(() => {});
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
