import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v46.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v45.patch');

test('v46 stages seventeen upstream fixes without moving the release pin', () => {
  const expected = 'fc42a89397c7a7c429a8305eaf5277f6a2799a847f18748fa86a4faee8afa50a';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'cbf50c8891545b1255397e7722b1f70651796f92946b9e7488d3e9e94fef5552');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v46.md');
  for (const reference of [
    expected,
    ...[
      '70395',
      '69867',
      '69888',
      '68701',
      '73502',
      '70497',
      '74397',
      '73974',
      '73825',
      '73178',
      '71620',
      '70910',
      '69012',
      '68434',
      '67847',
      '73836',
      '68405',
    ].map(id => `https://github.com/anomalyco/opencode/pull/${id}`),
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/core test/config/command.test.ts test/config/markdown.test.ts test/config/normalization.test.ts',
    'bun test --cwd packages/core test/tool-read.test.ts test/tool-webfetch.test.ts test/provider.test.ts test/filesystem/search.test.ts',
    'bun test --cwd packages/core --test-name-pattern "title" test/session-runner.test.ts',
    'bun test --cwd packages/cli test/acp/permission.test.ts test/acp/prompt.test.ts',
    'bun test --cwd packages/tui test/mini/footer.view.test.tsx test/config-update.test.tsx',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/cli/src/acp/permission.ts',
    'packages/cli/src/acp/prompt.ts',
    'packages/cli/test/acp/permission.test.ts',
    'packages/cli/test/acp/prompt.test.ts',
    'packages/cli/test/acp/wire-fixture.ts',
    'packages/core/src/command.ts',
    'packages/core/src/config/markdown.ts',
    'packages/core/src/config/plugin/command.ts',
    'packages/core/src/filesystem/search.ts',
    'packages/core/src/mcp/oauth.ts',
    'packages/core/src/plugin/command.ts',
    'packages/core/src/plugin/provider/chatgpt.ts',
    'packages/core/src/plugin/provider/openai.ts',
    'packages/core/src/provider.ts',
    'packages/core/src/ripgrep.ts',
    'packages/core/src/session/move.ts',
    'packages/core/src/session/runner/llm.ts',
    'packages/core/src/session/runner/to-llm-message.ts',
    'packages/core/src/tool/html-markdown.ts',
    'packages/core/src/tool/plugin/websearch.ts',
    'packages/core/src/tool/read-filesystem.ts',
    'packages/core/src/v1/config/mcp.ts',
    'packages/core/src/v1/config/migrate.ts',
    'packages/core/src/websearch.ts',
    'packages/core/test/config/command.test.ts',
    'packages/core/test/config/markdown.test.ts',
    'packages/core/test/config/normalization.test.ts',
    'packages/core/test/filesystem/search.test.ts',
    'packages/core/test/mcp-oauth.test.ts',
    'packages/core/test/provider.test.ts',
    'packages/core/test/session-move.test.ts',
    'packages/core/test/session-runner-message.test.ts',
    'packages/core/test/session-runner.test.ts',
    'packages/core/test/tool-read.test.ts',
    'packages/core/test/tool-search.test.ts',
    'packages/core/test/tool-webfetch.test.ts',
    'packages/core/test/tool-websearch.test.ts',
    'packages/tui/src/config/index.tsx',
    'packages/tui/src/mini/footer.prompt.tsx',
    'packages/tui/test/config-update.test.tsx',
    'packages/tui/test/mini/footer.view.test.tsx',
  ]);
  const markers = new Map([
    ['packages/cli/src/acp/permission.ts', 'input.event.data.message'],
    ['packages/cli/src/acp/prompt.ts', 'const separator = value.search'],
    ['packages/cli/test/acp/permission.test.ts', 'shows the reason a permission hook gives for asking'],
    ['packages/cli/test/acp/prompt.test.ts', 'alpha\\\\ beta'],
    ['packages/cli/test/acp/wire-fixture.ts', 'readonly message?: string'],
    ['packages/core/src/command.ts', 'quotedRegex'],
    ['packages/core/src/config/markdown.ts', 'a-zA-Z0-9_.-'],
    ['packages/core/src/config/plugin/command.ts', 'parseArguments'],
    ['packages/core/src/filesystem/search.ts', 'all: true'],
    ['packages/core/src/mcp/oauth.ts', 'error_description") ||'],
    ['packages/core/src/plugin/command.ts', 'parseArguments'],
    ['packages/core/src/plugin/provider/chatgpt.ts', 'error_description") ||'],
    ['packages/core/src/plugin/provider/openai.ts', 'error_description") ||'],
    ['packages/core/src/provider.ts', 'Forget a failed load'],
    ['packages/core/src/ripgrep.ts', 'is not allowed in a regex'],
    ['packages/core/src/session/move.ts', 'Canonicalize after validation'],
    ['packages/core/src/session/runner/llm.ts', 'Resolve the primary model first'],
    ['packages/core/src/session/runner/to-llm-message.ts', 'escapeCheckpoint'],
    ['packages/core/src/tool/html-markdown.ts', 'all marker'],
    ['packages/core/src/tool/plugin/websearch.ts', 'No web search provider is configured'],
    ['packages/core/src/tool/read-filesystem.ts', 'PositiveInt'],
    ['packages/core/src/v1/config/mcp.ts', 'protocol: Schema.optional'],
    ['packages/core/src/v1/config/migrate.ts', 'protocol: info.protocol'],
    ['packages/core/src/websearch.ts', 'remove: (id'],
    ['packages/core/test/config/command.test.ts', "'90s movies don't age evenly"],
    ['packages/core/test/config/markdown.test.ts', 'hyphenated and dotted keys'],
    ['packages/core/test/config/normalization.test.ts', 'keeps MCP protocol for servers'],
    ['packages/core/test/filesystem/search.test.ts', 'empty query'],
    ['packages/core/test/mcp-oauth.test.ts', 'error_description is empty'],
    ['packages/core/test/provider.test.ts', 'retries a provider package'],
    ['packages/core/test/session-move.test.ts', 'resolves symlinks in move destinations'],
    ['packages/core/test/session-runner-message.test.ts', 'escapes closing checkpoint tags'],
    ['packages/core/test/session-runner.test.ts', 'does not generate a title when the session model is unavailable'],
    ['packages/core/test/tool-read.test.ts', 'rejects a zero read limit'],
    ['packages/core/test/tool-search.test.ts', 'exceeds size limit'],
    ['packages/core/test/tool-webfetch.test.ts', 'version numbers, addresses, flags, and hashtags'],
    ['packages/core/test/tool-websearch.test.ts', 'explains when no web search provider is configured'],
    ['packages/tui/src/config/index.tsx', 'newest queued save'],
    ['packages/tui/src/mini/footer.prompt.tsx', 'parseFileLineRange(query()).base'],
    ['packages/tui/test/config-update.test.tsx', 'applies only the newest of queued config saves'],
    ['packages/tui/test/mini/footer.view.test.tsx', 'explain @notes.txt#12 '],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
