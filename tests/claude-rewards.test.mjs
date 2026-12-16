import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloudRequest, cloudUrl, credentialKey } from '../plugins/claude-rewards/src/cloud.js';
import {
  changedLines,
  closestGoal,
  editToolProgress,
  isCommitCommand,
  isTestCommand,
  patchChangedLines,
  utcDay,
  writeToolProgress,
} from '../plugins/claude-rewards/src/goals.js';
import { readState, recordProgress, statusText, syncAccount } from '../plugins/claude-rewards/src/core.js';
import { isShellTool, register, selectInstalledPluginId, toolIncrements } from '../plugins/claude-rewards/hooks/register.js';

function jwt(sid) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: 'account', sid, scope: 'voyages:read voyages:write' })}.sig`;
}

function memoryStore() {
  const values = new Map();
  const versions = new Map();
  return {
    values,
    async get(key, { isVersioned } = {}) {
      const value = values.get(key);
      return isVersioned ? { value, version: versions.get(key) ?? 0 } : value;
    },
    async set(key, value, { ifVersion } = {}) {
      const current = versions.get(key) ?? 0;
      if (ifVersion !== undefined && ifVersion !== current) return { isSet: false, version: current };
      const version = current + 1;
      values.set(key, structuredClone(value));
      versions.set(key, version);
      return { isSet: true, version };
    },
  };
}

function unversionedStore() {
  const values = new Map();
  return {
    values,
    async get(key) {
      return structuredClone(values.get(key));
    },
    async set(key, value) {
      values.set(key, structuredClone(value));
    },
  };
}

function response(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

const day = '2026-11-30';
const dayMs = Date.parse(`${day}T12:00:00Z`);

test('session start counts the daily sign-in before any tool use', async () => {
  const handlers = new Map();
  const on = (name, filterOrHandler, maybeHandler) => handlers.set(name, maybeHandler ?? filterOrHandler);
  const accessToken = jwt('signin-session');
  register(on, { access_token: accessToken, refresh_token: 'refresh', expires_at: Date.now() + 60_000 });
  const store = memoryStore();
  const host = {
    session: { id: async () => 'session-one', waitUntil: () => {} },
    command: { register: async () => {} },
    clock: { after: () => {}, sleep: async () => {} },
    store,
    ui: { status: () => {}, log: () => {} },
  };
  await handlers.get('session.start')(host, {}, async event => event);
  const state = await readState(store);
  assert.equal(state.accounts[credentialKey(accessToken)].progress.metrics.signins, 1);
});

test('syncs mid-turn progress from tool use without waiting for turn completion', async () => {
  const handlers = new Map();
  const on = (name, filterOrHandler, maybeHandler) => handlers.set(name, maybeHandler ?? filterOrHandler);
  const accessToken = jwt('midturn-session');
  register(on, { access_token: accessToken, refresh_token: 'refresh', expires_at: Date.now() + 3_600_000 });
  const store = memoryStore();
  const calls = [];
  const background = [];
  const host = {
    session: { id: async () => 'session-one', waitUntil: work => background.push(work) },
    command: { register: async () => {} },
    clock: { after: () => {}, sleep: async () => {} },
    env: { get: async () => undefined },
    fs: { read: async () => '' },
    http: {
      fetch: async (url, init) => {
        calls.push({ url, body: JSON.parse(init?.body ?? '{}') });
        return { ok: true, status: 200, text: JSON.stringify({ day: '2026-12-09', goals: [], completed: [] }) };
      },
    },
    store,
    ui: { status: () => {}, log: () => {}, toast: () => {}, notify: async () => {} },
  };
  await handlers.get('session.start')(host, {}, async event => event);
  const writeEvent = { tool: 'Write', file_path: '/work/note.txt', content: 'one\ntwo\n' };
  await handlers.get('tool.call')(host, writeEvent, async () => ({ result: {} }));
  await Promise.all(background);
  const progressPosts = calls.filter(call => call.url.endsWith('/v1/voyages/daily-goals/progress'));
  assert.equal(progressPosts.length, 1);
  assert.equal(progressPosts[0].body.metrics.lines > 0, true);
  await handlers.get('tool.call')(host, writeEvent, async () => ({ result: {} }));
  await Promise.all(background);
  assert.equal(calls.filter(call => call.url.endsWith('/v1/voyages/daily-goals/progress')).length, 1);
});

test('counts changed lines for write and edit tools without file contents leaving the input', () => {
  assert.equal(writeToolProgress({ content: 'one\ntwo\nthree' }, 'one\nthree'), 1);
  assert.equal(editToolProgress({ old_string: 'two', new_string: 'two\nfour' }, 'one\ntwo'), 1);
  assert.equal(editToolProgress({ old_string: 'x', new_string: 'y\nz', replace_all: true }, 'x\nx'), 6);
  assert.equal(
    editToolProgress({
      edits: [
        { old_string: 'a', new_string: 'b' },
        { old_string: 'c', new_string: 'd\ne' },
      ],
    }),
    5,
  );
});

test('counts test commands even when they fail and commits only on success', () => {
  const failingTest = toolIncrements({ tool: 'Bash', command: 'npm test' }, { isError: true, result: {} });
  assert.equal(failingTest.tests, 1);
  const commit = toolIncrements({ tool: 'Bash', command: 'git add x && git commit -m x' }, { result: {} });
  assert.equal(commit.commits, 1);
  const failedCommit = toolIncrements({ tool: 'Bash', command: 'git commit -m x' }, { isError: true, result: {} });
  assert.equal(failedCommit.commits, undefined);
  const dryRun = toolIncrements({ tool: 'Bash', command: 'git commit --dry-run' }, { result: {} });
  assert.equal(dryRun.commits, undefined);
  assert.equal(isTestCommand('uv run pytest -q'), true);
  assert.equal(isCommitCommand('git -C repo -c user.name=x commit -m x'), true);
  assert.equal(isCommitCommand('git -c user.name="Voyages Test" -c user.email=test@example.com commit -m x'), true);
  assert.equal(isCommitCommand("git -c user.name='Voyages Test' commit -m x"), true);
  assert.equal(isCommitCommand('git -C "my repo" commit -m x'), true);
  assert.equal(isCommitCommand('git -c user.name="Voyages Test" commit --dry-run'), false);
  assert.equal(isCommitCommand("git -c user.name=O\\'Neil commit -m x"), true);
  assert.equal(isCommitCommand('git -c user.name="O\\"Neil" commit -m x'), true);
  assert.equal(isCommitCommand('git -c user.name="O`"Neil" commit -m x', { shell: 'powershell' }), true);
  assert.equal(isCommitCommand('git add x\ngit commit -m x'), true);
  assert.equal(isCommitCommand('git add x\r\ngit commit -m x'), true);
  assert.equal(isCommitCommand("cat <<'EOF' > workflow.md\ngit commit -m checkpoint\nEOF"), false);
  assert.equal(isCommitCommand('cat <<EOF\ngit commit -m checkpoint\nEOF\ngit commit -m real'), true);
  assert.equal(isCommitCommand('cat <<-EOF\ngit commit -m checkpoint\n\tEOF'), false);
  assert.equal(isCommitCommand('cat <<<text\ngit commit -m x'), true);
  assert.equal(isCommitCommand("cat <<<'git commit -m x'"), false);
  assert.equal(isCommitCommand("printf 'first\n<<EOF\nlast'\ngit commit -m x"), true);
  assert.equal(isCommitCommand("cat <<E'OF'\ngit commit -m hidden\nEOF"), false);
  assert.equal(isCommitCommand("cat <<E'OF'\ngit commit -m hidden\nEOF\ngit commit -m real"), true);
  assert.equal(isCommitCommand('echo hi # <<EOF\ngit commit -m x'), true);
  assert.equal(isCommitCommand('git -C "my repo">commit.log commit -m x'), true);
  assert.equal(isCommitCommand('>out git commit -m x'), true);
  assert.equal(isCommitCommand('echo hi > git commit'), false);
  assert.equal(isCommitCommand('git -c user.name=x 2>err commit -m x'), true);
  assert.equal(isCommitCommand('git add x <# stage the file #>; git commit -m x', { shell: 'powershell' }), true);
  assert.equal(isCommitCommand('git -c user.name=Foo>Bar commit -m checkpoint', { shell: 'powershell' }), true);
  assert.equal(isCommitCommand("GIT_AUTHOR_NAME='Voyages Test' git commit -m checkpoint"), true);
  assert.equal(isCommitCommand('echo hi GIT_AUTHOR_NAME=x git commit -m checkpoint'), false);
  assert.equal(isCommitCommand('git commit-tree'), false);
  assert.equal(isCommitCommand(`git -c ${'a'.repeat(5000)} status`), false);
  assert.equal(isCommitCommand('git -C C:\\repo\\ commit -m x', { shell: 'powershell' }), true);
  const powershellCommit = toolIncrements({ tool: 'PowerShell', command: 'git -C C:\\repo\\ commit -m x' }, { result: {} });
  assert.equal(powershellCommit.commits, 1);
  assert.equal(isCommitCommand('git -C C:\\repo\\ commit -m x', { shell: 'bash' }), false);
});

