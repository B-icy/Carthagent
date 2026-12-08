import { Plugin } from '@opencode/plugin';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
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
import { parseCloudModels } from '@carthagent/cloud-provider-core/models';

export const INTEGRATION_ID = CLOUD_PROVIDER_ID;
export const METHOD_ID = 'carthagent-cloud-device';
const DISCOVERY_TIMEOUT = 10_000;
const INITIAL_DISCOVERY_WAIT = 2_000;
const CONNECTION_POLL_INTERVAL = 2_000;
const DISCOVERY_RETRY_INTERVAL = 30_000;

function clientName() {
  return `OpenCode Cloud provider (${hostname()})`.slice(0, 120);
}

export async function authorizeDevice({ baseUrl, fetchImpl = globalThis.fetch, now = Date.now, sleepImpl = defaultSleep } = {}) {
  let authorization;
  const callback = (async () => {
    const result = await completeDeviceAuthorization({
      baseUrl,
      clientName: clientName(),
      scopes: CLOUD_SCOPES,
      fetchImpl,
      now,
      sleepImpl,
      onAuthorization: value => {
        authorization = value;
      },
    });
    return {
      type: 'oauth',
      methodID: METHOD_ID,
      ...oauthCredentials(result.tokens, now()),
      metadata: { cloudBaseUrl: baseUrl },
    };
  })();
  let startupError;
  void callback.catch(error => {
    startupError = error;
  });
  while (!authorization) {
    if (startupError) throw startupError;
    await sleepImpl(0);
  }
  return {
    mode: 'auto',
    url: authorization.verificationUriComplete || authorization.verificationUri,
    instructions: `Sign in and connect Carthagent Cloud using code ${authorization.userCode}. Check the account and access shown in your browser, then return here.`,
    expiresAt: now() + Number(authorization.expiresIn || 600) * 1000,
    callback,
  };
}

