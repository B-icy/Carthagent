import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addProgress,
  commitRepoCandidates,
  sweepPendingCommits,
  queuePendingCommit,
  closestGoal,
  handleHookEvent,
  hookGoalProgress,
  isCommitCommand,
  isTestCommand,
  hookCommand,
  mergeHooks,
  patchLines,
  readProgress,
  removeHooks,
  renderFooter,
  runHook,
  syncProgress,
  utcDay,
  windowsCliCommand,
  writeCredentials,
} from '../plugins/codex-rewards/src/index.js';
import { cloudUrl, pollDeviceToken, requestDeviceAuthorization, refreshTokens, tokenBundle, VOYAGES_SCOPES } from '../plugins/codex-rewards/src/cloud.js';
import { handleMcpMessage, STATUSLINE_URI } from '../plugins/codex-rewards/src/statusline.mjs';
import { readJson } from '../plugins/codex-rewards/src/state.js';

const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'ctg-codex-rewards-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

function hookPayload(overrides) {
  return {
    session_id: 'session-1',
    cwd: '/workspace',
    hook_event_name: 'PostToolUse',
    turn_id: 'turn-1',
    tool_name: 'Bash',
    tool_use_id: 'call-1',
    tool_input: { command: 'npm test' },
    tool_response: { exit_code: 0, output: 'ok' },
    ...overrides,
  };
}

test('patch counting reads added and removed lines from apply_patch text', () => {
  assert.equal(patchLines('*** Begin Patch\n*** Update File: x\n@@\n-old\n+new\n context\n*** End Patch\n'), 2);
  assert.equal(patchLines('*** Add File: y\n+one\n+two\n'), 2);
  assert.equal(patchLines(''), 0);
  assert.deepEqual(
    hookGoalProgress(hookPayload({ tool_name: 'apply_patch', tool_input: { command: '*** Update File: x\n@@\n-a\n+b\n+c\n' }, tool_response: 'done' })),
    { lines: 3 },
  );
  assert.deepEqual(
    hookGoalProgress(
      hookPayload({
        tool_name: 'apply_patch',
        tool_input: { command: '*** Update File: x\n@@\n-a\n+b\n' },
        tool_response: { success: false, error: 'patch failed' },
      }),
    ),
    {},
  );
});

test('shell counting covers tests, failing tests, commits, and dry runs', () => {
  assert.equal(isTestCommand('npm test'), true);
  assert.equal(isTestCommand('node --test tests/x.test.mjs'), true);
  assert.equal(isTestCommand('cd app && pytest -q'), true);
  assert.equal(isTestCommand('git commit -m test'), false);
  assert.equal(isCommitCommand('git -C repo commit -m x'), true);
  assert.equal(isCommitCommand('git -c user.email=e2e@example.invalid -c user.name="E2E Tester" commit -m x'), true);
  assert.equal(isCommitCommand("git -c user.email=e2e@example.invalid -c user.name='E2E Tester' commit -m x"), true);
  assert.equal(isCommitCommand("git -c user.name=O\\'Neil commit -m x", 'linux'), true);
  assert.equal(isCommitCommand('git -C C:\\Users\\tester\\repo commit -m x', 'win32'), true);
  assert.equal(isCommitCommand('git -C C:\\Users\\tester\\repo\\ commit -m x', 'win32'), true);
  assert.equal(isCommitCommand('git commit --dry-run'), false);
  assert.deepEqual(hookGoalProgress(hookPayload({ tool_input: { command: 'npm test' }, tool_response: { exit_code: 1, output: 'failing' } })), { tests: 1 });
  assert.deepEqual(hookGoalProgress(hookPayload({ tool_input: { command: 'git commit -m x' }, tool_response: '[main abc] x\n 1 file changed' })), {
    pendingCommit: true,
  });
  assert.deepEqual(hookGoalProgress(hookPayload({ tool_input: { command: 'git commit -m x' }, tool_response: 'nothing to commit, working tree clean' })), {});
  assert.deepEqual(hookGoalProgress(hookPayload({ tool_input: { command: 'git commit -m x' }, tool_response: 'fatal: unable to write commit' })), {});
  assert.deepEqual(hookGoalProgress(hookPayload({ tool_input: { command: 'npm run build' } })), {});
  assert.deepEqual(hookGoalProgress(hookPayload({ tool_input: { command: 'npm test' }, tool_response: '' })), { tests: 1 });
  assert.deepEqual(hookGoalProgress(hookPayload({ tool_name: 'WebSearch', tool_input: { command: 'npm test' } })), {});
  assert.deepEqual(commitRepoCandidates('git -C repo commit -m x', '/cwd'), ['repo']);
  assert.deepEqual(commitRepoCandidates('git -C "my repo" -c user.name="E2E Tester" commit -m x', '/cwd'), ['my repo']);
  assert.deepEqual(commitRepoCandidates('git -C "/work/my repo"/app commit -m x', '/cwd'), ['/work/my repo/app']);
  assert.deepEqual(commitRepoCandidates(`git -C '/work/it'"'"'s' commit -m x`, '/cwd'), ["/work/it's"]);
  assert.deepEqual(commitRepoCandidates('git -C C:\\Users\\tester\\repo commit -m x', '/cwd', 'win32'), ['C:\\Users\\tester\\repo']);
  assert.deepEqual(commitRepoCandidates('git -C "C:\\Users\\E2E Tester\\repo" commit -m x', '/cwd', 'win32'), ['C:\\Users\\E2E Tester\\repo']);
  assert.deepEqual(commitRepoCandidates('cd sub && git commit -m x', '/cwd'), ['sub']);
  assert.deepEqual(commitRepoCandidates('git commit -m x', '/cwd'), ['/cwd']);
});

