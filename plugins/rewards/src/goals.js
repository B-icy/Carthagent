import { changedLines, isCommitCommand, isTestCommand, patchLines } from '@carthagent/voyages-rewards-core/goal-utils';

export {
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

export const METRIC_UNITS = Object.freeze({
  lines: ['line', 'lines'],
  tests: ['test run', 'test runs'],
  reviews: ['review', 'reviews'],
  commits: ['commit', 'commits'],
  tasks: ['task', 'tasks'],
  verified: ['verified task', 'verified tasks'],
  signins: ['sign-in', 'sign-ins'],
});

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
  for (const value of [result?.output?.exit, result?.output?.exitCode, result?.metadata?.exit]) {
    if (Number.isSafeInteger(value)) return value;
  }
  return undefined;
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
