import { cloudRequest, cloudUrl, oauthCredentials, sleep } from '@carthagent/voyages-rewards-core/cloud';

export { cloudRequest, cloudUrl, oauthCredentials, sleep };

export const CLOUD_PROVIDER_ID = 'carthagent-cloud';
export const CLOUD_PROVIDER_NAME = 'Carthagent Cloud';
export const CLOUD_SCOPES = Object.freeze(['models:read', 'gateway:invoke']);

export function cloudGatewayUrl(baseUrl) {
  return `${String(baseUrl).replace(/\/+$/, '')}/v1`;
}

export async function requestDeviceAuthorization(baseUrl, { clientName, scopes = CLOUD_SCOPES, fetchImpl, signal } = {}) {
  return cloudRequest(baseUrl, '/v1/device/authorizations', {
    method: 'POST',
    body: { clientName, scopes: [...scopes] },
    signal,
    fetchImpl,
  });
}

export async function pollDeviceToken(baseUrl, deviceCode, { fetchImpl, signal } = {}) {
  try {
    return await cloudRequest(baseUrl, '/v1/device/token', {
      method: 'POST',
      body: { deviceCode },
      signal,
      fetchImpl,
    });
  } catch (error) {
    if (error?.code === 'authorization_pending' || error?.status === 428) return undefined;
    throw error;
  }
}

export async function fetchCloudModels(gatewayUrl, accessToken, { fetchImpl, signal } = {}) {
  return cloudRequest(gatewayUrl, '/models', { accessToken, signal, fetchImpl });
}

export async function refreshTokens(baseUrl, refreshToken, { fetchImpl, signal } = {}) {
  return cloudRequest(baseUrl, '/v1/token/refresh', {
    method: 'POST',
    body: { refreshToken },
    signal: signal ?? AbortSignal.timeout(10_000),
    fetchImpl,
  });
}

export async function completeDeviceAuthorization({ baseUrl, clientName, scopes, fetchImpl, now = Date.now, sleepImpl = sleep, signal, onAuthorization }) {
  const authorization = await requestDeviceAuthorization(baseUrl, { clientName, scopes, fetchImpl, signal });
  const interval = Math.max(1000, Number(authorization.interval || 5) * 1000);
  const expiresAt = now() + Math.max(1, Number(authorization.expiresIn) || 600) * 1000;
  await onAuthorization?.(authorization);
  while (now() < expiresAt) {
    signal?.throwIfAborted?.();
    const tokens = await pollDeviceToken(baseUrl, authorization.deviceCode, { fetchImpl, signal });
    if (tokens) return { authorization, tokens };
    await sleepImpl(interval, signal);
  }
  throw new Error('expired_token');
}