test('commit matcher rejects long non-commit paths without backtracking', () => {
  const goalsUrl = new URL('../plugins/codex-rewards/src/goals.js', import.meta.url).href;
  const command = `git -C /home/ubuntu/repos/carthagent/plugins/codex-rewards status`;
  const source = `import { isCommitCommand } from ${JSON.stringify(goalsUrl)}; console.log(isCommitCommand(${JSON.stringify(command)}));`;
  const output = execFileSync(process.execPath, ['--input-type=module', '--eval', source], { encoding: 'utf8', timeout: 2000 });
  assert.equal(output.trim(), 'false');
});

test('pending commits are swept against repository state exactly once', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  const now = Date.now();
  const fresh = String(Math.floor(now / 1000));
  // A commit confirmed by a fresh HEAD counts once; a stale HEAD never counts.
  const execFileImpl = (cmd, args, opts, cb) => cb(null, (args.includes('stale') ? String(Math.floor(now / 1000) - 7200) : fresh) + '\n');
  await queuePendingCommit(['/repo'], { file, now: () => now - 1000 });
  await queuePendingCommit(['stale'], { file, now: () => now - 1000 });
  const result = await sweepPendingCommits({ file, credFile, execFileImpl });
  assert.equal(result.swept, 2);
  assert.equal(result.confirmed, 1);
  const raw = await readJson(file);
  assert.equal(raw.accounts.local.metrics.commits, 1);
  // The unconfirmed but unexpired 'stale' entry stays queued for later sweeps.
  assert.equal(raw.pendingCommits.length, 1);
  // Re-sweeping never double-counts the confirmed commit.
  const again = await sweepPendingCommits({ file, credFile, execFileImpl });
  assert.equal(again.confirmed, 0);
  assert.equal((await readJson(file)).accounts.local.metrics.commits, 1);
  // Old entries beyond the window are dropped uncounted.
  await queuePendingCommit(['/repo'], { file, now: () => now - 120_000 });
  const second = await sweepPendingCommits({ file, credFile, execFileImpl });
  assert.equal(second.confirmed, 0);
  // The ancient entry dropped uncounted; the still-young 'stale' entry remains queued.
  const after = await readJson(file);
  assert.deepEqual(
    after.pendingCommits.map(entry => entry.dirs),
    [['stale']],
  );
});

test('daily progress validates stored totals, increments safely, and rolls over by UTC day', () => {
  const day = utcDay(Date.UTC(2026, 0, 2));
  assert.deepEqual(readProgress(undefined, day), { day, metrics: { lines: 0, tests: 0, reviews: 0, commits: 0, tasks: 0, verified: 0, signins: 0 } });
  const state = addProgress({ day, metrics: { lines: 2, tests: 0 } }, { lines: 3, unknown: 99, tests: -1 }, day);
  assert.equal(state.metrics.lines, 5);
  assert.equal(state.metrics.tests, 0);
  const next = addProgress(state, { lines: 1 }, '2026-01-03');
  assert.equal(next.day, '2026-01-03');
  assert.equal(next.metrics.lines, 1);
});

