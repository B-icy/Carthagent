import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { addProgress, changedLines, isCommitCommand, isTestCommand, lineCount, readProgress, utcDay } from './goals.mjs';
import { readCredentials } from './sync.mjs';
import { credentialsFile, readJson, rewardsStateFile, withFileLock, writeJson } from './state.mjs';

const SYNC_INTERVAL_MS = 20_000;
const SESSION_PRUNE_MS = 2 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 200;

function failed(payload) {
  return typeof payload?.error === 'string' && payload.error.length > 0;
}

// Map one Antigravity PostToolUse payload to aggregate increments. The hook
// contract carries tool arguments but not file contents beyond those arguments;
// prompts, transcripts, paths and command output are never stored or sent.
function commandProgress(args, payload) {
  const command = typeof args?.CommandLine === 'string' ? args.CommandLine : '';
  const increments = {};
  if (isTestCommand(command)) increments.tests = 1;
  if (!failed(payload) && isCommitCommand(command)) increments.commits = 1;
  return increments;
}

function editProgress(tool, args) {
  if (tool === 'write_file') return lineCount(args?.Content);
  if (tool === 'edit_file') return changedLines(args?.Target, args?.Replacement);
  return 0;
}

export function hookGoalProgress(payload) {
  if (!payload || payload.hookEventName !== 'PostToolUse') return {};
  const tool = payload.toolCall?.name;
  const args = payload.toolCall?.args;
  if (tool === 'run_command') return commandProgress(args, payload);
  if (failed(payload)) return {};
  const lines = editProgress(tool, args);
  return lines ? { lines } : {};
}

async function activeAccount(credFile) {
  const credentials = await readCredentials(credFile);
  return credentials?.id ?? 'local';
}

function pruneSessions(existing, at) {
  const entries = Object.entries(existing && typeof existing === 'object' ? existing : {}).filter(
    ([, session]) => session && at - (session.at ?? 0) <= SESSION_PRUNE_MS,
  );
  entries.sort((left, right) => (left[1].at ?? 0) - (right[1].at ?? 0));
  return Object.fromEntries(entries.slice(-MAX_SESSIONS));
}

export async function applyIncrements(
  increments,
  { file = rewardsStateFile(), credFile = credentialsFile(), now = Date.now(), conversationID, markChanged = false } = {},
) {
  if (!Object.values(increments).some(value => value > 0)) return;
  const key = await activeAccount(credFile);
  const at = now();
  const day = utcDay(at);
  await withFileLock(file, async () => {
    const raw = (await readJson(file)) ?? {};
    const accounts = Object.assign({}, typeof raw.accounts === 'object' ? raw.accounts : undefined);
    accounts[key] = addProgress(readProgress(accounts[key], day), increments, day);
    const next = { ...raw, accounts, sessions: pruneSessions(raw.sessions, at) };
    if (markChanged && conversationID && (increments.lines ?? 0) > 0) next.sessions[conversationID] = { changed: true, at };
    await writeJson(file, next);
  });
}

async function consumeChangedSession(conversationID, { file, now }) {
  if (!conversationID) return false;
  return withFileLock(file, async () => {
    const raw = (await readJson(file)) ?? {};
    const sessions = pruneSessions(raw.sessions, now());
    const changed = sessions[conversationID]?.changed === true;
    if (changed) delete sessions[conversationID];
    await writeJson(file, { ...raw, sessions });
    return changed;
  });
}

export function spawnSync({
  detached = true,
  cliPath = fileURLToPath(new URL('./carthagent-voyages.mjs', import.meta.url)),
  execPath = process.execPath,
} = {}) {
  const args = [cliPath, 'sync', '--quiet'];
  try {
    return Boolean(spawn(execPath, args, { detached, stdio: 'ignore' }).unref());
  } catch {
    return false;
  }
}

export async function syncDue({ file = rewardsStateFile(), now = Date.now() } = {}) {
  const raw = await readJson(file);
  return !raw || !Number.isFinite(raw.lastSyncAt) || now() - raw.lastSyncAt >= SYNC_INTERVAL_MS;
}

function completedTaskStop(payload) {
  return payload?.fullyIdle === true && payload?.terminationReason !== 'USER_CANCELED' && payload?.terminationReason !== 'ERROR';
}

function hookContext(options) {
  return {
    file: options.file ?? rewardsStateFile(),
    credFile: options.credFile ?? credentialsFile(),
    now: options.now ?? Date.now,
  };
}

async function processHookEvent(event, payload, ctx) {
  if (event === 'PostToolUse') {
    await applyIncrements(hookGoalProgress(payload), { ...ctx, conversationID: payload.conversationId, markChanged: true });
    return true;
  }
  if (event === 'Stop') {
    const changed = await consumeChangedSession(payload.conversationId, ctx);
    if (completedTaskStop(payload) && changed) {
      await applyIncrements({ tasks: 1 }, { ...ctx, conversationID: payload.conversationId });
    }
    return true;
  }
  if (event === 'SessionStart') {
    await applyIncrements({ signins: 1 }, ctx);
    return true;
  }
  return false;
}

export async function handleHookEvent(payload, options = {}) {
  const ctx = hookContext(options);
  const event = payload?.hookEventName;
  if (!(await processHookEvent(event, payload, ctx))) return { handled: false, spawnSync: false };
  const shouldSync = event === 'SessionStart' || event === 'Stop' || (await syncDue({ file: ctx.file, now: ctx.now }));
  return { handled: true, spawnSync: shouldSync && options.spawn !== false ? spawnSync(options.spawn ?? {}) : false };
}

// Antigravity hooks must print one JSON object and exit zero. Rewards tracking
// is passive: every failure is swallowed as an empty successful hook response.
export async function runHook(input, options = {}) {
  let payload;
  try {
    payload = JSON.parse(input);
    await handleHookEvent(payload, options);
  } catch (error) {
    options.debug?.(error);
  }
  return payload?.hookEventName === 'Stop' ? '{"decision":""}\n' : '{}\n';
}
