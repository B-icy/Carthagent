import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beginDeviceAuthorization, finishDeviceAuthorization } from '../plugins/antigravity-rewards/scripts/auth.mjs';
import { cloudUrl } from '../plugins/antigravity-rewards/scripts/cloud.mjs';
import { changedLines, isCommitCommand, isTestCommand, lineCount, utcDay } from '../plugins/antigravity-rewards/scripts/goals.mjs';
import { handleHookEvent, hookGoalProgress, runHook } from '../plugins/antigravity-rewards/scripts/hook.mjs';
import { handleMcpMessage } from '../plugins/antigravity-rewards/scripts/mcp-server.mjs';
import { rewardsDataDir, readJson } from '../plugins/antigravity-rewards/scripts/state.mjs';
import { statusText } from '../plugins/antigravity-rewards/scripts/status.mjs';
import { readCredentials, syncProgress, writeCredentials } from '../plugins/antigravity-rewards/scripts/sync.mjs';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'ctg-antigravity-rewards-test-'));
  const cleanup = async () => rm(directory, { recursive: true, force: true });
  t.after(cleanup);
  return directory;
}

function hookPayload(overrides = {}) {
  return {
    hookEventName: 'PostToolUse',
    conversationId: 'conversation-1',
    cwd: '/workspace',
    toolCall: { id: 'tool-1', name: 'run_command', args: { CommandLine: 'npm test' } },
    error: '',
    ...overrides,
  };
}

