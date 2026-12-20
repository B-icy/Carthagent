import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v44.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v43.patch');

test('v44 stages five upstream fixes without moving the release pin', () => {
  const expected = '3fa3cb2776fb795a1baaa24c9d905fa9ad97c7bc010097eedea552276c9ef8d1';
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
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/core test/session-runner-tool-events.test.ts',
    'bun test --cwd packages/core test/mcp.test.ts test/mcp-oauth.test.ts',
    'bun test --cwd packages/tui --timeout 30000 test/cli/tui/data.test.tsx',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/client/src/solid/data.ts',
    'packages/core/src/mcp/client.ts',
    'packages/core/src/mcp/oauth.ts',
    'packages/core/src/session/runner/publish-llm-event.ts',
    'packages/core/test/fixture/mcp-late-response.ts',
    'packages/core/test/mcp-oauth.test.ts',
    'packages/core/test/mcp.test.ts',
    'packages/core/test/session-runner-tool-events.test.ts',
    'packages/tui/test/cli/tui/data.test.tsx',
  ]);
  const markers = new Map([
    ['packages/client/src/solid/data.ts', 'if (list.length === 0 && !store.session.permission[sessionID]?.length) return'],
    ['packages/core/src/mcp/client.ts', 'Received a response for an unknown message ID:'],
    ['packages/core/src/mcp/oauth.ts', 'const tenantTemplate = (expected: string, received: string)'],
    ['packages/core/src/session/runner/publish-llm-event.ts', 'Publish the leading chunk now, then batch the chunks that follow.'],
    ['packages/core/test/fixture/mcp-late-response.ts', 'notifications/cancelled'],
    ['packages/core/test/mcp-oauth.test.ts', "accepts Entra's {tenantid} issuer template"],
    ['packages/core/test/mcp.test.ts', 'a late tool response after cancellation does not explain a later disconnect'],
    ['packages/core/test/session-runner-tool-events.test.ts', 'The leading chunk publishes without waiting for the interval'],
    ['packages/tui/test/cli/tui/data.test.tsx', 'wakes its readers only for sessions with something pending'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
