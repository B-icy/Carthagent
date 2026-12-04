import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { hostname } from 'node:os';
import {
  addProgress,
  credentialsFile,
  emptyMetrics,
  pendingFile,
  readJson,
  readProgress,
  rewardsStateFile,
  utcDay,
  withFileLock,
  writeJson,
} from './store.mjs';

const DEFAULT_API = 'https://api.carthagent.xyz';
const REFRESH_WINDOW_MS = 60000;
const NOTICE_LIMIT = 5;

export const VOYAGES_SCOPES = Object.freeze(['voyages:read', 'voyages:write']);
export const VOYAGES_URL = 'https://carthagent.xyz/voyages/';

function trimmed(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function cloudUrl(value, env = process.env) {
  const configured = trimmed(value) ?? trimmed(env.CARTHAGENT_CLOUD_URL) ?? DEFAULT_API;
  const endpoint = new URL(configured.replace(/\/+$/, ''));
  const host = endpoint.hostname;
  const local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
  if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') throw new Error('invalid_cloud_url');
  if (endpoint.protocol === 'http:' && !local) throw new Error('insecure_cloud_url');
  return endpoint.toString().replace(/\/+$/, '');
}

function decoded(text) {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function cloudFailure(payload, status) {
  const code = [payload?.error, payload?.error?.code, payload?.error?.message].find(item => typeof item === 'string' && item) || `cloud_http_${status}`;
  const error = new Error(code);
  error.code = code;
  error.status = status;
  return error;
}

export async function cloudRequest(baseUrl, path, { method = 'GET', accessToken, body, fetchImpl = globalThis.fetch, signal } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch_unavailable');
  const headers = { accept: 'application/json' };
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  const init = { method, headers, signal };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const response = await fetchImpl(`${baseUrl}${path}`, init);
  const text = await response.text();
  const payload = decoded(text);
  if (!response.ok) throw cloudFailure(payload, response.status);
  return payload ?? {};
}

function tokensFromResponse(tokens, now) {
  const accessToken = tokens?.accessToken;
  const refreshToken = tokens?.refreshToken;
  const expiresIn = Number(tokens?.expiresIn);
  if (!accessToken || !refreshToken || !Number.isFinite(expiresIn)) throw new Error('invalid_token_response');
  return { accessToken, refreshToken, expiresAt: now + Math.max(1, expiresIn) * 1000 };
}

export async function readCredentials(file = credentialsFile()) {
  const auth = await readJson(file);
  return auth && typeof auth.accessToken === 'string' && typeof auth.refreshToken === 'string' ? auth : undefined;
}

export async function writeCredentials(file, auth) {
  const stored = { ...auth, id: trimmed(auth.id) ?? randomUUID() };
  await writeJson(file, stored);
  return stored;
}

export async function beginDeviceAuthorization({ baseUrl, file = pendingFile(), fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (!baseUrl) throw new Error('missing_cloud_url');
  const response = await cloudRequest(baseUrl, '/v1/device/authorizations', {
    method: 'POST',
    body: { clientName: `Devin rewards (${hostname()})`.slice(0, 120), scopes: [...VOYAGES_SCOPES] },
    fetchImpl,
    signal: AbortSignal.timeout(10000),
  });
  const pending = {
    deviceCode: response.deviceCode,
    userCode: response.userCode,
    verificationUri: response.verificationUri,
    verificationUriComplete: response.verificationUriComplete,
    interval: Math.max(1, Number(response.interval) || 5),
    expiresAt: now() + Math.max(1, Number(response.expiresIn) || 600) * 1000,
    baseUrl,
  };
  if (!pending.deviceCode || !pending.verificationUri) throw new Error('invalid_device_response');
  await writeJson(file, pending);
  return pending;
}

export function authorizationInstructions(pending) {
  const url = pending.verificationUriComplete || pending.verificationUri;
  const lines = [`Open ${url} to connect Carthagent Voyages.`];
  if (!pending.verificationUriComplete && pending.userCode) lines.push(`Code: ${pending.userCode}`);
  lines.push('Approve Voyages read/write access, then ask for Voyages status.');
  return lines.join('\n');
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function pollDeviceOnce(pending, fetchImpl) {
  try {
    return await cloudRequest(pending.baseUrl, '/v1/device/token', {
      method: 'POST',
      body: { deviceCode: pending.deviceCode },
      fetchImpl,
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    if (error?.status === 428 || error?.code === 'authorization_pending') return undefined;
    throw error;
  }
}

export async function finishDeviceAuthorization({
  file = pendingFile(),
  credFile = credentialsFile(),
  fetchImpl = globalThis.fetch,
  now = Date.now,
  sleepImpl = pause,
} = {}) {
  const pending = await readJson(file);
  if (!pending?.deviceCode || !pending.baseUrl) return undefined;
  while (now() < pending.expiresAt) {
    const tokens = await pollDeviceOnce(pending, fetchImpl);
    if (tokens) {
      const latest = await readJson(file);
      if (latest?.deviceCode !== pending.deviceCode) return undefined;
      const auth = await writeCredentials(credFile, {
        ...tokensFromResponse(tokens, now()),
        baseUrl: pending.baseUrl,
        scopes: [...VOYAGES_SCOPES],
      });
      await rm(file, { force: true });
      return auth;
    }
    await sleepImpl(Math.max(1, Number(pending.interval) || 5) * 1000);
  }
  await rm(file, { force: true });
  return undefined;
}

async function refreshCredential(baseUrl, file, auth, fetchImpl, now) {
  const tokens = await cloudRequest(baseUrl, '/v1/token/refresh', {
    method: 'POST',
    body: { refreshToken: auth.refreshToken },
    fetchImpl,
    signal: AbortSignal.timeout(10000),
  });
  const latest = await readCredentials(file);
  if (latest?.refreshToken !== auth.refreshToken) throw Object.assign(new Error('signed_out'), { code: 'signed_out' });
  return writeCredentials(file, { ...auth, ...tokensFromResponse(tokens, now()), baseUrl });
}

async function currentCredential(baseUrl, file, fetchImpl, now) {
  const auth = await readCredentials(file);
  if (!auth) return undefined;
  if (Number.isFinite(auth.expiresAt) && auth.expiresAt - now() > REFRESH_WINDOW_MS) return auth;
  return refreshCredential(baseUrl, file, auth, fetchImpl, now);
}

function hasAnyCounter(metrics) {
  return Object.values(metrics ?? {}).some(value => value > 0);
}

async function claimLocalProgress(file, accountId, day, now) {
  return withFileLock(
    file,
    async () => {
      const state = (await readJson(file)) ?? {};
      const accounts = { ...(state.accounts ?? {}) };
      const account = readProgress(accounts[accountId], day);
      const local = readProgress(accounts.local, day);
      let changed = false;
      let next = account;
      if (hasAnyCounter(local.metrics)) {
        next = addProgress(account, local.metrics, day);
        accounts[accountId] = next;
        accounts.local = { day, metrics: emptyMetrics() };
        changed = true;
      }
      if (changed) await writeJson(file, { ...state, accounts });
      return next;
    },
    now,
  );
}

function goalNotices(response) {
  const completed = Array.isArray(response?.completed) ? response.completed : [];
  const notices = [];
  for (const goal of completed) {
    if (!goal?.title) continue;
    const rewards = [];
    if (goal.coins > 0) rewards.push(`${goal.coins} coins`);
    if (goal.xp > 0) rewards.push(`${goal.xp} XP`);
    notices.push(`Voyages daily goal complete: ${goal.title}${rewards.length ? ` (+${rewards.join(', ')})` : ''} — ${VOYAGES_URL}`);
  }
  return notices;
}

async function rememberSync(file, response, notices, day, now, error) {
  await withFileLock(
    file,
    async () => {
      const state = (await readJson(file)) ?? {};
      const prior = Array.isArray(state.notifications) ? state.notifications : [];
      const notifications = [...prior];
      for (const notice of notices) if (!notifications.includes(notice)) notifications.push(notice);
      const next = {
        ...state,
        notifications: notifications.slice(-NOTICE_LIMIT),
        lastSyncAt: now(),
      };
      if (Array.isArray(response?.goals)) {
        next.goals = response.goals;
        next.goalsDay = response.day ?? day;
      }
      if (error) next.lastSyncError = String(error?.code || error?.message || 'sync_failed').slice(0, 120);
      else delete next.lastSyncError;
      await writeJson(file, next);
    },
    now,
  );
}

export async function syncProgress({
  baseUrl: requestedBaseUrl,
  file = rewardsStateFile(),
  credFile = credentialsFile(),
  fetchImpl = globalThis.fetch,
  now = Date.now,
  timeoutMs = 15000,
} = {}) {
  const stored = await readCredentials(credFile);
  if (!stored) return { synced: false, reason: 'signed_out' };
  const baseUrl = requestedBaseUrl || cloudUrl(stored.baseUrl);
  const auth = await currentCredential(baseUrl, credFile, fetchImpl, now);
  if (!auth) return { synced: false, reason: 'signed_out' };
  const day = utcDay(now());
  const progress = await claimLocalProgress(file, auth.id, day, now);
  const uploading = hasAnyCounter(progress.metrics);
  const send = credential =>
    cloudRequest(baseUrl, uploading ? '/v1/voyages/daily-goals/progress' : '/v1/voyages/daily-goals', {
      method: uploading ? 'POST' : 'GET',
      accessToken: credential.accessToken,
      body: uploading ? { day: progress.day, metrics: progress.metrics } : undefined,
      fetchImpl,
      signal: AbortSignal.timeout(timeoutMs),
    });
  try {
    let response;
    try {
      response = await send(auth);
    } catch (error) {
      if (error?.status !== 401) throw error;
      response = await send(await refreshCredential(baseUrl, credFile, auth, fetchImpl, now));
    }
    const notices = goalNotices(response);
    await rememberSync(file, response, notices, day, now);
    return { synced: uploading, day: progress.day, metrics: progress.metrics, completed: notices };
  } catch (error) {
    await rememberSync(file, undefined, [], day, now, error).catch(() => {});
    throw error;
  }
}

function visibleMetrics(state, accountId, day) {
  const connected = readProgress(state?.accounts?.[accountId], day);
  const local = readProgress(state?.accounts?.local, day);
  const metrics = { ...connected.metrics };
  for (const [name, value] of Object.entries(local.metrics)) metrics[name] = Math.min(100000, (metrics[name] ?? 0) + value);
  return metrics;
}

function accountLine(auth, pendingAuth, at) {
  if (auth) return `Account: connected (${auth.id.slice(0, 8)})`;
  if (pendingAuth?.expiresAt > at) return 'Account: waiting for browser approval';
  return 'Account: not connected';
}

function metricLines(metrics) {
  return Object.keys(metrics).map(name => `  ${name}: ${metrics[name]}`);
}

function goalLines(goals) {
  if (!Array.isArray(goals) || !goals.length) return [];
  const lines = ['Daily goals:'];
  for (const goal of goals) {
    if (!goal?.title) continue;
    const mark = goal.completed ? '[x]' : '[ ]';
    lines.push(`  ${mark} ${goal.title} — ${goal.progress ?? 0}/${goal.target ?? 0} ${goal.metric}`);
  }
  return lines;
}

function syncLines(state) {
  const lines = [];
  if (Array.isArray(state?.notifications) && state.notifications.length) {
    lines.push('Recent completions:', ...state.notifications.slice(-3).map(notice => `  ${notice}`));
  }
  if (state?.lastSyncAt) lines.push(`Last sync: ${new Date(state.lastSyncAt).toISOString()}`);
  if (state?.lastSyncError) lines.push(`Last sync error: ${state.lastSyncError}`);
  return lines;
}

export async function statusText({ file = rewardsStateFile(), credFile = credentialsFile(), pending = pendingFile(), now = Date.now } = {}) {
  const at = now();
  const day = utcDay(at);
  const [auth, state, pendingAuth] = await Promise.all([readCredentials(credFile), readJson(file), readJson(pending)]);
  const metrics = visibleMetrics(state, auth?.id, day);
  return [
    accountLine(auth, pendingAuth, at),
    `Day (UTC): ${day}`,
    ...metricLines(metrics),
    ...goalLines(state?.goals),
    ...syncLines(state),
    `Voyages: ${VOYAGES_URL}`,
  ].join('\n');
}

export async function disconnect({ credFile = credentialsFile(), pending = pendingFile() } = {}) {
  await rm(credFile, { force: true });
  await rm(pending, { force: true });
}
