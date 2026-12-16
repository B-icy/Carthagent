import { randomUUID } from 'node:crypto';
import { cloudRequest, cloudUrl, refreshTokens, tokenBundle } from './cloud.js';
import { addProgress, emptyMetrics, readProgress, utcDay } from './goals.js';
import { credentialsFile, readJson, rewardsStateFile, withFileLock, writeJson } from './state.js';

const REFRESH_MARGIN_MS = 60_000;
const SYNC_STALE_MS = 20_000;
const MAX_NOTIFICATIONS = 5;

export async function readCredentials(file = credentialsFile()) {
  const stored = await readJson(file);
  if (!stored || typeof stored !== 'object') return undefined;
  if (typeof stored.accessToken !== 'string' || typeof stored.refreshToken !== 'string') return undefined;
  return stored;
}

export async function writeCredentials(file, credentials) {
  const id = typeof credentials.id === 'string' && credentials.id ? credentials.id : randomUUID();
  await writeJson(file, { ...credentials, id });
  return { ...credentials, id };
}

async function persistTokens(file, credentials, tokens, now) {
  return withFileLock(file, async () => {
    // A logout during the refresh must win: never recreate deleted credentials.
    if (!(await readCredentials(file))) return undefined;
    return writeCredentials(file, { ...credentials, ...tokenBundle(tokens, now) });
  });
}

// Read the local counters for one credential, folding any pre-login anonymous
// counts into the account bucket so nothing counted before sign-in is lost.
export async function readLocalProgress(file, credentialID, now = Date.now()) {
  return withFileLock(file, async () => {
    const raw = await readJson(file);
    const day = utcDay(now);
    const accounts = raw?.accounts && typeof raw.accounts === 'object' ? raw.accounts : {};
    const key = credentialID ?? 'local';
    return { progress: readProgress(accounts[key], day), day, raw };
  });
}

// Claim the single-flight sync slot and fold pre-login anonymous counts into
// the account bucket so nothing counted before sign-in is lost.
async function claimSync(file, credentialID, day, { now, force }) {
  return withFileLock(file, async () => {
    const raw = (await readJson(file)) ?? {};
    if (!force && Number.isFinite(raw.syncStartedAt) && now() - raw.syncStartedAt < SYNC_STALE_MS) return undefined;
    const accounts = raw.accounts && typeof raw.accounts === 'object' ? { ...raw.accounts } : {};
    const local = readProgress(accounts.local, day);
    let progress = readProgress(accounts[credentialID], day);
    if (Object.values(local.metrics).some(value => value > 0)) {
      progress = addProgress(progress, local.metrics, day);
      accounts[credentialID] = progress;
      accounts.local = { day, metrics: emptyMetrics() };
    }
    const next = { ...raw, accounts, syncStartedAt: now() };
    await writeJson(file, next);
    return { progress, raw: next };
  });
}

function requestGoals(baseUrl, accessToken, claim, hasProgress, { signal, fetchImpl }) {
  if (!hasProgress) return cloudRequest(baseUrl, '/v1/voyages/daily-goals', { accessToken, signal, fetchImpl });
  return cloudRequest(baseUrl, '/v1/voyages/daily-goals/progress', {
    method: 'POST',
    accessToken,
    body: { day: claim.progress.day, metrics: claim.progress.metrics },
    signal,
    fetchImpl,
  });
}

function completionNotices(response) {
  const notifications = [];
  const completed = Array.isArray(response.completed) ? response.completed : [];
  for (const goal of completed) {
    if (!goal?.title) continue;
    const reward = [goal.coins > 0 ? `${goal.coins} coins` : '', goal.xp > 0 ? `${goal.xp} XP` : ''].filter(Boolean).join(', ');
    notifications.push(`Voyages daily goal complete: ${goal.title}${reward ? ` (+${reward})` : ''} — https://carthagent.xyz/voyages/`);
  }
  return notifications;
}