test('recognizes desktop workspace shell tools for test and commit counting', () => {
  assert.equal(isShellTool('Bash'), true);
  assert.equal(isShellTool('PowerShell'), true);
  assert.equal(isShellTool('mcp__workspace__bash'), true);
  assert.equal(isShellTool('mcp__workspace__powershell'), true);
  assert.equal(isShellTool('Write'), false);
  const desktopTest = toolIncrements({ tool: 'mcp__workspace__bash', command: 'npm test' }, { isError: true, result: {} });
  assert.equal(desktopTest.tests, 1);
  const desktopCommit = toolIncrements({ tool: 'mcp__workspace__bash', command: 'git commit -m x' }, { result: {} });
  assert.equal(desktopCommit.commits, 1);
});

test('counts line endings and reordered lines accurately', () => {
  assert.equal(changedLines('', 'one\ntwo\n'), 2);
  assert.equal(changedLines('one\ntwo\n', ''), 2);
  assert.equal(changedLines('b\na\n', 'a\nb\n'), 2);
  assert.equal(changedLines('foo\n', 'foo'), 1);
});

test('recognizes patch-like tools by changed patch lines only', () => {
  assert.equal(patchChangedLines('--- a/x\n+++ b/x\n-old\n+new\n context'), 2);
});

test('keeps counters per credential and rolls over by UTC day', async () => {
  const store = memoryStore();
  const first = credentialKey(jwt('session-one'));
  const second = credentialKey(jwt('session-two'));
  assert.notEqual(first, second);
  await recordProgress(store, first, { lines: 3, tests: 1 }, dayMs);
  await recordProgress(store, second, { lines: 7 }, dayMs);
  await recordProgress(store, first, { lines: 2 }, dayMs + 24 * 60 * 60 * 1000);
  const state = await readState(store);
  assert.equal(utcDay(dayMs), day);
  assert.equal(state.accounts[first].progress.day, '2026-12-01');
  assert.equal(state.accounts[first].progress.metrics.lines, 2);
  assert.equal(state.accounts[second].progress.metrics.lines, 7);
});

