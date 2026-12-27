import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v47.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v46.patch');

test('v47 remains a staged upstream patch without moving the release pin', () => {
  const expected = '7d6ac8e6291b64dc627f5617a5691f2fd54cb1b9177a43d1c37aa7b635dc5d59';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'fc42a89397c7a7c429a8305eaf5277f6a2799a847f18748fa86a4faee8afa50a');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v47.md');
  for (const reference of [expected, 'https://github.com/anomalyco/opencode/pull/76194']) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    'bun test --cwd packages/core test/shell.test.ts',
    'bun test --cwd packages/schema test/schema.test.ts',
    'bun test --cwd packages/tui test/context/session-tabs.test.tsx',
    'bun test --cwd packages/core test/model-resolver.test.ts test/aisdk.test.ts',
    'bun test --cwd packages/cli src/commands/handlers/api.test.ts',
    'bun test --cwd packages/ai test/provider-error.test.ts',
    'bun test --cwd packages/ai test/json.test.ts test/provider/anthropic-messages.test.ts',
    'bun test --cwd packages/core test/mcp-transient.test.ts',
    'bun test --cwd packages/core test/environment.test.ts',
    'bun test --cwd packages/plugin test/host.test.ts',
    'bun test --cwd packages/tui test/prompt/history-provider.test.tsx',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
});