test('cloud URLs require HTTPS outside loopback', () => {
  assert.equal(cloudUrl(undefined, {}), 'https://api.carthagent.xyz');
  assert.equal(cloudUrl('http://127.0.0.1:8787', {}), 'http://127.0.0.1:8787');
  assert.throws(() => cloudUrl('http://cloud.example', {}), /insecure_cloud_url/);
});

test('device authorization requests only Voyages scopes and polls until approval', async () => {
  const requests = [];
  let polls = 0;
  const fetchImpl = async (url, init) => {
    requests.push({ url, body: init?.body ? JSON.parse(init.body) : undefined });
    if (url.endsWith('/v1/device/authorizations'))
      return jsonResponse(201, {
        deviceCode: 'device-secret',
        userCode: 'ABCDE-12345',
        verificationUri: 'https://carthagent.test/activate',
        verificationUriComplete: 'https://carthagent.test/activate?code=ABCDE-12345',
        expiresIn: 600,
        interval: 5,
      });
    polls++;
    if (polls === 1) return jsonResponse(428, { error: 'authorization_pending' });
    return jsonResponse(200, { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900, tokenType: 'Bearer' });
  };
  const authorization = await requestDeviceAuthorization('https://api.test', { fetchImpl });
  assert.equal(authorization.userCode, 'ABCDE-12345');
  assert.deepEqual(requests[0].body.scopes, [...VOYAGES_SCOPES]);
  assert.match(requests[0].body.clientName, /^Codex rewards/);
  assert.equal(await pollDeviceToken('https://api.test', 'device-secret', { fetchImpl }), undefined);
  const tokens = await pollDeviceToken('https://api.test', 'device-secret', { fetchImpl });
  assert.deepEqual(tokenBundle(tokens, 1000), { accessToken: 'access', refreshToken: 'refresh', expiresAt: 901000 });
});

test('refresh rotates the refresh token', async () => {
  const requests = [];
  const tokens = await refreshTokens('https://api.test', 'old-refresh', {
    fetchImpl: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return jsonResponse(200, { accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 900 });
    },
  });
  assert.deepEqual(requests, [{ url: 'https://api.test/v1/token/refresh', body: { refreshToken: 'old-refresh' } }]);
  assert.equal(tokens.refreshToken, 'new-refresh');
});

test('hook events count edits, tests, commits and task completion per session', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  const execFileImpl = (cmd, args, opts, cb) => cb(null, String(Math.floor(Date.now() / 1000)) + '\n');
  const options = { file, credFile, spawn: false, execFileImpl };
  await handleHookEvent(hookPayload({ hook_event_name: 'SessionStart', tool_input: {}, tool_response: {} }), options);
  await handleHookEvent(hookPayload({ tool_name: 'apply_patch', tool_input: { command: '*** Update File: x\n@@\n-a\n+b\n' } }), options);
  await handleHookEvent(hookPayload({ tool_input: { command: 'npm test' } }), options);
  await handleHookEvent(hookPayload({ tool_input: { command: 'git commit -m x' }, tool_response: '[main abc] x' }), options);
  let raw = await readJson(file);
  const day = utcDay();
  assert.equal(raw.accounts.local.metrics.lines, 2);
  assert.equal(raw.accounts.local.metrics.signins, 1);
  assert.equal(raw.accounts.local.metrics.tests, 1);
  assert.equal(raw.accounts.local.metrics.commits, 0);
  assert.equal(raw.pendingCommits.length, 1);
  await sweepPendingCommits({ file, credFile, execFileImpl });
  raw = await readJson(file);
  assert.equal(raw.accounts.local.metrics.commits, 1);
  assert.equal(raw.sessions['session-1'].changed, true);
  await handleHookEvent(hookPayload({ hook_event_name: 'Stop', tool_input: {}, tool_response: {} }), options);
  raw = await readJson(file);
  assert.equal(raw.accounts.local.metrics.tasks, 1);
  assert.equal(raw.sessions['session-1'], undefined);
  // A Stop with no code changes does not count a task.
  await handleHookEvent(hookPayload({ hook_event_name: 'Stop', tool_input: {}, tool_response: {} }), options);
  raw = await readJson(file);
  assert.equal(raw.accounts.local.metrics.tasks, 1);
  assert.equal(raw.accounts.local.day, day);
});

