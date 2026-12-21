import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v44.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v43.patch');

test('v44 remains a staged upstream patch without moving the release pin', () => {
  const expected = 'e84c18e72f203b751606f1e6bc191f44c13de31c7077ae87c4e88d7160ec996b';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '52b137721061e240c7152c31193c3677997031b24362bd009c74add8c86738d5');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v44.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/72486',
    'https://github.com/anomalyco/opencode/pull/72910',
    'https://github.com/anomalyco/opencode/pull/72293',
    'https://github.com/anomalyco/opencode/pull/72662',
    'https://github.com/anomalyco/opencode/pull/64886',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const suite of [
    'bun test --cwd packages/core test/session-runner-tool-events.test.ts',
    'bun test --cwd packages/core test/mcp.test.ts test/mcp-oauth.test.ts',
    'bun test --cwd packages/tui --timeout 30000 test/cli/tui/data.test.tsx',
  ]) {
    assert.ok(build.includes(suite), suite);
  }
});
