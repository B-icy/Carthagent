import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sections } from './helpers/patch-sections.mjs';
import { CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE } from '../lib/opencode/runtime.mjs';

const load = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v29.patch';
const candidate = load(candidatePath);
const previous = load('docs/patches/opencode-v2.0.32-session-ui-combined-v28.patch');

test('v29 stages four upstream fixes without moving the release pin', () => {
  const expected = '424eb96b1f03f1dc61c108e26d122716d3174e5db8e559538831792e82e00310';
  assert.equal(sha256(candidate), expected);
  assert.equal(sha256(previous), 'e20df7cadb4a6078beea4274bff6fe362c0186c04d96a829c495b565f46ef78f');
  assert.equal(CTG_RUNTIME_PATCH_SHA256, '9a73eb1ded4d9914a554640226949d53caca986ef8b846ef8592fe75a9a1bf92');
  assert.notEqual(expected, CTG_RUNTIME_PATCH_SHA256);
  const release = JSON.parse(load('lib/opencode/runtime-release.json'));
  assert.deepEqual([release.patchSha256, release.sourceRevision], [CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE]);
  assert.equal(CTG_RUNTIME_SOURCE, '843a6c514e606b436a7fe713422ace0a93ad3d61');
  const doc = load('docs/staged-native-upstream-v29.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/67585',
    'https://github.com/anomalyco/opencode/pull/67856',
    'https://github.com/anomalyco/opencode/pull/67711',
    'https://github.com/anomalyco/opencode/pull/64303',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = load('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/ai test/provider-error.test.ts',
    'bun test --cwd packages/cli src/commands/handlers/api.test.ts',
    'bun test --cwd packages/cli test/serve-port.test.ts',
    'bun test --cwd packages/cli test/web-ui.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(load('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  assert.deepEqual(
    [...before.keys()].filter(path => before.get(path) !== after.get(path)),
    ['packages/ai/src/provider-error.ts', 'packages/ai/test/provider-error.test.ts'],
  );
  assert.deepEqual(
    [...after.keys()].filter(path => !before.has(path)),
    [
      'packages/cli/src/commands/commands.ts',
      'packages/cli/src/commands/handlers/api.test.ts',
      'packages/cli/src/commands/handlers/api.ts',
      'packages/cli/src/services/web-ui.ts',
      'packages/cli/test/serve-port.test.ts',
      'packages/cli/test/web-ui.test.ts',
    ],
  );
  const markers = new Map([
    ['packages/ai/src/provider-error.ts', '"sensitive_words_detected"'],
    ['packages/ai/test/provider-error.test.ts', 'classifies NewAPI word-filter rejections reported as HTTP 500'],
    ['packages/cli/src/commands/commands.ts', 'Schema.isBetween({ minimum: 0, maximum: 65_535 })'],
    ['packages/cli/src/commands/handlers/api.ts', 'export async function writeBody'],
    ['packages/cli/src/commands/handlers/api.test.ts', 'writes streamed chunks before the response ends'],
    ['packages/cli/src/services/web-ui.ts', "media-src 'self' data: blob:"],
    ['packages/cli/test/serve-port.test.ts', 'serve rejects an out-of-range port flag'],
    ['packages/cli/test/web-ui.test.ts', "media-src 'self' data: blob:"],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
