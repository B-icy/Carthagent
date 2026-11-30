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
