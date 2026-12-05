import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CloudClient,
  cloudControlUrl,
  cloudManagedUsageRecovery,
  formatCloudAccount,
  formatCloudUsage,
  formatNanoUsd,
  oauthCredentials,
  openBrowser,
} from '../lib/cloud/client.mjs';

function response(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('browser opening uses platform launchers and rejects non-HTTP targets', async () => {
  const calls = [];
  const spawnImpl = (command, args) => {
    calls.push({ command, args });
    return {
      once(event, callback) {
        if (event === 'spawn') queueMicrotask(callback);
        return this;
      },
      unref() {},
    };
  };
  assert.equal(await openBrowser('https://cloud.test/path?a=1', { platform: 'linux', env: {}, spawnImpl }), true);
  assert.equal(calls[0].command, 'xdg-open');
  assert.deepEqual(calls[0].args, ['https://cloud.test/path?a=1']);
  assert.equal(await openBrowser('file:///tmp/secret', { spawnImpl }), false);
});

test('Cloud client resolves the control-plane URL and formats integer nano-USD', () => {
  assert.equal(cloudControlUrl({}), 'https://api.carthagent.xyz');
  assert.equal(cloudControlUrl({ CARTHAGENT_CLOUD_URL: ' https://preview.test/v1/ ' }), 'https://preview.test/v1');
  assert.equal(formatNanoUsd(1_230_000_000), '$1.23');
  assert.equal(formatNanoUsd(-10_000_000), '-$0.01');
  assert.equal(formatNanoUsd(1.5), 'unavailable');
  // Walkthrough case: $0.0215 spent of $1 leaves $0.9785. Must match carthagent.xyz/account.
  assert.equal(formatNanoUsd(978_500_000), '$0.97');
  assert.equal(formatNanoUsd(21_500_000, { spend: true }), '$0.03');
  assert.equal(formatNanoUsd(1_999_999_999), '$1.99');
  assert.equal(formatNanoUsd(1_990_000_001, { spend: true }), '$2.00');
});

test('Cloud device flow reports the code, tolerates pending, and returns rotating credentials', async () => {
  const calls = [];
  let polls = 0;
  const client = new CloudClient({
    baseUrl: 'https://cloud.test',
    sleep: async () => {},
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith('/v1/device/authorizations'))
        return response(201, {
          deviceCode: 'ctgd_secret',
          userCode: 'ABCDE-12345',
          verificationUri: 'https://cloud.test/activate',
          verificationUriComplete: 'https://cloud.test/activate?code=ABCDE-12345',
          expiresIn: 600,
          interval: 1,
        });
      polls++;
      if (polls === 1) return response(428, { error: 'authorization_pending' });
      return response(200, { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900 });
    },
  });
  const events = [];
  const tokens = await client.authorizeDevice({ notify: event => events.push(event), signal: new AbortController().signal });
  assert.equal(tokens.accessToken, 'access');
  assert.equal(events[0].type, 'device_code');
  assert.equal(events[0].verificationUri, 'https://cloud.test/activate?code=ABCDE-12345');
  assert.ok(events.some(event => event.type === 'progress'));
  assert.equal(calls.length, 3);
});

test('Cloud client surfaces denial, expiry, cancellation, and HTTP errors without secrets', async () => {
  const denied = new CloudClient({
    baseUrl: 'https://cloud.test',
    fetchImpl: async url =>
      url.endsWith('/authorizations')
        ? response(201, { deviceCode: 'secret-device', userCode: 'DENY-1', verificationUri: 'https://verify', expiresIn: 60, interval: 1 })
        : response(401, { error: 'access_denied' }),
  });
  await assert.rejects(denied.authorizeDevice(), error => error.code === 'access_denied' && !error.message.includes('secret-device'));

  const controller = new AbortController();
  controller.abort(new Error('cancelled'));
  await assert.rejects(new CloudClient().authorizeDevice({ signal: controller.signal }), /cancelled/);

  const expired = new CloudClient({
    baseUrl: 'https://cloud.test',
    sleep: async () => {},
    fetchImpl: async url =>
      url.endsWith('/authorizations')
        ? response(201, { deviceCode: 'd', userCode: 'E', verificationUri: 'https://verify', expiresIn: -1, interval: 1 })
        : response(428, { error: 'authorization_pending' }),
  });
  await assert.rejects(expired.authorizeDevice(), error => error.code === 'expired_token');
});

