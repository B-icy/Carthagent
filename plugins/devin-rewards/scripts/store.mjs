import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const METRIC_NAMES = Object.freeze(['lines', 'tests', 'reviews', 'commits', 'tasks', 'verified', 'signins']);
const METRIC_CAP = 100000;
const INPUT_CAP = 2_000_000;
const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 30000;
const TURN_TTL_MS = 24 * 60 * 60 * 1000;

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export function emptyMetrics() {
  return Object.fromEntries(METRIC_NAMES.map(name => [name, 0]));
}

function cleanText(value) {
  return typeof value === 'string' && value.length <= INPUT_CAP ? value : '';
}

function splitLines(value) {
  const text = cleanText(value).replace(/\r\n/g, '\n').replace(/\n$/, '');
  return text ? text.split('\n') : [];
}

export function lineCount(value) {
  return splitLines(value).length;
}

export function changedLines(before, after) {
  if (before === after) return 0;
  const remaining = Object.create(null);
  for (const line of splitLines(before)) remaining[line] = (remaining[line] ?? 0) + 1;
  let additions = 0;
  for (const line of splitLines(after)) {
    if (remaining[line] > 0) remaining[line] -= 1;
    else additions += 1;
  }
  const removals = Object.values(remaining).reduce((sum, count) => sum + count, 0);
  return additions + removals;
}

