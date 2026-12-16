import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v42.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v41.patch');

test('v42 stages five upstream fixes without moving the release pin', () => {
  const expected = '8ccc60f6806ac76bd95fb7899560da1cd7e14c9302fa396ca5d845f411bc95c6';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'd7e9bca0da1b810d36fc4b4e72952094fc7342cb7ce00021a05b8c0e3c4a4ebd');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v42.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/70516',
    'https://github.com/anomalyco/opencode/pull/71382',
    'https://github.com/anomalyco/opencode/pull/71425',
    'https://github.com/anomalyco/opencode/pull/71399',
    'https://github.com/anomalyco/opencode/pull/70223',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/core test/vcs.test.ts',
    'bun test --cwd packages/core test/mcp.test.ts',
    'bun test --cwd packages/core test/plugin/supervisor-reload.test.ts',
    'bun test --cwd packages/tui test/theme/v2/paste-chip.test.ts',
    'bun test --cwd packages/tui test/ui/link.test.tsx',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/core/src/config/plugin/source.ts',
    'packages/core/src/tool/mcp.ts',
    'packages/core/src/vcs/patch.ts',
    'packages/core/test/plugin/supervisor-reload.test.ts',
    'packages/core/test/vcs.test.ts',
    'packages/theme/src/tui/color.ts',
    'packages/theme/src/tui/index.ts',
    'packages/theme/src/tui/syntax.ts',
    'packages/tui/src/routes/session/index.tsx',
    'packages/tui/src/ui/link.tsx',
    'packages/tui/test/theme/v2/paste-chip.test.ts',
  ]);
  const markers = new Map([
    ['packages/core/src/config/plugin/source.ts', 'shadowNestedWorktree'],
    ['packages/core/src/tool/mcp.ts', 'context.callIndex !== undefined || !text'],
    ['packages/core/src/vcs/patch.ts', 'PATCH_CONTEXT_LINES = 1_000_000'],
    ['packages/core/test/plugin/supervisor-reload.test.ts', 'prefers nested git worktree plugins'],
    ['packages/core/test/vcs.test.ts', 'emits a file once when changes are far apart'],
    ['packages/theme/src/tui/color.ts', 'WCAG contrast ratio between two colors'],
    ['packages/theme/src/tui/index.ts', 'contrast, rgbToOklch'],
    ['packages/theme/src/tui/syntax.ts', 'readableOn(feedback.warning.base'],
    ['packages/tui/src/routes/session/index.tsx', 'keymap.dispatch("session.background")'],
    ['packages/tui/src/ui/link.tsx', 'export function plainClick'],
    ['packages/tui/test/theme/v2/paste-chip.test.ts', 'the system theme draws a readable paste chip'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
