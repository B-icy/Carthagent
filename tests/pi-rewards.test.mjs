import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { credentialIdentity, credentialsFromTokens, loginDevice, PROVIDER_ID, refreshDevice, VOYAGES_SCOPES } from '../plugins/pi-rewards/src/auth.js';
import { cloudUrl } from '../plugins/pi-rewards/src/cloud.js';
import { createPiRewardsExtension } from '../plugins/pi-rewards/src/extension.js';
import {
  addProgress,
  changedLines,
  closestGoal,
  formatGoalStatus,
  isCommitCommand,
  isTestCommand,
  readProgress,
  toolGoalProgress,
  utcDay,
} from '../plugins/pi-rewards/src/goals.js';
import { rewardsStateFile, withFileLock } from '../plugins/pi-rewards/src/state.js';
import { createRewardsTracker } from '../plugins/pi-rewards/src/tracker.js';

const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'ctg-pi-rewards-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

function authContext(credential) {
  return {
    cwd: '/tmp/project',
    modelRegistry: {
      getProviderAuth: async provider => {
        assert.equal(provider, PROVIDER_ID);
        return credential ? { auth: { apiKey: credential.access }, source: 'OAuth' } : undefined;
      },
    },
  };
}

test('Pi daily goal counting recognizes edit, write, patch, test, and commit tools', () => {
  assert.equal(changedLines('one\ntwo\n', 'one\nthree\n'), 2);
  assert.deepEqual(
    toolGoalProgress({
      tool: 'edit',
      input: { edits: [{ oldText: 'a\nb\n', newText: 'a\nc\n' }] },
      result: { details: { patch: '--- a/x\n+++ b/x\n@@\n-old\n+new\n' } },
      isError: false,
    }),
    { lines: 2 },
  );
  assert.deepEqual(toolGoalProgress({ tool: 'edit', input: { edits: [{ oldText: 'a\nb\n', newText: 'a\nc\n' }] }, isError: false }), { lines: 2 });
  assert.deepEqual(toolGoalProgress({ tool: 'edit', input: { edits: [{ oldText: 'a', newText: 'b' }] }, isError: true }), {});
  assert.deepEqual(toolGoalProgress({ tool: 'write', input: { content: 'a\nb\n' }, previous: 'a\n', isError: false }), { lines: 1 });
  assert.deepEqual(toolGoalProgress({ tool: 'apply_patch', input: { patchText: '*** Update File: x\n@@\n-old\n+new\n' }, isError: false }), { lines: 2 });
  assert.equal(isTestCommand('npm test'), true);
  assert.equal(isTestCommand('node --test tests/x.test.mjs'), true);
  assert.equal(isTestCommand('git commit -m test'), false);
  assert.equal(isCommitCommand('git -C repo commit -m x'), true);
  assert.equal(isCommitCommand('git commit --dry-run'), false);
  assert.deepEqual(toolGoalProgress({ tool: 'bash', input: { command: 'npm test' }, result: { structuredContent: { exit_code: 1 } }, isError: true }), {
    tests: 1,
  });
  assert.deepEqual(toolGoalProgress({ tool: 'bash', input: { command: 'git commit -m x' }, result: { structuredContent: { exit_code: 0 } }, isError: false }), {
    commits: 1,
  });
  assert.deepEqual(
    toolGoalProgress({ tool: 'bash', input: { command: 'git commit -m x' }, result: { structuredContent: { exit_code: 1 } }, isError: true }),
    {},
  );
  assert.deepEqual(
    toolGoalProgress({ tool: 'bash', input: { command: 'npm run build' }, result: { structuredContent: { exit_code: 0 } }, isError: false }),
    {},
  );
});

test('daily progress validates stored totals, increments safely, and rolls over by UTC day', () => {
  const day = utcDay(Date.UTC(2026, 0, 2));
  assert.deepEqual(readProgress(undefined, day), { day, metrics: { lines: 0, tests: 0, reviews: 0, commits: 0, tasks: 0, verified: 0 } });
  const state = addProgress({ day, metrics: { lines: 2, tests: 0 } }, { lines: 3, unknown: 99, tests: -1 }, day);
  assert.equal(state.metrics.lines, 5);
  assert.equal(state.metrics.tests, 0);
  const next = addProgress(state, { lines: 1 }, '2026-01-03');
  assert.equal(next.day, '2026-01-03');
  assert.equal(next.metrics.lines, 1);
});