const TEST_PATTERNS = [
  /(^|[\s;&|(])(npm|pnpm|yarn|bun)( run)? test(:[\w:-]+)?\b/,
  /(^|[\s;&|(])node( --[\w-]+(=\S+)?)* --test\b/,
  /(^|[\s;&|(])(npx )?(vitest|jest|mocha)\b/,
  /(^|[\s;&|(])(python3?|uv run|poetry run) -m (pytest|unittest)\b/,
  /(^|[\s;&|(])(pytest|go test|cargo test|cargo nextest|dotnet test|swift test|deno test|mix test)\b/,
  /(^|[\s;&|(])(mvn|gradlew?|make) (test|check|verify)\b/,
];
const COMMIT_PATTERN = /(^|[\s;&|(])git( -C \S+)?( -c \S+)* commit\b/;

export const isTestCommand = command => TEST_PATTERNS.some(pattern => pattern.test(cleanText(command)));
export const isCommitCommand = command => COMMIT_PATTERN.test(cleanText(command)) && !/\s--dry-run\b/.test(cleanText(command));

function usefulNumber(value) {
  return Number.isSafeInteger(value) && value > 0 ? Math.min(METRIC_CAP, value) : 0;
}

export function sanitizeMetrics(input) {
  const metrics = emptyMetrics();
  for (const name of METRIC_NAMES) metrics[name] = usefulNumber(input?.[name]);
  return metrics;
}

export function readProgress(raw, day) {
  if (!raw || raw.day !== day) return { day, metrics: emptyMetrics() };
  return { day, metrics: sanitizeMetrics(raw.metrics) };
}

export function addProgress(raw, increments, day) {
  const progress = readProgress(raw, day);
  for (const name of METRIC_NAMES) {
    const amount = usefulNumber(increments?.[name]);
    if (amount) progress.metrics[name] = Math.min(METRIC_CAP, progress.metrics[name] + amount);
  }
  return progress;
}

function firstString(...values) {
  return values.find(value => typeof value === 'string' && value.length > 0);
}

function editLines(input) {
  if (Array.isArray(input?.edits)) {
    return input.edits.reduce((total, edit) => total + changedLines(edit?.old_string ?? edit?.oldText, edit?.new_string ?? edit?.newText), 0);
  }
  return changedLines(input?.old_string ?? input?.oldText ?? input?.Target, input?.new_string ?? input?.newText ?? input?.Replacement);
}

function commandIncrements(command, failed) {
  if (isTestCommand(command)) return { tests: 1 };
  if (!failed && isCommitCommand(command)) return { commits: 1 };
  return {};
}

const WRITE_TOOLS = new Set(['write', 'write_file']);
const EDIT_TOOLS = new Set(['edit', 'edit_file', 'multiedit', 'multi_edit']);
const COMMAND_TOOLS = new Set(['exec', 'bash', 'run_command']);

function hookFailure(payload, response) {
  const responseError = typeof response.error === 'string' && response.error.length > 0;
  const payloadError = typeof payload.error === 'string' && payload.error.length > 0;
  return response.success === false || responseError || payloadError;
}

function editIncrements(input) {
  const changed = editLines(input);
  if (changed) return { lines: changed };
  const fullWrite = typeof input.content === 'string' && !input.old_string && !input.oldText;
  return { lines: fullWrite ? lineCount(input.content) : 0 };
}

function payloadEvent(payload) {
  return payload?.hook_event_name ?? payload?.hookEventName;
}

function payloadTool(payload) {
  return (firstString(payload?.tool_name, payload?.toolName, payload?.toolCall?.name) ?? '').toLowerCase();
}

function payloadInput(payload) {
  return payload?.tool_input ?? payload?.toolInput ?? payload?.toolCall?.args ?? {};
}

function payloadResponse(payload) {
  return payload?.tool_response ?? payload?.toolResponse ?? {};
}

export function hookIncrements(payload) {
  if (payloadEvent(payload) !== 'PostToolUse') return {};
  const tool = payloadTool(payload);
  const input = payloadInput(payload);
  const failed = hookFailure(payload ?? {}, payloadResponse(payload));

  if (COMMAND_TOOLS.has(tool)) return commandIncrements(input.command ?? input.CommandLine, failed);
  if (failed) return {};
  if (WRITE_TOOLS.has(tool)) return { lines: lineCount(input.content ?? input.Content) };
  if (EDIT_TOOLS.has(tool)) return editIncrements(input);
  return {};
}

export function turnKey(payload) {
  const session = firstString(payload?.session_id, payload?.sessionId, payload?.conversationId, 'session');
  const prompt = firstString(payload?.prompt_id, payload?.promptId, payload?.executionId);
  return prompt ? `${session}:${prompt}` : session;
}

function textValue(value, fallback = undefined) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function fallbackRewardsHome(env, platform, home) {
  const root =
    platform === 'win32' ? textValue(env.LOCALAPPDATA, join(home, 'AppData', 'Local')) : textValue(env.XDG_STATE_HOME, join(home, '.local', 'state'));
  return join(root, 'carthagent', 'devin-rewards');
}

const pointerFile = (env, platform, home) => join(fallbackRewardsHome(env, platform, home), 'plugin-data-home');

export function rewardsHome(env = process.env, platform = process.platform, home = homedir()) {
  const override = textValue(env.CARTHAGENT_DEVIN_REWARDS_HOME) ?? textValue(env.PLUGIN_DATA);
  if (override) return override;
  const fallback = fallbackRewardsHome(env, platform, home);
  try {
    const pointed = textValue(readFileSync(pointerFile(env, platform, home), 'utf8'));
    if (pointed) return pointed;
  } catch {
    /* The MCP server writes the pointer when plugin data is available. */
  }
  return fallback;
}

export async function rememberPluginDataHome(env = process.env, platform = process.platform, home = homedir()) {
  const target = textValue(env.PLUGIN_DATA);
  if (!target || textValue(env.CARTHAGENT_DEVIN_REWARDS_HOME) || target === fallbackRewardsHome(env, platform, home)) return false;
  const file = pointerFile(env, platform, home);
  try {
    if (textValue(await readFile(file, 'utf8')) === target) return false;
  } catch {
    /* Write the current location below. */
  }
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, target, { mode: 0o600 });
  return true;
}

function namedFile(env, variable, filename) {
  return textValue(env[variable]) ?? join(rewardsHome(env), filename);
}

export const rewardsStateFile = (env = process.env) => namedFile(env, 'CARTHAGENT_DEVIN_REWARDS_STATE', 'state.json');
export const credentialsFile = (env = process.env) => namedFile(env, 'CARTHAGENT_DEVIN_REWARDS_CREDENTIALS', 'credentials.json');
export const pendingFile = (env = process.env) => namedFile(env, 'CARTHAGENT_DEVIN_REWARDS_PENDING', 'pending-auth.json');

export async function readJson(file, fallback = undefined) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export async function writeJson(file, value) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = join(dirname(file), `.${process.pid}-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

async function lockIsStale(lockPath, now) {
  try {
    const info = await stat(lockPath);
    return now() - info.mtimeMs >= LOCK_STALE_MS;
  } catch {
    return false;
  }
}

async function acquireLock(lockPath, now) {
  const deadline = now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      await mkdir(lockPath, { mode: 0o700 });
      return;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      if (await lockIsStale(lockPath, now)) await rm(lockPath, { recursive: true, force: true }).catch(() => {});
      if (now() >= deadline) throw new Error('state_lock_timeout');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
}

export async function withFileLock(file, work, now = Date.now) {
  const lockPath = `${file}.lock`;
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await acquireLock(lockPath, now);
  try {
    return await work();
  } finally {
    await rm(lockPath, { recursive: true, force: true }).catch(() => {});
  }
}

function pruneTurns(turns, at) {
  const result = {};
  for (const [key, value] of Object.entries(turns ?? {})) {
    if (Number.isFinite(value?.at) && at - value.at < TURN_TTL_MS) result[key] = value;
  }
  return result;
}

export async function recordHook(payload, { file = rewardsStateFile(), now = Date.now } = {}) {
  const event = payload?.hook_event_name ?? payload?.hookEventName;
  if (!['PostToolUse', 'Stop', 'SessionStart'].includes(event)) return { handled: false, changed: false };
  const increments = event === 'SessionStart' ? { signins: 1 } : hookIncrements(payload);
  const key = turnKey(payload);
  return withFileLock(
    file,
    async () => {
      const state = (await readJson(file)) ?? {};
      const accounts = { ...(state.accounts ?? {}) };
      const day = utcDay(now());
      const turns = pruneTurns(state.turns, now());
      let changed = false;
      let taskCompleted = false;

      if (Object.values(increments).some(Boolean)) {
        accounts.local = addProgress(accounts.local, increments, day);
        changed = true;
        if (key && increments.lines > 0) turns[key] = { at: now() };
      }
      if (event === 'Stop' && key && turns[key]) {
        delete turns[key];
        accounts.local = addProgress(accounts.local, { tasks: 1 }, day);
        taskCompleted = true;
        changed = true;
      }
      if (changed) {
        await writeJson(file, { ...state, accounts, turns });
      } else if (Object.keys(turns).length !== Object.keys(state.turns ?? {}).length) {
        await writeJson(file, { ...state, turns });
      }
      return { handled: true, changed, increments, taskCompleted };
    },
    now,
  );
}
