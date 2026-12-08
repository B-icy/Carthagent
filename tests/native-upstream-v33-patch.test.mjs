import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v33.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v32.patch');

test('v33 stages seven upstream fixes without moving the release pin', () => {
  const expected = '3d395b81e04d0ec0a8c59e698313a11591434df5d2ee83bf78cee2fa1153b7c1';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '5f7fc28e1faffacb0d752726cbfab7508854dd501805095655bd3a5e1e89f67e');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v33.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/68827',
    'https://github.com/anomalyco/opencode/pull/69149',
    'https://github.com/anomalyco/opencode/pull/68947',
    'https://github.com/anomalyco/opencode/pull/68950',
    'https://github.com/anomalyco/opencode/pull/69017',
    'https://github.com/anomalyco/opencode/pull/69148',
    'https://github.com/anomalyco/opencode/pull/68824',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/ai test/provider/cloudflare.test.ts',
    'bun test --cwd packages/core test/plugin.test.ts',
    'bun test --cwd packages/core test/github-copilot/models.test.ts',
    'bun test --cwd packages/core test/plugin/provider-github-copilot.test.ts',
    'bun test --cwd packages/core test/session-runner-recorded.test.ts',
    'bun test --cwd packages/core test/session-system-prompt.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const after = sections(candidate);
  const markers = new Map([
    ['packages/plugin/src/promise/adapter.ts', 'Effect.tryPromise({ try: () => input.authorize(answer), catch: (error) => error })'],
    ['packages/core/test/plugin.test.ts', 'a rejected Promise plugin OAuth authorize or refresh fails with its authorization error'],
    ['packages/ai/src/provider-error.ts', 'codes.includes("user_request_timeout")'],
    ['packages/ai/test/provider-error.test.ts', "classifies Copilot's 408 user_request_timeout as payload-too-large"],
    ['packages/core/src/plugin/system-prompt/gpt.txt', 'Run independent tool calls in parallel. They run at the same time'],
    ['packages/core/src/session/runner/prompt/system.txt', 'Run independent tool calls in parallel. They run at the same time'],
    ['packages/core/src/codemode/tool.ts', 'start independent calls together with `Promise.allSettled`, and run dependent steps in order'],
    ['packages/ai/src/protocols/openai-chat.ts', 'return options.requireAssistantContent ? "" : null'],
    ['packages/ai/src/schema/options.ts', 'requireAssistantContent: Schema.optional(Schema.Boolean)'],
    ['packages/ai/src/providers/cloudflare-workers-ai.ts', 'compatibility: { requireAssistantContent: true }'],
    ['packages/ai/test/provider/cloudflare.test.ts', 'replays tool-call-only assistant messages with empty content'],
    ['packages/core/src/github-copilot/models.ts', 'endpoint !== "chat"'],
    ['packages/core/src/plugin/provider/github-copilot.ts', 'model.capabilities.input.filter((item) => item !== "pdf")'],
    ['packages/core/test/github-copilot/models.test.ts', 'offers PDF input only on the Copilot APIs that accept PDF parts'],
    ['packages/core/src/session/runner/step.ts', 'isPayloadTooLargeFailure(overflow)'],
    ['packages/core/test/session-runner.test.ts', 'compacts after the provider rejects the request as payload too large'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
