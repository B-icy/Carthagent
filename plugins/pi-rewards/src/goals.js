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
