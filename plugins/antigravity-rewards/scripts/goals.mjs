// Client-reported Daily Goal counting. These counts are motivational, not
// proof of correctness, and never block or alter the user's coding session.

const MAX_METRIC = 100000;
export const DAILY_GOAL_METRICS = Object.freeze(['lines', 'tests', 'reviews', 'commits', 'tasks', 'verified', 'signins']);

export function emptyMetrics() {
  const result = {};
  for (const metric of DAILY_GOAL_METRICS) result[metric] = 0;
  return result;
}

const MAX_TEXT = 2_000_000;
export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

function bounded(value) {
  return typeof value === 'string' && value.length <= MAX_TEXT ? value : '';
}

function asLines(value) {
  const text = bounded(value).replace(/\r\n/g, '\n').replace(/\n$/, '');
  return text ? text.split('\n') : [];
}

export function lineCount(value) {
  return asLines(value).length;
}

export function changedLines(before, after) {
  if (before === after) return 0;
  const unmatched = new Map();
  for (const line of asLines(before)) unmatched.set(line, (unmatched.get(line) ?? 0) + 1);
  let additions = 0;
  for (const line of asLines(after)) {
    const available = unmatched.get(line) ?? 0;
    if (available > 0) unmatched.set(line, available - 1);
    else additions++;
  }
  const changed = additions + [...unmatched.values()].reduce((total, count) => total + count, 0);
  if (changed > 0) return changed;
  const beforeLines = asLines(before);
  const afterLines = asLines(after);
  if (
    beforeLines.join('\n') === afterLines.join('\n') &&
    typeof before === 'string' &&
    typeof after === 'string' &&
    before.endsWith('\n') !== after.endsWith('\n')
  )
    return 1;
  let moved = 0;
  for (let index = 0; index < Math.max(beforeLines.length, afterLines.length); index++) {
    if (beforeLines[index] !== afterLines[index]) moved++;
  }
  return moved;
}

const TEST_COMMAND =
  /(^|[\s;&|(])((npm|pnpm|yarn|bun)( run)? test(:[\w:-]+)?\b|npx (vitest|jest|playwright test|mocha)\b|node( (-r|--import|--require|--loader|--env-file(-if-exists)?)(=| )\S+| --(?!test)[\w-]+(=\S+)?)* --test\b|(vitest|jest|mocha|pytest|phpunit|rspec)\b|(python3?|uv run|poetry run) -m (pytest|unittest)\b|uv run pytest\b|go test\b|cargo (test|nextest)\b|dotnet test\b|mvn( -\S+)* (test|verify)\b|gradlew? (test|check)\b|make (test|check)\b|swift test\b|deno test\b|mix test\b|bundle exec (rspec|rake test)\b)/;
const COMMIT_COMMAND = /(^|[\s;&|(])git( -C \S+)?( -c \S+)* commit\b/;

export const isTestCommand = command => TEST_COMMAND.test(bounded(command));
export const isCommitCommand = command => COMMIT_COMMAND.test(bounded(command)) && !/\s--dry-run\b/.test(bounded(command));

function clamped(value) {
  return Number.isSafeInteger(value) && value > 0 ? Math.min(MAX_METRIC, value) : 0;
}

export function sanitizeMetrics(source) {
  const result = emptyMetrics();
  for (const metric of DAILY_GOAL_METRICS) result[metric] = clamped(source?.[metric]);
  return result;
}

export function readProgress(raw, day) {
  const metrics = raw && typeof raw === 'object' && raw.day === day ? sanitizeMetrics(raw.metrics) : emptyMetrics();
  return { day, metrics };
}

export function addProgress(state, increments, day) {
  const result = readProgress(state, day);
  for (const metric of DAILY_GOAL_METRICS) {
    const amount = increments?.[metric];
    if (Number.isSafeInteger(amount) && amount > 0) result.metrics[metric] = Math.min(MAX_METRIC, result.metrics[metric] + amount);
  }
  return result;
}

export function closestGoal(goals) {
  if (!Array.isArray(goals)) return undefined;
  return goals.reduce((best, goal) => {
    if (!goal || goal.completed || !Number.isFinite(goal.target) || goal.target <= 0) return best;
    const ratio = Math.min(1, (goal.progress ?? 0) / goal.target);
    const bestRatio = best ? Math.min(1, (best.progress ?? 0) / best.target) : -1;
    if (ratio > bestRatio || (ratio === bestRatio && (goal.progress ?? 0) > (best?.progress ?? -1))) return goal;
    return best;
  }, undefined);
}