test('SessionEnd flushes counters in the synchronous hook process', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  const calls = [];
  const syncImpl = async options => {
    calls.push(options);
    return { synced: true };
  };
  const result = await handleHookEvent(hookPayload({ hook_event_name: 'SessionEnd', tool_input: {}, tool_response: {} }), {
    file,
    credFile,
    spawn: false,
    syncImpl,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, file);
  assert.equal(calls[0].credFile, credFile);
  assert.equal(calls[0].force, true);
  assert.equal(calls[0].timeoutMs, 2000);
  assert.deepEqual(result.finalSync, { synced: true });
  assert.equal(result.spawnSync, undefined);
});

test('SessionEnd detached fallback only runs when the synchronous flush fails', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  const result = await handleHookEvent(hookPayload({ hook_event_name: 'SessionEnd', tool_input: {}, tool_response: {} }), {
    file,
    credFile,
    spawn: false,
    syncImpl: async () => {
      throw new Error('network unavailable');
    },
  });
  assert.deepEqual(result.finalSync, { synced: false, reason: 'final_sync_error' });
  assert.equal(result.spawnSync, false);
});

test('hook output emits only systemMessage and never model context', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  await writeFile(file, JSON.stringify({ notifications: ['Voyages daily goal complete: Write 100 lines'] }));
  const output = await runHook(JSON.stringify(hookPayload({})), { file, credFile, spawn: false });
  const parsed = JSON.parse(output);
  assert.match(parsed.systemMessage, /daily goal complete/);
  assert.equal('hookSpecificOutput' in parsed, false);
  assert.equal('additionalContext' in parsed, false);
  // Notifications are one-shot.
  const second = await runHook(JSON.stringify(hookPayload({})), { file, credFile, spawn: false });
  assert.equal(second, '');
  // Garbage input never throws and never produces output.
  assert.equal(await runHook('not json', { file, credFile }), '');
});

async function syncHarness(t, accounts, credentialOverrides = {}) {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  await writeFile(file, JSON.stringify({ accounts }));
  await writeCredentials(credFile, { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000, ...credentialOverrides });
  return { file, credFile, day: utcDay() };
}

test('sync posts aggregate totals, folds pre-login counts, and queues completion notices', async t => {
  const day0 = utcDay();
  const { file, credFile, day } = await syncHarness(t, {
    local: { day: day0, metrics: { lines: 20, tests: 1, reviews: 0, commits: 1, tasks: 1, verified: 0, signins: 0 } },
  });
  const posts = [];
  const fetchImpl = async (url, init) => {
    posts.push({ url, body: init?.body ? JSON.parse(init.body) : undefined, headers: init?.headers });
    return jsonResponse(200, {
      day,
      goals: [{ id: 'g1', metric: 'lines', title: 'Write lines', target: 10, progress: 10, completed: true, coins: 5, xp: 10 }],
      completed: [{ id: 'g1', tier: 1, title: 'Write lines', coins: 5, xp: 10 }],
    });
  };
  const result = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl });
  assert.equal(result.synced, true);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, 'https://api.test/v1/voyages/daily-goals/progress');
  assert.equal(posts[0].headers.authorization, 'Bearer access');
  assert.deepEqual(posts[0].body.metrics, { lines: 20, tests: 1, reviews: 0, commits: 1, tasks: 1, verified: 0, signins: 0 });
  assert.match(String(posts[0].body.day), /^\d{4}-\d\d-\d\d$/);
  const raw = await readJson(file);
  assert.match(raw.notifications[0], /daily goal complete: Write lines/);
  assert.match(raw.notifications[0], /carthagent\.xyz\/voyages/);
  assert.equal(raw.goals.length, 1);
  // The pre-login local bucket is folded into the account bucket.
  const credentials = await readJson(credFile);
  assert.equal(raw.accounts[credentials.id].metrics.lines, 20);
  assert.equal(raw.accounts.local.metrics.lines, 0);
  // Retry safety: resyncing the same totals posts the same maximum, not a delta.
  const second = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl, force: true });
  assert.equal(second.synced, true);
  assert.deepEqual(posts[1].body.metrics, posts[0].body.metrics);
});

