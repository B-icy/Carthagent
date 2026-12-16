import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v41.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v40.patch');

test('v41 remains a staged upstream patch without moving the release pin', () => {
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
  for (const suite of [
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
    assert.ok(build.includes(suite), suite);
  }
});
