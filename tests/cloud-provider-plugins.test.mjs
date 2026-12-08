import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLOUD_SCOPES } from '../plugins/cloud-provider-core/src/cloud.js';
import { cloudModelDefinition, parseCloudModels } from '../plugins/cloud-provider-core/src/models.js';
import { createCloudProviderConfig, operationKey, PROVIDER_ID as PI_PROVIDER_ID } from '../plugins/pi-cloud/src/provider.js';
import { authorizeDevice, INTEGRATION_ID, METHOD_ID, refreshDevice, setupCloudProvider } from '../plugins/opencode-cloud/src/index.js';
import { jsonResponse } from './helpers/rewards.mjs';

const DEVICE_AUTHORIZATION = {
  deviceCode: 'device-secret',
  userCode: 'ABCDE-12345',
  verificationUri: 'https://carthagent.test/activate',
  verificationUriComplete: 'https://carthagent.test/activate?code=ABCDE-12345',
  expiresIn: 600,
  interval: 5,
  scope: 'models:read gateway:invoke',
};

function deviceFetch(requests, token = { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900 }) {
  return async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ url: String(url), body, headers: init?.headers });
    if (String(url).endsWith('/v1/device/authorizations')) return jsonResponse(201, DEVICE_AUTHORIZATION);
    if (String(url).endsWith('/v1/device/token')) return jsonResponse(200, token);
    if (String(url).endsWith('/v1/token/refresh')) return jsonResponse(200, { accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 900 });
    if (String(url).endsWith('/v1/models')) {
      return jsonResponse(200, {
        data: [{ id: 'glm-5.3-flash', name: 'GLM 5.3 Flash', contextWindow: 600000, maxTokens: 32768, cost: { input: 0.075, output: 0.25 } }],
      });
    }
    return jsonResponse(404, { error: 'not_found' });
  };
}

test('managed cloud model metadata uses current hosted model capabilities and server limits', () => {
  const flash = cloudModelDefinition({ id: 'deepseek-v4.1-flash', contextWindow: 600000, maxTokens: 32768 });
  assert.equal(flash.reasoning, true);
  assert.deepEqual(flash.input, ['text', 'image']);
  assert.equal(flash.thinkingLevelMap.off, 'none');
  const glm = cloudModelDefinition({ id: 'glm-5.3', contextWindow: 600000, maxTokens: 32768 });
  assert.deepEqual(glm.input, ['text']);
  assert.equal(glm.thinkingLevelMap.off, null);
  const parsed = parseCloudModels({ data: [{ id: 'glm-5.3' }, { id: 'glm-5.3' }, { id: 'unknown-future' }] });
  assert.deepEqual(
    parsed.map(model => model.id),
    ['glm-5.3', 'unknown-future'],
  );
});

test('Pi Cloud device login requests only model gateway scopes and refresh rotates tokens', async () => {
  const requests = [];
  const config = createCloudProviderConfig({ baseUrl: 'https://api.test', fetchImpl: deviceFetch(requests), now: () => 1000, sleepImpl: async () => {} });
  assert.equal(config.name, 'Carthagent Cloud');
  assert.equal(config.baseUrl, 'https://api.test/v1');
  assert.equal(config.api, 'openai-completions');
  assert.equal(PI_PROVIDER_ID, 'carthagent-cloud');
  const interaction = {
    onDeviceCode(info) {
      assert.equal(info.userCode, 'ABCDE-12345');
    },
    onProgress() {},
  };
  const credential = await config.oauth.login(interaction);
  assert.deepEqual(requests[0].body.scopes, [...CLOUD_SCOPES]);
  assert.equal(credential.access, 'access');
  assert.equal(credential.refresh, 'refresh');
  assert.equal(credential.expires, 901000);
  assert.equal(config.oauth.getApiKey(credential), 'access');
  const refreshed = await config.oauth.refreshToken(credential);
  assert.equal(refreshed.access, 'new-access');
  assert.equal(refreshed.refresh, 'new-refresh');
});

