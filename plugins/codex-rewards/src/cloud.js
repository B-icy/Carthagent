import { hostname } from 'node:os';

const DEFAULT_CLOUD_URL = 'https://api.carthagent.xyz';
const MAX_ERROR_DETAIL = 240;

export const VOYAGES_SCOPES = Object.freeze(['voyages:read', 'voyages:write']);
export const VOYAGES_URL = 'https://carthagent.xyz/voyages/';

export function cloudUrl(value, env = process.env) {
  const configured = typeof value === 'string' && value.trim() ? value : env.CARTHAGENT_CLOUD_URL;
  const url = new URL((configured?.trim() || DEFAULT_CLOUD_URL).replace(/\/+$/, ''));
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (url.protocol === 'http:' && !loopback) throw new Error('insecure_cloud_url');
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('invalid_cloud_url');
  return url.toString().replace(/\/+$/, '');
}

function errorCode(payload, fallback) {
  if (typeof payload?.error === 'string' && payload.error) return payload.error;
  if (typeof payload?.error?.code === 'string' && payload.error.code) return payload.error.code;
  if (typeof payload?.error?.message === 'string' && payload.error.message) return payload.error.message;
  return fallback;
}

export async function cloudRequest(baseUrl, path, { method = 'GET', accessToken, body, signal, fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('Carthagent Cloud requires fetch support.');
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  const response = await fetchImpl(`${baseUrl}${path}`, {
    method,
    headers,
    signal,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    const fallback = `cloud_http_${response.status}`;
    const error = new Error(errorCode(payload, fallback));
    error.code = errorCode(payload, fallback);
    error.status = response.status;
    error.detail = text.slice(0, MAX_ERROR_DETAIL);
    throw error;
  }
  return payload ?? {};
}

export function clientName() {
  return `Codex rewards (${hostname()})`.slice(0, 120);
}

export async function requestDeviceAuthorization(baseUrl, { fetchImpl } = {}) {
  return cloudRequest(baseUrl, '/v1/device/authorizations', {
    method: 'POST',
    body: { clientName: clientName(), scopes: [...VOYAGES_SCOPES] },
    fetchImpl,
  });
}

export async function pollDeviceToken(baseUrl, deviceCode, { fetchImpl, signal } = {}) {
  try {
    return await cloudRequest(baseUrl, '/v1/device/token', { method: 'POST', body: { deviceCode }, fetchImpl, signal });
  } catch (error) {
    if (error?.code === 'authorization_pending' || error?.status === 428) return undefined;
    throw error;
  }
}

export async function refreshTokens(baseUrl, refreshToken, { fetchImpl, signal } = {}) {
  return cloudRequest(baseUrl, '/v1/token/refresh', {
    method: 'POST',
    body: { refreshToken },
    fetchImpl,
    signal: signal ?? AbortSignal.timeout(10_000),
  });
}

export function tokenBundle(tokens, now = Date.now()) {
  if (!tokens?.accessToken || !tokens?.refreshToken || !Number.isFinite(Number(tokens.expiresIn))) throw new Error('invalid_token_response');
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: now + Math.max(1, Number(tokens.expiresIn)) * 1000,
  };
}
