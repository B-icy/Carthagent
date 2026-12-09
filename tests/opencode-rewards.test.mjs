import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { authorizeDevice, createRewardsTracker, INTEGRATION_ID, METHOD_ID, refreshDevice, setupRewards, VOYAGES_SCOPES } from '../plugins/rewards/src/index.js';
import {
  addProgress,
  changedLines,
  goalBar,
  goalProgressLabel,
  isCommitCommand,
  isTestCommand,
  mergeGoals,
  readProgress,
  toolGoalProgress,
  utcDay,
} from '../plugins/rewards/src/goals.js';
import { rewardsStateFile, withFileLock } from '../plugins/rewards/src/state.js';
import { cloudUrl } from '../plugins/rewards/src/cloud.js';
import { assertCloudUrlSecurity, assertProgressRollover, jsonResponse, temporaryDirectory } from './helpers/rewards.mjs';

test('daily goal counting recognizes stock OpenCode edit, patch, test, and commit tools', () => {
  assert.equal(changedLines('one\ntwo\n', 'one\nthree\n'), 2);
  assert.deepEqual(toolGoalProgress({ tool: 'edit', input: { oldString: 'a\nb\n', newString: 'a\nc\n' }, status: 'completed' }), { lines: 2 });
  assert.deepEqual(
    toolGoalProgress({
      tool: 'edit',
      input: { oldString: 'x', newString: 'y', replaceAll: true },
      status: 'completed',
      result: { output: { files: [{ additions: 4, deletions: 4 }] } },
    }),
    { lines: 8 },
  );
  assert.deepEqual(toolGoalProgress({ tool: 'write', input: { content: 'a\nb\n' }, status: 'completed', previous: 'a\n' }), { lines: 1 });
  assert.deepEqual(toolGoalProgress({ tool: 'patch', input: { patchText: '*** Update File: x\n@@\n-old\n+new\n' }, status: 'completed' }), { lines: 2 });
  assert.deepEqual(
    toolGoalProgress({
      tool: 'patch',
      input: { patchText: '*** Delete File: x\n' },
      status: 'completed',
      result: { output: { files: [{ additions: 0, deletions: 7 }] } },
    }),
    { lines: 7 },
  );
  assert.equal(isTestCommand('npm test'), true);
  assert.equal(isTestCommand('node --test tests/x.test.mjs'), true);
  assert.equal(isTestCommand('git commit -m test'), false);
  assert.equal(isCommitCommand('git -C repo commit -m x'), true);
  assert.equal(isCommitCommand('git commit --dry-run'), false);
  assert.deepEqual(toolGoalProgress({ tool: 'shell', input: { command: 'npm test' }, status: 'error' }), { tests: 1 });
  assert.deepEqual(toolGoalProgress({ tool: 'shell', input: { command: 'git commit -m x' }, status: 'completed', result: { output: { exit: 0 } } }), {
    commits: 1,
  });
  assert.deepEqual(toolGoalProgress({ tool: 'shell', input: { command: 'git commit -m x' }, status: 'completed', result: { output: { exitCode: 0 } } }), {
    commits: 1,
  });
  assert.deepEqual(toolGoalProgress({ tool: 'shell', input: { command: 'git commit -m x' }, status: 'completed', result: { output: { exit: 1 } } }), {});
  assert.deepEqual(toolGoalProgress({ tool: 'shell', input: { command: 'git commit -m x' }, status: 'completed', result: { output: { exitCode: 1 } } }), {});
  assert.deepEqual(toolGoalProgress({ tool: 'shell', input: { command: 'npm run build' }, status: 'completed' }), {});
});

test('daily progress validates stored totals, increments safely, and rolls over by UTC day', () => {
  assertProgressRollover({ addProgress, readProgress, utcDay });
  const goal = { metric: 'lines', target: 20, progress: 3, completed: false };
  assert.equal(goalProgressLabel(goal), '3/20 lines');
  assert.equal(goalBar(goal, 8), '█░░░░░░░');
  assert.deepEqual(mergeGoals([goal], { metrics: { lines: 20 } })[0], { ...goal, progress: 20, completed: true });
});

test('cloud URLs require HTTPS outside loopback', () => {
  assertCloudUrlSecurity(cloudUrl);
});

