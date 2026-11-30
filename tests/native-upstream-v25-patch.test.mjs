import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sections } from './helpers/patch-sections.mjs';
import { CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE } from '../lib/opencode/runtime.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const digest = value => createHash('sha256').update(value).digest('hex');
const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v25.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v24.patch');
const expected = 'ada1d588f3ac3bdfca0c288c8c35ce4e4161aa8901caded2a9db0b7dd7d354d8';
const portedUpstreamFixes = [
  'https://github.com/anomalyco/opencode/pull/66819',
  'https://github.com/anomalyco/opencode/pull/66665',
  'https://github.com/anomalyco/opencode/pull/67060',
  'https://github.com/anomalyco/opencode/pull/66881',
  'https://github.com/anomalyco/opencode/pull/67223',
  'https://github.com/anomalyco/opencode/pull/67146',
  'https://github.com/anomalyco/opencode/pull/67085',
];
const focusedSuites = [
  'bun test --cwd packages/core test/plugin/websearch.test.ts test/tool-websearch.test.ts',
  'bun test --cwd packages/core test/tool-edit.test.ts',
  'bun test --cwd packages/core test/tool-grep-content.test.ts',
  'bun test --cwd packages/core test/websearch.test.ts',
  'bun test --cwd packages/core test/tool-registry.test.ts',
  'bun test --cwd packages/ai test/provider/google-vertex-interactions.test.ts',
  'bun test --cwd packages/core test/aisdk-native.test.ts',
];
const portMarkers = {
  'packages/core/src/plugin/websearch/mcp.ts': [
    'export class ToolError extends Schema.TaggedError<ToolError>()("WebSearchMcp.ToolError", {',
    'const status = yield* parseResponse(text, ToolStatus)',
  ],
  'packages/core/src/tool/plugin/websearch.ts': ['? `Web search failed: ${error.cause.message}`'],
  'packages/core/test/plugin/websearch.test.ts': ['reports MCP tool errors from ${plugin.id} instead of empty results'],
  'packages/core/test/tool-websearch.test.ts': ['reports the provider message for MCP tool errors'],
  'packages/core/src/tool/plugin/edit.ts': ['const selected = input.replaceAll === true ? matches : matches.slice(0, 1)'],
  'packages/core/test/tool-edit.test.ts': ['replaces many occurrences in one pass when replaceAll is true'],
  'packages/core/src/tool/plugin/grep.ts': [
    'const budget = maxBytes - Buffer.byteLength(`\\n\\n${notice(matches.length)}`)',
    'maxBytes: Config.latest(yield* config.entries(), "tool_output")?.max_bytes,',
  ],
  'packages/core/test/tool-search.test.ts': ['caps grep model content at the tool output byte limit on whole matches'],
  'packages/core/test/tool-grep-content.test.ts': ['stops at whole matches once the output would pass the tool output byte limit'],
  'packages/core/src/websearch.ts': [
    'const until = choice === "random" ? failoverUntil(cause, now) : undefined',
    'if (status === 402 || status === 432) return now + QUOTA_COOLDOWN',
  ],
  'packages/core/test/websearch.test.ts': ['with random and cools the provider down for 15 minutes'],
  'packages/core/src/tool.ts': ['return yield* normalizeToolError(afterEvent.error)'],
  'packages/core/test/tool-registry.test.ts': ['normalizes non-yieldable errors replaced by an execute.after hook'],
  'packages/ai/src/protocols/google-interactions.ts': [
    'Schema.Struct({ type: Schema.Literal("text_annotation_delta") }),',
    'if (delta.type === "text_annotation_delta" && step.type === "model_output")',
  ],
  'packages/ai/test/provider/google-vertex-interactions.test.ts': ['ignores text_annotation_delta on model_output while rejecting unknown delta modalities'],
  'packages/core/src/aisdk-native.ts': [
    'return Object.hasOwn(PACKAGES, npm) ? PACKAGES[npm] : undefined',
    '(Object.hasOwn(HOSTS, context.providerID) && Object.hasOwn(HOSTS[context.providerID], npm))',
  ],
  'packages/core/test/aisdk-native.test.ts': ['parses $specifier for $providerID without inherited package lookups'],
};

test('v25 stages the ported upstream fixes without promoting the release pin', () => {
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '3fe2540c266ddb71c0b3dfb77c3c9945a1964479f2848c2233838b8f180d3a3a');
  assert.equal(CTG_RUNTIME_PATCH_SHA256, '9a73eb1ded4d9914a554640226949d53caca986ef8b846ef8592fe75a9a1bf92');
  assert.notEqual(expected, CTG_RUNTIME_PATCH_SHA256);
  const release = JSON.parse(read('lib/opencode/runtime-release.json'));
  assert.equal(release.patchSha256, CTG_RUNTIME_PATCH_SHA256);
  assert.equal(release.sourceRevision, CTG_RUNTIME_SOURCE);
  assert.equal(CTG_RUNTIME_SOURCE, '843a6c514e606b436a7fe713422ace0a93ad3d61');
  const doc = read('docs/staged-native-upstream-v25.md');
  assert.ok(doc.includes(expected));
  for (const reference of portedUpstreamFixes) assert.ok(doc.includes(reference), reference);
  const build = read('script/ctg/build-owned-runtime.sh');
  assert.ok(build.includes(`EXPECTED_PATCH="${expected}"`));
  assert.ok(build.includes(candidatePath));
  for (const suite of focusedSuites) assert.ok(build.includes(suite), suite);
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));
});

test('v25 preserves v24 except for the ported upstream fixes and their focused regressions', () => {
  const before = sections(previous);
  const after = sections(candidate);
  assert.deepEqual(
    [...before.keys()].filter(path => before.get(path) !== after.get(path)),
    ['packages/core/src/tool/plugin/websearch.ts', 'packages/core/test/tool-websearch.test.ts'],
  );
  assert.deepEqual(
    [...after.keys()].filter(path => !before.has(path)),
    [
      'packages/ai/src/protocols/google-interactions.ts',
      'packages/ai/test/provider/google-vertex-interactions.test.ts',
      'packages/core/src/aisdk-native.ts',
      'packages/core/src/plugin/websearch/mcp.ts',
      'packages/core/src/tool.ts',
      'packages/core/src/tool/plugin/edit.ts',
      'packages/core/src/tool/plugin/grep.ts',
      'packages/core/src/websearch.ts',
      'packages/core/test/aisdk-native.test.ts',
      'packages/core/test/plugin/websearch.test.ts',
      'packages/core/test/tool-edit.test.ts',
      'packages/core/test/tool-grep-content.test.ts',
      'packages/core/test/tool-registry.test.ts',
      'packages/core/test/tool-search.test.ts',
      'packages/core/test/websearch.test.ts',
    ],
  );
  for (const [path, markers] of Object.entries(portMarkers)) {
    for (const marker of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
  }
});