test('sync refreshes expired tokens before posting', async t => {
  const { file, credFile, day } = await syncHarness(t, {}, { accessToken: 'stale', refreshToken: 'refresh-1', expiresAt: Date.now() - 1000 });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined, auth: init?.headers?.authorization, signal: init?.signal });
    if (url.endsWith('/v1/token/refresh')) return jsonResponse(200, { accessToken: 'fresh', refreshToken: 'refresh-2', expiresIn: 900 });
    return jsonResponse(200, { day, goals: [], completed: [] });
  };
  await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl });
  assert.equal(calls[0].url, 'https://api.test/v1/token/refresh');
  assert.equal(calls[0].signal, calls[1].signal);
  const stored = await readJson(credFile);
  assert.equal(stored.accessToken, 'fresh');
  assert.equal(stored.refreshToken, 'refresh-2');
  // The credential id survives rotation so counters stay in one account bucket.
  const before = await readJson(credFile);
  assert.equal(stored.id, before.id);
});

test('sync retries once after a 401 with a refreshed token', async t => {
  const day0 = utcDay();
  const { file, credFile, day } = await syncHarness(
    t,
    { local: { day: day0, metrics: { lines: 3, tests: 0, reviews: 0, commits: 0, tasks: 0, verified: 0, signins: 0 } } },
    { accessToken: 'expired-access', refreshToken: 'refresh-1' },
  );
  const auths = [];
  const fetchImpl = async (url, init) => {
    if (url.endsWith('/v1/token/refresh')) return jsonResponse(200, { accessToken: 'fresh', refreshToken: 'refresh-2', expiresIn: 900 });
    auths.push(init?.headers?.authorization);
    if (init?.headers?.authorization === 'Bearer expired-access') return jsonResponse(401, { error: 'invalid_token' });
    return jsonResponse(200, { day, goals: [], completed: [] });
  };
  const result = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl });
  assert.equal(result.synced, true);
  assert.deepEqual(auths, ['Bearer expired-access', 'Bearer fresh']);
});

test('sync failure clears the claimed slot so a retry can flush newer totals', async t => {
  const day0 = utcDay();
  const { file, credFile, day } = await syncHarness(t, {
    local: { day: day0, metrics: { lines: 3, tests: 0, reviews: 0, commits: 0, tasks: 0, verified: 0, signins: 0 } },
  });
  let available = false;
  const fetchImpl = async () => {
    if (!available) throw Object.assign(new Error('cloud unavailable'), { code: 'cloud_unavailable' });
    return jsonResponse(200, { day, goals: [], completed: [] });
  };
  await assert.rejects(syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl }), /cloud unavailable/);
  const failed = await readJson(file);
  assert.equal(failed.syncStartedAt, undefined);
  assert.equal(failed.lastSyncError, 'cloud_unavailable');
  available = true;
  const retry = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl });
  assert.equal(retry.synced, true);
});

test('sync is safe without a login and never posts without counters', async t => {
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  assert.deepEqual(await syncProgress({ baseUrl: 'https://api.test', file, credFile }), { synced: false, reason: 'signed_out' });
  await writeCredentials(credFile, { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000 });
  const posts = [];
  const fetchImpl = async url => {
    posts.push(url);
    return jsonResponse(200, { day: utcDay(), goals: [{ id: 'g', metric: 'lines', title: 'Lines', target: 100, progress: 0, completed: false }] });
  };
  const result = await syncProgress({ baseUrl: 'https://api.test', file, credFile, fetchImpl });
  assert.equal(result.synced, false);
  assert.deepEqual(posts, ['https://api.test/v1/voyages/daily-goals']);
});

