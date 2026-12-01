import { hostname } from 'node:os';
import {
  CLOUD_PROVIDER_ID,
  CLOUD_PROVIDER_NAME,
  CLOUD_SCOPES,
  cloudGatewayUrl,
  cloudRequest,
  cloudUrl,
  completeDeviceAuthorization,
  oauthCredentials,
  refreshTokens,
  sleep as defaultSleep,
} from '@carthagent/cloud-provider-core/cloud';
import { cloudModelDefinition, parseCloudModels } from '@carthagent/cloud-provider-core/models';

export const PROVIDER_ID = CLOUD_PROVIDER_ID;

function clientName() {
  return `Pi Cloud provider (${hostname()})`.slice(0, 120);
}

export function cloudOAuth({ baseUrl, fetchImpl = globalThis.fetch, now = Date.now, sleepImpl = defaultSleep } = {}) {
  return {
    name: 'Carthagent Cloud account',
    async login(interaction) {
      const { tokens } = await completeDeviceAuthorization({
        baseUrl,
        clientName: clientName(),
        scopes: CLOUD_SCOPES,
        fetchImpl,
        now,
        sleepImpl,
        signal: interaction?.signal,
        onAuthorization: authorization => {
          interaction?.onDeviceCode?.({
            userCode: authorization.userCode,
            verificationUri: authorization.verificationUriComplete || authorization.verificationUri,
            intervalSeconds: authorization.interval,
            expiresInSeconds: authorization.expiresIn,
          });
          interaction?.onProgress?.('Waiting for Carthagent Cloud approval');
        },
      });
      return oauthCredentials(tokens, now());
    },
    async refreshToken(credentials, signal) {
      return oauthCredentials(await refreshTokens(baseUrl, credentials.refresh, { fetchImpl, signal }), now());
    },
    getApiKey(credentials) {
      return credentials.access;
    },
  };
}

export function createCloudProviderConfig({ env = process.env, fetchImpl = globalThis.fetch, now, sleepImpl, baseUrl: explicitBaseUrl } = {}) {
  const baseUrl = explicitBaseUrl ?? cloudUrl({}, env);
  const gatewayUrl = cloudGatewayUrl(baseUrl);
  const dynamicModels = [];
  const installModels = models => {
    dynamicModels.splice(0, dynamicModels.length, ...models);
  };
  return {
    name: CLOUD_PROVIDER_NAME,
    baseUrl: gatewayUrl,
    api: 'openai-completions',
    authHeader: true,
    oauth: cloudOAuth({ baseUrl, fetchImpl, now, sleepImpl }),
    models: dynamicModels,
    async refreshModels(context) {
      const storedModels = Array.isArray(context.stored) ? context.stored : Array.isArray(context.stored?.models) ? context.stored.models : [];
      if (storedModels.length) {
        const restored = storedModels.map(cloudModelDefinition).filter(Boolean);
        if (context.publish) await context.publish({ update: () => installModels(restored) });
        else installModels(restored);
      }
      if (!context.allowNetwork) return storedModels;
      const key = context.credential?.type === 'oauth' ? context.credential.access : context.credential?.type === 'api_key' ? context.credential.key : '';
      if (!key) return storedModels;
      const payload = await cloudRequest(gatewayUrl, '/models', {
        accessToken: key,
        signal: context.signal ?? AbortSignal.timeout(10_000),
        fetchImpl,
      });
      const models = parseCloudModels(payload);
      if (!models.length) throw new Error('Carthagent Cloud returned no models for this account.');
      if (context.publish) {
        await context.publish({
          persist: { models, checkedAt: Date.now() },
          update: () => installModels(models),
        });
      } else installModels(models);
      return models;
    },
  };
}
