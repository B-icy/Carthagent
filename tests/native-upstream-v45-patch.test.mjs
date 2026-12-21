import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v45.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v44.patch');

test('v45 stages four upstream fixes without moving the release pin', () => {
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
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/schema test/identifier.test.ts',
    'bun test --cwd packages/ai test/provider/openai-chat.test.ts',
    'bun test --cwd packages/tui test/mini/footer.test.ts test/mini/scrollback.surface.test.ts test/mini/stream-v2.transport.test.ts',
    'bun test --cwd packages/core test/mcp.test.ts test/mcp-oauth.test.ts',
    'bun test --cwd packages/core test/integration.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/ai/src/protocols/openai-chat.ts',
    'packages/ai/test/provider/openai-chat.test.ts',
    'packages/core/src/credential.ts',
    'packages/core/src/integration.ts',
    'packages/core/src/mcp/oauth.ts',
    'packages/core/test/integration.test.ts',
    'packages/core/test/mcp-oauth.test.ts',
    'packages/schema/src/identifier.ts',
    'packages/schema/test/identifier.test.ts',
    'packages/tui/src/mini/footer.ts',
    'packages/tui/src/mini/scrollback.surface.ts',
    'packages/tui/src/mini/stream-v2.transport.ts',
    'packages/tui/test/mini/footer.test.ts',
    'packages/tui/test/mini/scrollback.surface.test.ts',
    'packages/tui/test/mini/stream-v2.transport.test.ts',
  ]);
  const markers = new Map([
    ['packages/ai/src/protocols/openai-chat.ts', 'toolIndexAliases'],
    ['packages/ai/test/provider/openai-chat.test.ts', 'keeps parallel calls apart when each new id reuses index 0'],
    ['packages/core/src/credential.ts', 'isInvalidated'],
    ['packages/core/src/integration.ts', 'Any sign-in replaces the accounts a refused refresh left unusable'],
    ['packages/core/src/mcp/oauth.ts', 'decodeMisnamedError'],
    ['packages/core/test/integration.test.ts', 'replaces invalidated credentials with a new sign-in'],
    ['packages/core/test/mcp-oauth.test.ts', 'names invalid_grant in code'],
    ['packages/schema/src/identifier.ts', 'lastTime'],
    ['packages/schema/test/identifier.test.ts', '4096'],
    ['packages/tui/src/mini/footer.ts', 'commit.shell'],
    ['packages/tui/src/mini/scrollback.surface.ts', 'pendingSpacerRows'],
    ['packages/tui/src/mini/stream-v2.transport.ts', 'quietRendered'],
    ['packages/tui/test/mini/footer.test.ts', 'echo hi'],
    ['packages/tui/test/mini/scrollback.surface.test.ts', 'full width for its first line'],
    ['packages/tui/test/mini/stream-v2.transport.test.ts', 'keeps replay-disabled quiet history'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
