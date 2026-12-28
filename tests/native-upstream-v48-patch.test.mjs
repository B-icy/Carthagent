import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v48.patch';
const candidate = read(candidatePath);

test('v48 remains a staged upstream patch without moving the release pin', () => {
  const expected = '6009e43c94a0677faa7dd53cb777087612cd3cff889011ff68e6c2a419f13fa3';
  assert.equal(digest(candidate), expected);
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v48.md');
  for (const reference of [expected, 'https://github.com/anomalyco/opencode/pull/70267']) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    'bun test --cwd packages/core test/model-plugins.test.ts',
    'bun test --cwd packages/core test/tool-patch.test.ts test/tool-schema.test.ts',
    'bun test --cwd packages/cli test/acp/catalog.test.ts test/acp/content.test.ts test/acp/session.test.ts test/acp/translate.test.ts',
    'bun test --cwd packages/cli test/stats.test.ts test/standalone.test.ts',
    'bun test --cwd packages/tui test/prompt/stash-preview.test.ts',
    'bun test --cwd packages/core test/session-runner-tool-events.test.ts',
    'bun test --cwd packages/core test/tool-execute.test.ts',
    'bun test --cwd packages/ai test/provider/openai-compatible-chat.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
});
