// Client-reported Daily Goal counting. These counts are motivational, not proof
// of correctness, and must never block or alter the user's OpenCode session.

export const DAILY_GOAL_METRICS = Object.freeze(['lines', 'tests', 'reviews', 'commits', 'tasks', 'verified']);
export const METRIC_UNITS = Object.freeze({
  lines: ['line', 'lines'],
  tests: ['test run', 'test runs'],
  reviews: ['review', 'reviews'],
  commits: ['commit', 'commits'],
  tasks: ['task', 'tasks'],
  verified: ['verified task', 'verified tasks'],
});
const MAX_METRIC = 100000;
const MAX_TEXT = 2_000_000;

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
export const emptyMetrics = () => Object.fromEntries(DAILY_GOAL_METRICS.map(name => [name, 0]));

const text = value => (typeof value === 'string' && value.length <= MAX_TEXT ? value : '');
const lines = value => {
  const valueText = text(value);
  return valueText ? valueText.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : [];
};

export function changedLines(before, after) {
  const counts = new Map();
  for (const line of lines(before)) counts.set(line, (counts.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of lines(after)) {
    const left = counts.get(line) ?? 0;
    if (left > 0) counts.set(line, left - 1);
    else added++;
  }
  let removed = 0;
  for (const left of counts.values()) removed += left;
  return added + removed;
}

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

const name = tool => String(tool ?? '').replace(/^opencode[._]/, '');
const field = (input, ...keys) => {
  for (const key of keys) if (typeof input?.[key] === 'string') return input[key];
  return undefined;
};

function reportedLines(result) {
  const files = result?.output?.files;
  if (!Array.isArray(files)) return undefined;
  return files.reduce(
    (sum, file) => sum + (Number.isSafeInteger(file?.additions) ? file.additions : 0) + (Number.isSafeInteger(file?.deletions) ? file.deletions : 0),
    0,
  );
}

function exitCode(result) {
  return Number.isSafeInteger(result?.output?.exit) ? result.output.exit : undefined;
}

export function toolGoalProgress({ tool, input, status, result, previous }) {
  const toolName = name(tool);
  const completed = status === 'completed';
  if (toolName === 'edit' && completed)
    return { lines: reportedLines(result) ?? changedLines(field(input, 'oldString', 'old_string'), field(input, 'newString', 'new_string')) };
  if (toolName === 'multiedit' && completed && Array.isArray(input?.edits))
    return {
      lines: input.edits.reduce((sum, edit) => sum + changedLines(field(edit, 'oldString', 'old_string'), field(edit, 'newString', 'new_string')), 0),
    };
  if (toolName === 'write' && completed) return { lines: changedLines(previous ?? '', field(input, 'content')) };
  if ((toolName === 'apply_patch' || toolName === 'patch') && completed)
    return { lines: reportedLines(result) ?? patchLines(field(input, 'patchText', 'patch', 'input')) };
  if (toolName === 'shell' || toolName === 'bash') {
    const command = field(input, 'command', 'cmd');
    if (isTestCommand(command) && (completed || status === 'error')) return { tests: 1 };
    if (isCommitCommand(command) && completed && exitCode(result) === 0) return { commits: 1 };
  }
  return {};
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

export function goalProgressLabel(goal) {
  const [one, many] = METRIC_UNITS[goal.metric] ?? ['', ''];
  const shown = Math.min(goal.progress, goal.target);
  return goal.target === 1 ? (goal.completed ? `1 ${one}` : `0/1 ${one}`) : `${shown}/${goal.target} ${many}`;
}

export function goalBar(goal, width = 8) {
  const filled = goal.completed ? width : Math.max(0, Math.min(width, Math.floor((width * goal.progress) / goal.target)));
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

export function mergeGoals(goals, local) {
  return (Array.isArray(goals) ? goals : []).map(goal => {
    const progress = Math.min(goal.target, Math.max(goal.progress, local?.metrics?.[goal.metric] ?? 0));
    return { ...goal, progress, completed: goal.completed || progress >= goal.target };
  });
}
