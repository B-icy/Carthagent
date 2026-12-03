import { randomUUID } from 'node:crypto';
import { cloudRequest, cloudUrl, refreshTokens, tokenBundle } from './cloud.mjs';
import { addProgress, emptyMetrics, readProgress, utcDay } from './goals.mjs';
import { credentialsFile, readJson, rewardsStateFile, withFileLock, writeJson } from './state.mjs';

const REFRESH_MARGIN_MS = 60_000;
const SYNC_STALE_MS = 20_000;
const MAX_NOTIFICATIONS = 5;

function hasCounters(metrics) {
  return Object.values(metrics ?? {}).some(value => value > 0);
}

export async function readCredentials(file = credentialsFile()) {
  const stored = await readJson(file);
  const valid = stored && typeof stored.accessToken === 'string' && typeof stored.refreshToken === 'string';
  return valid ? stored : undefined;
}

export async function writeCredentials(file, credentials) {
  const stored = { ...credentials, id: typeof credentials.id === 'string' && credentials.id ? credentials.id : randomUUID() };
  await writeJson(file, stored);
  return stored;
}

async function rotateStoredCredential(file, credentials, tokenResponse, now) {
  return withFileLock(file, async () => {
    const current = await readCredentials(file);
    if (!current) return undefined;
    return writeCredentials(file, { ...credentials, ...tokenBundle(tokenResponse, now) });
  });
}

async function rotateIfNeeded(baseUrl, file, credentials, fetchImpl, now) {
  if (Number.isFinite(credentials.expiresAt) && credentials.expiresAt - now() >= REFRESH_MARGIN_MS) return credentials;
  const response = await refreshTokens(baseUrl, credentials.refreshToken, { fetchImpl });
  return rotateStoredCredential(file, credentials, response, now());
}

async function claimCounters(file, credentialID, day, now, force) {
  return withFileLock(file, async () => {
    const state = (await readJson(file)) ?? {};
    const activeSync = Number.isFinite(state.syncStartedAt) && now() - state.syncStartedAt < SYNC_STALE_MS;
    if (!force && activeSync) return undefined;
    const accounts = state.accounts && typeof state.accounts === 'object' ? { ...state.accounts } : {};
    let progress = readProgress(accounts[credentialID], day);
    const anonymous = readProgress(accounts.local, day);
    if (hasCounters(anonymous.metrics)) {
      progress = addProgress(progress, anonymous.metrics, day);
      accounts[credentialID] = progress;
      accounts.local = { day, metrics: emptyMetrics() };
    }
    await writeJson(file, { ...state, accounts, syncStartedAt: now() });
    return progress;
  });
}

function goalEndpoint(hasProgress) {
  return hasProgress ? '/v1/voyages/daily-goals/progress' : '/v1/voyages/daily-goals';
}

async function sendGoalRequest(baseUrl, progress, accessToken, options) {
  const uploading = hasCounters(progress.metrics);
  return cloudRequest(baseUrl, goalEndpoint(uploading), {
    method: uploading ? 'POST' : 'GET',
    accessToken,
    body: uploading ? { day: progress.day, metrics: progress.metrics } : undefined,
    signal: options.signal,
    fetchImpl: options.fetchImpl,
  });
}

async function sendWithOneRefresh(baseUrl, credFile, credentials, progress, options) {
  const send = token => sendGoalRequest(baseUrl, progress, token, options);
  try {
    return await send(credentials.accessToken);
  } catch (error) {
    if (error?.status !== 401) throw error;
    const tokenResponse = await refreshTokens(baseUrl, credentials.refreshToken, { fetchImpl: options.fetchImpl });
    const rotated = await rotateStoredCredential(credFile, credentials, tokenResponse, options.now());
    if (!rotated) throw Object.assign(new Error('signed out during sync'), { code: 'signed_out' });
    return send(rotated.accessToken);
  }
}

export function completionNotices(response) {
  const completed = Array.isArray(response.completed) ? response.completed : [];
  return completed.flatMap(goal => {
    if (!goal?.title) return [];
    const parts = [];
    if (goal.coins > 0) parts.push(`${goal.coins} coins`);
    if (goal.xp > 0) parts.push(`${goal.xp} XP`);
    const reward = parts.length ? ` (+${parts.join(', ')})` : '';
    return [`Voyages daily goal complete: ${goal.title}${reward} — https://carthagent.xyz/voyages/`];
  });
}

async function storeSyncResult(file, response, notices, day, now) {
  await withFileLock(file, async () => {
    const state = (await readJson(file)) ?? {};
    const noticesSoFar = Array.isArray(state.notifications) ? state.notifications : [];
    const merged = [...noticesSoFar];
    for (const notice of notices) {
      if (!merged.includes(notice)) merged.push(notice);
    }
    const next = {
      ...state,
      notifications: merged.slice(-MAX_NOTIFICATIONS),
      goals: Array.isArray(response.goals) ? response.goals : state.goals,
      goalsDay: response.day ?? day,
      goalsAt: now(),
      lastSyncAt: now(),
    };
    delete next.syncStartedAt;
    delete next.lastSyncError;
    await writeJson(file, next);
  });
}

export async function syncProgress({
  baseUrl: requestedBaseUrl,
  file = rewardsStateFile(),
  credFile = credentialsFile(),
  fetchImpl = globalThis.fetch,
  now = Date.now,
  timeoutMs = 15_000,
  force = false,
} = {}) {
  let credentials = await readCredentials(credFile);
  if (!credentials) return { synced: false, reason: 'signed_out' };
  const baseUrl = requestedBaseUrl || cloudUrl(typeof credentials.baseUrl === 'string' ? credentials.baseUrl : undefined);
  credentials = await rotateIfNeeded(baseUrl, credFile, credentials, fetchImpl, now);
  if (!credentials) return { synced: false, reason: 'signed_out' };

  const day = utcDay(now());
  const progress = await claimCounters(file, credentials.id, day, now, force);
  if (!progress) return { synced: false, reason: 'sync_in_progress' };

  const options = { fetchImpl, now, signal: AbortSignal.timeout(timeoutMs) };
  const response = await sendWithOneRefresh(baseUrl, credFile, credentials, progress, options);
  const notices = completionNotices(response);
  await storeSyncResult(file, response, notices, day, now);
  return { synced: hasCounters(progress.metrics), day: progress.day, metrics: progress.metrics, completed: notices };
}

export async function recordSyncError(error, file = rewardsStateFile(), now = Date.now) {
  const writeFailure = async () => {
    const state = (await readJson(file)) ?? {};
    const next = {
      ...state,
      lastSyncError: String(error?.code || error?.message || 'sync_failed').slice(0, 120),
      lastSyncErrorAt: now(),
    };
    delete next.syncStartedAt;
    await writeJson(file, next);
  };
  await withFileLock(file, writeFailure).catch(() => {});
}