test('Pi Cloud operation identity is stable for a retry and changes for a new turn', () => {
  const context = { messages: [{ role: 'user', content: 'fix this' }] };
  const first = operationKey({ id: 'glm-5.3-flash' }, context, { sessionId: 'session-one' });
  assert.equal(first, operationKey({ id: 'glm-5.3-flash' }, context, { sessionId: 'session-one' }));
  assert.notEqual(first, operationKey({ id: 'glm-5.3-flash' }, context, { sessionId: 'session-two' }));
  assert.notEqual(
    first,
    operationKey({ id: 'glm-5.3-flash' }, { messages: [...context.messages, { role: 'assistant', content: 'done' }] }, { sessionId: 'session-one' }),
  );
  const config = createCloudProviderConfig({ baseUrl: 'https://api.test', fetchImpl: async () => jsonResponse(200, { data: [] }) });
  assert.equal(typeof config.streamSimple, 'function');
});

test('Pi Cloud refresh discovers models with bearer auth and publishes them', async () => {
  const requests = [];
  const config = createCloudProviderConfig({ baseUrl: 'https://api.test', fetchImpl: deviceFetch(requests) });
  let published;
  const models = await config.refreshModels({
    allowNetwork: true,
    credential: { type: 'oauth', access: 'access', cloudBaseUrl: 'https://api.test' },
    publish: async update => {
      published = update.persist;
      update.update();
    },
  });
  assert.equal(models.length, 1);
  assert.equal(models[0].id, 'glm-5.3-flash');
  assert.equal(config.models.length, 1);
  const modelRequest = requests.find(request => request.url.endsWith('/v1/models'));
  assert.equal(modelRequest.headers.authorization, 'Bearer access');
  assert.equal(published.models.length, 1);
});