test('device authorization requests only Voyages scopes and maps OAuth credentials', async () => {
  const requests = [];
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
  const authorization = await authorizeDevice({ baseUrl: 'https://api.test', fetchImpl, now: () => 1000, sleepImpl: async () => {} });
  assert.equal(authorization.mode, 'auto');
  assert.equal(authorization.url, 'https://carthagent.test/activate?code=ABCDE-12345');
  assert.match(authorization.instructions, /ABCDE-12345/);
  assert.deepEqual(requests[0].body.scopes, [...VOYAGES_SCOPES]);
  assert.equal(requests[0].body.clientName.startsWith('OpenCode rewards'), true);
  const credential = await authorization.callback;
  assert.equal(credential.type, 'oauth');
  assert.equal(credential.methodID, METHOD_ID);
  assert.equal(credential.access, 'access');
  assert.equal(credential.refresh, 'refresh');
  assert.equal(credential.expires, 901000);
});

test('device refresh rotates the refresh token and preserves metadata', async () => {
  const requests = [];
  const credential = await refreshDevice(
    { type: 'oauth', methodID: METHOD_ID, access: 'old', refresh: 'old-refresh', expires: 1, metadata: { label: 'x' } },
    {
      baseUrl: 'https://api.test',
      now: () => 2000,
      fetchImpl: async (url, init) => {
        requests.push({ url, body: JSON.parse(init.body) });
        return jsonResponse(200, { accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 900 });
      },
    },
  );
  assert.deepEqual(requests, [{ url: 'https://api.test/v1/token/refresh', body: { refreshToken: 'old-refresh' } }]);
  assert.equal(credential.access, 'new-access');
  assert.equal(credential.refresh, 'new-refresh');
  assert.deepEqual(credential.metadata, { label: 'x' });
});

test('tracker aggregates progress cross-process state and posts only daily totals', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state', 'rewards.json');
  const target = join(directory, 'target.txt');
  await writeFile(target, 'before\n');
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init, body: init?.body ? JSON.parse(init.body) : undefined });
    return jsonResponse(200, { day: utcDay(), goals: [] });
  };
  let activeID;
  let token;
  const ctx = {
    integration: {
      connection: {
        active: async () => ({ type: 'credential', method: 'oauth', id: activeID }),
        resolve: async () => ({ type: 'oauth', methodID: METHOD_ID, access: token }),
      },
    },
    session: { get: async () => ({ location: { directory } }) },
  };
  const tracker = createRewardsTracker(ctx, { baseUrl: 'https://api.test', fetchImpl, file, syncDelayMs: 60_000 });
  t.after(() => tracker.dispose());
  await tracker.after({ tool: 'shell', sessionID: 's0', id: 'shell-0', input: { command: 'npm test' }, status: 'completed' });
  activeID = 'credential-one';
  token = 'access-token';
  await tracker.after({ tool: 'shell', sessionID: 's1', id: 'shell-1', input: { command: 'npm test' }, status: 'completed' });
  await tracker.before({ tool: 'write', sessionID: 's1', id: 'write-1', input: { path: 'target.txt' } });
  await tracker.after({ tool: 'write', sessionID: 's1', id: 'write-1', input: { path: 'target.txt', content: 'before\nafter\n' }, status: 'completed' });
  await tracker.succeeded('s1');
  const result = await tracker.sync();
  assert.equal(result.synced, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.test/v1/voyages/daily-goals/progress');
  assert.equal(requests[0].init.headers.authorization, 'Bearer access-token');
  assert.equal(requests[0].body.day, utcDay());
  assert.equal(requests[0].body.metrics.tests, 2);
  assert.equal(requests[0].body.metrics.lines, 1);
  assert.equal(requests[0].body.metrics.tasks, 1);
  assert.equal(requests[0].body.metrics.reviews, 0);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(saved.accounts['credential-one'].metrics.tests, 2);
  assert.equal(saved.accounts['credential-one'].metrics.lines, 1);
  activeID = 'credential-two';
  token = 'other-account-token';
  const switched = await tracker.sync();
  assert.equal(switched.synced, false);
  assert.equal(requests.length, 1);
  await tracker.after({ tool: 'shell', sessionID: 's2', id: 'shell-2', input: { command: 'npm test' }, status: 'completed' });
  const second = await tracker.sync();
  assert.equal(second.synced, true);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].body.metrics.tests, 1);
  assert.equal(requests[1].body.metrics.lines, 0);
  const separate = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(separate.accounts['credential-one'].metrics.tests, 2);
  assert.equal(separate.accounts['credential-two'].metrics.tests, 1);
  assert.equal(separate.metrics, undefined);
});

