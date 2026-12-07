import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v32.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v31.patch');

test('v32 stages five upstream fixes without moving the release pin', () => {
  const expected = '5f7fc28e1faffacb0d752726cbfab7508854dd501805095655bd3a5e1e89f67e';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'e297ea41026732b1ca346b018b4dffdfffb4a51ed689e0d8f741bea0c23377c5');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v32.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/68610',
    'https://github.com/anomalyco/opencode/pull/68568',
    'https://github.com/anomalyco/opencode/pull/68342',
    'https://github.com/anomalyco/opencode/pull/68332',
    'https://github.com/anomalyco/opencode/pull/68544',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/ai test/provider/openai-responses.test.ts',
    'bun test --cwd packages/ai test/provider/google-auth.test.ts',
    'bun test --cwd packages/core test/session-run-coordinator.test.ts',
    'bun test --cwd packages/core test/config/config.test.ts',
    'bun test --cwd packages/tui test/prompt/parse.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const after = sections(candidate);
  const markers = new Map([
    ['packages/ai/src/protocols/open-responses-continuation.ts', 'return maxOutputTokens === undefined ? rest : { ...rest, max_output_tokens: true }'],
    ['packages/ai/test/provider/openai-responses.test.ts', 'uses a full request when max_output_tokens presence changes'],
    ['packages/ai/src/providers/google.ts', '.orElse(Auth.config("GEMINI_API_KEY"))'],
    ['packages/ai/test/provider/google-auth.test.ts', 'falls back to GEMINI_API_KEY when GOOGLE_GENERATIVE_AI_API_KEY is unset'],
    ['packages/core/src/config/discovery.ts', '? [location.directory]'],
    ['packages/core/test/config/config.test.ts', 'loads the project .opencode inside the global config directory'],
    ['packages/core/src/session/run-coordinator.ts', 'execution.stopping || execution.owner === undefined'],
    ['packages/core/test/session-run-coordinator.test.ts', 'a resume during terminal settlement runs fresh'],
    ['packages/tui/src/prompt/parse.ts', 'const endLine = match[2] === undefined ? startLine'],
    ['packages/tui/test/prompt/parse.test.ts', 'parseFileLineRange("src/app.ts#7")'],
    ['packages/tui/src/component/prompt/autocomplete.tsx', 'lineRange.endLine === undefined ? "-"'],
    ['packages/tui/src/mini/footer.prompt.tsx', 'next.lineRange.endLine === undefined ? "-"'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
