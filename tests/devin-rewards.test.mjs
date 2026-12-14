import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  authorizationInstructions,
  beginDeviceAuthorization,
  cloudUrl,
  finishDeviceAuthorization,
  statusText,
  syncProgress,
  VOYAGES_SCOPES,
  writeCredentials,
} from '../plugins/devin-rewards/scripts/cloud.mjs';
import { handleMcpMessage } from '../plugins/devin-rewards/scripts/mcp-server.mjs';
import {
  changedLines,
  hookIncrements,
  isCommitCommand,
  isTestCommand,
  lineCount,
  readJson,
  recordHook,
  rememberPluginDataHome,
  rewardsHome,
  utcDay,
} from '../plugins/devin-rewards/scripts/store.mjs';

function response(status, value) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
}

async function scratch(t, prefix = 'ctg-devin-rewards-') {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

function toolEvent(toolName, toolInput, extra = {}) {
  return {
    hook_event_name: 'PostToolUse',
    session_id: 'session-a',
    prompt_id: 'prompt-a',
    tool_name: toolName,
    tool_input: toolInput,
    tool_response: { success: true, output: '', error: null },
    ...extra,
  };
}

function zeroMetrics(overrides = {}) {
  return { lines: 0, tests: 0, reviews: 0, commits: 0, tasks: 0, verified: 0, signins: 0, ...overrides };
}

test('Devin hook counting covers edits, writes, tests, commits, and ignores other tools', () => {
  assert.equal(lineCount('a\nb\n'), 2);
  assert.equal(changedLines('before\nsame', 'after\nsame'), 2);
  assert.equal(isTestCommand('cd app && npm test'), true);
  assert.equal(isTestCommand('python3 -m pytest -q'), true);
  assert.equal(isCommitCommand('git -C repo commit -m x'), true);
  assert.equal(isCommitCommand('git commit --dry-run'), false);

  assert.deepEqual(hookIncrements(toolEvent('write', { content: 'one\ntwo' })), { lines: 2 });
  assert.deepEqual(hookIncrements(toolEvent('edit', { old_string: 'old\nsame', new_string: 'new\nsame' })), { lines: 2 });
  assert.deepEqual(
    hookIncrements(
      toolEvent('MultiEdit', {
        edits: [
          { old_string: 'a', new_string: 'b' },
          { old_string: 'x\n', new_string: 'y\nz\n' },
        ],
      }),
    ),
    { lines: 5 },
  );
  assert.deepEqual(hookIncrements(toolEvent('exec', { command: 'npm test' }, { tool_response: { success: false, output: '', error: 'exit 1' } })), {
    tests: 1,
  });
  assert.deepEqual(hookIncrements(toolEvent('exec', { command: 'git commit -m x' })), { commits: 1 });
  assert.deepEqual(hookIncrements(toolEvent('exec', { command: 'git commit -m x' }, { tool_response: { success: false, output: '', error: 'exit 1' } })), {});
  assert.deepEqual(hookIncrements(toolEvent('read', { file_path: '/repo/a' })), {});
  assert.deepEqual(hookIncrements(toolEvent('write', { content: 'secret' }, { tool_response: { success: false, output: '', error: 'failed' } })), {});
});

test('hook state aggregates by UTC day and counts a changed turn once', async t => {
  const directory = await scratch(t);
  const file = join(directory, 'state.json');
  const write = toolEvent('write', { content: 'one\ntwo' });
  await recordHook({ hook_event_name: 'SessionStart', session_id: 'session-a' }, { file });
  await recordHook(write, { file });
  await recordHook({ hook_event_name: 'Stop', session_id: 'session-a', prompt_id: 'prompt-a' }, { file });
  await recordHook({ hook_event_name: 'Stop', session_id: 'session-a', prompt_id: 'prompt-a' }, { file });
  const state = await readJson(file);
  assert.equal(state.accounts.local.metrics.lines, 2);
  assert.equal(state.accounts.local.metrics.signins, 1);
  assert.equal(state.accounts.local.metrics.tasks, 1);
  assert.equal(state.accounts.local.metrics.reviews, 0);
  assert.equal(state.accounts.local.metrics.verified, 0);

  const otherTurn = toolEvent('edit', { old_string: 'a', new_string: 'b' }, { prompt_id: 'prompt-b' });
  await recordHook(otherTurn, { file });
  await recordHook({ hook_event_name: 'Stop', session_id: 'session-a', prompt_id: 'prompt-b' }, { file });
  assert.equal((await readJson(file)).accounts.local.metrics.tasks, 2);

  const noPrompt = toolEvent('write', { content: 'fallback' }, { prompt_id: undefined });
  await recordHook(noPrompt, { file });
  await recordHook({ hook_event_name: 'Stop', session_id: 'session-a' }, { file });
  assert.equal((await readJson(file)).accounts.local.metrics.tasks, 3);
});

test('sync uploads machine-local aggregate Voyages metrics across reconnects', async t => {
  const directory = await scratch(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  const day = utcDay();
  const metrics = zeroMetrics({ lines: 12, tests: 2, commits: 1, tasks: 1 });
  await writeFile(file, JSON.stringify({ accounts: { local: { day, metrics } } }));
  const stored = await writeCredentials(credFile, { accessToken: 'access-one', refreshToken: 'refresh-one', expiresAt: Date.now() + 3600000 });
  const calls = [];
  const api = async (url, init = {}) => {
    calls.push({ url, init, json: init.body ? JSON.parse(init.body) : undefined });
    return response(200, {
      day,
      goals: [{ id: 'goal-lines', metric: 'lines', title: 'Change lines', target: 10, progress: 10, completed: true, coins: 5, xp: 20 }],
      completed: [{ title: 'Change lines', coins: 5, xp: 20 }],
    });
  };
  const result = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl: api });
  assert.equal(result.synced, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.test/v1/voyages/daily-goals/progress');
  assert.equal(calls[0].init.headers.authorization, 'Bearer access-one');
  assert.deepEqual(calls[0].json, { day, metrics });
  const serialized = JSON.stringify(calls[0].json);
  assert.equal(serialized.includes('access-one'), false);
  assert.equal(serialized.includes('refresh-one'), false);

  const saved = await readJson(file);
  assert.equal(saved.accounts.local.metrics.lines, 12);
  assert.equal(saved.accounts[stored.id], undefined);
  assert.match(saved.notifications[0], /Change lines/);
  assert.match(await statusText({ file, credFile, pending: join(directory, 'pending.json') }), /Change lines/);

  await writeCredentials(credFile, { accessToken: 'access-two', refreshToken: 'refresh-two', expiresAt: Date.now() + 3600000 });
  await recordHook(toolEvent('write', { content: 'new line' }), { file });
  const reconnected = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl: api });
  assert.equal(reconnected.metrics.lines, 13);
  assert.equal(calls[1].json.metrics.lines, 13);
});