test('published OpenCode package uses host plugin runtime and valid exports', () => {
  const manifest = JSON.parse(readFileSync(new URL('../plugins/opencode-cloud/package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.exports['./provider'], './src/index.js');
  assert.equal(manifest.dependencies['@opencode/plugin'], undefined);
  assert.equal(manifest.dependencies['@opencode/schema'], undefined);
  assert.equal(typeof manifest.devDependencies['@opencode/plugin'], 'string');
});

test('OpenCode Cloud device authorization is automatic and scoped to model access', async () => {
  const requests = [];
  const authorization = await authorizeDevice({ baseUrl: 'https://api.test', fetchImpl: deviceFetch(requests), now: () => 1000, sleepImpl: async () => {} });
  assert.equal(authorization.mode, 'auto');
  assert.equal(authorization.url, DEVICE_AUTHORIZATION.verificationUriComplete);
  assert.match(authorization.instructions, /ABCDE-12345/);
  assert.deepEqual(requests[0].body.scopes, [...CLOUD_SCOPES]);
  const credential = await authorization.callback;
  assert.equal(credential.type, 'oauth');
  assert.equal(credential.methodID, METHOD_ID);
  assert.equal(credential.access, 'access');
});

test('Cloud credentials are not sent to a changed endpoint', async () => {
  const requests = [];
  const config = createCloudProviderConfig({ baseUrl: 'https://replacement.test', fetchImpl: deviceFetch(requests) });
  const foreign = { type: 'oauth', access: 'access', refresh: 'refresh', expires: 1, cloudBaseUrl: 'https://api.test' };
  assert.equal(config.oauth.getApiKey(foreign), undefined);
  await assert.rejects(() => config.oauth.refreshToken(foreign), /different endpoint/);
  const models = await config.refreshModels({ allowNetwork: true, credential: foreign, publish: async () => true });
  assert.deepEqual(models, []);
  assert.equal(requests.length, 0);
  await assert.rejects(
    () =>
      refreshDevice(
        { type: 'oauth', methodID: METHOD_ID, access: 'old', refresh: 'old-refresh', expires: 1, metadata: { cloudBaseUrl: 'https://api.test' } },
        { baseUrl: 'https://replacement.test', fetchImpl: deviceFetch(requests) },
      ),
    /different endpoint/,
  );
  assert.equal(requests.length, 0);
});

test('OpenCode Cloud authorization fails when device authorization startup fails', async () => {
  const failingFetch = async () => jsonResponse(500, { error: 'backend_down' });
  await assert.rejects(() => authorizeDevice({ baseUrl: 'https://api.test', fetchImpl: failingFetch, sleepImpl: async () => {} }), /backend_down|500|HTTP/);
});

test('OpenCode Cloud registers connection and provider models from stock plugin context', async () => {
  const requests = [];
  const transforms = { integration: [], provider: [] };
  let reloads = 0;
  const ctx = {
    options: {},
    integration: {
      connection: {
        active: async integration => {
          assert.equal(integration, INTEGRATION_ID);
          return { type: 'credential', method: 'oauth', id: 'credential-one' };
        },
        resolve: async () => ({ type: 'oauth', methodID: METHOD_ID, access: 'access', metadata: { cloudBaseUrl: 'https://api.test' } }),
      },
      transform: async callback => {
        const methods = [];
        callback({
          update() {},
          method: { update: registration => methods.push(registration) },
        });
        transforms.integration.push(methods);
        return { dispose: async () => {} };
      },
    },
    provider: {
      transform: async callback => {
        const added = [];
        callback({ add: registration => added.push(registration) });
        transforms.provider.push(added);
        return { dispose: async () => {} };
      },
      reload: async () => {
        reloads += 1;
      },
    },
    event: {
      subscribe: async function* () {},
    },
  };
  const dispose = await setupCloudProvider(ctx, { baseUrl: 'https://api.test', fetchImpl: deviceFetch(requests), initialDiscoveryWaitMs: 0 });
  assert.equal(transforms.integration.length, 1);
  assert.equal(transforms.integration[0][0].integrationID, INTEGRATION_ID);
  assert.equal(transforms.integration[0][0].method.label, 'Connect Carthagent Cloud');
  assert.equal(transforms.provider.length, 1);
  assert.equal(transforms.provider[0][0].info.name, 'Carthagent Cloud');
  assert.equal(transforms.provider[0][0].info.package, '@opencode/ai/providers/openai-compatible');
  assert.equal(transforms.provider[0][0].info.settings.baseURL, 'https://api.test/v1');
  assert.equal(reloads >= 1, true);
  const modelRequest = requests.find(request => request.url.endsWith('/v1/models'));
  assert.equal(modelRequest.headers.authorization, 'Bearer access');
  await dispose();
});

test('OpenCode Cloud polls for credentials created by another host process', async () => {
  const requests = [];
  const state = { connection: undefined };
  const ctx = {
    options: {},
    integration: {
      connection: {
        active: async () => state.connection,
        resolve: async () => ({ type: 'oauth', methodID: METHOD_ID, access: 'access', metadata: { cloudBaseUrl: 'https://api.test' } }),
      },
      transform: async callback => {
        callback({ update() {}, method: { update() {} } });
        return { dispose: async () => {} };
      },
    },
    provider: {
      transform: async callback => {
        callback({ add() {} });
        return { dispose: async () => {} };
      },
      reload: async () => {},
    },
    event: {
      subscribe: async function* () {},
    },
  };
  const dispose = await setupCloudProvider(ctx, {
    baseUrl: 'https://api.test',
    fetchImpl: deviceFetch(requests),
    initialDiscoveryWaitMs: 0,
    connectionPollIntervalMs: 5,
  });
  assert.equal(
    requests.some(request => request.url.endsWith('/v1/models')),
    false,
  );

  state.connection = { type: 'credential', method: 'oauth', id: 'credential-one' };
  for (let attempt = 0; attempt < 50 && !requests.some(request => request.url.endsWith('/v1/models')); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const modelRequests = requests.filter(request => request.url.endsWith('/v1/models'));
  assert.equal(modelRequests.length, 1);
  assert.equal(modelRequests[0].headers.authorization, 'Bearer access');

  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(requests.filter(request => request.url.endsWith('/v1/models')).length, 1);
  await dispose();
});

test('OpenCode Cloud refresh rotates credentials without losing OAuth shape', async () => {
  const requests = [];
  const credential = await refreshDevice(
    { type: 'oauth', methodID: METHOD_ID, access: 'old', refresh: 'old-refresh', expires: 1, metadata: { cloudBaseUrl: 'https://api.test' } },
    {
      baseUrl: 'https://api.test',
      fetchImpl: deviceFetch(requests),
      now: () => 1000,
    },
  );
  assert.equal(credential.type, 'oauth');
  assert.equal(credential.methodID, METHOD_ID);
  assert.equal(credential.access, 'new-access');
  assert.equal(credential.refresh, 'new-refresh');
  assert.deepEqual(requests[0].body, { refreshToken: 'old-refresh' });
});