test('Antigravity tool counting covers writes, edits, tests, commits, and failures', () => {
  assert.equal(lineCount('one\ntwo\n'), 2);
  assert.equal(changedLines('old\nsame', 'new\nsame'), 2);
  assert.equal(changedLines('one\ntwo', 'two\none'), 2);
  assert.equal(changedLines('same', 'same'), 0);
  assert.equal(isTestCommand('cd app && pytest -q'), true);
  assert.equal(isCommitCommand('git -C repo commit -m x'), true);
  assert.equal(isCommitCommand('git commit --dry-run'), false);

  assert.deepEqual(hookGoalProgress(hookPayload()), { tests: 1 });
  assert.deepEqual(hookGoalProgress(hookPayload({ error: 'exit status 1' })), { tests: 1 });
  assert.deepEqual(hookGoalProgress(hookPayload({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m x' } } })), { commits: 1 });
  assert.deepEqual(hookGoalProgress(hookPayload({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m x' } }, error: 'exit status 1' })), {});
  assert.deepEqual(hookGoalProgress(hookPayload({ toolCall: { name: 'write_file', args: { Path: '/x', Content: 'one\ntwo' } } })), { lines: 2 });
  assert.deepEqual(hookGoalProgress(hookPayload({ toolCall: { name: 'edit_file', args: { Path: '/x', Target: 'old\nsame', Replacement: 'new\nsame' } } })), {
    lines: 2,
  });
  assert.deepEqual(hookGoalProgress(hookPayload({ hookEventName: 'PreToolUse' })), {});
  assert.deepEqual(hookGoalProgress(hookPayload({ toolCall: { name: 'read_file', args: { Path: '/x' } } })), {});
});

test('hook lifecycle aggregates counters and counts one changed task at stop', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  const write = hookPayload({ toolCall: { name: 'write_file', args: { Path: '/x', Content: 'one\ntwo' } } });
  await handleHookEvent(hookPayload({ hookEventName: 'SessionStart', toolCall: undefined }), { file, credFile, spawn: false });
  const first = await handleHookEvent(write, { file, credFile, spawn: false });
  assert.equal(first.handled, true);
  assert.equal(first.spawnSync, false);

  const stop = hookPayload({ hookEventName: 'Stop', fullyIdle: true, terminationReason: 'NO_TOOL_CALL', toolCall: undefined });
  await handleHookEvent(stop, { file, credFile, spawn: false });
  let raw = await readJson(file);
  assert.equal(raw.accounts.local.metrics.lines, 2);
  assert.equal(raw.accounts.local.metrics.signins, 1);
  assert.equal(raw.accounts.local.metrics.tasks, 1);
  assert.deepEqual(raw.sessions, {});

  await handleHookEvent(stop, { file, credFile, spawn: false });
  raw = await readJson(file);
  assert.equal(raw.accounts.local.metrics.tasks, 1);

  const cancelledWrite = { ...write, conversationId: 'conversation-cancelled' };
  const cancelledStop = { ...stop, conversationId: 'conversation-cancelled', terminationReason: 'USER_CANCELED' };
  const completedStop = { ...stop, conversationId: 'conversation-cancelled' };
  await handleHookEvent(cancelledWrite, { file, credFile, spawn: false });
  await handleHookEvent(cancelledStop, { file, credFile, spawn: false });
  await handleHookEvent(completedStop, { file, credFile, spawn: false });
  raw = await readJson(file);
  assert.equal(raw.accounts.local.metrics.tasks, 1);

  const output = await runHook(JSON.stringify(write), { file, credFile, spawn: false });
  assert.deepEqual(JSON.parse(output), {});
  assert.deepEqual(JSON.parse(await runHook(JSON.stringify(stop), { file, credFile, spawn: false })), { decision: '' });
  assert.equal(await runHook('not json', { file, credFile, spawn: false }), '{}\n');
});

function allMetrics(overrides = {}) {
  return { lines: 0, tests: 0, reviews: 0, commits: 0, tasks: 0, verified: 0, signins: 0, ...overrides };
}

async function syncHarness(t, accounts, credentialOverrides = {}) {
  const directory = await temporaryDirectory(t);
  const paths = { file: join(directory, 'state.json'), credFile: join(directory, 'credentials.json') };
  const credential = { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000, ...credentialOverrides };
  await Promise.all([writeFile(paths.file, JSON.stringify({ accounts })), writeCredentials(paths.credFile, credential)]);
  return { ...paths, day: utcDay() };
}

test('sync posts aggregate totals, folds pre-login counts, and caches completion notices', async t => {
  const metrics = allMetrics({ lines: 20, tests: 1, commits: 1, tasks: 1 });
  const { file, credFile, day } = await syncHarness(t, { local: { day: utcDay(), metrics } });
  const apiBody = {
    day,
    goals: [{ id: 'g1', metric: 'lines', title: 'Write lines', target: 10, progress: 10, completed: true, coins: 5, xp: 10 }],
    completed: [{ id: 'g1', tier: 1, title: 'Write lines', coins: 5, xp: 10 }],
  };
  const posts = [];
  const fetchImpl = async (url, init = {}) => {
    posts.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined });
    return jsonResponse(200, apiBody);
  };

  const result = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl });
  assert.equal(result.synced, true);
  assert.equal(posts.length, 1);
  const [post] = posts;
  assert.equal(post.url, 'https://api.test/v1/voyages/daily-goals/progress');
  assert.equal(post.init.headers.authorization, 'Bearer access');
  assert.deepEqual(post.body.metrics, metrics);

  const raw = await readJson(file);
  const credentials = await readCredentials(credFile);
  assert.equal(raw.accounts[credentials.id].metrics.lines, 20);
  assert.equal(raw.accounts.local.metrics.lines, 0);
  assert.match(raw.notifications[0], /daily goal complete: Write lines/);
  assert.match(await statusText({ file, credFile }), /Write lines/);

  const second = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl, force: true });
  assert.equal(second.synced, true);
  assert.deepEqual(posts[1].body.metrics, post.body.metrics);
});

test('sync refreshes expired tokens and retries once after a 401', async t => {
  const initial = { accessToken: 'expired-access', refreshToken: 'refresh-1', expiresAt: Date.now() + 3_600_000 };
  const { file, credFile, day } = await syncHarness(t, { local: { day: utcDay(), metrics: allMetrics({ lines: 3 }) } }, initial);
  const auths = [];
  const fetchImpl = async (url, init = {}) => {
    if (url.endsWith('/v1/token/refresh')) return jsonResponse(200, { accessToken: 'fresh', refreshToken: 'refresh-2', expiresIn: 900 });
    const authorization = init.headers?.authorization;
    auths.push(authorization);
    const status = authorization === 'Bearer expired-access' ? 401 : 200;
    const body = status === 401 ? { error: 'invalid_token' } : { day, goals: [], completed: [] };
    return jsonResponse(status, body);
  };
  const result = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl });
  assert.equal(result.synced, true);
  assert.deepEqual(auths, ['Bearer expired-access', 'Bearer fresh']);
  const stored = await readJson(credFile);
  assert.equal(stored.accessToken, 'fresh');
  assert.equal(stored.refreshToken, 'refresh-2');
});

