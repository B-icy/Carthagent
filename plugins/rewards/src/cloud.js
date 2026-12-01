const DEFAULT_CLOUD_URL = 'https://api.carthagent.xyz';
const MAX_ERROR_DETAIL = 240;

export function cloudUrl(options = {}, env = process.env) {
  const configured = typeof options.apiUrl === 'string' && options.apiUrl.trim() ? options.apiUrl : env.CARTHAGENT_CLOUD_URL;
  const value = (configured?.trim() || DEFAULT_CLOUD_URL).replace(/\/+$/, '');
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (url.protocol === 'http:' && !loopback) throw new Error('insecure_cloud_url');
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('invalid_cloud_url');
  return value;
}

export function voyagesWebUrl(baseUrl) {
  const url = new URL(baseUrl);
  if (url.hostname === 'api.carthagent.xyz') url.hostname = 'carthagent.xyz';
  return `${url.origin}/voyages/`;
}

function errorCode(payload, fallback) {
  for (const candidate of [payload?.error, payload?.error?.code, payload?.error?.message]) {
    if (typeof candidate === 'string' && candidate.length) return candidate;
  }
  return fallback;
}

export async function cloudRequest(baseUrl, path, { method = 'GET', accessToken, body, signal, fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('Carthagent Cloud requires fetch support.');
  const headers = { accept: 'application/json' };
  const init = { method, headers, signal };
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  const response = await fetchImpl(`${baseUrl}${path}`, init);
  const raw = await response.text();
  let payload;
  try {
    payload = raw ? JSON.parse(raw) : null;
  } catch {
    payload = null;
  }
  if (response.ok) return payload ?? {};

  const code = errorCode(payload, `cloud_http_${response.status}`);
  const error = new Error(code);
  Object.assign(error, { code, status: response.status, detail: raw.slice(0, MAX_ERROR_DETAIL) });
  throw error;
}

export function oauthCredentials(tokens, now = Date.now()) {
  const accessToken = tokens?.accessToken;
  const refreshToken = tokens?.refreshToken;
  const expiresIn = Number(tokens?.expiresIn);
  if (!accessToken || !refreshToken || !Number.isFinite(expiresIn)) throw new Error('invalid_token_response');
  return {
    access: accessToken,
    refresh: refreshToken,
    expires: now + Math.max(1, expiresIn) * 1000,
  };
}

function cancellationError(signal) {
  return signal.reason instanceof Error ? signal.reason : new Error('cancelled');
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const finish = () => {
      signal?.removeEventListener('abort', stop);
      resolve();
    };
    const stop = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      reject(cancellationError(signal));
    };
    if (signal?.aborted) {
      reject(cancellationError(signal));
      return;
    }
    const timer = setTimeout(finish, Math.max(0, ms));
    signal?.addEventListener('abort', stop, { once: true });
  });
}
