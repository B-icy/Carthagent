import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v40.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v39.patch');

test('v40 remains a staged upstream patch without moving the release pin', () => {
  const expected = 'd219bf47405551ae84828c91d5e5fca0b9298debcf609c45941465cfca6dcfc5';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '8cfdf35c0bda099570eaf5cc77ed370ce5fffb3d3691249577f1d86793094e70');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v40.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/70871',
    'https://github.com/anomalyco/opencode/pull/70887',
    'https://github.com/anomalyco/opencode/pull/70866',
    'https://github.com/anomalyco/opencode/pull/70867',
    'https://github.com/anomalyco/opencode/pull/70870',
    'https://github.com/anomalyco/opencode/pull/70891',
    'https://github.com/anomalyco/opencode/pull/70874',
    'https://github.com/anomalyco/opencode/pull/70869',
    'https://github.com/anomalyco/opencode/pull/70892',
    'https://github.com/anomalyco/opencode/pull/70879',
    'https://github.com/anomalyco/opencode/pull/70710',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const suite of [
    'bun test --cwd packages/core test/session-stats.test.ts',
    'bun test --cwd packages/core test/tool-search.test.ts',
    'bun test --cwd packages/core test/ripgrep.test.ts',
    'bun test --cwd packages/core test/job.test.ts',
    'bun test --cwd packages/core test/session-store.test.ts',
    'bun test --cwd packages/core test/session-projector.test.ts',
    'bun test --cwd packages/core test/v1-migration.test.ts',
    'test/plugin/session-remove.test.ts',
    'bun test --cwd packages/core test/plugin/websearch.test.ts test/tool-websearch.test.ts',
  ]) {
    assert.ok(build.includes(suite), suite);
  }
});