test('tracker snapshot exposes remote goal state with local aggregate metrics', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state', 'rewards.json');
  const requests = [];
  let unavailable = false;
  const remoteGoal = {
    id: 'tests-3',
    metric: 'tests',
    tier: 'normal',
    title: 'Run your tests 3 times',
    target: 3,
    progress: 1,
    completed: false,
    coins: 10,
    xp: 50,
  };
  const fetchImpl = async url => {
    requests.push(String(url));
    if (unavailable) return jsonResponse(503, { error: 'voyages_unavailable' });
    return jsonResponse(200, { day: utcDay(), endsAt: '2026-12-01T00:00:00.000Z', goals: [remoteGoal], completed: [] });
  };
  const ctx = {
    integration: {
      connection: {
        active: async () => ({ type: 'credential', method: 'oauth', id: 'credential-one' }),
        resolve: async () => ({ type: 'oauth', methodID: METHOD_ID, access: 'access-token' }),
      },
    },
    session: { get: async () => ({ location: { directory } }) },
  };
  const tracker = createRewardsTracker(ctx, { baseUrl: 'https://api.test', fetchImpl, file, syncDelayMs: 60_000 });
  t.after(() => tracker.dispose());
  await tracker.add({ tests: 2 });
  const snapshot = await tracker.snapshot();
  assert.deepEqual(requests, ['https://api.test/v1/voyages/daily-goals']);
  assert.equal(snapshot.connected, true);
  assert.equal(snapshot.available, true);
  assert.equal(snapshot.voyagesUrl, 'https://api.test/voyages/');
  assert.equal(snapshot.local.tests, 2);
  assert.deepEqual(snapshot.goals, [remoteGoal]);
  unavailable = true;
  const offline = await tracker.snapshot();
  assert.equal(offline.connected, true);
  assert.equal(offline.available, false);
  assert.equal(offline.local.tests, 2);
});

