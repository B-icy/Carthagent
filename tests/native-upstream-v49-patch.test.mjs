import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v49.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v48.patch');

test('v49 stages nine upstream fixes without moving the release pin', () => {
  const expected = 'fcae331b0d8cb643a58972700f7d5bc892d318f3edbca654e8f447587857a037';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '6009e43c94a0677faa7dd53cb777087612cd3cff889011ff68e6c2a419f13fa3');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v49.md');
  for (const reference of [
    expected,
    ...['68409', '69650', '71662', '71775', '71965', '76675', '76687', '76744', '76761'].map(id => `https://github.com/anomalyco/opencode/pull/${id}`),
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/ai test/provider/openai-chat.test.ts',
    'bun test --cwd packages/ai test/provider/bedrock-converse.test.ts',
    'bun test --cwd packages/ai test/provider/missing-tool-input.test.ts',
    'bun test --cwd packages/ai test/provider-error.test.ts',
    'bun test --cwd packages/ai test/auth.test.ts test/schema.test.ts',
    'bun test --cwd packages/ai test/provider/gemini.test.ts',
    'bun test --cwd packages/core test/config/command.test.ts test/config/markdown.test.ts test/config/normalization.test.ts',
    'bun test --cwd packages/core test/tool-registry.test.ts',
    'bun test --cwd packages/cli test/acp/catalog.test.ts test/acp/content.test.ts test/acp/session.test.ts test/acp/translate.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/ai/src/protocols/anthropic-messages.ts',
    'packages/ai/src/protocols/bedrock-converse.ts',
    'packages/ai/src/protocols/gemini.ts',
    'packages/ai/src/protocols/openai-chat.ts',
    'packages/ai/src/protocols/shared.ts',
    'packages/ai/src/protocols/utils/bedrock-auth.ts',
    'packages/ai/src/provider-error.ts',
    'packages/ai/src/route/auth.ts',
    'packages/ai/src/route/framing.ts',
    'packages/ai/src/route/media.ts',
    'packages/ai/src/schema/errors.ts',
    'packages/ai/test/auth.test.ts',
    'packages/ai/test/provider-error.test.ts',
    'packages/ai/test/provider/bedrock-converse.test.ts',
    'packages/ai/test/provider/gemini.test.ts',
    'packages/ai/test/provider/missing-tool-input.test.ts',
    'packages/ai/test/provider/openai-chat.test.ts',
    'packages/ai/test/schema.test.ts',
    'packages/cli/src/acp/sessions.ts',
    'packages/cli/test/acp/session.test.ts',
    'packages/cli/test/acp/wire-fixture.ts',
    'packages/client/src/effect/api/api.ts',
    'packages/client/src/effect/generated/client.ts',
    'packages/client/src/promise/generated/client.ts',
    'packages/client/src/promise/generated/types.ts',
    'packages/core/src/codemode/tool.ts',
    'packages/core/src/config/normalize.ts',
    'packages/core/src/mcp/index.ts',
    'packages/core/src/tool.ts',
    'packages/core/test/config/normalization.test.ts',
    'packages/core/test/mcp.test.ts',
    'packages/core/test/tool-registry.test.ts',
    'packages/protocol/src/groups/mcp.ts',
    'packages/server/src/handlers/mcp.ts',
  ]);
  const markers = new Map([
    ['packages/ai/src/protocols/anthropic-messages.ts', 'input: part.input === undefined ? {} : part.input'],
    ['packages/ai/src/protocols/bedrock-converse.ts', 'input: part.input === undefined ? {} : removeEmptyToolInputKeys(part.input)'],
    ['packages/ai/src/protocols/gemini.ts', 'keyof typeof GeminiUsage.schema.fields'],
    ['packages/ai/src/protocols/openai-chat.ts', 'Lifecycle.textEnd(Lifecycle.reasoningEnd'],
    ['packages/ai/src/protocols/shared.ts', 'const contentType = base["content-type"] ?? "application/json"'],
    ['packages/ai/src/protocols/utils/bedrock-auth.ts', 'Headers.has(input.headers, "content-type")'],
    ['packages/ai/src/provider-error.ts', 'const google = googleErrorDetails(body)'],
    ['packages/ai/src/route/auth.ts', 'Object.entries(rendered).filter(([key]) => !Headers.has(caller, key))'],
    ['packages/ai/src/route/framing.ts', 'maxEventSize = MAX_SSE_EVENT_SIZE'],
    ['packages/ai/src/route/media.ts', 'headers["content-type"] ?? "application/json"'],
    ['packages/ai/src/schema/errors.ts', 'retryAfterMs: Schema.optional(Schema.Number)'],
    ['packages/ai/test/auth.test.ts', 'lets caller http.headers override credential auth headers'],
    ['packages/ai/test/provider-error.test.ts', 'classifies Gemini per-minute quota responses as retryable rate limits with RetryInfo delays'],
    ['packages/ai/test/provider/bedrock-converse.test.ts', 'serverToolUsage: {}'],
    ['packages/ai/test/provider/gemini.test.ts', 'preserves unmodeled usageMetadata fields in usage provider metadata'],
    ['packages/ai/test/provider/missing-tool-input.test.ts', 'anthropic-messages serializes undefined server_tool_use input as an empty object'],
    ['packages/ai/test/provider/openai-chat.test.ts', 'closes open text before flushing tool calls at stream end'],
    ['packages/ai/test/schema.test.ts', 'sseFraming accepts events larger than 10 MiB'],
    ['packages/cli/src/acp/sessions.ts', '            [...registered.keys()].filter('],
    ['packages/cli/test/acp/session.test.ts', 'waits for an in-flight MCP removal before re-adding the server for a new session in the same directory'],
    ['packages/cli/test/acp/wire-fixture.ts', 'const mcpRemoved:'],
    ['packages/client/src/effect/api/api.ts', 'readonly restore?: boolean | undefined'],
    ['packages/client/src/effect/generated/client.ts', 'restore: input["restore"]'],
    ['packages/client/src/promise/generated/client.ts', 'restore: input["restore"]'],
    ['packages/client/src/promise/generated/types.ts', 'readonly restore?: boolean | undefined'],
    ['packages/core/src/codemode/tool.ts', 'const description = (fetch: boolean) =>'],
    ['packages/core/src/config/normalize.ts', 'skipped malformed recognized value (invalid'],
    ['packages/core/src/mcp/index.ts', 'options?.restore === true'],
    ['packages/core/src/tool.ts', 'const fetch = !whollyDisabled("webfetch", rules)'],
    ['packages/core/test/config/normalization.test.ts', 'names the malformed field of a skipped provider'],
    ['packages/core/test/mcp.test.ts', 'yield* service.remove("resources", { restore: true })'],
    ['packages/core/test/tool-registry.test.ts', 'offers fetch in the execute description unless webfetch is wholly denied'],
    ['packages/protocol/src/groups/mcp.ts', 'restore: BooleanFromString.pipe(Schema.optional)'],
    ['packages/server/src/handlers/mcp.ts', '{ restore: ctx.query.restore }'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
