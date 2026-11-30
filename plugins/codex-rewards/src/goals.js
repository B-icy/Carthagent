// Client-reported Daily Goal counting. These counts are motivational, not proof
// of correctness, and must never block or alter the user's Codex session.

export const DAILY_GOAL_METRICS = Object.freeze(['lines', 'tests', 'reviews', 'commits', 'tasks', 'verified']);
const MAX_METRIC = 100000;
const MAX_TEXT = 2_000_000;

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
export const emptyMetrics = () => Object.fromEntries(DAILY_GOAL_METRICS.map(name => [name, 0]));

const text = value => (typeof value === 'string' && value.length <= MAX_TEXT ? value : '');
const lines = value => {
  const valueText = text(value);
  return valueText ? valueText.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : [];
};

export function patchLines(patch) {
  let count = 0;
  for (const line of lines(patch)) {
    if (/^(\*\*\*|\+\+\+ |--- |@@)/.test(line)) continue;
    if (line.startsWith('+') || line.startsWith('-')) count++;
  }
  return count;
}

const TEST_COMMAND =
  /(^|[\s;&|(])((npm|pnpm|yarn|bun)( run)? test(:[\w:-]+)?\b|npx (vitest|jest|playwright test|mocha)\b|node( (-r|--import|--require|--loader|--env-file(-if-exists)?)(=| )\S+| --(?!test)[\w-]+(=\S+)?)* --test\b|(vitest|jest|mocha|pytest|phpunit|rspec)\b|(python3?|uv run|poetry run) -m (pytest|unittest)\b|uv run pytest\b|go test\b|cargo (test|nextest)\b|dotnet test\b|mvn( -\S+)* (test|verify)\b|gradlew? (test|check)\b|make (test|check)\b|swift test\b|deno test\b|mix test\b|bundle exec (rspec|rake test)\b)/;
const COMMIT_COMMAND = /(^|[\s;&|(])git( -C \S+)?( -c \S+)* commit\b/;

export const isTestCommand = command => TEST_COMMAND.test(text(command));
export const isCommitCommand = command => COMMIT_COMMAND.test(text(command)) && !/\s--dry-run\b/.test(text(command));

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

// Extract candidate repository directories from a shell command: git -C paths,
// simple leading cd targets, falling back to the session cwd.
export function commitRepoCandidates(command, cwd) {
  const dirs = [];
  const text = typeof command === 'string' ? command : '';
  for (const match of text.matchAll(/(?:^|[\s;&|(])git(?: -C ([^ \s;&|]+))?(?: -c \S+)* commit\b/g)) {
    if (match[1]) dirs.push(match[1].replace(/^["']|["']$/g, ''));
  }
  const cd = /(?:^|[\s;&|(])cd ([^ \s;&|]+)/.exec(text);
  if (!dirs.length && cd) dirs.push(cd[1].replace(/^["']|["']$/g, ''));
  if (!dirs.length && cwd) dirs.push(cwd);
  return [...new Set(dirs)];
}

export function addProgress(state, increments, day) {
  const base = state && state.day === day ? state : { day, metrics: emptyMetrics() };
  const metrics = { ...emptyMetrics(), ...base.metrics };
  for (const [key, value] of Object.entries(increments ?? {})) {
    if (!DAILY_GOAL_METRICS.includes(key) || !Number.isSafeInteger(value) || value <= 0) continue;
    metrics[key] = Math.min(MAX_METRIC, metrics[key] + value);
  }
  return { day, metrics };
}

export function readProgress(raw, day) {
  if (!raw || typeof raw !== 'object' || raw.day !== day || !raw.metrics || typeof raw.metrics !== 'object') return { day, metrics: emptyMetrics() };
  const metrics = emptyMetrics();
  for (const key of DAILY_GOAL_METRICS) {
    const value = raw.metrics[key];
    if (Number.isSafeInteger(value) && value >= 0) metrics[key] = Math.min(MAX_METRIC, value);
  }
  return { day, metrics };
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
