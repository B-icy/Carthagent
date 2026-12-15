import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v41.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v40.patch');

test('v41 stages seven upstream fixes without moving the release pin', () => {
  const expected = 'd7e9bca0da1b810d36fc4b4e72952094fc7342cb7ce00021a05b8c0e3c4a4ebd';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'd219bf47405551ae84828c91d5e5fca0b9298debcf609c45941465cfca6dcfc5');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v41.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/70997',
    'https://github.com/anomalyco/opencode/pull/71150',
    'https://github.com/anomalyco/opencode/pull/71300',
    'https://github.com/anomalyco/opencode/pull/71301',
    'https://github.com/anomalyco/opencode/pull/71304',
    'https://github.com/anomalyco/opencode/pull/71322',
    'https://github.com/anomalyco/opencode/pull/71333',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/core test/session-stats.test.ts',
    'bun test --cwd packages/core test/session-system-prompt.test.ts',
    'bun test --cwd packages/core test/plugin/plan.test.ts',
    'bun test --cwd packages/core test/tool-question.test.ts',
    'bun test --cwd packages/core test/tool-opencode.test.ts',
    'bun test --cwd packages/tui test/util/tool-display.test.ts',
    'bun test --cwd packages/tui test/cli/tui/inline-tool-wrap-snapshot.test.tsx',
    'bun test --cwd packages/tui --timeout 30000 test/cli/tui/dialog-integration.test.tsx',
    'bun test --cwd packages/tui --timeout 30000 test/continue-startup.test.tsx',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/cli/src/commands/handlers/stats.ts',
    'packages/core/src/plugin/plan.ts',
    'packages/core/src/plugin/system-prompt/trinity.txt',
    'packages/core/src/session/stats.ts',
    'packages/core/src/session/system-prompt.ts',
    'packages/core/src/tool/plugin/opencode.ts',
    'packages/core/src/tool/plugin/question.ts',
    'packages/core/test/plugin/plan.test.ts',
    'packages/core/test/session-stats.test.ts',
    'packages/core/test/session-system-prompt.test.ts',
    'packages/core/test/tool-opencode.test.ts',
    'packages/core/test/tool-question.test.ts',
    'packages/server/src/handlers/integration.ts',
    'packages/tui/src/app.tsx',
    'packages/tui/src/component/dialog-integration.tsx',
    'packages/tui/src/component/prompt/index.tsx',
    'packages/tui/src/component/startup-loading.tsx',
    'packages/tui/src/context/args.tsx',
    'packages/tui/src/routes/home.tsx',
    'packages/tui/src/routes/session/index.tsx',
    'packages/tui/src/util/tool-display.ts',
    'packages/tui/test/cli/tui/inline-tool-wrap-snapshot.test.tsx',
    'packages/tui/test/continue-startup.test.tsx',
    'packages/tui/test/util/tool-display.test.ts',
  ]);
  const markers = new Map([
    ['packages/cli/src/commands/handlers/stats.ts', 'Option.getOrUndefined(input.project) || undefined'],
    ['packages/core/src/plugin/plan.ts', 'Share and discuss the plan in the conversation'],
    ['packages/core/src/plugin/system-prompt/trinity.txt', '${OPENCODE_TOOL_GUIDANCE}'],
    ['packages/core/src/session/stats.ts', 'const projectID = input.projectID || undefined'],
    ['packages/core/src/session/system-prompt.ts', 'use the `question` tool instead of asking in plain text'],
    ['packages/core/src/tool/plugin/opencode.ts', 'ctx.worktree.refresh({ projectID })'],
    ['packages/core/src/tool/plugin/question.ts', 'whether before starting, while working, or at the end of a turn'],
    ['packages/core/test/plugin/plan.test.ts', 'not.toContain("directly in the conversation")'],
    ['packages/core/test/session-stats.test.ts', 'treats an empty projectID like an omitted project'],
    ['packages/core/test/session-system-prompt.test.ts', 'renders question guidance only when the question tool is available'],
    ['packages/core/test/tool-opencode.test.ts', 'External git worktree changes are reconciled on list in both directions'],
    ['packages/core/test/tool-question.test.ts', 'not.toContain("during execution")'],
    ['packages/tui/src/app.tsx', 'const [resolving, setResolving]'],
    ['packages/tui/src/component/dialog-integration.tsx', 'The attempt outlives its integration'],
    ['packages/tui/src/component/prompt/index.tsx', 'input?.plainText === "" && input.visualCursor.offset === 0'],
    ['packages/tui/src/component/startup-loading.tsx', 'label?: () => string'],
    ['packages/tui/src/context/args.tsx', 'takePrompt()'],
    ['packages/tui/src/routes/home.tsx', 'const [startup, setStartup] = createSignal<string>()'],
    ['packages/tui/src/routes/session/index.tsx', 'ExecuteCallSummaryRow'],
    ['packages/tui/src/util/tool-display.ts', 'fitExecuteCallSummary'],
    ['packages/tui/test/cli/tui/inline-tool-wrap-snapshot.test.tsx', 'hostname priority across widths'],
    ['packages/tui/test/continue-startup.test.tsx', 'drainImmediateWork'],
    ['packages/tui/test/util/tool-display.test.ts', 'elides userinfo to keep the hostname'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
  const integration = after.get('packages/server/src/handlers/integration.ts');
  assert.equal((integration.match(/^-          if \(!\(yield\* service\.get\(ctx\.params\.integrationID\)\)\)/gm) ?? []).length, 3);
});