test('sync rotates an expired credential and retries a rejected access token once', async t => {
  const directory = await scratch(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  await writeFile(file, JSON.stringify({ accounts: { local: { day: utcDay(), metrics: zeroMetrics({ tests: 1 }) } } }));
  await writeCredentials(credFile, { accessToken: 'stale-access', refreshToken: 'first-refresh', expiresAt: Date.now() - 1000 });
  const seen = [];
  const api = async (url, init = {}) => {
    if (url.endsWith('/v1/token/refresh')) return response(200, { accessToken: 'fresh-access', refreshToken: 'next-refresh', expiresIn: 900 });
    seen.push(init.headers.authorization);
    return response(200, { day: utcDay(), goals: [], completed: [] });
  };
  const rotated = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl: api });
  assert.equal(rotated.synced, true);
  assert.deepEqual(seen, ['Bearer fresh-access']);
  assert.equal((await readJson(credFile)).accessToken, 'fresh-access');

  const disconnectDirectory = await scratch(t, 'ctg-devin-rewards-disconnect-');
  const disconnectFile = join(disconnectDirectory, 'state.json');
  const disconnectCreds = join(disconnectDirectory, 'credentials.json');
  await writeFile(disconnectFile, JSON.stringify({ accounts: { local: { day: utcDay(), metrics: zeroMetrics({ lines: 1 }) } } }));
  await writeCredentials(disconnectCreds, { accessToken: 'expired', refreshToken: 'removed-refresh', expiresAt: Date.now() - 1000 });
  const disconnectingApi = async url => {
    if (url.endsWith('/v1/token/refresh')) await rm(disconnectCreds, { force: true });
    return response(200, { accessToken: 'restored-access', refreshToken: 'restored-refresh', expiresIn: 900 });
  };
  await assert.rejects(
    () => syncProgress({ baseUrl: 'https://api.test', file: disconnectFile, credFile: disconnectCreds, fetchImpl: disconnectingApi }),
    /signed_out/,
  );
  assert.equal(await readJson(disconnectCreds), undefined);

  const retryDirectory = await scratch(t, 'ctg-devin-rewards-retry-');
  const retryFile = join(retryDirectory, 'state.json');
  const retryCreds = join(retryDirectory, 'credentials.json');
  await writeFile(retryFile, JSON.stringify({ accounts: { local: { day: utcDay(), metrics: zeroMetrics({ lines: 2 }) } } }));
  await writeCredentials(retryCreds, { accessToken: 'rejected', refreshToken: 'refresh', expiresAt: Date.now() + 3600000 });
  const auths = [];
  const retryApi = async (url, init = {}) => {
    if (url.endsWith('/v1/token/refresh')) return response(200, { accessToken: 'accepted', refreshToken: 'next-refresh', expiresIn: 900 });
    auths.push(init.headers.authorization);
    const status = init.headers.authorization === 'Bearer rejected' ? 401 : 200;
    return response(status, status === 401 ? { error: 'invalid_token' } : { day: utcDay(), goals: [], completed: [] });
  };
  const retried = await syncProgress({ baseUrl: 'https://api.test', file: retryFile, credFile: retryCreds, fetchImpl: retryApi });
  assert.equal(retried.synced, true);
  assert.deepEqual(auths, ['Bearer rejected', 'Bearer accepted']);
});

