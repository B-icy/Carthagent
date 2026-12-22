import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v45.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v44.patch');

test('v45 remains a staged upstream patch without moving the release pin', () => {
  const expected = 'cbf50c8891545b1255397e7722b1f70651796f92946b9e7488d3e9e94fef5552';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'e84c18e72f203b751606f1e6bc191f44c13de31c7077ae87c4e88d7160ec996b');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v45.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/74399',
    'https://github.com/anomalyco/opencode/pull/74387',
    'https://github.com/anomalyco/opencode/pull/74381',
    'https://github.com/anomalyco/opencode/pull/74368',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    'bun test --cwd packages/schema test/identifier.test.ts',
    'bun test --cwd packages/ai test/provider/openai-chat.test.ts',
    'bun test --cwd packages/tui test/mini/footer.test.ts test/mini/scrollback.surface.test.ts test/mini/stream-v2.transport.test.ts',
    'bun test --cwd packages/core test/mcp.test.ts test/mcp-oauth.test.ts',
    'bun test --cwd packages/core test/integration.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
});