test('keeps counters on hosts whose store answers bare values without versions', async () => {
  const store = unversionedStore();
  const token = jwt('unversioned-session');
  const key = credentialKey(token);
  await recordProgress(store, key, { lines: 4, tests: 1 }, dayMs);
  await recordProgress(store, key, { lines: 3, commits: 1 }, dayMs);
  const state = await readState(store);
  assert.deepEqual(state.accounts[key].progress.metrics, { lines: 7, tests: 1, reviews: 0, commits: 1, tasks: 0, verified: 0, signins: 0 });

  const bodies = [];
  const fetchImpl = async (_url, init) => {
    bodies.push(JSON.parse(init?.body ?? '{}'));
    return response(200, { goals: [{ id: 'lines-10', metric: 'lines', target: 10, progress: 7 }], completed: [] });
  };
  await syncAccount({
    store,
    credentials: { accessToken: token, refreshToken: 'refresh', expiresAt: dayMs + 60 * 60 * 1000 },
    baseUrl: 'https://api.carthagent.xyz',
    fetchImpl,
    saveCredentials: async () => {},
    now: dayMs,
  });
  assert.equal(bodies[0].metrics.lines, 7);
  assert.equal(statusText((await readState(store)).accounts[key], true), 'Voyages 7/10 lines · carthagent.xyz/voyages/');
});

