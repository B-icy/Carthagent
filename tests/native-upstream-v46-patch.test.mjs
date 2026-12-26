import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v46.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v45.patch');

test('v46 remains a staged upstream patch without moving the release pin', () => {
  const expected = 'fc42a89397c7a7c429a8305eaf5277f6a2799a847f18748fa86a4faee8afa50a';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'cbf50c8891545b1255397e7722b1f70651796f92946b9e7488d3e9e94fef5552');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v46.md');
  for (const reference of [expected, 'https://github.com/anomalyco/opencode/pull/70395']) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    'bun test --cwd packages/core test/config/command.test.ts test/config/markdown.test.ts test/config/normalization.test.ts',
    'bun test --cwd packages/core test/tool-read.test.ts test/tool-webfetch.test.ts test/provider.test.ts test/filesystem/search.test.ts',
    'bun test --cwd packages/core --test-name-pattern "title" test/session-runner.test.ts',
    'bun test --cwd packages/cli test/acp/permission.test.ts test/acp/prompt.test.ts',
    'bun test --cwd packages/tui test/mini/footer.view.test.tsx test/config-update.test.tsx',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
});
