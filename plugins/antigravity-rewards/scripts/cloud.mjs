import { hostname } from 'node:os';

const DEFAULT_CLOUD_URL = 'https://api.carthagent.xyz';
const MAX_ERROR_DETAIL = 240;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export const VOYAGES_SCOPES = Object.freeze(['voyages:read', 'voyages:write']);
export const VOYAGES_URL = 'https://carthagent.xyz/voyages/';

function normalizedUrl(value) {
  return new URL(String(value).replace(/\/+$/, ''));
}

export function cloudUrl(value, env = process.env) {
  const chosen = typeof value === 'string' && value.trim() ? value.trim() : env.CARTHAGENT_CLOUD_URL?.trim() || DEFAULT_CLOUD_URL;
  const url = normalizedUrl(chosen);
  const local = LOOPBACK_HOSTS.has(url.hostname) || url.hostname.endsWith('.localhost');
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('invalid_cloud_url');
  if (url.protocol === 'http:' && !local) throw new Error('insecure_cloud_url');
  return url.toString().replace(/\/+$/, '');
}

function parseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function asCloudError(payload, status, text) {
  const candidates = [payload?.error, payload?.error?.code, payload?.error?.message];
  const code = candidates.find(candidate => typeof candidate === 'string' && candidate) || `cloud_http_${status}`;
  const error = new Error(code);
  error.code = code;
  error.status = status;
  error.detail = text.slice(0, MAX_ERROR_DETAIL);
  return error;
}

export async function cloudRequest(baseUrl, path, { method = 'GET', accessToken, body, signal, fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('Carthagent Cloud requires fetch support.');
  const headers = { accept: 'application/json', ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) };
  const init = { method, headers, signal };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const response = await fetchImpl(`${baseUrl}${path}`, init);
  const text = await response.text();
  if (!response.ok) throw asCloudError(parseJson(text), response.status, text);
  return parseJson(text) ?? {};
}

export function clientName() {
  return `Antigravity rewards (${hostname()})`.slice(0, 120);
}

export function tokenBundle(tokens, now = Date.now()) {
  const accessToken = tokens?.accessToken;
  const refreshToken = tokens?.refreshToken;
  const lifetime = Number(tokens?.expiresIn);
  if (typeof accessToken !== 'string' || !accessToken) throw new Error('invalid_token_response');
  if (typeof refreshToken !== 'string' || !refreshToken || !Number.isFinite(lifetime)) throw new Error('invalid_token_response');
  return { accessToken, refreshToken, expiresAt: now + Math.max(1, lifetime) * 1000 };
}

async function post(baseUrl, path, body, options) {
  return cloudRequest(baseUrl, path, { ...options, method: 'POST', body });
}

export function requestDeviceAuthorization(baseUrl, { fetchImpl, signal } = {}) {
  return post(
    baseUrl,
    '/v1/device/authorizations',
    { clientName: clientName(), scopes: [...VOYAGES_SCOPES] },
    { fetchImpl, signal: signal ?? AbortSignal.timeout(10_000) },
  );
}

export async function pollDeviceToken(baseUrl, deviceCode, { fetchImpl, signal } = {}) {
  try {
    return await post(baseUrl, '/v1/device/token', { deviceCode }, { fetchImpl, signal });
  } catch (error) {
    if (error?.code === 'authorization_pending' || error?.status === 428) return undefined;
    throw error;
  }
}

export function refreshTokens(baseUrl, refreshToken, { fetchImpl, signal } = {}) {
  return post(baseUrl, '/v1/token/refresh', { refreshToken }, { fetchImpl, signal: signal ?? AbortSignal.timeout(10_000) });
}