test('serializes parallel counter updates on unversioned stores', async () => {
  const store = unversionedStore();
  const key = credentialKey(jwt('parallel-unversioned-session'));
  await Promise.all([
    recordProgress(store, key, { lines: 4 }, dayMs),
    recordProgress(store, key, { tests: 1 }, dayMs),
    recordProgress(store, key, { commits: 1 }, dayMs),
  ]);
  const state = await readState(store);
  assert.deepEqual(state.accounts[key].progress.metrics, { lines: 4, tests: 1, reviews: 0, commits: 1, tasks: 0, verified: 0, signins: 0 });
});

test('refuses insecure non-loopback API URLs and sends only aggregate sync bodies', async () => {
  assert.throws(() => cloudUrl({ api_url: 'http://api.carthagent.xyz' }), /insecure_cloud_url/);
  assert.equal(cloudUrl({ api_url: 'http://localhost:8787' }), 'http://localhost:8787');

  const store = memoryStore();
  const token = jwt('sync-session');
  const key = credentialKey(token);
  await recordProgress(store, key, { lines: 12, tests: 1 }, dayMs);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init?.body ?? '{}') });
    return response(200, { day, goals: [], completed: [] });
  };
  await syncAccount({
    store,
    credentials: { accessToken: token, refreshToken: 'refresh', expiresAt: dayMs + 60 * 60 * 1000 },
    baseUrl: 'https://api.carthagent.xyz',
    fetchImpl,
    saveCredentials: async () => {},
    now: dayMs,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.carthagent.xyz/v1/voyages/daily-goals/progress');
  assert.deepEqual(calls[0].body, {
    day,
    metrics: { lines: 12, tests: 1, reviews: 0, commits: 0, tasks: 0, verified: 0, signins: 0 },
  });
  assert.equal(JSON.stringify(calls[0].body).includes('file_path'), false);
});

test('refresh rotates tokens before syncing and saves the replacement', async () => {
  const store = memoryStore();
  const oldToken = jwt('refresh-session');
  const newToken = jwt('refresh-session');
  await recordProgress(store, credentialKey(oldToken), { commits: 1 }, dayMs);
  const calls = [];
  const saved = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init?.body ?? '{}');
    calls.push({ url, body, authorization: init.headers.authorization });
    if (url.endsWith('/v1/token/refresh')) {
      assert.equal(body.refreshToken, 'old-refresh');
      return response(200, { accessToken: newToken, refreshToken: 'new-refresh', expiresIn: 3600, tokenType: 'Bearer' });
    }
    return response(200, { day, goals: [], completed: [] });
  };
  await syncAccount({
    store,
    credentials: { accessToken: oldToken, refreshToken: 'old-refresh', expiresAt: dayMs + 1_000 },
    baseUrl: 'https://api.carthagent.xyz',
    fetchImpl,
    saveCredentials: async credential => saved.push(credential),
    now: dayMs,
  });
  assert.deepEqual(saved, [{ accessToken: newToken, refreshToken: 'new-refresh', expiresAt: dayMs + 3_600_000 }]);
  assert.equal(calls[1].authorization, `Bearer ${newToken}`);
});

test('sync retries report the same aggregate totals rather than deltas', async () => {
  const store = memoryStore();
  const token = jwt('retry-session');
  await recordProgress(store, credentialKey(token), { lines: 5, tests: 2 }, dayMs);
  const bodies = [];
  let failFirst = true;
  const fetchImpl = async (_url, init) => {
    bodies.push(JSON.parse(init?.body ?? '{}'));
    if (failFirst) {
      failFirst = false;
      throw new Error('network_lost_after_server_write');
    }
    return response(200, { day, goals: [], completed: [] });
  };
  const args = {
    store,
    credentials: { accessToken: token, refreshToken: 'refresh', expiresAt: dayMs + 60 * 60 * 1000 },
    baseUrl: 'https://api.carthagent.xyz',
    fetchImpl,
    saveCredentials: async () => {},
    now: dayMs,
  };
  await assert.rejects(syncAccount(args), /network_lost/);
  await syncAccount(args);
  assert.deepEqual(bodies[0], bodies[1]);
  assert.equal(bodies[1].metrics.lines, 5);
});

