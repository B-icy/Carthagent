import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v48.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v47.patch');

test('v48 stages nineteen upstream fixes without moving the release pin', () => {
  const expected = 'b39e54d1a4814ebe5405be61d241789c2d2698d30cfb97f78a1c416aeca07f26';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '7d6ac8e6291b64dc627f5617a5691f2fd54cb1b9177a43d1c37aa7b635dc5d59');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v48.md');
  for (const reference of [
    expected,
    ...[
      '76493',
      '68571',
      '71829',
      '69760',
      '76368',
      '68594',
      '68589',
      '68734',
      '67988',
      '75697',
      '76605',
      '71015',
      '76172',
      '74440',
      '68550',
      '76601',
      '72487',
      '70767',
      '70267',
    ].map(id => `https://github.com/anomalyco/opencode/pull/${id}`),
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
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
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/ai/src/protocols/openai-chat.ts',
    'packages/ai/src/protocols/venice-chat.ts',
    'packages/ai/test/provider/openai-compatible-chat.test.ts',
    'packages/cli/src/acp/catalog.ts',
    'packages/cli/src/acp/config-option.ts',
    'packages/cli/src/acp/content.ts',
    'packages/cli/src/acp/replay.ts',
    'packages/cli/src/acp/service.ts',
    'packages/cli/src/acp/sessions.ts',
    'packages/cli/src/acp/translate.ts',
    'packages/cli/src/commands/handlers/api.ts',
    'packages/cli/src/commands/handlers/plugin/inventory.ts',
    'packages/cli/src/commands/handlers/stats.ts',
    'packages/cli/src/index.ts',
    'packages/cli/src/run/run.ts',
    'packages/cli/src/services/standalone.ts',
    'packages/cli/test/acp/catalog.test.ts',
    'packages/cli/test/acp/content.test.ts',
    'packages/cli/test/acp/prompt.test.ts',
    'packages/cli/test/acp/session.test.ts',
    'packages/cli/test/acp/translate.test.ts',
    'packages/cli/test/standalone.test.ts',
    'packages/cli/test/stats.test.ts',
    'packages/core/src/config/plugin/policy.ts',
    'packages/core/src/mcp/client.ts',
    'packages/core/src/session/runner/publish-llm-event.ts',
    'packages/core/src/session/title.ts',
    'packages/core/src/tool.ts',
    'packages/core/src/tool/plugin/patch.ts',
    'packages/core/src/tool/runtime.ts',
    'packages/core/test/model-plugins.test.ts',
    'packages/core/test/plugin.test.ts',
    'packages/core/test/session-runner-tool-events.test.ts',
    'packages/core/test/tool-execute.test.ts',
    'packages/core/test/tool-patch.test.ts',
    'packages/core/test/tool-schema.test.ts',
    'packages/plugin/src/promise/adapter.ts',
    'packages/tui/src/component/dialog-stash.tsx',
    'packages/tui/test/prompt/stash-preview.test.ts',
  ]);
  const markers = new Map([
    ['packages/ai/src/protocols/openai-chat.ts', 'error.message ?? "OpenAI Chat stream error"'],
    ['packages/ai/src/protocols/venice-chat.ts', '...OpenAIChat.OpenAIChatEvent.schema.fields'],
    ['packages/ai/test/provider/openai-compatible-chat.test.ts', 'classifies string, message-less, and numeric-status provider error events'],
    ['packages/cli/src/acp/catalog.ts', 'const agentModel = defaultAgent.model && findModel(models, defaultAgent.model)'],
    ['packages/cli/src/acp/config-option.ts', 'export function modeState(catalog: Catalog, selection: Selection)'],
    ['packages/cli/src/acp/content.ts', 'const userOnly = audience?.length === 1 && audience[0] === "user"'],
    ['packages/cli/src/acp/replay.ts', 'ACPTranslate.textMessageID(message.id, text.indexOf(part))'],
    ['packages/cli/src/acp/service.ts', 'modes: attachment.modes'],
    ['packages/cli/src/acp/sessions.ts', 'sessionUpdate: "current_mode_update"'],
    ['packages/cli/src/acp/translate.ts', 'export function textMessageID(messageID: string, ordinal: number)'],
    ['packages/cli/src/commands/handlers/api.ts', 'Invalid header, expected name:value'],
    ['packages/cli/src/commands/handlers/plugin/inventory.ts', 'An install that never completed'],
    ['packages/cli/src/commands/handlers/stats.ts', 'Pick the unit after rounding'],
    ['packages/cli/src/index.ts', 'return `${flag}=<redacted>`'],
    ['packages/cli/src/run/run.ts', '(!target.resume || input.fork) && input.title !== undefined'],
    ['packages/cli/src/services/standalone.ts', 'Standalone server did not report readiness within'],
    ['packages/cli/test/acp/catalog.test.ts', "reports the default agent's pinned model and variant for a new session"],
    ['packages/cli/test/acp/content.test.ts', 'keeps non-text blocks meant only for the user away from the model'],
    ['packages/cli/test/acp/prompt.test.ts', 'textDelta(sessionID, "msg_assistant", "hello")'],
    ['packages/cli/test/acp/session.test.ts', 'expect(loaded.modes).toEqual({'],
    ['packages/cli/test/acp/translate.test.ts', 'streams separate text parts of one message with distinct message IDs'],
    ['packages/cli/test/standalone.test.ts', 'standalone start fails when the server never reports readiness'],
    ['packages/cli/test/stats.test.ts', 'moves to the next unit when rounding reaches it'],
    ['packages/core/src/config/plugin/policy.ts', 'ManagedPolicy.statements(runSync(config.entries()), managed.current())'],
    ['packages/core/src/mcp/client.ts', 'invalid response to resources/read'],
    ['packages/core/src/session/runner/publish-llm-event.ts', 'const metadata = jsonMetadata(update)'],
    ['packages/core/src/session/title.ts', 'session title generation failed'],
    ['packages/core/src/tool.ts', 'yield* encodeMetadata(afterEvent.result.metadata)'],
    ['packages/core/src/tool/plugin/patch.ts', 'existed: existing !== undefined'],
    ['packages/core/src/tool/runtime.ts', 'Tool returned non-JSON metadata'],
    ['packages/core/test/model-plugins.test.ts', "keeps a Promise plugin's registrations through a reload when its cleanup disposes them"],
    ['packages/core/test/plugin.test.ts', 'a rejected Promise plugin OAuth code callback fails with its authorization error'],
    ['packages/core/test/session-runner-tool-events.test.ts', 'failure and progress metadata are stored as JSON'],
    ['packages/core/test/tool-execute.test.ts', 'result metadata is stored as JSON'],
    ['packages/core/test/tool-patch.test.ts', 'Success. Updated the following files:\\nM existing.txt'],
    ['packages/core/test/tool-schema.test.ts', 'open Effect inputs without fields still describe properties'],
    ['packages/plugin/src/promise/adapter.ts', 'releasing ?? runtime'],
    ['packages/tui/src/component/dialog-stash.tsx', 'export function stashPreview(input: string'],
    ['packages/tui/test/prompt/stash-preview.test.ts', 'skips leading empty and whitespace-only lines'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