export async function refreshDevice(credential, { baseUrl, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (credential.metadata?.cloudBaseUrl !== baseUrl) throw new Error('Carthagent Cloud credential belongs to a different endpoint. Connect again.');
  const tokens = await refreshTokens(baseUrl, credential.refresh, { fetchImpl });
  return {
    type: 'oauth',
    methodID: METHOD_ID,
    ...oauthCredentials(tokens, now()),
    metadata: { ...credential.metadata, cloudBaseUrl: baseUrl },
  };
}

function providerInfo(gatewayUrl) {
  return {
    id: CLOUD_PROVIDER_ID,
    name: CLOUD_PROVIDER_NAME,
    activation: 'enabled',
    package: '@opencode/ai/providers/openai-compatible',
    integrationID: INTEGRATION_ID,
    settings: { baseURL: gatewayUrl },
  };
}

function modelInfo(profile, gatewayUrl) {
  const id = String(profile.id);
  const price = profile.cost;
  return {
    id,
    modelID: id,
    providerID: CLOUD_PROVIDER_ID,
    name: profile.name || String(id),
    family: String(id).split(/[-/]/)[0],
    capabilities: { tools: true, input: profile.input ?? ['text'], output: profile.output ?? ['text'] },
    cost:
      price && Number.isFinite(price.input) && Number.isFinite(price.output)
        ? [
            {
              input: price.input,
              output: price.output,
              cache: { read: 0, write: 0 },
            },
          ]
        : [],
    variants: [],
    time: { released: 0 },
    status: 'active',
    enabled: true,
    limit: { context: Math.trunc(profile.contextWindow ?? 128_000), output: Math.trunc(profile.maxTokens ?? 16_384) },
    settings: { baseURL: gatewayUrl },
  };
}

async function activeCredential(ctx, baseUrl) {
  const connection = await ctx.integration.connection.active(INTEGRATION_ID);
  if (!connection) return {};
  const credential = await ctx.integration.connection.resolve(connection).catch(() => undefined);
  if (credential?.type !== 'oauth' || credential.methodID !== METHOD_ID || !credential.access) return { connection };
  if (credential.metadata?.cloudBaseUrl !== baseUrl) return { connection };
  return { connection, credential };
}

function credentialKey(connection, credential) {
  return `${connection?.id ?? ''}:${credential.access}`;
}

export async function setupCloudProvider(ctx, options = {}) {
  const baseUrl = (options.baseUrl ?? cloudUrl(ctx.options ?? {})).replace(/\/+$/, '');
  const gatewayUrl = cloudGatewayUrl(baseUrl);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const controller = new AbortController();
  const registrations = [];
  let connection;
  let models = [];
  let disposed = false;

  const disposeRegistrations = async () => {
    for (const registration of registrations.splice(0).reverse()) await registration.dispose?.();
  };

  try {
    registrations.push(
      await ctx.integration.transform(editor => {
        editor.update(INTEGRATION_ID, integration => {
          integration.name = CLOUD_PROVIDER_NAME;
        });
        editor.method.update({
          integrationID: INTEGRATION_ID,
          method: { id: METHOD_ID, type: 'oauth', label: 'Connect Carthagent Cloud' },
          authorize: () => authorizeDevice({ baseUrl, fetchImpl }),
          refresh: credential => refreshDevice(credential, { baseUrl, fetchImpl }),
          label: () => CLOUD_PROVIDER_NAME,
        });
      }),
    );
    registrations.push(
      await ctx.provider.transform(editor => {
        editor.add({ info: providerInfo(gatewayUrl), models, sourceConnection: connection });
      }),
    );

    if (ctx.session?.hook) {
      registrations.push(
        await ctx.session.hook(
          'model.request',
          event => {
            if (event.model?.providerID !== CLOUD_PROVIDER_ID) return;
            event.headers['x-carthagent-cloud-request-id'] = randomUUID();
          },
          { providerID: CLOUD_PROVIDER_ID },
        ),
      );
      registrations.push(
        await ctx.session.hook(
          'http.request',
          event => {
            if (event.model?.providerID !== CLOUD_PROVIDER_ID) return;
            const headers = new Headers(event.request.headers);
            const requestID = headers.get('x-carthagent-cloud-request-id') || randomUUID();
            headers.delete('x-carthagent-cloud-request-id');
            headers.set('Idempotency-Key', requestID);
            headers.set('X-Client-Request-Id', requestID);
            event.request = new Request(event.request, { headers });
          },
          { providerID: CLOUD_PROVIDER_ID },
        ),
      );
      registrations.push(
        await ctx.session.hook(
          'retry',
          event => {
            if (event.model?.providerID !== CLOUD_PROVIDER_ID) return;
            // A retried paid generation can otherwise admit twice before the
            // caller learns whether the first attempt reached the gateway.
            event.decision = { retry: false };
          },
          { providerID: CLOUD_PROVIDER_ID },
        ),
      );
    }

    let credentialWasActive = false;
    let loadedCredentialKey;
    let attemptedCredentialKey;
    let discoveryRetryAfter = 0;
    let refreshInFlight;
    const refresh = async signal => {
      const active = await activeCredential(ctx, baseUrl);
      connection = active.connection;
      if (!active.credential) {
        if (!credentialWasActive) return;
        credentialWasActive = false;
        models = [];
        loadedCredentialKey = undefined;
        attemptedCredentialKey = undefined;
        discoveryRetryAfter = 0;
        await ctx.provider.reload();
        return;
      }
      credentialWasActive = true;
      const key = credentialKey(active.connection, active.credential);
      if (key === loadedCredentialKey) return;
      if (key === attemptedCredentialKey && Date.now() < discoveryRetryAfter) return;
      attemptedCredentialKey = key;
      try {
        const payload = await fetchCloudModels(gatewayUrl, active.credential.access, {
          fetchImpl,
          signal: signal ?? AbortSignal.timeout(DISCOVERY_TIMEOUT),
        });
        models = parseCloudModels(payload).map(model => modelInfo(model, gatewayUrl));
        await ctx.provider.reload();
      } catch (error) {
        discoveryRetryAfter = Date.now() + DISCOVERY_RETRY_INTERVAL;
        throw error;
      }
      loadedCredentialKey = key;
      attemptedCredentialKey = undefined;
      discoveryRetryAfter = 0;
    };
    const runRefresh = () => {
      if (refreshInFlight) return refreshInFlight;
      refreshInFlight = refresh(controller.signal)
        .catch(() => {})
        .finally(() => {
          refreshInFlight = undefined;
        });
      return refreshInFlight;
    };

    const initialRefresh = runRefresh();
    let discoveryTimer;
    await Promise.race([
      initialRefresh,
      new Promise(resolve => {
        discoveryTimer = setTimeout(resolve, options.initialDiscoveryWaitMs ?? INITIAL_DISCOVERY_WAIT);
      }),
    ]);
    clearTimeout(discoveryTimer);

    const pollInterval = options.connectionPollIntervalMs ?? CONNECTION_POLL_INTERVAL;
    const connectionPoll =
      pollInterval > 0
        ? setInterval(() => {
            void runRefresh();
          }, pollInterval)
        : undefined;
    connectionPoll?.unref?.();

    const events = (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
          if (['integration.updated', 'credential.updated', 'credential.switched'].includes(event.type)) await runRefresh();
        }
      } catch {
        /* Disposal ends the event stream. */
      }
    })();

    return async () => {
      if (disposed) return;
      disposed = true;
      controller.abort();
      clearInterval(connectionPoll);
      await events.catch(() => {});
      await disposeRegistrations();
    };
  } catch (error) {
    controller.abort();
    await disposeRegistrations();
    throw error;
  }
}

export default Plugin.define({ id: 'carthagent-cloud', setup: setupCloudProvider });
