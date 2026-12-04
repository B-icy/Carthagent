export const DEFAULT_CLOUD_URL = 'https://api.carthagent.xyz';
export const VOYAGES_SCOPES = Object.freeze(['voyages:read', 'voyages:write']);
export function timeoutSignal(ms) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  timer.unref?.();
  return controller.signal;
}

export const VOYAGES_URL = 'https://carthagent.xyz/voyages/';

export function cloudUrl(options = {}, env = {}) {
  const configured = typeof options.api_url === 'string' && options.api_url.trim() ? options.api_url : env.CARTHAGENT_CLOUD_URL;
  const value = (configured?.trim() || DEFAULT_CLOUD_URL).replace(/\/+$/, '');
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (url.protocol === 'http:' && !loopback) throw new Error('insecure_cloud_url');
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('invalid_cloud_url');
  return value;
}

export async function cloudRequest(baseUrl, path, { method = 'GET', body, token, signal, fetchImpl = globalThis.fetch } = {}) {
  const response = await fetchImpl(`${baseUrl}${path}`, {
    method,
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const text = await response.text();
  let payload = {};
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = {};
    }
  }
  if (!response.ok) {
    const error = new Error(typeof payload.error === 'string' ? payload.error : `cloud_http_${response.status}`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

export async function refreshDevice(credential, { baseUrl, fetchImpl = globalThis.fetch } = {}) {
  return cloudRequest(baseUrl, '/v1/token/refresh', {
    method: 'POST',
    body: { refreshToken: credential.refreshToken },
    signal: timeoutSignal(10_000),
    fetchImpl,
  });
}

export async function authorizeDevice({ baseUrl, clientName, fetchImpl = globalThis.fetch, sleepImpl, intervalMs, expiresAt } = {}) {
  const authorization = await cloudRequest(baseUrl, '/v1/device/authorizations', {
    method: 'POST',
    body: { clientName, scopes: [...VOYAGES_SCOPES] },
    signal: timeoutSignal(10_000),
    fetchImpl,
  });
  const interval = intervalMs ?? Math.max(Number(authorization.interval ?? 2), 1) * 1000;
  const deadline = expiresAt ?? Date.now() + Number(authorization.expiresIn ?? 900) * 1000;
  while (Date.now() < deadline) {
    await sleepImpl(interval);
    try {
      const tokens = await cloudRequest(baseUrl, '/v1/device/token', {
        method: 'POST',
        body: { deviceCode: authorization.deviceCode },
        signal: timeoutSignal(10_000),
        fetchImpl,
      });
      return { authorization, tokens };
    } catch (error) {
      if (error.status !== 428 || error.payload?.error !== 'authorization_pending') throw error;
    }
  }
  throw new Error('device_authorization_expired');
}

export function credentialFromTokens(tokens, now = Date.now()) {
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: now + Number(tokens.expiresIn ?? 3600) * 1000,
  };
}

export function credentialKey(accessToken) {
  if (typeof accessToken !== 'string') return 'unknown';
  const payload = accessToken.split('.')[1];
  if (!payload) return 'unknown';
  try {
    const claims = JSON.parse(decodeBase64Url(payload));
    return typeof claims.sid === 'string' && claims.sid ? `sid:${claims.sid}` : 'unknown';
  } catch {
    return 'unknown';
  }
}

function decodeBase64Url(value) {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