test('cloud URLs require HTTPS outside loopback', () => {
  assert.equal(cloudUrl({}, {}), 'https://api.carthagent.xyz');
  assert.equal(cloudUrl({ apiUrl: 'http://127.0.0.1:8787' }, {}), 'http://127.0.0.1:8787');
  assert.equal(cloudUrl({ apiUrl: 'http://localhost:8787' }, {}), 'http://localhost:8787');
  assert.throws(() => cloudUrl({ apiUrl: 'http://cloud.example' }, {}), /insecure_cloud_url/);
});

test('device login requests only Voyages scopes, shows a device code, and polls until approval', async () => {
  const requests = [];
  const deviceCodes = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init, body: init?.body ? JSON.parse(init.body) : undefined });
    if (url.endsWith('/v1/device/authorizations'))
      return jsonResponse(201, {
        deviceCode: 'device-secret',
        userCode: 'ABCDE-12345',
        verificationUri: 'https://carthagent.test/activate',
        verificationUriComplete: 'https://carthagent.test/activate?code=ABCDE-12345',
        expiresIn: 600,
        interval: 5,
        scope: 'voyages:read voyages:write',
      });
    if (requests.filter(request => request.url.endsWith('/v1/device/token')).length === 1) return jsonResponse(428, { error: 'authorization_pending' });
    return jsonResponse(200, { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900, tokenType: 'Bearer' });
  };
  const credential = await loginDevice(
    { onDeviceCode: info => deviceCodes.push(info), onProgress: () => {} },
    { baseUrl: 'https://api.test', fetchImpl, now: () => 1000, sleepImpl: async () => {} },
  );
  assert.deepEqual(requests[0].body.scopes, [...VOYAGES_SCOPES]);
  assert.equal(requests[0].body.clientName.startsWith('Pi rewards'), true);
  assert.equal(deviceCodes.length, 1);
  assert.equal(deviceCodes[0].userCode, 'ABCDE-12345');
  assert.equal(deviceCodes[0].verificationUri, 'https://carthagent.test/activate?code=ABCDE-12345');
  assert.equal(credential.access, 'access');
  assert.equal(credential.refresh, 'refresh');
  assert.equal(credential.expires, 901000);
  assert.equal(typeof credential.credentialKey, 'string');
  assert.equal(credentialIdentity(credential), credential.credentialKey);
});

test('device refresh rotates tokens and preserves the credential identity', async () => {
  const requests = [];
  const original = credentialsFromTokens({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresIn: 1 }, 1000);
  const credential = await refreshDevice(original, {
    baseUrl: 'https://api.test',
    now: () => 2000,
    fetchImpl: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return jsonResponse(200, { accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 900 });
    },
  });
  assert.deepEqual(requests, [{ url: 'https://api.test/v1/token/refresh', body: { refreshToken: 'old-refresh' } }]);
  assert.equal(credential.access, 'new-access');
  assert.equal(credential.refresh, 'new-refresh');
  assert.equal(credential.expires, 902000);
  assert.equal(credential.credentialKey, original.credentialKey);
  assert.equal(credentialIdentity(credential), credentialIdentity(original));
});

