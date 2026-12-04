import { createHash, randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { cloudRequest, oauthCredentials, sleep as defaultSleep } from './cloud.js';

export const PROVIDER_ID = 'carthagent-voyages';
export const VOYAGES_SCOPES = Object.freeze(['voyages:read', 'voyages:write']);

function clientName() {
  return `Pi rewards (${hostname()})`.slice(0, 120);
}

export function credentialIdentity(credential) {
  if (!credential || typeof credential !== 'object') return undefined;
  if (credential.type !== undefined && credential.type !== 'oauth') return undefined;
  if (typeof credential.credentialKey === 'string' && credential.credentialKey) return credential.credentialKey;
  if (typeof credential.refresh === 'string' && credential.refresh)
    return `refresh-${createHash('sha256').update(credential.refresh).digest('hex').slice(0, 24)}`;
  return undefined;
}

export function credentialsFromTokens(tokens, now = Date.now, existing = {}) {
  return {
    ...existing,
    ...oauthCredentials(tokens, now),
    credentialKey: typeof existing.credentialKey === 'string' && existing.credentialKey ? existing.credentialKey : randomUUID(),
  };
}

export async function loginDevice(callbacks, { baseUrl, fetchImpl = globalThis.fetch, now = Date.now, sleepImpl = defaultSleep } = {}) {
  const signal = callbacks?.signal;
  const authorization = await cloudRequest(baseUrl, '/v1/device/authorizations', {
    method: 'POST',
    body: { clientName: clientName(), scopes: [...VOYAGES_SCOPES] },
    signal,
    fetchImpl,
  });
  const expiresIn = Math.max(1, Number(authorization.expiresIn) || 600);
  const interval = Math.max(1, Number(authorization.interval) || 5);
  callbacks?.onDeviceCode?.({
    userCode: authorization.userCode,
    verificationUri: authorization.verificationUriComplete || authorization.verificationUri,
    intervalSeconds: interval,
    expiresInSeconds: expiresIn,
  });
  callbacks?.onProgress?.('Waiting for Voyages approval');
  const expiresAt = now() + expiresIn * 1000;
  while (now() < expiresAt) {
    signal?.throwIfAborted();
    try {
      const tokens = await cloudRequest(baseUrl, '/v1/device/token', {
        method: 'POST',
        body: { deviceCode: authorization.deviceCode },
        signal,
        fetchImpl,
      });
      return credentialsFromTokens(tokens, now());
    } catch (error) {
      if (error?.code !== 'authorization_pending') throw error;
    }
    await sleepImpl(interval * 1000, signal);
  }
  throw new Error('expired_token');
}

export async function refreshDevice(credentials, { baseUrl, fetchImpl = globalThis.fetch, now = Date.now, signal } = {}) {
  const tokens = await cloudRequest(baseUrl, '/v1/token/refresh', {
    method: 'POST',
    body: { refreshToken: credentials.refresh },
    signal: signal ?? AbortSignal.timeout(10_000),
    fetchImpl,
  });
  return credentialsFromTokens(tokens, now(), credentials);
}