async function requestWithRefresh(baseUrl, credFile, credentials, request, { fetchImpl, now, signal }) {
  try {
    return await request(credentials.accessToken);
  } catch (error) {
    if (error?.status !== 401) throw error;
    const tokens = await refreshTokens(baseUrl, credentials.refreshToken, { fetchImpl, signal });
    const refreshed = await persistTokens(credFile, credentials, tokens, now());
    if (!refreshed) throw Object.assign(new Error('signed out during sync'), { code: 'signed_out' });
    return request(refreshed.accessToken);
  }
}

async function uploadClaimedProgress({ baseUrl, file, credFile, credentials, claim, day, fetchImpl, now, signal }) {
  const hasProgress = Object.values(claim.progress.metrics).some(value => value > 0);
  const request = accessToken => requestGoals(baseUrl, accessToken, claim, hasProgress, { signal, fetchImpl });

  // A rotated-away access token can be rejected if a concurrent sync refreshed
  // first. Refresh once and retry before giving up; the server keeps per-day
  // maximums so the retry cannot double count.
  let response;
  try {
    response = await requestWithRefresh(baseUrl, credFile, credentials, request, { fetchImpl, now, signal });
  } catch (error) {
    await recordSyncError(file, error, now);
    throw error;
  }

  const notifications = completionNotices(response);

  await withFileLock(file, async () => {
    const raw = (await readJson(file)) ?? {};
    const queue = Array.isArray(raw.notifications) ? [...raw.notifications] : [];
    for (const note of notifications) {
      if (!queue.includes(note)) queue.push(note);
    }
    const next = {
      ...raw,
      notifications: queue.slice(-MAX_NOTIFICATIONS),
      goals: Array.isArray(response.goals) ? response.goals : raw.goals,
      goalsDay: response.day ?? day,
      goalsAt: now(),
      lastSyncAt: now(),
      lastSyncError: undefined,
    };
    delete next.syncStartedAt;
    await writeJson(file, next);
  });
  return { synced: hasProgress, day: claim.progress.day, metrics: claim.progress.metrics, completed: notifications };
}

export async function syncProgress({
  baseUrl: baseUrlArg,
  file = rewardsStateFile(),
  credFile = credentialsFile(),
  fetchImpl = globalThis.fetch,
  now = Date.now,
  timeoutMs = 15_000,
  force = false,
} = {}) {
  let baseUrl = baseUrlArg;
  // Confirm queued commits first: the sweep is local and must run even when
  // signed out so counters are ready for the first post-login sync.
  const { sweepPendingCommits } = await import('./commits.mjs');
  await sweepPendingCommits({ file, credFile, now }).catch(() => {});

  let credentials = await readCredentials(credFile);
  if (!credentials) return { synced: false, reason: 'signed_out' };
  if (!baseUrl) baseUrl = cloudUrl(typeof credentials.baseUrl === 'string' ? credentials.baseUrl : undefined);

  // Bound refresh and progress requests together so SessionEnd callers can
  // reserve enough of the host's short synchronous hook budget for a fallback.
  const signal = AbortSignal.timeout(timeoutMs);
  if (!Number.isFinite(credentials.expiresAt) || credentials.expiresAt - now() < REFRESH_MARGIN_MS) {
    const tokens = await refreshTokens(baseUrl, credentials.refreshToken, { fetchImpl, signal });
    credentials = await persistTokens(credFile, credentials, tokens, now());
    if (!credentials) return { synced: false, reason: 'signed_out' };
  }

  const day = utcDay(now());
  const claim = await claimSync(file, credentials.id, day, { now, force });
  if (!claim) return { synced: false, reason: 'sync_in_progress' };

  return uploadClaimedProgress({ baseUrl, file, credFile, credentials, claim, day, fetchImpl, now, signal });
}

export async function recordSyncError(file, error, now = Date.now()) {
  await withFileLock(file, async () => {
    const raw = (await readJson(file)) ?? {};
    const next = { ...raw, lastSyncError: String(error?.code || error?.message || 'sync_failed').slice(0, 120), lastSyncErrorAt: now() };
    delete next.syncStartedAt;
    await writeJson(file, next);
  }).catch(() => {});
}