test('tracker counts completed changed-code runs and keeps account and day counters separate', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state', 'rewards.json');
  const target = join(directory, 'target.txt');
  await writeFile(target, 'before\n');
  let credential = { type: 'oauth', access: 'access-one', refresh: 'refresh-one', expires: Date.now() + 60_000, credentialKey: 'credential-one' };
  let now = Date.UTC(2026, 0, 2, 12);
  const tracker = createRewardsTracker({
    baseUrl: 'https://api.test',
    fetchImpl: async () => jsonResponse(200, { day: utcDay(now), goals: [], completed: [] }),
    file,
    now: () => now,
    syncDelayMs: 60_000,
    readCredential: () => credential,
  });
  t.after(() => tracker.dispose());
  const ctx = { ...authContext(credential), cwd: directory };
  await tracker.toolStart({ toolCallId: 'write-1', toolName: 'write', args: { path: 'target.txt', content: 'before\nafter\n' } }, ctx);
  await tracker.toolEnd({ toolCallId: 'write-1', toolName: 'write', result: { content: [] }, isError: false }, ctx);
  tracker.agentBeforeSettle({ outcome: 'completed' });
  await tracker.agentSettled({ aborted: false }, ctx);
  let local = await tracker.readLocal();
  assert.equal(local.metrics.lines, 1);
  assert.equal(local.metrics.tasks, 1);
  assert.equal(local.metrics.reviews, 0);
  assert.equal(local.metrics.verified, 0);

  await tracker.toolEnd({ toolCallId: 'test-1', toolName: 'bash', result: { structuredContent: { exit_code: 1 } }, isError: true }, ctx);
  local = await tracker.readLocal();
  assert.equal(local.metrics.tests, 0, 'tool input is required, so an unknown call is not counted');
  await tracker.toolStart({ toolCallId: 'test-2', toolName: 'bash', args: { command: 'npm test' } }, ctx);
  await tracker.toolEnd({ toolCallId: 'test-2', toolName: 'bash', result: { structuredContent: { exit_code: 1 } }, isError: true }, ctx);
  local = await tracker.readLocal();
  assert.equal(local.metrics.tests, 1);

  credential = { type: 'oauth', access: 'access-two', refresh: 'refresh-two', expires: Date.now() + 60_000, credentialKey: 'credential-two' };
  await tracker.toolStart({ toolCallId: 'test-3', toolName: 'bash', args: { command: 'npm test' } }, ctx);
  await tracker.toolEnd({ toolCallId: 'test-3', toolName: 'bash', result: { structuredContent: { exit_code: 0 } }, isError: false }, ctx);
  local = await tracker.readLocal();
  assert.equal(local.metrics.tests, 1);
  assert.equal(local.metrics.lines, 0);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(saved.credentials['credential-one'].metrics.tests, 1);
  assert.equal(saved.credentials['credential-one'].metrics.lines, 1);
  assert.equal(saved.credentials['credential-two'].metrics.tests, 1);
  assert.equal(saved.credentials['credential-two'].metrics.lines, 0);

  now = Date.UTC(2026, 0, 3, 0, 1);
  local = await tracker.readLocal();
  assert.equal(local.day, '2026-01-03');
  assert.equal(local.metrics.tests, 0);
});

test('sync posts only aggregate totals and retries the same daily maximum safely', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state', 'rewards.json');
  const credential = { type: 'oauth', access: 'secret-access', refresh: 'secret-refresh', expires: Date.now() + 60_000, credentialKey: 'credential-one' };
  const requests = [];
  let failures = 1;
  const tracker = createRewardsTracker({
    baseUrl: 'https://api.test',
    file,
    syncDelayMs: 60_000,
    readCredential: () => credential,
    fetchImpl: async (url, init) => {
      requests.push({ url, init, body: init?.body ? JSON.parse(init.body) : undefined });
      if (failures-- > 0) throw new Error('network down');
      return jsonResponse(200, { day: utcDay(), goals: [], completed: [] });
    },
  });
  t.after(() => tracker.dispose());
  const ctx = authContext(credential);
  await tracker.add(ctx, { tests: 2, lines: 12 });
  await assert.rejects(() => tracker.sync(ctx), /network down/);
  const result = await tracker.sync(ctx);
  assert.equal(result.synced, true);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'https://api.test/v1/voyages/daily-goals/progress');
  assert.deepEqual(requests[0].body, requests[1].body);
  assert.equal(requests[1].body.day, utcDay());
  assert.deepEqual(requests[1].body.metrics, { lines: 12, tests: 2, reviews: 0, commits: 0, tasks: 0, verified: 0 });
  const serialized = JSON.stringify(requests[1].body);
  assert.equal(serialized.includes('secret-access'), false);
  assert.equal(serialized.includes('secret-refresh'), false);
  assert.equal(serialized.includes('/tmp/project'), false);
});

