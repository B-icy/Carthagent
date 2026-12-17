import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v42.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v41.patch');

test('v42 remains a staged upstream patch without moving the release pin', () => {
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
  for (const suite of [
    'bun test --cwd packages/core test/vcs.test.ts',
    'bun test --cwd packages/core test/mcp.test.ts',
    'bun test --cwd packages/core test/plugin/supervisor-reload.test.ts',
    'bun test --cwd packages/tui test/theme/v2/paste-chip.test.ts',
    'bun test --cwd packages/tui test/ui/link.test.tsx',
  ]) {
    assert.ok(build.includes(suite), suite);
  }
});
