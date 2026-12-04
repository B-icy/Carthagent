import { createHash, randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { openAICompletionsApi } from '@earendil-works/pi-ai/compat';
import {
  CLOUD_PROVIDER_ID,
  CLOUD_PROVIDER_NAME,
  CLOUD_SCOPES,
  cloudGatewayUrl,
  fetchCloudModels,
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
      return { ...oauthCredentials(tokens, now()), cloudBaseUrl: baseUrl };
    },
    async refreshToken(credentials, signal) {
      if (credentials.cloudBaseUrl !== baseUrl) throw new Error('Carthagent Cloud credential belongs to a different endpoint. Sign in again.');
      return { ...oauthCredentials(await refreshTokens(baseUrl, credentials.refresh, { fetchImpl, signal }), now()), cloudBaseUrl: baseUrl };
    },
    getApiKey(credentials) {
      return credentials.cloudBaseUrl === baseUrl ? credentials.access : undefined;
    },
  };
}

export function operationKey(model, context, options) {
  const hash = createHash('sha256');
  hash.update('carthagent-cloud-v1\0');
  hash.update(String(options.sessionId || 'sessionless'));
  hash.update('\0');
  hash.update(model.id);
  hash.update('\0');
  hash.update(JSON.stringify(context.messages));
  return hash.digest('hex');
}

function managedStreamSimple(model, context, options = {}) {
  const key = operationKey(model, context, options);
  return openAICompletionsApi().streamSimple(model, context, {
    ...options,
    // The gateway cannot yet replay an admitted paid operation. Keep transport
    // retries off; an agent-level retry of the same context reuses this key.
    maxRetries: 0,
    headers: {
      ...options.headers,
      'Idempotency-Key': key,
      'X-Client-Request-Id': key,
    },
    onPayload: async (payload, activeModel) => {
      const next = await options.onPayload?.(payload, activeModel);
      const body = { ...(next ?? payload), metadata: { ...(next ?? payload).metadata, operation_key: key } };
      if (body.thinking?.type === 'disabled' && activeModel?.thinkingLevelMap?.off === null) delete body.thinking;
      return body;
    },
  });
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
    streamSimple: managedStreamSimple,
    async refreshModels(context) {
      const storedModels = Array.isArray(context.stored) ? context.stored : Array.isArray(context.stored?.models) ? context.stored.models : [];
      if (storedModels.length) {
        const restored = storedModels.map(cloudModelDefinition).filter(Boolean);
        if (context.publish) await context.publish({ update: () => installModels(restored) });
        else installModels(restored);
      }
      if (!context.allowNetwork) return storedModels;
      const credential = context.credential;
      const key =
        credential?.type === 'oauth' && credential.cloudBaseUrl === baseUrl ? credential.access : credential?.type === 'api_key' ? credential.key : '';
      if (!key) return storedModels;
      const models = parseCloudModels(await fetchCloudModels(gatewayUrl, key, { fetchImpl, signal: context.signal }));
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
