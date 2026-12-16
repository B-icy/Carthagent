import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { commitRepoCandidates, hookGoalProgress } from './goals.js';
import { queuePendingCommit } from './commits.mjs';
import { applyIncrements } from './counters.mjs';
import { credentialsFile, readJson, rewardsStateFile, withFileLock, writeJson } from './state.js';
import { syncProgress } from './sync.mjs';

const SYNC_INTERVAL_MS = 20_000;
const SESSION_END_SYNC_TIMEOUT_MS = 2_000;

async function consumeSessionChanged(sessionID, { file, now }) {
  if (!sessionID) return false;
  return withFileLock(file, async () => {
    const raw = await readJson(file);
    const changed = raw?.sessions?.[sessionID]?.changed === true;
    if (changed) {
      const sessions = { ...raw.sessions };
      delete sessions[sessionID];
      await writeJson(file, { ...raw, sessions });
    }
    return changed;
  });
}

// Notifications are one-shot: the first hook invocation after a sync pops and
// displays them as a systemMessage, which Codex surfaces in the UI without
// touching the model's context.
export async function popNotifications({ file = rewardsStateFile() } = {}) {
  return withFileLock(file, async () => {
    const raw = await readJson(file);
    const queue = Array.isArray(raw?.notifications) ? raw.notifications.filter(note => typeof note === 'string') : [];
    if (!queue.length) return [];
    await writeJson(file, { ...raw, notifications: [] });
    return queue;
  });
}

// Sync in the background so hook processes stay fast. The detached child does
// the HTTP work; throttling and single-flight live in the state file.
export function spawnSync({
  detached = true,
  cliPath = fileURLToPath(new URL('../bin/codex-rewards.mjs', import.meta.url)),
  execPath = process.execPath,
} = {}) {
  try {
    const child = spawn(execPath, [cliPath, 'sync'], { detached, stdio: 'ignore' });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export async function syncDue({ file = rewardsStateFile(), now = Date.now() } = {}) {
  const raw = await readJson(file);
  if (!raw || !Number.isFinite(raw.lastSyncAt)) return true;
  return now() - raw.lastSyncAt >= SYNC_INTERVAL_MS;
}

async function processPostToolUse(payload, { file, credFile, now }) {
  const increments = hookGoalProgress(payload);
  if (increments.pendingCommit) {
    delete increments.pendingCommit;
    const rawCommand = payload.tool_input?.command ?? payload.tool_input?.cmd;
    const command = typeof rawCommand === 'string' ? rawCommand : Array.isArray(rawCommand) ? rawCommand.join(' ') : '';
    await queuePendingCommit(commitRepoCandidates(command, payload.cwd), { file, now });
  }
  await applyIncrements(increments, { file, credFile, now, sessionID: payload.session_id, markChanged: true });
}

async function processEvent(event, payload, ctx, result) {
  if (event === 'PostToolUse') {
    await processPostToolUse(payload, ctx);
    return true;
  }
  if (event === 'Stop' || event === 'SubagentStop' || event === 'SessionEnd') {
    if (await consumeSessionChanged(payload.session_id, ctx)) {
      await applyIncrements({ tasks: 1 }, ctx);
    }
    if (event === 'SessionEnd') result.finalSync = true;
    return true;
  }
  if (event === 'SessionStart') {
    await applyIncrements({ signins: 1 }, ctx);
    return true;
  }
  return false;
}

function startSync(options) {
  if (options.spawn === false) return false;
  return spawnSync(options.spawn ?? {});
}

// SessionEnd is synchronous but capped by the host, and on Windows a detached
// child can be killed with the session process tree. Make the final flush in
// this process first; fall back to the detached path if it cannot complete.
async function runSessionEndSync(ctx, options) {
  if (options.sessionEndSync === false) return { synced: false, reason: 'disabled' };
  const sync = options.syncImpl ?? syncProgress;
  try {
    return await sync({
      file: ctx.file,
      credFile: ctx.credFile,
      fetchImpl: options.fetchImpl,
      now: ctx.now,
      timeoutMs: options.sessionEndSyncTimeoutMs ?? SESSION_END_SYNC_TIMEOUT_MS,
      force: true,
    });
  } catch {
    return { synced: false, reason: 'final_sync_error' };
  }
}

export async function handleHookEvent(payload, options = {}) {
  const ctx = {
    file: options.file ?? rewardsStateFile(),
    credFile: options.credFile ?? credentialsFile(),
    now: options.now ?? Date.now,
  };
  const event = payload?.hook_event_name;
  const result = { notify: [] };

  if (!(await processEvent(event, payload, ctx, result))) return result;

  result.notify = await popNotifications({ file: ctx.file });
  let finalSyncFallback = false;
  if (event === 'SessionEnd') {
    result.finalSync = await runSessionEndSync(ctx, options);
    finalSyncFallback = ['disabled', 'final_sync_error', 'sync_in_progress'].includes(result.finalSync.reason);
  }
  const lifecycleSync = event === 'Stop' || event === 'SessionStart';
  if (lifecycleSync || finalSyncFallback || (event !== 'SessionEnd' && (await syncDue({ file: ctx.file, now: ctx.now })))) {
    result.spawnSync = startSync(options);
  }
  return result;
}

// Reads one JSON hook payload from stdin, updates local counters, and prints
// at most one JSON object on stdout. Output is limited to systemMessage:
// additionalContext would inject text into the model's context, which rewards
// tracking must never do.
export async function runHook(input, options = {}) {
  let payload;
  try {
    payload = JSON.parse(input);
  } catch {
    return '';
  }
  try {
    const result = await handleHookEvent(payload, options);
    if (result.notify.length) return JSON.stringify({ systemMessage: result.notify.join('\n') });
  } catch (error) {
    options.debug?.(payload?.hook_event_name ?? 'unknown', error);
    /* Rewards tracking never affects the session. */
  }
  return '';
}
