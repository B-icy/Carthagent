import { addProgress, closestGoal, emptyMetrics, metricsChanged, utcDay } from './goals.js';
import { cloudRequest, credentialKey, refreshDevice, timeoutSignal } from './cloud.js';

const STATE_KEY = 'v1';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const GOALS_TTL_MS = 6 * 60 * 60 * 1000;

function emptyState() {
  return { version: 1, accounts: {}, unassigned: { day: utcDay(), metrics: emptyMetrics() }, sessions: {} };
}

function normalizeState(value) {
  const state = value && typeof value === 'object' ? value : {};
  return {
    version: 1,
    accounts: state.accounts && typeof state.accounts === 'object' ? state.accounts : {},
    unassigned: state.unassigned && typeof state.unassigned === 'object' ? state.unassigned : { day: utcDay(), metrics: emptyMetrics() },
    sessions: state.sessions && typeof state.sessions === 'object' ? state.sessions : {},
  };
}

// Hosts without the versioned store ignore isVersioned and answer the bare value.
export function heldState(held) {
  const keys = held && typeof held === 'object' && !Array.isArray(held) ? Object.keys(held) : [];
  const isVersioned = Number.isInteger(held?.version) && keys.length > 0 && keys.every(key => key === 'value' || key === 'version');
  return isVersioned ? { value: held.value, version: held.version } : { value: held, version: undefined };
}

const updateChains = new WeakMap();

async function updateStateUnlocked(store, update) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const held = heldState(await store.get(STATE_KEY, { isVersioned: true }));
    const before = normalizeState(held.value);
    const after = update(before) ?? before;
    const result = await store.set(STATE_KEY, after, held.version === undefined ? undefined : { ifVersion: held.version });
    if (result?.isSet !== false) return after;
  }
  throw new Error('state_update_conflict');
}

export async function updateState(store, update) {
  const prior = updateChains.get(store) ?? Promise.resolve();
  const run = prior.then(() => updateStateUnlocked(store, update));
  updateChains.set(
    store,
    run.catch(() => {}),
  );
  return run;
}

export async function readState(store) {
  return normalizeState(heldState(await store.get(STATE_KEY, { isVersioned: true })).value);
}

function accountState(account, day) {
  const base = account && typeof account === 'object' ? account : {};
  const progress = base.progress && base.progress.day === day ? base.progress : { day, metrics: emptyMetrics() };
  return { ...base, progress };
}

function pruneSessions(state, now) {
  for (const [id, session] of Object.entries(state.sessions)) {
    if (!session?.updatedAt || now - session.updatedAt > SESSION_TTL_MS) delete state.sessions[id];
  }
}

export async function recordProgress(store, key, increments, now = Date.now()) {
  const day = utcDay(now);
  return updateState(store, state => {
    pruneSessions(state, now);
    if (!increments || Object.values(increments).every(value => !value)) return state;
    if (key) {
      const account = accountState(state.accounts[key], day);
      account.progress = addProgress(account.progress, increments, day);
      state.accounts[key] = account;
    } else {
      state.unassigned = addProgress(state.unassigned, increments, day);
    }
    return state;
  });
}

export async function markSessionChanged(store, sessionId, now = Date.now()) {
  if (!sessionId) return;
  await updateState(store, state => {
    pruneSessions(state, now);
    state.sessions[sessionId] = { ...(state.sessions[sessionId] ?? {}), changed: true, updatedAt: now };
    return state;
  });
}

export async function completeSessionTask(store, key, sessionId, now = Date.now()) {
  if (!sessionId) return false;
  let counted = false;
  await updateState(store, state => {
    pruneSessions(state, now);
    const session = state.sessions[sessionId];
    if (!session?.changed) return state;
    delete state.sessions[sessionId];
    counted = true;
    const day = utcDay(now);
    if (key) {
      const account = accountState(state.accounts[key], day);
      account.progress = addProgress(account.progress, { tasks: 1 }, day);
      state.accounts[key] = account;
    } else {
      state.unassigned = addProgress(state.unassigned, { tasks: 1 }, day);
    }
    return state;
  });
  return counted;
}

