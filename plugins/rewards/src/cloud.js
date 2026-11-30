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

export function oauthCredentials(tokens, now = Date.now()) {
  if (!tokens?.accessToken || !tokens?.refreshToken || !Number.isFinite(Number(tokens.expiresIn))) throw new Error('invalid_token_response');
  return {
    access: tokens.accessToken,
    refresh: tokens.refreshToken,
    expires: now + Math.max(1, Number(tokens.expiresIn)) * 1000,
  };
}

export function sleep(ms, signal) {
  if (signal?.aborted) return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error('cancelled'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(done, Math.max(0, ms));
    function done() {
      signal?.removeEventListener('abort', cancelled);
      resolve();
    }
    function cancelled() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancelled);
      reject(signal.reason instanceof Error ? signal.reason : new Error('cancelled'));
    }
    signal?.addEventListener('abort', cancelled, { once: true });
  });
}
