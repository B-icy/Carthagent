import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v39.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v38.patch');

test('v39 stages eight upstream fixes without moving the release pin', () => {
  const expected = '8cfdf35c0bda099570eaf5cc77ed370ce5fffb3d3691249577f1d86793094e70';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'b3775c7d7621480ed7a48beee086e7ecb03187dbfaf0a26b5845c6aa300e8f90');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v39.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/69570',
    'https://github.com/anomalyco/opencode/pull/70182',
    'https://github.com/anomalyco/opencode/pull/70147',
    'https://github.com/anomalyco/opencode/pull/70192',
    'https://github.com/anomalyco/opencode/pull/70086',
    'https://github.com/anomalyco/opencode/pull/70027',
    'https://github.com/anomalyco/opencode/pull/70336',
    'https://github.com/anomalyco/opencode/pull/70177',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/core test/agent.test.ts test/config/agent.test.ts',
    'bun test --cwd packages/ai test/provider-package.test.ts',
    'bun test --cwd packages/ai test/provider/bedrock-converse.test.ts',
    'bun test --cwd packages/ai test/provider/openai-responses.test.ts',
    'bun test --cwd packages/ai test/provider/venice.test.ts',
    'bun test --cwd packages/ai test/provider/missing-tool-input.test.ts',
    'bun test --cwd packages/client test/service.test.ts',
    'bun test --cwd packages/cli test/config.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/ai/src/protocols/bedrock-converse.ts',
    'packages/ai/src/protocols/cohere-chat.ts',
    'packages/ai/src/protocols/mistral-chat.ts',
    'packages/ai/src/protocols/openai-responses.ts',
    'packages/ai/src/protocols/venice-chat.ts',
    'packages/ai/src/providers/amazon-bedrock.ts',
    'packages/ai/test/provider-package.test.ts',
    'packages/ai/test/provider/bedrock-converse.test.ts',
    'packages/ai/test/provider/missing-tool-input.test.ts',
    'packages/ai/test/provider/openai-responses.test.ts',
    'packages/ai/test/provider/venice.test.ts',
    'packages/cli/script/postinstall.mjs',
    'packages/cli/src/config/config.ts',
    'packages/cli/src/config/migrate.ts',
    'packages/cli/test/config.test.ts',
    'packages/client/src/service-contender.ts',
    'packages/client/test/service.test.ts',
    'packages/core/src/plugin/agent.ts',
  ]);
  const markers = new Map([
    ['packages/core/src/plugin/agent.ts', 'Read-only search agent for broad searches'],
    ['packages/ai/src/providers/amazon-bedrock.ts', 'configuredApiKey ?? undefined'],
    ['packages/ai/test/provider-package.test.ts', 'treats a null Bedrock API key as omitted'],
    ['packages/ai/src/protocols/bedrock-converse.ts', 'if (text.trim().length === 0) return []'],
    ['packages/ai/test/provider/bedrock-converse.test.ts', 'drops whitespace-only text blocks across system, user, and assistant messages'],
    ['packages/ai/src/protocols/cohere-chat.ts', 'part.input === undefined ? {} : part.input'],
    ['packages/ai/src/protocols/mistral-chat.ts', 'part.input === undefined ? {} : part.input'],
    ['packages/ai/test/provider/missing-tool-input.test.ts', 'for (const route of [MistralChat.route, CohereChat.route])'],
    ['packages/ai/src/protocols/openai-responses.ts', 'OpenAI Responses returned a malformed image_generation_call item'],
    ['packages/ai/test/provider/openai-responses.test.ts', 'fails with AIError instead of dying on a malformed image_generation_call result'],
    ['packages/ai/src/protocols/venice-chat.ts', 'request.toolChoice?.disableParallelToolUse === true ? false : undefined'],
    ['packages/ai/test/provider/venice.test.ts', 'providerOptions.parallelToolCalls is omitted'],
    ['packages/cli/script/postinstall.mjs', 'missingCpuFeatures'],
    ['packages/client/src/service-contender.ts', 'windowsIllegalInstruction'],
    ['packages/client/test/service.test.ts', 'points an illegal instruction at the CPU requirements'],
    ['packages/cli/src/config/config.ts', 'let last = merge(content)'],
    ['packages/cli/src/config/migrate.ts', 'fs.exists(input.file))'],
    ['packages/cli/test/config.test.ts', 'keeps the last good config during a partial save and applies the next valid edit'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
