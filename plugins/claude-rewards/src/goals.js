export const DAILY_GOAL_METRICS = Object.freeze(['lines', 'tests', 'reviews', 'commits', 'tasks', 'verified', 'signins']);
export const MAX_METRIC = 100000;

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export function emptyMetrics() {
  return Object.fromEntries(DAILY_GOAL_METRICS.map(metric => [metric, 0]));
}

function lines(value) {
  if (typeof value !== 'string' || value.length === 0) return [];
  const split = value.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n');
  if (split.at(-1) === '') split.pop();
  return split;
}

export function changedLines(before, after) {
  if (before === after) return 0;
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
  const changed = added + removed;
  if (changed > 0) return changed;
  const beforeLines = lines(before);
  const afterLines = lines(after);
  if (beforeLines.join('\n') === afterLines.join('\n') && before.endsWith('\n') !== after.endsWith('\n')) return 1;
  let moved = 0;
  for (let index = 0; index < Math.max(beforeLines.length, afterLines.length); index++) {
    if (beforeLines[index] !== afterLines[index]) moved++;
  }
  return moved;
}

const TEST_COMMAND =
  /(^|[\s;&|(])((npm|pnpm|yarn|bun)( run)? test(:[\w:-]+)?\b|npx (vitest|jest|playwright test|mocha)\b|node( (-r|--import|--require|--loader|--env-file(-if-exists)?)(=| )\S+| --(?!test)[\w-]+(=\S+)?)* --test\b|(vitest|jest|mocha|pytest|phpunit|rspec)\b|(python3?|uv run|poetry run) -m (pytest|unittest)\b|uv run pytest\b|go test\b|cargo (test|nextest)\b|dotnet test\b|mvn( -\S+)* (test|verify)\b|gradlew? (test|check)\b|make (test|check)\b|swift test\b|deno test\b|mix test\b|bundle exec (rspec|rake test)\b)/;
const SHELL_OPERATORS = new Set(['&', ';', '|', '(', ')']);
const ASSIGNMENT_WORD = /^[A-Za-z_][A-Za-z0-9_]*=/;

// Linear scan, tolerant of imperfect input: enough shell structure to identify
// command words without catastrophic regex backtracking. Bash uses backslash
// as its escape character; PowerShell uses backtick and treats backslashes as
// ordinary path characters.
export function shellWords(command, { shell = 'bash' } = {}) {
  const words = [];
  let word = '';
  let started = false;
  let quote = null;
  const escape = shell === 'powershell' ? '`' : '\\';
  const flush = () => {
    if (started) words.push(word);
    word = '';
    started = false;
  };
  for (let index = 0; index < command.length; index++) {
    const ch = command[index];
    if (quote) {
      started = true;
      if (ch === escape && quote === '"' && index + 1 < command.length) {
        const next = command[index + 1];
        if (shell === 'powershell' || next === '"' || next === '\\' || next === '$' || next === '`') {
          word += next;
          index++;
          continue;
        }
      }
      if (ch === quote) {
        if (shell === 'powershell' && command[index + 1] === quote) {
          word += ch;
          index++;
        } else {
          quote = null;
        }
      } else {
        word += ch;
      }
      continue;
    }
    if (ch === escape) {
      started = true;
      if (command[index + 1] === '\r' && command[index + 2] === '\n') {
        index += 2;
        continue;
      }
      if (command[index + 1] === '\n') {
        index++;
        continue;
      }
      if (index + 1 < command.length) {
        word += command[index + 1];
        index++;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      flush();
      if (ch === '\r' && command[index + 1] === '\n') index++;
      if (words.at(-1) !== ';') words.push(';');
      continue;
    }
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    if (SHELL_OPERATORS.has(ch)) {
      flush();
      words.push(ch);
      continue;
    }
    word += ch;
    started = true;
  }
  flush();
  return words;
}

function readHereDocDelimiter(line, operatorIndex) {
  let cursor = operatorIndex + 2;
  const stripTabs = line[cursor] === '-';
  if (stripTabs) cursor++;
  while (line[cursor] === ' ' || line[cursor] === '\t') cursor++;
  let delimiter = '';
  const quote = line[cursor];
  if (quote === '"' || quote === "'") {
    const end = line.indexOf(quote, cursor + 1);
    if (end === -1) return null;
    delimiter = line.slice(cursor + 1, end);
    cursor = end + 1;
  } else {
    while (cursor < line.length && !/[\s;&|()<>]/.test(line[cursor])) {
      if (line[cursor] === '\\' && cursor + 1 < line.length) {
        delimiter += line[cursor + 1];
        cursor += 2;
      } else {
        delimiter += line[cursor];
        cursor++;
      }
    }
  }
  return delimiter ? { delimiter, stripTabs, end: cursor } : null;
}

function hereDocDelimiters(line) {
  const delimiters = [];
  let quote = null;
  for (let index = 0; index < line.length; index++) {
    const ch = line[index];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"') index++;
      continue;
    }
    if (ch === '\\') {
      index++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (index === 0 || /\s/.test(line[index - 1]))) break;
    if (ch !== '<' || line[index + 1] !== '<' || line[index + 2] === '<') continue;
    const spec = readHereDocDelimiter(line, index);
    if (!spec) continue;
    delimiters.push(spec);
    index = spec.end - 1;
  }
  return delimiters;
}

// Here-document bodies are data, not shell commands. Remove them before the
// command-word scan while preserving shell text before and after the delimiter.
function stripHereDocumentBodies(command, shell) {
  if (shell === 'powershell' || !command.includes('<<')) return command;
  const parts = command.split(/(\r\n|\n|\r)/);
  const pending = [];
  let stripped = '';
  for (let index = 0; index < parts.length; index += 2) {
    const line = parts[index];
    const newline = parts[index + 1] ?? '';
    if (pending.length) {
      const spec = pending[0];
      const content = spec.stripTabs ? line.replace(/^\t+/, '') : line;
      if (content === spec.delimiter) pending.shift();
      continue;
    }
    stripped += line + newline;
    pending.push(...hereDocDelimiters(line));
  }
  return stripped;
}

function isCommandWord(words, index) {
  let cursor = index - 1;
  while (cursor >= 0 && ASSIGNMENT_WORD.test(words[cursor])) cursor--;
  return cursor < 0 || SHELL_OPERATORS.has(words[cursor]);
}

function isGitCommitAt(words, index) {
  if (words[index] !== 'git' || !isCommandWord(words, index)) return false;
  let cursor = index + 1;
  if (words[cursor] === '-C') cursor += 2;
  while (words[cursor] === '-c') cursor += 2;
  return words[cursor] === 'commit';
}
const DRY_RUN = /(^|\s)--dry-run(\s|$)/;
const PATCH_TOOLS = new Set(['apply_patch', 'applypatch', 'patch']);
const WRITE_TOOLS = new Set(['Write']);
const EDIT_TOOLS = new Set(['Edit', 'MultiEdit']);

export function isTestCommand(command) {
  return typeof command === 'string' && TEST_COMMAND.test(command);
}

export function isCommitCommand(command, options) {
  if (typeof command !== 'string' || DRY_RUN.test(command)) return false;
  const words = shellWords(stripHereDocumentBodies(command, options?.shell ?? 'bash'), options);
  for (let index = 0; index < words.length; index++) {
    if (isGitCommitAt(words, index)) return true;
  }
  return false;
}

export function isPatchTool(toolName) {
  return PATCH_TOOLS.has(String(toolName).toLowerCase());
}

export function isWriteTool(toolName) {
  return WRITE_TOOLS.has(toolName);
}

export function isEditTool(toolName) {
  return EDIT_TOOLS.has(toolName);
}

function countOccurrences(text, needle) {
  if (!needle) return 0;
  let count = 0;
  let index = 0;
  while ((index = text.indexOf(needle, index)) !== -1) {
    count++;
    index += needle.length;
  }
  return count;
}

function editChangedLines(input, previous) {
  if (typeof input.old_string !== 'string' || typeof input.new_string !== 'string') return 0;
  const diff = changedLines(input.old_string, input.new_string);
  if (!input.replace_all) return diff;
  const occurrences = typeof previous === 'string' ? countOccurrences(previous, input.old_string) : 1;
  return diff * Math.max(occurrences, 1);
}

function multiEditChangedLines(input, previous) {
  if (!Array.isArray(input.edits)) return 0;
  let total = 0;
  for (const edit of input.edits) {
    if (typeof edit?.old_string !== 'string' || typeof edit?.new_string !== 'string') continue;
    const diff = changedLines(edit.old_string, edit.new_string);
    if (edit.replace_all && typeof previous === 'string') {
      total += diff * Math.max(countOccurrences(previous, edit.old_string), 1);
    } else {
      total += diff;
    }
  }
  return total;
}

export function patchChangedLines(patch) {
  if (typeof patch !== 'string') return 0;
  let count = 0;
  for (const line of patch.split('\n')) {
    if ((line.startsWith('+') && !line.startsWith('+++')) || (line.startsWith('-') && !line.startsWith('---'))) count++;
  }
  return count;
}

export function editToolProgress(input, previous) {
  if (Array.isArray(input?.edits)) return multiEditChangedLines(input, previous);
  return editChangedLines(input ?? {}, previous);
}

export function writeToolProgress(input, previous) {
  return changedLines(previous ?? '', input?.content ?? '');
}

export function addProgress(state, increments, day) {
  const base = state && state.day === day ? state : { day, metrics: emptyMetrics() };
  const metrics = { ...emptyMetrics(), ...base.metrics };
  for (const [key, value] of Object.entries(increments ?? {})) {
    if (!DAILY_GOAL_METRICS.includes(key) || !Number.isSafeInteger(value) || value <= 0) continue;
    if (key === 'reviews' || key === 'verified') continue;
    metrics[key] = Math.min(MAX_METRIC, metrics[key] + value);
  }
  return { day, metrics };
}

export function metricsChanged(a, b) {
  return DAILY_GOAL_METRICS.some(metric => (a?.[metric] ?? 0) !== (b?.[metric] ?? 0));
}

export function closestGoal(goals) {
  const active = (Array.isArray(goals) ? goals : []).filter(goal => !goal.completed && Number.isFinite(goal.target) && goal.target > 0);
  if (active.length === 0) return null;
  active.sort((left, right) => {
    const leftRatio = (left.progress ?? 0) / left.target;
    const rightRatio = (right.progress ?? 0) / right.target;
    if (leftRatio !== rightRatio) return rightRatio - leftRatio;
    return left.target - (left.progress ?? 0) - (right.target - (right.progress ?? 0));
  });
  return active[0];
}