test('device authorization requests only Voyages scopes and stores no model access', async t => {
  const directory = await scratch(t);
  const pending = join(directory, 'pending.json');
  const creds = join(directory, 'credentials.json');
  const bodies = [];
  let tokenCalls = 0;
  const api = async (url, init = {}) => {
    bodies.push({ url, json: init.body ? JSON.parse(init.body) : undefined });
    if (url.endsWith('/v1/device/authorizations')) {
      return response(200, {
        deviceCode: 'device-secret',
        userCode: 'ABCD-EFGH',
        verificationUri: 'https://carthagent.test/activate',
        verificationUriComplete: 'https://carthagent.test/activate?code=ABCD-EFGH',
        expiresIn: 600,
        interval: 1,
      });
    }
    tokenCalls += 1;
    if (tokenCalls === 1) return response(428, { error: 'authorization_pending' });
    return response(200, { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900 });
  };
  const started = await beginDeviceAuthorization({ baseUrl: 'https://api.test', file: pending, fetchImpl: api });
  assert.match(authorizationInstructions(started), /activate\?code=ABCD-EFGH/);
  const waits = [];
  const auth = await finishDeviceAuthorization({ file: pending, credFile: creds, fetchImpl: api, sleepImpl: async ms => waits.push(ms) });
  assert.equal(auth.accessToken, 'access');
  assert.deepEqual(bodies[0].json.scopes, [...VOYAGES_SCOPES]);
  assert.deepEqual(bodies[0].json.scopes, ['voyages:read', 'voyages:write']);
  assert.equal(bodies[0].json.scopes.includes('gateway:invoke'), false);
  assert.equal(bodies[0].json.scopes.includes('models:read'), false);
  assert.deepEqual(waits, [1000]);
  assert.equal(await readJson(pending), undefined);
});

test('MCP exposes rewards-only tools and status redacts credential material', async t => {
  const directory = await scratch(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  await writeFile(file, JSON.stringify({ accounts: { local: { day: utcDay(), metrics: zeroMetrics({ lines: 4 }) } } }));
  await writeCredentials(credFile, { accessToken: 'hidden-access', refreshToken: 'hidden-refresh', expiresAt: Date.now() + 3600000 });

  const options = { file, credFile, pending: join(directory, 'pending.json') };
  const initialize = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, options);
  assert.equal(initialize.result.serverInfo.name, 'carthagent-devin-rewards');
  assert.equal(initialize.result.serverInfo.version, '0.1.1');
  const list = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, options);
  const names = list.result.tools.map(tool => tool.name).sort();
  assert.deepEqual(names, ['connect', 'disconnect', 'status', 'sync']);
  assert.equal(
    list.result.tools.some(tool => /token|model|cost|value/i.test(`${tool.name} ${tool.description}`)),
    false,
  );
  const status = await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'status', arguments: {} } }, options);
  const text = status.result.content[0].text;
  assert.match(text, /lines: 4/);
  assert.equal(text.includes('hidden-access'), false);
  assert.equal(text.includes('hidden-refresh'), false);
});

test('hooks reuse the plugin data home after the MCP server starts', async () => {
  const root = join(await mkdtemp(join(tmpdir(), 'ctg-devin-home-')), 'home');
  const pluginData = join(root, 'plugin-data');
  const env = { XDG_STATE_HOME: join(root, 'state'), PLUGIN_DATA: pluginData };
  assert.equal(await rememberPluginDataHome(env, 'linux', root), true);
  assert.equal(rewardsHome({ XDG_STATE_HOME: env.XDG_STATE_HOME }, 'linux', root), pluginData);
});

test('plugin files use the Devin rewards contract without provider or token features', async () => {
  const root = fileURLToPath(new URL('../plugins/devin-rewards/', import.meta.url));
  const manifest = JSON.parse(await readFile(join(root, 'plugin.json'), 'utf8'));
  assert.equal(manifest.name, 'carthagent-devin-rewards');
  assert.equal(manifest.version, '0.1.1');
  assert.equal(manifest.description.includes('model provider'), false);
  const hooks = JSON.parse(await readFile(join(root, 'hooks.json'), 'utf8'));
  assert.equal(hooks.SessionStart[0].hooks[0].type, 'command');
  assert.match(hooks.PostToolUse[0].matcher, /exec/);
  assert.match(hooks.PostToolUse[0].matcher, /edit/);
  assert.match(hooks.PostToolUse[0].matcher, /write/);
  const mcp = JSON.parse(await readFile(join(root, 'mcp.json'), 'utf8'));
  assert.equal(mcp.mcpServers['carthagent-voyages'].type, 'stdio');
  assert.equal(mcp.mcpServers['carthagent-voyages'].command, './scripts/with-node.sh');
  assert.deepEqual(mcp.mcpServers['carthagent-voyages'].args, ['mcp-server.mjs']);
  assert.equal(mcp.mcpServers['carthagent-voyages'].env, undefined);
  assert.equal(cloudUrl('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.throws(() => cloudUrl('http://example.com'), /insecure_cloud_url/);
});