test('sync is safe signed out and only reads goals when there are no counters', async t => {
  const directory = await temporaryDirectory(t);
  const paths = { file: join(directory, 'state.json'), credFile: join(directory, 'credentials.json') };
  const signedOut = await syncProgress({ baseUrl: 'https://api.test', ...paths });
  assert.deepEqual(signedOut, { synced: false, reason: 'signed_out' });
  await writeCredentials(paths.credFile, { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000 });
  const urls = [];
  const fetchImpl = async url => {
    urls.push(url);
    return jsonResponse(200, { day: utcDay(), goals: [] });
  };
  const result = await syncProgress({ baseUrl: 'https://api.test', ...paths, fetchImpl });
  assert.equal(result.synced, false);
  assert.deepEqual(urls, ['https://api.test/v1/voyages/daily-goals']);
});

test('device authorization completes without exposing the device secret', async t => {
  const directory = await temporaryDirectory(t);
  const pendingFile = join(directory, 'pending.json');
  const credFile = join(directory, 'credentials.json');
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined });
    if (url.endsWith('/v1/device/authorizations')) {
      return jsonResponse(200, {
        deviceCode: 'device-secret',
        userCode: 'ABCD-EFGH',
        verificationUri: 'https://carthagent.xyz/activate',
        verificationUriComplete: 'https://carthagent.xyz/activate?code=ABCD-EFGH',
        expiresIn: 600,
        interval: 1,
      });
    }
    const status = calls.filter(call => call.url.endsWith('/v1/device/token')).length === 1 ? 428 : 200;
    return jsonResponse(status, status === 428 ? { error: 'authorization_pending' } : { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900 });
  };
  const pending = await beginDeviceAuthorization({ baseUrl: 'https://api.test', pendingFile, fetchImpl, spawnPoller: false });
  assert.equal(pending.deviceCode, 'device-secret');
  const sleeps = [];
  const credentials = await finishDeviceAuthorization({
    pendingFile,
    credFile,
    fetchImpl,
    sleepImpl: async ms => {
      sleeps.push(ms);
    },
  });
  assert.equal(credentials.accessToken, 'access');
  assert.deepEqual(sleeps, [1000]);
  assert.equal((await readJson(pendingFile)) === undefined, true);
  assert.deepEqual(calls[1].body, { deviceCode: 'device-secret' });
  assert.equal((await readCredentials(credFile)).refreshToken, 'refresh');
});

test('status includes pre-login counters before they are folded into the account', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ctg-antigravity-status-'));
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  const day = utcDay();
  await writeFile(file, JSON.stringify({ accounts: { local: { day, metrics: { lines: 7 } } } }));
  await writeCredentials(credFile, { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000 });
  const text = await statusText({ file, credFile, pendingFile: join(directory, 'pending.json') });
  assert.match(text, /lines: 7/);
  await rm(directory, { recursive: true, force: true });
});

