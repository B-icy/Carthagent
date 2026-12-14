// Client-reported Daily Goal counting. These counts are motivational, not proof
// of correctness, and must never block or alter the user's Codex session.

export const DAILY_GOAL_METRICS = Object.freeze(['lines', 'tests', 'reviews', 'commits', 'tasks', 'verified', 'signins']);
const MAX_METRIC = 100000;
const MAX_TEXT = 2_000_000;

export function utcDay(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function emptyMetrics() {
  const metrics = {};
  for (const name of DAILY_GOAL_METRICS) metrics[name] = 0;
  return metrics;
}

const text = value => (typeof value === 'string' && value.length <= MAX_TEXT ? value : '');

// Count added and removed lines in an apply_patch payload, skipping the patch
// grammar markers (*** headers, +++/--- file lines, @@ hunks).
export function patchLines(patch) {
  const value = text(patch);
  if (!value) return 0;
  const normalized = value.replace(/\r\n/g, '\n').replace(/\n$/, '');
  return normalized
    .split('\n')
    .filter(line => !/^(\*\*\*|\+\+\+ |--- |@@)/.test(line))
    .filter(line => line.startsWith('+') || line.startsWith('-')).length;
}

const TEST_COMMAND =
  /(^|[\s;&|(])((npm|pnpm|yarn|bun)( run)? test(:[\w:-]+)?\b|npx (vitest|jest|playwright test|mocha)\b|node( (-r|--import|--require|--loader|--env-file(-if-exists)?)(=| )\S+| --(?!test)[\w-]+(=\S+)?)* --test\b|(vitest|jest|mocha|pytest|phpunit|rspec)\b|(python3?|uv run|poetry run) -m (pytest|unittest)\b|uv run pytest\b|go test\b|cargo (test|nextest)\b|dotnet test\b|mvn( -\S+)* (test|verify)\b|gradlew? (test|check)\b|make (test|check)\b|swift test\b|deno test\b|mix test\b|bundle exec (rspec|rake test)\b)/;
// Shell words can quote only part of an argument, as in user.name="A B".
// Each outer iteration consumes exactly one escaped character, one plain
// character, or one quoted segment, so a non-commit command cannot make the
// regular engine enumerate equivalent partitions of a long path. POSIX shells
// escape with backslash; PowerShell escapes with backtick and treats backslash
// as an ordinary path character.
const POSIX_SHELL_ARGUMENT = String.raw`(?:\\.|[^\s\\"';&|()]|"[^"\r\n]*"|'[^'\r\n]*')+`;
const WINDOWS_SHELL_ARGUMENT = '(?:`.|[^\\s`"\';&|()]|"[^"\\r\\n]*"|\'[^\'\\r\\n]*\')+';
const shellArgument = platform => (platform === 'win32' ? WINDOWS_SHELL_ARGUMENT : POSIX_SHELL_ARGUMENT);
const gitCommitSource = platform => String.raw`(^|[\s;&|(])git(?:\s+-C\s+(${shellArgument(platform)}))?(?:\s+-c\s+${shellArgument(platform)})*\s+commit\b`;
const COMMIT_COMMANDS = new Map();
const GIT_COMMIT_GLOBALS = new Map();

function commitPattern(platform, global = false) {
  const cache = global ? GIT_COMMIT_GLOBALS : COMMIT_COMMANDS;
  const key = platform === 'win32' ? 'win32' : 'posix';
  if (!cache.has(key)) cache.set(key, new RegExp(gitCommitSource(key), global ? 'g' : ''));
  return cache.get(key);
}

export const isTestCommand = command => TEST_COMMAND.test(text(command));
export const isCommitCommand = (command, platform = process.platform) => commitPattern(platform).test(text(command)) && !/\s--dry-run\b/.test(text(command));

function failedToolResponse(response) {
  if (!response || typeof response !== 'object') return false;
  if (response.success === false || response.is_error === true || response.isError === true) return true;
  if (typeof response.error === 'string' && response.error) return true;
  return false;
}

// Map one Codex PostToolUse hook payload to daily goal increments. The payload
// carries only the tool input and output already visible to the agent; nothing
// here reads files, prompts or transcripts.
export function hookGoalProgress(payload) {
  if (!payload || payload.hook_event_name !== 'PostToolUse') return {};
  const tool = payload.tool_name;
  const input = payload.tool_input;
  if (tool === 'apply_patch') {
    if (failedToolResponse(payload.tool_response)) return {};
    const count = patchLines(typeof input?.command === 'string' ? input.command : input?.input);
    return count > 0 ? { lines: count } : {};
  }
  if (tool === 'Bash') {
    const raw = input?.command ?? input?.cmd;
    const command = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.join(' ') : undefined;
    const increments = {};
    if (isTestCommand(command)) increments.tests = 1;
    if (isCommitCommand(command) && !commitOutputFailed(payload.tool_response)) {
      // Codex hands hooks the bare output text with no exit metadata, so the
      // commit is queued and verified against the repository by the next sync.
      increments.pendingCommit = true;
    }
    return increments;
  }
  return {};
}

const COMMIT_FAILURE_OUTPUT = /nothing to commit|no changes added|aborting commit|fatal:|error: |hunk .* failed/i;

// Output text is the only failure signal the hook payload carries. It is
// matched locally and never stored or sent anywhere.
export function commitOutputFailed(response) {
  return typeof response === 'string' && COMMIT_FAILURE_OUTPUT.test(response);
}

// Decode the small shell-word subset accepted by SHELL_ARGUMENT. This only
// concatenates quoted and unquoted segments and removes syntactic quoting or
// escaping; it never evaluates expansions or invokes a shell.
function decodeShellWord(word, platform = process.platform) {
  const escape = platform === 'win32' ? '`' : '\\';
  let value = '';
  let quote;
  for (let index = 0; index < word.length; index++) {
    const char = word[index];
    if (quote === "'") {
      if (char === "'") quote = undefined;
      else value += char;
      continue;
    }
    if (quote === '"') {
      if (char === '"') quote = undefined;
      else if (char === escape && index + 1 < word.length && (platform === 'win32' || '$`"\\\n'.includes(word[index + 1]))) {
        if (word[index + 1] !== '\n') value += word[index + 1];
        index++;
      } else value += char;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === escape && index + 1 < word.length) {
      if (word[index + 1] !== '\n') value += word[index + 1];
      index++;
    } else value += char;
  }
  return value;
}

// Extract candidate repository directories from a shell command: git -C paths,
// simple leading cd targets, falling back to the session cwd.
export function commitRepoCandidates(command, cwd, platform = process.platform) {
  const dirs = [];
  const text = typeof command === 'string' ? command : '';
  for (const match of text.matchAll(commitPattern(platform, true))) {
    if (match[2]) dirs.push(decodeShellWord(match[2], platform));
  }
  const cd = /(?:^|[\s;&|(])cd ([^ \s;&|]+)/.exec(text);
  if (!dirs.length && cd) dirs.push(cd[1].replace(/^["']|["']$/g, ''));
  if (!dirs.length && cwd) dirs.push(cwd);
  return [...new Set(dirs)];
}

const clampMetric = value => Math.min(MAX_METRIC, value);

function sanitizedMetrics(source) {
  const metrics = emptyMetrics();
  if (!source || typeof source !== 'object') return metrics;
  for (const key of DAILY_GOAL_METRICS) {
    const value = source[key];
    if (Number.isSafeInteger(value) && value >= 0) metrics[key] = clampMetric(value);
  }
  return metrics;
}

export function addProgress(state, increments, day) {
  const metrics = state && state.day === day ? sanitizedMetrics(state.metrics) : emptyMetrics();
  for (const [key, value] of Object.entries(increments ?? {})) {
    if (!DAILY_GOAL_METRICS.includes(key) || !Number.isSafeInteger(value) || value <= 0) continue;
    metrics[key] = clampMetric(metrics[key] + value);
  }
  return { day, metrics };
}

export function readProgress(raw, day) {
  const valid = raw && typeof raw === 'object' && raw.day === day;
  return { day, metrics: valid ? sanitizedMetrics(raw.metrics) : emptyMetrics() };
}

// Closest active daily goal: the incomplete goal nearest its target, ties
// broken by the largest absolute progress. Used by the passive status line.
export function closestGoal(goals) {
  if (!Array.isArray(goals)) return undefined;
  let best;
  for (const goal of goals) {
    if (!goal || goal.completed || !Number.isFinite(goal.target) || goal.target <= 0) continue;
    const ratio = Math.min(1, (goal.progress ?? 0) / goal.target);
    if (!best || ratio > best.ratio || (ratio === best.ratio && (goal.progress ?? 0) > (best.goal.progress ?? 0))) best = { goal, ratio };
  }
  return best?.goal;
}