test('Cloud client sends account, billing, and session requests with bearer auth', async () => {
  const requests = [];
  const client = new CloudClient({
    baseUrl: 'https://cloud.test',
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return response(
        200,
        url.includes('/account/usage')
          ? { accountId: 'a', data: [] }
          : url.endsWith('/account')
            ? { accountId: 'a', balance: { availableNanoUsd: 1_000_000_000 }, subscription: { status: 'active' }, sessions: [] }
            : { url: 'https://stripe.test' },
      );
    },
  });
  const account = await client.account({ accessToken: 'access' });
  const usage = await client.usage({ accessToken: 'access', limit: 500 });
  await client.checkout({ accessToken: 'access', successUrl: 'https://return', cancelUrl: 'https://return' });
  await client.portal({ accessToken: 'access', returnUrl: 'https://return' });
  await client.revokeSession({ accessToken: 'access', sessionId: 'session/1' });
  assert.equal(account.accountId, 'a');
  assert.deepEqual(usage.data, []);
  assert.match(requests[1].url, /\/v1\/account\/usage\?limit=200$/);
  assert.ok(requests.every(item => item.options.headers.authorization === 'Bearer access'));
  assert.match(requests.at(-1).url, /session%2F1$/);
});

test('OAuth and account formatters keep token expiration and account UX deterministic', () => {
  assert.deepEqual(oauthCredentials({ accessToken: 'a', refreshToken: 'r', expiresIn: 900 }, 1_000), { access: 'a', refresh: 'r', expires: 901_000 });
  assert.match(
    formatCloudAccount({
      accountId: 'acct',
      balance: { availableNanoUsd: 1_000_000_000 },
      subscription: { status: 'none' },
      sessions: [{}, { revoked_at: 'x' }],
    }),
    /Credit: \$1\.00 available[\s\S]*Plan: No paid plan[\s\S]*1 active, 1 revoked/,
  );
  const managed = formatCloudAccount({
    accountId: 'paid',
    balance: { availableNanoUsd: 8_000_000_000 },
    subscription: { status: 'active', current_period_end: 1_800_000_000 },
    managedUsage: {
      planName: 'Pro',
      periodEnd: 1_800_000_000,
      monthly: { allowanceNanoUsd: 8_000_000_000, reservedNanoUsd: 250_000_000, availableNanoUsd: 6_750_000_000 },
      daily: { limitNanoUsd: 500_000_000, reservedNanoUsd: 50_000_000, availableNanoUsd: 300_000_000, resetsAt: '2027-01-02T00:00:00.000Z' },
    },
    sessions: [],
  });
  assert.match(managed, /Plan: Pro \(active\)/);
  assert.match(managed, /monthly\s+16%\s+▓▓▓░░░░░░░░░░░░░\s+renews Jan 15/);
  assert.match(managed, /daily\s+40%\s+▓▓▓▓▓▓░░░░░░░░░░\s+resets 00:00 UTC/);
  const usage = {
    data: [
      { createdAt: '2027-01-01T12:00:00.000Z', alias: 'gpt-6-luna', inputTokens: 1200, outputTokens: 34, status: 'completed' },
      { createdAt: '2027-01-01T11:00:00.000Z', alias: 'deepseek-v4-flash', inputTokens: 800, outputTokens: 6, status: 'failed' },
    ],
  };
  assert.match(formatCloudUsage(usage), /◆\s+CLOUD · USAGE/);
  assert.match(formatCloudUsage(usage), /Recent requests\n\s+gpt-6-luna · 1\.2k in \/ 34 out/);
  assert.match(formatCloudUsage(usage), /deepseek-v4-flash · 800 in \/ 6 out · failed/);
  assert.match(
    formatCloudUsage(usage, {
      account: {
        managedUsage: {
          planName: 'Pro',
          periodEnd: 1_800_000_000,
          monthly: { allowanceNanoUsd: 21_000_000_000, availableNanoUsd: 12_600_000_000 },
          daily: { limitNanoUsd: 1_200_000_000, availableNanoUsd: 1_200_000_000, resetsAt: '2027-01-02T00:00:00.000Z' },
        },
      },
    }),
    /PRO · USAGE[\s\S]*monthly\s+40%[\s\S]*renews Jan 15[\s\S]*daily\s+0%/,
  );
  assert.match(formatCloudUsage(usage, { byok: true }), /external provider — not counted here/i);
  assert.match(formatCloudUsage({ data: [] }), /no settled requests yet/i);
  assert.match(
    formatCloudAccount({ accountId: 'acct', balance: { availableNanoUsd: 1_000_000_000 }, subscription: { status: 'none' }, sessions: [] }, { usage }),
    /CLOUD · USAGE/,
  );
});

test('managed usage recovery distinguishes daily, monthly, subscription, and credit paths', () => {
  assert.match(cloudManagedUsageRecovery('daily_limit_reached'), /00:00 UTC/);
  assert.match(cloudManagedUsageRecovery('monthly_allowance_exhausted'), /billing portal/);
  assert.match(cloudManagedUsageRecovery({ code: 'subscription_inactive' }), /awaiting payment or activation/);
  assert.match(cloudManagedUsageRecovery('insufficient_quota'), /billing checkout/);
  assert.equal(cloudManagedUsageRecovery('upstream timeout'), null);
});
