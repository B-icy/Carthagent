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
const REDIRECTION_OPERATORS = new Set(['<', '>', '>>', '>|', '<>', '>&', '<&', '<<<', '<<', '<<-', '&>', '&>>']);
const ASSIGNMENT_WORD = /^[A-Za-z_][A-Za-z0-9_]*=/;
const FILE_DESCRIPTOR = /^\d+$/;

function consumeHereDocBodies(command, start, queue) {
  let cursor = start;
  while (queue.length && cursor < command.length) {
    let end = cursor;
    while (end < command.length && command[end] !== '\n' && command[end] !== '\r') end++;
    const line = command.slice(cursor, end);
    const spec = queue[0];
    const content = spec.stripTabs ? line.replace(/^\t+/, '') : line;
    if (content === spec.delimiter) queue.shift();
    cursor = end + (command[end] === '\r' && command[end + 1] === '\n' ? 2 : 1);
  }
  return Math.min(cursor, command.length);
}

function redirectionOperator(command, index) {
  if (command[index] === '&') return command[index + 2] === '>' ? '&>>' : '&>';
  if (command[index] === '>') {
    if (command[index + 1] === '>') return '>>';
    if (command[index + 1] === '|') return '>|';
    if (command[index + 1] === '&') return '>&';
    return '>';
  }
  if (command[index + 1] !== '<') {
    if (command[index + 1] === '>') return '<>';
    if (command[index + 1] === '&') return '<&';
    return '<';
  }
  if (command[index + 2] === '<') return '<<<';
  if (command[index + 2] === '-') return '<<-';
  return '<<';
}

// Linear scan, tolerant of imperfect input: enough shell structure to identify
// command words without catastrophic regex backtracking. Bash uses backslash
// as its escape character; PowerShell uses backtick and treats backslashes as
// ordinary path characters. Here-document bodies are data, not shell commands.
export function shellWords(command, { shell = 'bash' } = {}) {
  const words = [];
  const hereDocs = [];
  let word = '';
  let started = false;
  let quote = null;
  let pendingHereDoc = null;
  const escape = shell === 'powershell' ? '`' : '\\';
  const flush = () => {
    if (started) {
      if (pendingHereDoc) {
        hereDocs.push({ delimiter: word, stripTabs: pendingHereDoc.stripTabs });
        pendingHereDoc = null;
      } else {
        words.push(word);
      }
    }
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
      if (hereDocs.length) index = consumeHereDocBodies(command, index + 1, hereDocs) - 1;
      continue;
    }
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    if (shell === 'powershell' && ch === '<' && command[index + 1] === '#') {
      flush();
      const end = command.indexOf('#>', index + 2);
      if (end === -1) break;
      index = end + 1;
      continue;
    }
    if (ch === '#' && !started) {
      while (index + 1 < command.length && command[index + 1] !== '\n' && command[index + 1] !== '\r') index++;
      continue;
    }
    if (shell !== 'powershell' && ch === '&' && command[index + 1] === '>') {
      flush();
      const operator = redirectionOperator(command, index);
      index += operator.length - 1;
      words.push(operator);
      continue;
    }
    if (SHELL_OPERATORS.has(ch)) {
      flush();
      words.push(ch);
      continue;
    }
    const powerShellBoundary = shell === 'powershell' && (started ? FILE_DESCRIPTOR.test(word) : true);
    if ((ch === '<' || ch === '>') && (shell !== 'powershell' || powerShellBoundary)) {
      flush();
      const operator = redirectionOperator(command, index);
      index += operator.length - 1;
      words.push(operator);
      if (shell !== 'powershell' && operator === '<<') pendingHereDoc = { stripTabs: false };
      if (shell !== 'powershell' && operator === '<<-') pendingHereDoc = { stripTabs: true };
      continue;
    }
    word += ch;
    started = true;
  }
  flush();
  return words;
}

function redirectionWidth(word) {
  if (!REDIRECTION_OPERATORS.has(word)) return 0;
  return word === '<<' || word === '<<-' ? 1 : 2;
}

function isFileDescriptorForRedirection(words, index) {
  return FILE_DESCRIPTOR.test(words[index]) && redirectionWidth(words[index + 1]) > 0;
}

function commandWordIndexes(words) {
  const indexes = [];
  let commandStart = true;
  let skip = 0;
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (SHELL_OPERATORS.has(word)) {
      commandStart = true;
      skip = 0;
      continue;
    }
    if (skip) {
      skip--;
      continue;
    }
    if (isFileDescriptorForRedirection(words, index)) continue;
    const width = redirectionWidth(word);
    if (width) {
      skip = width - 1;
      continue;
    }
    if (!commandStart || ASSIGNMENT_WORD.test(word)) continue;
    indexes.push(index);
    commandStart = false;
  }
  return indexes;
}

function skipRedirections(words, index) {
  let cursor = index;
  while (cursor < words.length) {
    if (isFileDescriptorForRedirection(words, cursor)) {
      cursor++;
      continue;
    }
    const width = redirectionWidth(words[cursor]);
    if (!width) return cursor;
    cursor += width;
  }
  return cursor;
}

function isGitCommitAt(words, index) {
  if (words[index] !== 'git') return false;
  let cursor = skipRedirections(words, index + 1);
  while (words[cursor] === '-C' || words[cursor] === '-c') {
    cursor = skipRedirections(words, cursor + 2);
  }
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
  const words = shellWords(command, options);
  for (const index of commandWordIndexes(words)) {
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