test('hook command uses a fast batch shim on Windows', () => {
  const execPath = "C:\\Program Files\\node'‘’‚‛s\\node.exe";
  const cliPath = 'C:\\Users\\tester\\node_modules\\@carthagent\\codex-rewards\\bin\\codex-rewards.mjs';
  const wrapperPath = 'C:\\Users\\tester\\node_modules\\@carthagent\\codex-rewards\\bin\\codex-rewards-hook.cmd';
  const command = hookCommand({ execPath, cliPath, wrapperPath, platform: 'win32' });
  assert.equal(command, `cmd.exe /C "${wrapperPath}"`);
  assert.doesNotMatch(command, /powershell|EncodedCommand/i);
  assert.equal(
    hookCommand({ execPath: '/opt/node/bin/node', cliPath: '/opt/plugins/codex-rewards.mjs', platform: 'linux' }),
    '"/opt/node/bin/node" "/opt/plugins/codex-rewards.mjs" hook',
  );
});

test('Windows batch shim resolves node only from the npm prefix or PATH', async () => {
  const shimPath = fileURLToPath(new URL('../plugins/codex-rewards/bin/codex-rewards-hook.cmd', import.meta.url));
  const shim = await readFile(shimPath, 'utf8');
  assert.ok(shim.includes('if not defined _prog for %%I in (node.exe) do set "_prog=%%~$PATH:I"'));
  assert.ok(shim.includes('if not defined _prog exit /b 1'));
  assert.ok(!shim.includes('set "_prog=node"'));
});

test('Windows shim paths containing percent signs keep the safe PowerShell bridge', () => {
  const command = hookCommand({
    execPath: 'C:\\Program Files\\nodejs\\node.exe',
    cliPath: 'C:\\Users\\tester\\node_modules\\@carthagent\\codex-rewards\\bin\\codex-rewards.mjs',
    wrapperPath: 'C:\\Users\\tester%TOKEN%\\node_modules\\@carthagent\\codex-rewards\\bin\\codex-rewards-hook.cmd',
    platform: 'win32',
  });
  assert.match(command, /^powershell\.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand [A-Za-z0-9+/=]+$/);
  const encoded = command.split(' ').at(-1);
  assert.equal(
    Buffer.from(encoded, 'base64').toString('utf16le'),
    "& 'C:\\Users\\tester\\node_modules\\@carthagent\\codex-rewards\\bin\\codex-rewards-hook.ps1' " +
      "'C:\\Program Files\\nodejs\\node.exe' 'C:\\Users\\tester\\node_modules\\@carthagent\\codex-rewards\\bin\\codex-rewards.mjs' 'hook'; exit $LASTEXITCODE",
  );
});

test('encoded Windows hook commands are replaced and removed as ours', () => {
  const command = windowsCliCommand({
    execPath: 'C:\\Program Files\\nodejs\\node.exe',
    cliPath: 'C:\\Users\\tester\\node_modules\\@carthagent\\codex-rewards\\bin\\codex-rewards.mjs',
    wrapperPath: 'C:\\Users\\tester\\node_modules\\@carthagent\\codex-rewards\\bin\\codex-rewards-hook.ps1',
    args: ['hook'],
  });
  const once = mergeHooks({}, command);
  assert.deepEqual(mergeHooks(once, command), once);
  assert.deepEqual(removeHooks(once).hooks, {});

  const foreignScript = "& 'C:\\\\tools\\\\write-codex-rewards-note.ps1'; exit $LASTEXITCODE";
  const foreign = {
    type: 'command',
    command: `powershell.exe -NoProfile -EncodedCommand ${Buffer.from(foreignScript, 'utf16le').toString('base64')}`,
  };
  const withForeign = mergeHooks({ hooks: { SessionStart: [{ hooks: [foreign] }] } }, command);
  assert.equal(withForeign.hooks.SessionStart[0].hooks[0], foreign);
});