test('plugin emits passive progress updates and completion notices after sync', async t => {
  const directory = await temporaryDirectory(t);
  const hooks = new Map();
  const emits = [];
  const completedGoal = { id: 'tests-1', tier: 'normal', title: 'Run your tests', coins: 10, xp: 50 };
  const remoteGoal = { ...completedGoal, metric: 'tests', target: 1, progress: 1, completed: true };
  const fetchImpl = async () => jsonResponse(200, { day: utcDay(), endsAt: '2026-12-01T00:00:00.000Z', goals: [remoteGoal], completed: [completedGoal] });
  const registration = () => ({ dispose: async () => {} });
  const ctx = {
    options: { apiUrl: 'https://api.test' },
    integration: {
      transform: async callback => {
        callback({
          update: () => {},
          method: { update: () => {} },
        });
        return registration();
      },
      connection: {
        active: async () => ({ type: 'credential', method: 'oauth', id: 'credential-one' }),
        resolve: async () => ({ type: 'oauth', methodID: METHOD_ID, access: 'access-token' }),
      },
    },
    rpc: {
      register: async () => ({
        dispose: async () => {},
        events: {
          emit: async (name, data) => {
            emits.push({ name, data });
          },
        },
      }),
    },
    tool: {
      hook: async (name, callback) => {
        hooks.set(name, callback);
        return registration();
      },
    },
    event: {
      subscribe: async function* ({ signal }) {
        while (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
      },
    },
    session: { get: async () => ({ location: { directory } }) },
  };
  const dispose = await setupRewards(ctx, { file: join(directory, 'rewards.json'), fetchImpl, syncDelayMs: 5 });
  t.after(dispose);
  const deadline = Date.now() + 2_000;
  while (emits.length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(emits.length, 2, 'the session-start sign-in syncs first');
  emits.length = 0;
  await hooks.get('execute.after')({ tool: 'shell', sessionID: 's1', id: 'shell-1', input: { command: 'npm test' }, status: 'completed' });
  while (emits.length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(
    emits.map(event => event.name),
    ['updated', 'completed'],
  );
  assert.equal(emits[0].data.snapshot.goals[0].title, 'Run your tests');
  assert.equal(emits[0].data.snapshot.local.tests, 1);
  assert.equal(emits[1].data.goals[0].title, 'Run your tests');
  assert.equal(emits[1].data.voyagesUrl, 'https://api.test/voyages/');
});

test('connecting Voyages after startup uploads the waiting sign-in', async t => {
  const directory = await temporaryDirectory(t);
  const requests = [];
  const events = [];
  let wake;
  let connected = false;
  const pushEvent = event => {
    events.push(event);
    wake?.();
  };
  const registration = () => ({ dispose: async () => {} });
  const ctx = {
    options: { apiUrl: 'https://api.test' },
    integration: {
      transform: async callback => {
        callback({ update: () => {}, method: { update: () => {} } });
        return registration();
      },
      connection: {
        active: async () => (connected ? { type: 'credential', method: 'oauth', id: 'credential-one' } : undefined),
        resolve: async () => ({ type: 'oauth', methodID: METHOD_ID, access: 'access-token' }),
      },
    },
    rpc: { register: async () => ({ dispose: async () => {}, events: { emit: async () => {} } }) },
    tool: { hook: async () => registration() },
    event: {
      subscribe: async function* ({ signal }) {
        let index = 0;
        while (!signal.aborted) {
          if (index < events.length) {
            yield events[index++];
            continue;
          }
          await new Promise(resolve => {
            wake = resolve;
            signal.addEventListener('abort', resolve, { once: true });
          });
        }
      },
    },
    session: { get: async () => ({ location: { directory } }) },
  };
  const fetchImpl = async (url, init) => {
    requests.push({ url, init, body: init?.body ? JSON.parse(init.body) : undefined });
    return jsonResponse(200, { day: utcDay(), endsAt: '2026-12-01T00:00:00.000Z', goals: [] });
  };
  const dispose = await setupRewards(ctx, { file: join(directory, 'rewards.json'), fetchImpl, syncDelayMs: 60_000 });
  t.after(dispose);
  connected = true;
  pushEvent({ type: 'credential.updated' });
  const deadline = Date.now() + 2_000;
  while (!requests.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(requests[0]?.url, 'https://api.test/v1/voyages/daily-goals/progress');
  assert.equal(requests[0]?.body.metrics.signins, 1, 'the pre-connect sign-in is uploaded once the credential appears');
});

test('state uses the OpenCode XDG state directory and serializes file updates', async t => {
  const home = await temporaryDirectory(t);
  assert.equal(rewardsStateFile({ XDG_STATE_HOME: join(home, 'xdg') }, 'linux', home), join(home, 'xdg', 'opencode', 'carthagent-rewards.json'));
  assert.equal(rewardsStateFile({}, 'linux', home), join(home, '.local', 'state', 'opencode', 'carthagent-rewards.json'));
  const file = join(home, 'counter.json');
  await withFileLock(file, async () => writeFile(file, '1'));
  await withFileLock(file, async () => assert.equal(await readFile(file, 'utf8'), '1'));
});

test('plugin setup registers the Voyages integration, hooks, reward RPC, and cleanup', async t => {
  const integrations = new Map();
  const methods = [];
  const hooks = [];
  const rpcs = [];
  const registration = () => ({ dispose: async () => {} });
  const editor = {
    list: () => [...integrations.values()],
    get: id => integrations.get(id),
    update(id, update) {
      const integration = integrations.get(id) ?? { id, name: id };
      update(integration);
      integrations.set(id, integration);
    },
    remove: id => integrations.delete(id),
    method: {
      list: () => methods,
      update: input => methods.push(input),
      remove: () => {},
    },
  };
  const ctx = {
    options: { apiUrl: 'https://api.test' },
    integration: {
      transform: async callback => {
        callback(editor);
        return registration();
      },
      connection: { active: async () => undefined, resolve: async () => undefined },
    },
    tool: {
      hook: async (name, callback) => {
        hooks.push({ name, callback });
        return registration();
      },
    },
    rpc: {
      register: async (definition, handlers) => {
        rpcs.push({ definition, handlers });
        return { dispose: async () => {}, events: { emit: async () => {} } };
      },
    },
    event: {
      subscribe: async function* ({ signal }) {
        while (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
      },
    },
    session: {
      get: async () => ({ location: { directory: '/tmp/project' } }),
      prompt: async input => input,
    },
  };
  const directory = await temporaryDirectory(t);
  const dispose = await setupRewards(ctx, { file: join(directory, 'rewards.json'), syncDelayMs: 60_000 });
  t.after(dispose);
  assert.equal(integrations.get(INTEGRATION_ID).name, 'Carthagent Voyages');
  assert.equal(methods.length, 1);
  assert.equal(methods[0].method.type, 'oauth');
  assert.equal(typeof methods[0].authorize, 'function');
  assert.equal(typeof methods[0].refresh, 'function');
  assert.deepEqual(
    hooks.map(hook => hook.name),
    ['execute.before', 'execute.after'],
  );
  assert.equal(rpcs.length, 1);
  assert.equal(rpcs[0].definition.id, 'carthagent.rewards');
  assert.equal(typeof rpcs[0].handlers.snapshot, 'function');
  await dispose();
});
