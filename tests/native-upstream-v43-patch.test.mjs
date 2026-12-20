import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v43.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v42.patch');

test('v43 remains a staged upstream patch without moving the release pin', () => {
  const expected = '52b137721061e240c7152c31193c3677997031b24362bd009c74add8c86738d5';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '8ccc60f6806ac76bd95fb7899560da1cd7e14c9302fa396ca5d845f411bc95c6');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v43.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/72170',
    'https://github.com/anomalyco/opencode/pull/72231',
    'https://github.com/anomalyco/opencode/pull/71748',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const suite of [
    'bun test --cwd packages/core test/permission.test.ts',
    'bun test --cwd packages/core test/session-revert.test.ts',
    'bun test --cwd packages/core --test-name-pattern "SessionRevert operations" test/session-owned.test.ts',
    'bun test --cwd packages/core test/session-step.test.ts',
    'bun test --cwd packages/server test/persistent-pty.test.ts',
  ]) {
    assert.ok(build.includes(suite), suite);
  }
});
