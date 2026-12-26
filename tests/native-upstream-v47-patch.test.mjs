import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v47.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v46.patch');

test('v47 stages twenty-three upstream fixes without moving the release pin', () => {
  const expected = '7d6ac8e6291b64dc627f5617a5691f2fd54cb1b9177a43d1c37aa7b635dc5d59';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'fc42a89397c7a7c429a8305eaf5277f6a2799a847f18748fa86a4faee8afa50a');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v47.md');
  for (const reference of [
    expected,
    ...[
      '69072',
      '75515',
      '75518',
      '75520',
      '75521',
      '75525',
      '72456',
      '73288',
      '75796',
      '75889',
      '75907',
      '75930',
      '75948',
      '75966',
      '76104',
      '76125',
      '76150',
      '76151',
      '76153',
      '76155',
      '76165',
      '76194',
      '76149',
    ].map(id => `https://github.com/anomalyco/opencode/pull/${id}`),
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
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
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/ai/src/protocols/anthropic-messages.ts',
    'packages/ai/src/protocols/google-interactions.ts',
    'packages/ai/src/provider-error.ts',
    'packages/ai/src/utils/json.ts',
    'packages/ai/test/json.test.ts',
    'packages/ai/test/provider-error.test.ts',
    'packages/ai/test/provider/anthropic-messages.test.ts',
    'packages/ai/test/provider/google-vertex-interactions.test.ts',
    'packages/cli/src/commands/handlers/api.test.ts',
    'packages/cli/src/commands/handlers/api.ts',
    'packages/core/src/aisdk.ts',
    'packages/core/src/config/markdown.ts',
    'packages/core/src/config/plugin/agent.ts',
    'packages/core/src/config/plugin/source.ts',
    'packages/core/src/config/variable.ts',
    'packages/core/src/environment/local.ts',
    'packages/core/src/git.ts',
    'packages/core/src/mcp/client.ts',
    'packages/core/src/ripgrep.ts',
    'packages/core/src/session/compaction.ts',
    'packages/core/src/shell/select.ts',
    'packages/core/test/aisdk.test.ts',
    'packages/core/test/config/agent.test.ts',
    'packages/core/test/config/config.test.ts',
    'packages/core/test/config/markdown.test.ts',
    'packages/core/test/config/plugin-source.test.ts',
    'packages/core/test/mcp-transient.test.ts',
    'packages/core/test/mcp.test.ts',
    'packages/core/test/ripgrep.test.ts',
    'packages/core/test/session-compaction.test.ts',
    'packages/core/test/shell.test.ts',
    'packages/plugin/src/host.ts',
    'packages/plugin/src/source.bun.ts',
    'packages/plugin/src/source.node.ts',
    'packages/plugin/src/source.ts',
    'packages/plugin/test/host.test.ts',
    'packages/schema/src/schema.ts',
    'packages/schema/test/schema.test.ts',
    'packages/tui/src/context/session-tabs.tsx',
    'packages/tui/src/prompt/history.tsx',
    'packages/tui/test/context/session-tabs.test.tsx',
    'packages/tui/test/plugin-source.test.ts',
    'packages/tui/test/prompt/history-provider.test.tsx',
  ]);
  const markers = new Map([
    ['packages/ai/src/protocols/anthropic-messages.ts', 'terminal: (event) => event.type === "message_stop"'],
    ['packages/ai/src/protocols/google-interactions.ts', 'step.signature ? { [state.metadataKey]: { interactionSignature: step.signature } } : undefined'],
    ['packages/ai/src/utils/json.ts', 'Cannot serialize ${typeof value} as JSON'],
    ['packages/ai/test/json.test.ts', 'reports undefined as unserializable'],
    ['packages/ai/test/provider/anthropic-messages.test.ts', 'defaults omitted server tool result content to null for replay'],
    ['packages/ai/test/provider/google-vertex-interactions.test.ts', 'omits provider metadata for unsigned thought and function_call steps'],
    ['packages/ai/src/provider-error.ts', "exceeds? the model'?s? context limit"],
    ['packages/ai/test/provider-error.test.ts', '[400001] Input tokens (1185478)'],
    ['packages/cli/src/commands/handlers/api.test.ts', 'writes binary output byte for byte'],
    ['packages/cli/src/commands/handlers/api.ts', 'process.stdout.isTTY === true'],
    ['packages/core/src/aisdk.ts', 'typeof event.result === "string" ? "text" : "json"'],
    ['packages/core/src/config/markdown.ts', 'if (isValidYaml(line)) return [line]'],
    ['packages/core/src/config/plugin/agent.ts', 'const disabled = new Map<Agent.ID, boolean>()'],
    ['packages/core/src/config/plugin/source.ts', 'expandHome(operation.target, home)'],
    ['packages/core/src/mcp/client.ts', 'export const isTransient'],
    ['packages/core/test/mcp.test.ts', 'replays an MCP resource change announced before its handler registers'],
    ['packages/core/test/mcp-transient.test.ts', 'Node undici failures carrying their system code'],
    ['packages/core/test/config/plugin-source.test.ts', 'expands Windows backslash home paths only for Windows homes'],
    ['packages/core/src/environment/local.ts', 'if (errorCode(cause) !== "ENOENT") throw cause'],
    ['packages/core/src/config/variable.ts', 'const result = yield* substituteTokens(input)'],
    ['packages/core/src/git.ts', 'cause.code === "ENOTDIR"'],
    ['packages/core/src/ripgrep.ts', 'const relativeGlob = (pattern: string) =>'],
    ['packages/core/src/session/compaction.ts', 'Math.min(budget, summaryRoom(context.model.limit))'],
    ['packages/core/src/shell/select.ts', 'cached.bin === bin && cached.shell === shell'],
    ['packages/core/test/aisdk.test.ts', 'keeps provider-executed AI SDK string results as text'],
    ['packages/core/test/config/agent.test.ts', 'merges a disabled definition when a later layer re-enables it'],
    ['packages/core/test/config/config.test.ts', 'does not substitute tokens introduced by env values'],
    ['packages/core/test/config/markdown.test.ts', 'recovers values without a colon that start with a YAML indicator'],
    ['packages/core/test/ripgrep.test.ts', 'matches globs that start with ./'],
    ['packages/core/test/session-compaction.test.ts', 'a buffer under the minimum reserve does not become the summary output limit'],
    ['packages/core/test/shell.test.ts', 'expect(ShellSelect.resolve({ priority: "config" })).toBe(fallback)'],
    ['packages/plugin/src/host.ts', 'realDirectory(input.directory)'],
    ['packages/plugin/test/host.test.ts', 'directory symlink is retargeted'],
    ['packages/plugin/src/source.bun.ts', 'realSourcePath(candidate)'],
    ['packages/plugin/src/source.node.ts', 'realSourceURL(new URL(entrypoint))'],
    ['packages/plugin/src/source.ts', 'const resolved = realSourcePath(file)'],
    ['packages/schema/src/schema.ts', 'SchemaGetter.dateTimeUtcFromInput()'],
    ['packages/schema/test/schema.test.ts', 'rejects timestamps outside the DateTime range'],
    ['packages/tui/src/context/session-tabs.tsx', 'item.time.created > idle'],
    ['packages/tui/test/context/session-tabs.test.tsx', 'an input left pending by a run that failed before promotion'],
    ['packages/tui/src/prompt/history.tsx', 'Flock.withLock'],
    ['packages/tui/test/prompt/history-provider.test.tsx', 'a full history keeps prompts another terminal saved'],
    ['packages/tui/test/plugin-source.test.ts', 'reloads a local plugin graph through a symlinked directory'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