test('MCP server exposes Voyages tools and status without token details', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  const pendingFile = join(directory, 'pending.json');
  await writeFile(
    file,
    JSON.stringify({
      accounts: { local: { day: utcDay(), metrics: { lines: 4, tests: 1, reviews: 0, commits: 0, tasks: 0, verified: 0, signins: 0 } } },
      goals: [{ id: 'g', metric: 'lines', title: 'Write lines', target: 100, progress: 4, completed: false }],
    }),
  );
  const options = { file, credFile, pendingFile };
  const init = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, options);
  assert.equal(init.result.serverInfo.name, 'carthagent-voyages');
  assert.equal(init.result.serverInfo.version, '0.1.1');
  const tools = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, options);
  assert.deepEqual(
    tools.result.tools.map(tool => tool.name),
    ['connect', 'status', 'sync', 'disconnect'],
  );
  const status = await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'status', arguments: {} } }, options);
  const text = status.result.content[0].text;
  assert.match(text, /lines: 4/);
  assert.match(text, /Write lines/);
  assert.doesNotMatch(text, /accessToken|refreshToken/);
  await assert.rejects(() => handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, options), /unsupported method/);
});

test('plugin manifest, hooks, and data paths match the Antigravity contract', async () => {
  const root = fileURLToPath(new URL('../plugins/antigravity-rewards/', import.meta.url));
  const manifest = JSON.parse(await readFile(join(root, 'plugin.json'), 'utf8'));
  assert.equal(manifest.name, 'carthagent-voyages');
  assert.equal(manifest.version, '0.1.1');
  assert.equal(manifest.logo, 'assets/logo.svg');
  const hooks = JSON.parse(await readFile(join(root, 'hooks.json'), 'utf8'));
  const group = hooks['carthagent-voyages'];
  assert.equal(group.PostToolUse[0].matcher, 'write_file|edit_file|run_command');
  assert.equal(group.PostToolUse[0].hooks[0].command, 'node ./scripts/carthagent-voyages.mjs hook');
  assert.equal(group.Stop[0].command, 'node ./scripts/carthagent-voyages.mjs hook');
  const mcp = JSON.parse(await readFile(join(root, 'mcp_config.json'), 'utf8'));
  assert.equal(mcp.mcpServers.voyages.command, 'node');
  assert.match(mcp.mcpServers.voyages.args[0], /\$\{PLUGIN_ROOT\}\/scripts\/mcp-server\.mjs$/);
  assert.equal(cloudUrl('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.throws(() => cloudUrl('http://example.com'), /insecure_cloud_url/);
  assert.equal(
    rewardsDataDir({ LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local' }, 'win32', 'C:\\Users\\tester'),
    join('C:\\Users\\tester\\AppData\\Local', 'carthagent', 'antigravity-rewards'),
  );
});

test('CLI sync uses the API URL stored with the credential', async t => {
  const [{ createServer }, { execFile }, { promisify }] = await Promise.all([import('node:http'), import('node:child_process'), import('node:util')]);
  const requests = [];
  const server = createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      body += chunk;
    });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"goals":[]}');
    });
  });
  t.after(() => server.close());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const directory = await temporaryDirectory(t);
  const state = { accounts: { local: { day: utcDay(), metrics: allMetrics({ tests: 1 }) } } };
  await writeFile(join(directory, 'state.json'), JSON.stringify(state));
  await writeCredentials(join(directory, 'credentials.json'), { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000, baseUrl });
  const env = { ...process.env, CARTHAGENT_ANTIGRAVITY_REWARDS_HOME: directory };
  for (const name of ['CARTHAGENT_CLOUD_URL', 'CARTHAGENT_ANTIGRAVITY_REWARDS_STATE', 'CARTHAGENT_ANTIGRAVITY_REWARDS_CREDENTIALS']) delete env[name];
  const cli = fileURLToPath(new URL('../plugins/antigravity-rewards/scripts/carthagent-voyages.mjs', import.meta.url));
  const run = promisify(execFile);
  const { stdout } = await run(process.execPath, [cli, 'sync'], { env, timeout: 20_000 });
  assert.match(stdout, /Progress synced/);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, '/v1/voyages/daily-goals/progress');
  assert.equal(requests[0].auth, 'Bearer access');
});