test('Pi extension registers an auth-only provider and passive status and completion UI', async t => {
  const directory = await temporaryDirectory(t);
  const credential = { type: 'oauth', access: 'access', refresh: 'refresh', expires: Date.now() + 60_000, credentialKey: 'credential-one' };
  const providers = [];
  const handlers = new Map();
  const pi = {
    registerProvider: (id, config) => providers.push({ id, config }),
    on: (name, handler) => handlers.set(name, handler),
  };
  const goals = [
    { id: 'lines-20', metric: 'lines', title: 'Change 20 lines of code', target: 20, progress: 7, completed: false, coins: 10, xp: 50 },
    { id: 'tests-1', metric: 'tests', title: 'Run your tests', target: 1, progress: 0, completed: false, coins: 10, xp: 50 },
  ];
  const responses = [
    { day: utcDay(), goals, completed: [] },
    {
      day: utcDay(),
      goals: goals.map(goal => ({ ...goal, progress: goal.target, completed: true })),
      completed: [{ ...goals[1], progress: 1, completed: true }],
    },
  ];
  const tracker = createPiRewardsExtension(pi, {
    baseUrl: 'https://api.test',
    file: join(directory, 'rewards.json'),
    syncDelayMs: 60_000,
    readCredential: () => credential,
    fetchImpl: async () => jsonResponse(200, responses.shift() ?? responses[responses.length - 1]),
  });
  t.after(() => tracker.dispose());
  assert.equal(providers.length, 1);
  assert.equal(providers[0].id, PROVIDER_ID);
  assert.deepEqual(providers[0].config.models, []);
  assert.equal(typeof providers[0].config.oauth.login, 'function');
  assert.equal(typeof providers[0].config.oauth.refreshToken, 'function');
  assert.equal(providers[0].config.streamSimple, undefined);

  const statuses = [];
  const notifications = [];
  const ctx = {
    ...authContext(credential),
    hasUI: true,
    ui: {
      theme: { fg: (_color, text) => text },
      setStatus: (key, value) => statuses.push([key, value]),
      notify: (message, kind) => notifications.push([message, kind]),
    },
  };
  handlers.get('session_start')({}, ctx);
  const emptySync = await tracker.sync(ctx);
  assert.equal(emptySync.synced, false);
  assert.deepEqual(statuses.at(-1), ['carthagent-voyages', 'Voyages 7/20 lines']);
  await tracker.add(ctx, { tests: 1 });
  await tracker.sync(ctx);
  assert.equal(notifications.length, 1);
  assert.match(notifications[0][0], /Voyages goal complete: Run your tests/);
  assert.match(notifications[0][0], /https:\/\/carthagent\.xyz\/voyages\//);
  assert.equal(notifications[0][1], 'info');
});

test('goal status picks the closest active goal and reports completion', () => {
  const goals = [
    { metric: 'tests', progress: 0, target: 1, completed: false },
    { metric: 'lines', progress: 18, target: 20, completed: false },
  ];
  assert.equal(closestGoal(goals).metric, 'lines');
  assert.equal(formatGoalStatus(goals), 'Voyages 18/20 lines');
  assert.equal(formatGoalStatus(goals.map(goal => ({ ...goal, completed: true }))), 'Voyages done');
});

test('state uses Pi agent storage and serializes file updates', async t => {
  const home = await temporaryDirectory(t);
  assert.equal(rewardsStateFile(join(home, 'pi-agent'), {}, home), join(home, 'pi-agent', 'carthagent-rewards.json'));
  assert.equal(rewardsStateFile(undefined, {}, home), join(home, '.pi', 'agent', 'carthagent-rewards.json'));
  const file = join(home, 'counter.json');
  await withFileLock(file, async () => writeFile(file, '1'));
  await withFileLock(file, async () => assert.equal(await readFile(file, 'utf8'), '1'));
});