export function mergeUnassigned(state, key, day) {
  const unassigned = state.unassigned;
  if (!unassigned || unassigned.day !== day || !Object.values(unassigned.metrics ?? {}).some(Boolean)) return false;
  const account = accountState(state.accounts[key], day);
  account.progress = addProgress(account.progress, unassigned.metrics, day);
  state.accounts[key] = account;
  state.unassigned = { day, metrics: emptyMetrics() };
  return true;
}

export function statusText(account, connected) {
  if (!connected) return 'Voyages: connect · carthagent.xyz/voyages/';
  const goals = Array.isArray(account?.goals) ? account.goals : [];
  const closest = closestGoal(goals);
  if (!closest) return goals.length ? `Voyages complete · carthagent.xyz/voyages/` : `Voyages: syncing · carthagent.xyz/voyages/`;
  return `Voyages ${closest.progress ?? 0}/${closest.target} ${closest.metric} · carthagent.xyz/voyages/`;
}

export async function syncAccount({ store, credentials, baseUrl, fetchImpl, saveCredentials, now = Date.now(), onCompleted }) {
  const key = credentialKey(credentials.accessToken);
  if (!key || key === 'unknown') throw new Error('invalid_credential_key');
  const day = utcDay(now);
  let credential = { ...credentials };
  if (credential.expiresAt && credential.expiresAt - now < 60_000) {
    const tokens = await refreshDevice(credential, { baseUrl, fetchImpl });
    credential = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: now + Number(tokens.expiresIn ?? 3600) * 1000,
    };
    await saveCredentials(credential);
  }

  let state = await readState(store);
  let merged = false;
  state = await updateState(store, current => {
    merged = mergeUnassigned(current, key, day);
    return current;
  });
  const account = accountState(state.accounts[key], day);
  const progress = { ...emptyMetrics(), ...account.progress.metrics };
  const alreadySynced = !metricsChanged(progress, account.syncedMetrics) && account.syncedDay === day;
  let goals = account.goals;
  let responseGoals;
  let completed = [];

  const hasProgress = Object.values(progress).some(Boolean);
  if (!alreadySynced && hasProgress) {
    const result = await cloudRequest(baseUrl, '/v1/voyages/daily-goals/progress', {
      method: 'POST',
      token: credential.accessToken,
      body: { day, metrics: progress },
      signal: timeoutSignal(10_000),
      fetchImpl,
    });
    responseGoals = result.goals ?? result.dailyGoals ?? result;
    completed = Array.isArray(result.completed) ? result.completed : [];
    goals = responseGoals;
  } else if (!Array.isArray(goals) || account.goalsDay !== day || !account.goalsAt || now - account.goalsAt > GOALS_TTL_MS) {
    const result = await cloudRequest(baseUrl, '/v1/voyages/daily-goals', {
      token: credential.accessToken,
      signal: timeoutSignal(10_000),
      fetchImpl,
    });
    responseGoals = result.goals ?? result.dailyGoals ?? result;
    goals = responseGoals;
  }

  const beforeCompleted = new Set((account.goals ?? []).filter(goal => goal.completed).map(goal => goal.id));
  const afterGoals = Array.isArray(goals) ? goals : [];
  const inferred = Array.isArray(account.goals) ? afterGoals.filter(goal => goal.completed && goal.id && !beforeCompleted.has(goal.id)) : [];
  const explicitIds = new Set(completed.map(goal => goal.id));
  for (const goal of inferred) if (!explicitIds.has(goal.id)) completed.push(goal);

  const notified = new Set(account.notifiedGoals ?? []);
  const fresh = completed.filter(goal => goal?.id && !notified.has(goal.id));
  await updateState(store, current => {
    const nextAccount = accountState(current.accounts[key], day);
    nextAccount.syncedDay = day;
    nextAccount.syncedMetrics = progress;
    nextAccount.lastSyncAt = now;
    if (Array.isArray(goals)) {
      nextAccount.goals = goals;
      nextAccount.goalsDay = day;
      nextAccount.goalsAt = now;
    }
    nextAccount.notifiedGoals = [...new Set([...(nextAccount.notifiedGoals ?? []), ...fresh.map(goal => goal.id)])];
    current.accounts[key] = nextAccount;
    return current;
  });

  if (fresh.length && onCompleted) await onCompleted(fresh);
  return { account: accountState(state.accounts[key], day), completed: fresh, credential, merged, goals, synced: !alreadySynced && hasProgress };
}
