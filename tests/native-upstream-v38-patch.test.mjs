import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v38.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v37.patch');

test('v38 carries upstream fixes and cross-platform prebuild repairs without moving the release pin', () => {
  const expected = 'b3775c7d7621480ed7a48beee086e7ecb03187dbfaf0a26b5845c6aa300e8f90';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '7d33592e7f644bc167930e16933ffb84aac08c1c7cd415bba39afb3bcacfb38e');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v38.md');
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
    ['packages/tui/src/component/dialog-error-details.tsx', 'DIALOG_INSET * 2 - 2'],
    ['packages/tui/src/component/dialog-shell-output.tsx', 'dimensions().width < 60 ? `code ${info().exit}`'],
    ['packages/tui/test/component/dialog-error-details.test.tsx', 'line.replace(/[│┌┐└┘─\\s]/g, "")'],
    ['packages/tui/test/new-session-id.test.tsx', 'frame.includes("0 folders")'],
    ['packages/client/test/service-contender-pool.test.ts', 'detached: true, windowsHide: true'],
    ['packages/core/test/tool-shell.test.ts', 'Effect.timeout(Duration.seconds(15))'],
    ['packages/tui/src/context/folder-browser.ts', 'return value && windowsPath(value) ? path.win32 : path.posix'],
    ['packages/tui/src/context/folder-browser.ts', 'return pathsFor(base, input.home).resolve(base, value || ".")'],
    ['packages/tui/test/sidebar/folder-browser.test.ts', 'path operations follow the server path style rather than the client host'],
    ['packages/tui/test/sidebar/folder-browser.test.ts', 'expect(windows.browser.state.directory).toBe("D:\\\\deep")'],
    ['packages/tui/test/sidebar/new-session-flow.test.tsx', 'path.posix.join(logicalScratch, "empty project")'],
    ['packages/tui/test/sidebar/new-session-flow.test.tsx', 'const logical = (value: string | null) => (value === process.cwd() ? launch : value)'],
    ['packages/tui/test/sidebar/folder-switch-onboarding.test.tsx', 'path.posix.join("/tmp/opencode-folder-switch", name)'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
