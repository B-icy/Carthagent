// Client-reported Daily Goal counting. These counts are motivational, not proof
// of correctness, and must never block or alter the user's Pi session.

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

const name = tool =>
  String(tool ?? '')
    .toLowerCase()
    .replace(/^pi[._]/, '');
const field = (input, ...keys) => {
  for (const key of keys) if (typeof input?.[key] === 'string') return input[key];
  return undefined;
};

function exitCode(result) {
  const structured = result?.structuredContent;
  if (Number.isSafeInteger(structured?.exit_code)) return structured.exit_code;
  if (Number.isSafeInteger(structured?.exitCode)) return structured.exitCode;
  if (Number.isSafeInteger(result?.output?.exit)) return result.output.exit;
  return undefined;
}

function editLines(input, result) {
  const patch = result?.details?.patch;
  if (typeof patch === 'string' && patch) return patchLines(patch);
  const edits = Array.isArray(input?.edits) ? input.edits : [];
  if (edits.length > 0)
    return edits.reduce(
      (sum, edit) => sum + changedLines(field(edit, 'oldText', 'oldString', 'old_string'), field(edit, 'newText', 'newString', 'new_string')),
      0,
    );
  return changedLines(field(input, 'oldText', 'oldString', 'old_string'), field(input, 'newText', 'newString', 'new_string'));
}

export function toolGoalProgress({ tool, input, result, previous, isError }) {
  const toolName = name(tool);
  const succeeded = isError !== true;
  if (toolName === 'edit' && succeeded) return { lines: editLines(input, result) };
  if ((toolName === 'multiedit' || toolName === 'multi_edit') && succeeded && Array.isArray(input?.edits))
    return {
      lines: input.edits.reduce(
        (sum, edit) => sum + changedLines(field(edit, 'oldText', 'oldString', 'old_string'), field(edit, 'newText', 'newString', 'new_string')),
        0,
      ),
    };
  if (toolName === 'write' && succeeded) return { lines: changedLines(previous ?? '', field(input, 'content')) };
  if ((toolName === 'apply_patch' || toolName === 'patch') && succeeded)
    return { lines: patchLines(result?.details?.patch ?? field(input, 'patchText', 'patch', 'input')) };
  if (toolName === 'shell' || toolName === 'bash' || toolName === 'powershell') {
    const command = field(input, 'command', 'cmd');
    const exit = exitCode(result);
    const increments = {};
    if (isTestCommand(command) && exit !== undefined) increments.tests = 1;
    if (isCommitCommand(command) && exit === 0) increments.commits = 1;
    return increments;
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

export function closestGoal(goals) {
  if (!Array.isArray(goals)) return undefined;
  const active = goals.filter(goal => goal && goal.completed !== true && Number.isFinite(Number(goal.target)) && Number(goal.target) > 0);
  if (active.length === 0) return undefined;
  return active.sort((a, b) => {
    const ratio = Number(b.progress ?? 0) / Number(b.target) - Number(a.progress ?? 0) / Number(a.target);
    if (ratio !== 0) return ratio;
    return Number(a.target) - Number(a.progress ?? 0) - (Number(b.target) - Number(b.progress ?? 0));
  })[0];
}

export function formatGoalStatus(goals) {
  if (!Array.isArray(goals) || goals.length === 0) return 'Voyages';
  const goal = closestGoal(goals);
  if (!goal) return 'Voyages done';
  const progress = Number.isSafeInteger(goal.progress) ? goal.progress : 0;
  return `Voyages ${progress}/${goal.target} ${goal.metric}`;
}