test('does not mark review or verified metrics from passive counting', async () => {
  const store = memoryStore();
  const key = credentialKey(jwt('trusted-zero'));
  await recordProgress(store, key, { reviews: 10, verified: 10, lines: 1 }, dayMs);
  const state = await readState(store);
  assert.equal(state.accounts[key].progress.metrics.reviews, 0);
  assert.equal(state.accounts[key].progress.metrics.verified, 0);
});

test('status output is compact and links to Voyages', () => {
  assert.equal(statusText(undefined, false), 'Voyages: connect · carthagent.xyz/voyages/');
  const goals = [
    { id: 'lines-100', metric: 'lines', target: 100, progress: 20, completed: false },
    { id: 'tests-1', metric: 'tests', target: 1, progress: 0, completed: false },
  ];
  assert.equal(statusText({ goals }, true), 'Voyages 20/100 lines · carthagent.xyz/voyages/');
  assert.equal(closestGoal(goals).id, 'lines-100');
  assert.equal(statusText({ goals: goals.map(goal => ({ ...goal, completed: true })) }, true), 'Voyages complete · carthagent.xyz/voyages/');
});

test('device authorization requests Voyages scopes and parses authorization_pending', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (url.endsWith('/device/authorizations')) {
      return response(200, { deviceCode: 'device', userCode: 'ABCD-EFGH', verificationUri: 'https://carthagent.xyz/device', expiresIn: 900, interval: 2 });
    }
    return response(428, { error: 'authorization_pending' });
  };
  const authorization = await cloudRequest('https://api.carthagent.xyz', '/v1/device/authorizations', {
    method: 'POST',
    body: { clientName: 'Claude Code rewards', scopes: ['voyages:read', 'voyages:write'] },
    fetchImpl,
  });
  assert.equal(authorization.userCode, 'ABCD-EFGH');
  assert.deepEqual(calls[0].body.scopes, ['voyages:read', 'voyages:write']);
  await assert.rejects(
    cloudRequest('https://api.carthagent.xyz', '/v1/device/token', { method: 'POST', body: { deviceCode: 'device' }, fetchImpl }),
    error => error.status === 428 && error.payload.error === 'authorization_pending',
  );
});

test('Claude plugin manifest is ready for directory submission', async () => {
  const root = fileURLToPath(new URL('../plugins/claude-rewards/', import.meta.url));
  const manifest = JSON.parse(await readFile(join(root, '.claude-plugin/plugin.json'), 'utf8'));
  assert.equal(manifest.name, 'carthagent-voyages');
  assert.equal(manifest.version, '0.1.4');
  assert.equal(manifest.icon, './.claude-plugin/icon.png');
  assert.equal(manifest.documentationUrl, 'https://carthagent.xyz/plugins/claude-code/');
  assert.equal(manifest.privacyPolicyUrl, 'https://carthagent.xyz/privacy/');
  assert.equal(manifest.termsOfServiceUrl, 'https://carthagent.xyz/terms/');

  const icon = await readFile(join(root, '.claude-plugin/icon.png'));
  assert.equal(icon.subarray(1, 4).toString('ascii'), 'PNG');
  assert.equal(icon.readUInt32BE(16), 512);
  assert.equal(icon.readUInt32BE(20), 512);
  assert.ok(icon.byteLength < 2 * 1024 * 1024);
});

test('resolves installed plugin ids from cache and directory marketplace paths', () => {
  const plugins = [
    {
      id: 'carthagent-voyages@carthagent',
      installPath: '/home/u/.claude/plugins/cache/carthagent/carthagent-voyages/0.1.0',
      readFromFolder: '/repo/plugins/claude-rewards',
    },
  ];
  assert.equal(selectInstalledPluginId(plugins, '/repo/plugins/claude-rewards/', 'carthagent-voyages'), 'carthagent-voyages@carthagent');
  assert.equal(
    selectInstalledPluginId(plugins, '/home/u/.claude/plugins/cache/carthagent/carthagent-voyages/0.1.0', 'carthagent-voyages'),
    'carthagent-voyages@carthagent',
  );
  assert.equal(selectInstalledPluginId(plugins, '/other/path', 'carthagent-voyages'), null);
});