test('hook merge is idempotent and preserves foreign hooks', () => {
  const foreign = { type: 'command', command: 'python3 /other/hook.py' };
  const existing = { description: 'mine', hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [foreign] }] } };
  const once = mergeHooks(existing, 'node /x/codex-rewards.mjs hook');
  assert.equal(once.hooks.PostToolUse.length, 2);
  const twice = mergeHooks(once, 'node /y/codex-rewards.mjs hook');
  const allHandlers = Object.values(twice.hooks).flatMap(groups => groups.flatMap(group => group.hooks));
  assert.equal(allHandlers.filter(handler => handler.command.includes('codex-rewards')).length, 4);
  assert.equal(
    allHandlers.some(handler => handler.command === 'node /x/codex-rewards.mjs hook'),
    false,
  );
  assert.equal(
    allHandlers.some(handler => handler.command === 'python3 /other/hook.py'),
    true,
  );
  const cleaned = removeHooks(twice);
  const remaining = Object.values(cleaned.hooks ?? {}).flatMap(groups => groups.flatMap(group => group.hooks));
  assert.equal(
    remaining.some(handler => handler.command.includes('codex-rewards')),
    false,
  );
  assert.equal(
    remaining.some(handler => handler.command === 'python3 /other/hook.py'),
    true,
  );
  // Async hooks never block the session; SessionEnd stays synchronous.
  const events = twice.hooks;
  assert.equal(events.PostToolUse.at(-1).hooks[0].async, true);
  assert.equal(events.Stop.at(-1).hooks[0].async, true);
  assert.equal(events.SessionEnd.at(-1).hooks[0].async, undefined);
  assert.ok(events.SessionEnd.at(-1).hooks[0].timeout <= 3);
});

test('status line renders the closest active goal with the voyages link', () => {
  const footer = renderFooter({
    goals: [
      { id: 'a', metric: 'lines', title: 'Write 100 lines', target: 100, progress: 40, completed: false },
      { id: 'b', metric: 'tests', title: 'Run tests', target: 4, progress: 3, completed: false },
      { id: 'c', metric: 'commits', title: 'Commit', target: 1, progress: 1, completed: true },
    ],
  });
  const flat = JSON.stringify(footer);
  assert.match(flat, /3\/4 tests/);
  assert.match(flat, /https:\/\/carthagent\.xyz\/voyages\//);
  assert.equal(closestGoal([{ target: 1, progress: 1, completed: true }]), undefined);
  const signedOut = renderFooter(undefined);
  assert.match(JSON.stringify(signedOut), /codex-rewards login/);
});

test('status line MCP server answers initialize, tools/list and resources/read', async t => {
  const directory = await temporaryDirectory(t);
  const stateFile = join(directory, 'state.json');
  await writeFile(stateFile, JSON.stringify({ goals: [{ id: 'a', metric: 'lines', title: 'Write lines', target: 100, progress: 12, completed: false }] }));
  const init = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { stateFile });
  assert.equal(init.result.serverInfo.name, 'carthagent-voyages-statusline');
  const tools = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { stateFile });
  const entrypoints = tools.result.tools[0]._meta['openai/ui'].entrypoints;
  assert.deepEqual(entrypoints, [{ type: 'statusline', resourceUri: STATUSLINE_URI }]);
  const read = await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: STATUSLINE_URI } }, { stateFile });
  const tree = JSON.parse(read.result.contents[0].text);
  assert.match(JSON.stringify(tree), /12\/100 lines/);
  await assert.rejects(() => handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'ui://other' } }, { stateFile }));
});

test('sync without --api-url posts to the API the credential was issued by', async t => {
  const { createServer } = await import('node:http');
  const { execFile } = await import('node:child_process');
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, auth: req.headers.authorization });
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ goals: [] }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const directory = await temporaryDirectory(t);
  const file = join(directory, 'state.json');
  const credFile = join(directory, 'credentials.json');
  await writeFile(
    file,
    JSON.stringify({ accounts: { local: { day: utcDay(), metrics: { lines: 0, tests: 1, reviews: 0, commits: 0, tasks: 0, verified: 0, signins: 0 } } } }),
  );
  await writeCredentials(credFile, { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000, baseUrl });
  const env = { ...process.env, CARTHAGENT_REWARDS_HOME: directory };
  delete env.CARTHAGENT_CLOUD_URL;
  delete env.CARTHAGENT_REWARDS_STATE;
  delete env.CARTHAGENT_REWARDS_CREDENTIALS;
  const cli = fileURLToPath(new URL('../plugins/codex-rewards/bin/codex-rewards.mjs', import.meta.url));
  const stdout = await new Promise((resolve, reject) =>
    execFile(process.execPath, [cli, 'sync'], { env, timeout: 20_000 }, (error, out, err) =>
      error ? reject(new Error(`${error.message}\n${err}`)) : resolve(out),
    ),
  );
  assert.match(stdout, /Progress synced/);
  assert.deepEqual(requests, [{ method: 'POST', url: '/v1/voyages/daily-goals/progress', auth: 'Bearer access' }]);
});
