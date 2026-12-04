import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { cloudRequest } from './cloud.js';
import { credentialIdentity, PROVIDER_ID } from './auth.js';
import { addProgress, formatGoalStatus, readProgress, toolGoalProgress, utcDay } from './goals.js';
import { readJson, rewardsStateFile, withFileLock, writeJson } from './state.js';

const MAX_PREVIOUS_BYTES = 2_000_000;
const LOCAL_ACCOUNT = 'local';

const hasProgress = progress => Object.values(progress.metrics).some(value => value > 0);
const cloneMetrics = metrics => ({ ...metrics });

function readStateContainer(raw) {
  const state = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
  state.version = 1;
  state.credentials = state.credentials && typeof state.credentials === 'object' && !Array.isArray(state.credentials) ? { ...state.credentials } : {};
  return state;
}

function mergeLocalProgress(state, credentialKey, day) {
  if (!state.local || typeof state.local !== 'object') return;
  const local = readProgress(state.local, day);
  const current = readProgress(state.credentials[credentialKey], day);
  state.credentials[credentialKey] = hasProgress(local) ? addProgress(current, local.metrics, day) : current;
  delete state.local;
}

export function createRewardsTracker(options = {}) {
  const baseUrl = (options.baseUrl ?? 'https://api.carthagent.xyz').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const file = options.file ?? rewardsStateFile(options.agentDir, options.env ?? process.env);
  const syncDelayMs = options.syncDelayMs ?? 3000;
  const readCredential = options.readCredential ?? (() => undefined);
  const onStatus = options.onStatus ?? (() => {});
  const onGoalsCompleted = options.onGoalsCompleted ?? (() => {});
  const inputs = new Map();
  const previous = new Map();
  let timer;
  let syncing;
  let disposed = false;
  let changedSinceSettled = false;
  let settleOutcome;

  function schedule(ctx) {
    if (disposed || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void sync(ctx).catch(() => {});
    }, syncDelayMs);
    timer.unref?.();
  }

  function currentCredentialKey() {
    return credentialIdentity(readCredential()) ?? LOCAL_ACCOUNT;
  }

  async function writeIncrement(credentialKey, increments) {
    if (!Object.values(increments).some(value => value > 0)) return;
    const day = utcDay(now());
    await withFileLock(file, async () => {
      const state = readStateContainer(await readJson(file));
      if (credentialKey === LOCAL_ACCOUNT) {
        state.local = addProgress(readProgress(state.local, day), increments, day);
      } else {
        mergeLocalProgress(state, credentialKey, day);
        state.credentials[credentialKey] = addProgress(readProgress(state.credentials[credentialKey], day), increments, day);
      }
      await writeJson(file, state);
    });
  }

  async function add(ctx, increments) {
    if (!Object.values(increments).some(value => value > 0)) return;
    await writeIncrement(currentCredentialKey(), increments);
    schedule(ctx);
  }

  async function accessToken(ctx) {
    const result = await ctx.modelRegistry.getProviderAuth(PROVIDER_ID);
    const token = result?.auth?.apiKey;
    if (typeof token !== 'string' || !token) throw new Error('authentication_required');
    const key = credentialIdentity(readCredential());
    if (!key) throw new Error('authentication_required');
    return { token, credentialKey: key };
  }

  async function readProgressForSync(credentialKey) {
    const day = utcDay(now());
    return withFileLock(file, async () => {
      const state = readStateContainer(await readJson(file));
      mergeLocalProgress(state, credentialKey, day);
      const progress = readProgress(state.credentials[credentialKey], day);
      state.credentials[credentialKey] = progress;
      await writeJson(file, state);
      return { day, metrics: cloneMetrics(progress.metrics) };
    });
  }

  function updateGoals(payload) {
    if (!payload || !Array.isArray(payload.goals)) return;
    onStatus(formatGoalStatus(payload.goals));
    const completed = (Array.isArray(payload.completed) ? payload.completed : []).filter(goal => goal?.title);
    if (completed.length) onGoalsCompleted(completed);
  }

  async function sync(ctx, { signal = AbortSignal.timeout(15_000), updateUi = true } = {}) {
    if (syncing) return syncing;
    const run = (async () => {
      let auth;
      try {
        auth = await accessToken(ctx);
      } catch (error) {
        if (error?.message === 'authentication_required') onStatus(undefined);
        throw error;
      }
      const local = await readProgressForSync(auth.credentialKey);
      let payload;
      let synced = false;
      if (hasProgress(local)) {
        payload = await cloudRequest(baseUrl, '/v1/voyages/daily-goals/progress', {
          method: 'POST',
          accessToken: auth.token,
          body: { day: local.day, metrics: local.metrics },
          signal,
          fetchImpl,
        });
        synced = true;
      } else {
        payload = await cloudRequest(baseUrl, '/v1/voyages/daily-goals', {
          accessToken: auth.token,
          signal,
          fetchImpl,
        });
      }
      if (updateUi) updateGoals(payload);
      return { synced, local, payload };
    })();
    syncing = run;
    try {
      return await run;
    } finally {
      syncing = undefined;
    }
  }

  async function readBeforeWrite(path) {
    try {
      const info = await lstat(path);
      if (!info.isFile() || info.size > MAX_PREVIOUS_BYTES) return '';
      const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        return await handle.readFile('utf8');
      } finally {
        await handle.close();
      }
    } catch {
      return '';
    }
  }

  async function toolStart(event, ctx) {
    if (!event?.toolCallId) return;
    const input = event.args && typeof event.args === 'object' ? event.args : {};
    inputs.set(event.toolCallId, input);
    if (String(event.toolName).toLowerCase() !== 'write') return;
    const target = typeof input.path === 'string' ? input.path : typeof input.filePath === 'string' ? input.filePath : undefined;
    if (!target) return;
    const path = isAbsolute(target) ? target : resolve(ctx?.cwd ?? process.cwd(), target);
    previous.set(event.toolCallId, await readBeforeWrite(path));
  }

  async function toolEnd(event, ctx) {
    if (!event?.toolCallId) return;
    const input = inputs.get(event.toolCallId) ?? {};
    inputs.delete(event.toolCallId);
    const prior = previous.get(event.toolCallId);
    previous.delete(event.toolCallId);
    const increments = toolGoalProgress({ tool: event.toolName, input, result: event.result, previous: prior, isError: event.isError });
    if ((increments.lines ?? 0) > 0) changedSinceSettled = true;
    await add(ctx, increments);
  }

  function agentBeforeSettle(event) {
    settleOutcome = event?.outcome;
  }

  async function agentSettled(event, ctx) {
    const completed = changedSinceSettled && event?.aborted !== true && settleOutcome === 'completed';
    changedSinceSettled = false;
    settleOutcome = undefined;
    if (completed) await add(ctx, { tasks: 1 });
  }

  async function readLocal() {
    const key = currentCredentialKey();
    const day = utcDay(now());
    return withFileLock(file, async () => {
      const state = readStateContainer(await readJson(file));
      return key === LOCAL_ACCOUNT ? readProgress(state.local, day) : readProgress(state.credentials[key], day);
    });
  }

  return {
    toolStart,
    toolEnd,
    agentBeforeSettle,
    agentSettled,
    add,
    readLocal,
    sync,
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
      inputs.clear();
      previous.clear();
    },
  };
}
