// Daily goals: simple everyday habits ("change 20 lines", "run your tests", "run
// a review") counted locally from the user's own ctg sessions. Pure helpers only;
// the server module owns hooks, storage and syncing. Counts are motivation, not
// verification: they are deliberately simple and never block or alter a tool call.

import {
  addProgress,
  changedLines,
  DAILY_GOAL_METRICS,
  emptyMetrics,
  isCommitCommand,
  isTestCommand,
  patchLines,
  readProgress,
  utcDay,
} from '@carthagent/voyages-rewards-core/goal-utils';

export { addProgress, changedLines, DAILY_GOAL_METRICS, emptyMetrics, isCommitCommand, isTestCommand, patchLines, readProgress, utcDay };

export const METRIC_UNITS = Object.freeze({
  lines: ['line', 'lines'],
  tests: ['test run', 'test runs'],
  reviews: ['review', 'reviews'],
  commits: ['commit', 'commits'],
  tasks: ['task', 'tasks'],
  verified: ['verified task', 'verified tasks'],
});

const name = tool => String(tool ?? '').replace(/^carthagent[._]/, '');
const field = (input, ...keys) => {
  for (const key of keys) if (typeof input?.[key] === 'string') return input[key];
  return undefined;
};

/**
 * Metric increments for one finished tool call. `previous` is the file's text before a
 * whole-file write (when the caller captured it). Failed calls count nothing, except a
 * failing test run: running the tests is the habit, not passing them.
 */
export function toolGoalProgress({ tool, input, status, previous }) {
  const t = name(tool);
  const completed = status === 'completed';
  if (t === 'edit' && completed) return { lines: changedLines(field(input, 'oldString', 'old_string'), field(input, 'newString', 'new_string')) };
  if (t === 'multiedit' && completed && Array.isArray(input?.edits))
    return { lines: input.edits.reduce((sum, e) => sum + changedLines(field(e, 'oldString', 'old_string'), field(e, 'newString', 'new_string')), 0) };
  if (t === 'write' && completed) return { lines: changedLines(previous ?? '', field(input, 'content')) };
  if ((t === 'apply_patch' || t === 'patch') && completed) return { lines: patchLines(field(input, 'patchText', 'patch', 'input')) };
  if (t === 'shell' || t === 'bash') {
    const command = field(input, 'command', 'cmd');
    if (isTestCommand(command) && (completed || status === 'error')) return { tests: 1 };
    if (isCommitCommand(command) && completed) return { commits: 1 };
    return {};
  }
  if (t === 'delivery_check' && (completed || status === 'error')) return { tests: 1 };
  if (t === 'delivery_review' && completed) return { reviews: 1 };
  if (t === 'delivery_finish' && completed && input?.status === 'verified') return { verified: 1 };
  return {};
}

/** "12/20 lines" or "1 review". */
export function goalProgressLabel(goal) {
  const [one, many] = METRIC_UNITS[goal.metric] ?? ['', ''];
  const shown = Math.min(goal.progress, goal.target);
  return goal.target === 1 ? (goal.completed ? `1 ${one}` : `0/1 ${one}`) : `${shown}/${goal.target} ${many}`;
}

/** A fixed-width text progress bar. */
export function goalBar(goal, width = 12) {
  const filled = goal.completed ? width : Math.max(0, Math.min(width, Math.floor((width * goal.progress) / goal.target)));
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

/** Show the larger of the server's stored progress and today's local count. */
export function mergeGoals(goals, local) {
  return goals.map(goal => {
    const progress = Math.min(goal.target, Math.max(goal.progress, local?.metrics?.[goal.metric] ?? 0));
    return { ...goal, progress, completed: goal.completed || progress >= goal.target };
  });
}

export function goalsReset(endsAt, now = Date.now()) {
  const minutes = Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 60000));
  return minutes === 0 ? 'Resetting…' : `New goals in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

// Signed-out preview: real normal-tier goals from the Cloud catalogue
// (Carthagent-Backend lib/voyages/daily-goals.mjs), labelled as examples.
// Never shown as progress: there is no account to count against.
export const SAMPLE_GOALS = Object.freeze([
  Object.freeze({ id: 'verified-1', title: 'Finish a verified Ship task', coins: 10, xp: 50 }),
  Object.freeze({ id: 'tests-1', title: 'Run your tests', coins: 10, xp: 50 }),
  Object.freeze({ id: 'commits-1', title: 'Make a commit', coins: 10, xp: 50 }),
]);

/** True when a daily-goals error code means "no Cloud sign-in" rather than an outage. */
export const signInNeeded = code => /auth|credential|token|unauthorized/.test(String(code || ''));

/** "Bigger" / "Stretch" badge for goals that rolled a larger target and reward. */
export function goalTierLabel(goal) {
  return goal?.tier === 'stretch' ? 'Stretch' : goal?.tier === 'bigger' ? 'Bigger' : '';
}

export function completionMessage(goal) {
  const tier = goalTierLabel(goal);
  return `${tier ? `${tier} goal` : 'Daily goal'} done: ${goal.title} · +${goal.coins} coins, +${goal.xp} XP`;
}
