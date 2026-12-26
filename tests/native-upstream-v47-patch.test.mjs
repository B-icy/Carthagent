import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v47.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v46.patch');

test('v47 stages fourteen upstream fixes without moving the release pin', () => {
  const expected = '8767fbac0bf82542e006eeb00377358236a4f62a56302507a031e2a00ec2349c';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'fc42a89397c7a7c429a8305eaf5277f6a2799a847f18748fa86a4faee8afa50a');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v47.md');
  for (const reference of [
    expected,
    ...['75515', '75518', '75520', '75521', '75525', '72456', '73288', '75796', '75907', '76104', '76150', '76151', '76155', '76194'].map(
      id => `https://github.com/anomalyco/opencode/pull/${id}`,
    ),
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
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/ai/src/provider-error.ts',
    'packages/ai/test/provider-error.test.ts',
    'packages/cli/src/commands/handlers/api.test.ts',
    'packages/cli/src/commands/handlers/api.ts',
    'packages/core/src/aisdk.ts',
    'packages/core/src/config/markdown.ts',
    'packages/core/src/config/plugin/agent.ts',
    'packages/core/src/config/variable.ts',
    'packages/core/src/git.ts',
    'packages/core/src/ripgrep.ts',
    'packages/core/src/session/compaction.ts',
    'packages/core/src/shell/select.ts',
    'packages/core/test/aisdk.test.ts',
    'packages/core/test/config/agent.test.ts',
    'packages/core/test/config/config.test.ts',
    'packages/core/test/config/markdown.test.ts',
    'packages/core/test/ripgrep.test.ts',
    'packages/core/test/session-compaction.test.ts',
    'packages/core/test/shell.test.ts',
    'packages/plugin/src/source.bun.ts',
    'packages/plugin/src/source.node.ts',
    'packages/plugin/src/source.ts',
    'packages/schema/src/schema.ts',
    'packages/schema/test/schema.test.ts',
    'packages/tui/src/context/session-tabs.tsx',
    'packages/tui/test/context/session-tabs.test.tsx',
    'packages/tui/test/plugin-source.test.ts',
  ]);
  const markers = new Map([
    ['packages/ai/src/provider-error.ts', "exceeds? the model'?s? context limit"],
    ['packages/ai/test/provider-error.test.ts', '[400001] Input tokens (1185478)'],
    ['packages/cli/src/commands/handlers/api.test.ts', 'writes binary output byte for byte'],
    ['packages/cli/src/commands/handlers/api.ts', 'process.stdout.isTTY === true'],
    ['packages/core/src/aisdk.ts', 'typeof event.result === "string" ? "text" : "json"'],
    ['packages/core/src/config/markdown.ts', 'if (isValidYaml(line)) return [line]'],
    ['packages/core/src/config/plugin/agent.ts', 'const disabled = new Map<Agent.ID, boolean>()'],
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
    ['packages/plugin/src/source.bun.ts', 'realSourcePath(candidate)'],
    ['packages/plugin/src/source.node.ts', 'realSourceURL(new URL(entrypoint))'],
    ['packages/plugin/src/source.ts', 'const resolved = realSourcePath(file)'],
    ['packages/schema/src/schema.ts', 'SchemaGetter.dateTimeUtcFromInput()'],
    ['packages/schema/test/schema.test.ts', 'rejects timestamps outside the DateTime range'],
    ['packages/tui/src/context/session-tabs.tsx', 'item.time.created > idle'],
    ['packages/tui/test/context/session-tabs.test.tsx', 'an input left pending by a run that failed before promotion'],
    ['packages/tui/test/plugin-source.test.ts', 'reloads a local plugin graph through a symlinked directory'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
