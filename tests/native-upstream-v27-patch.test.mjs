import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sections } from './helpers/patch-sections.mjs';
import { CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE } from '../lib/opencode/runtime.mjs';

function read(path) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v27.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v26.patch');
const expected = 'e3d9a070ba368666b3cd63e8d81ae8f61a641ba2a30aa471275dea225239d9c1';
const portedUpstreamFixes = ['https://github.com/anomalyco/opencode/pull/67098'];
const focusedSuites = ['bun test --cwd packages/core test/tool-execute.test.ts'];
const portMarkers = {
  'packages/core/src/tool/runtime.ts': [
    'Effect.mapError(settleError)',
    'const settleError = (error: unknown): Tool.Error => {',
    'const findSettlement = (error: unknown): Permission.Error | undefined => {',
    'const settlementMessage = (error: Permission.Error) => {',
  ],
  'packages/core/test/tool-execute.test.ts': [
    'permission settlements keep their reason through tool error wrappers',
    'permission hard declines remain defects at the settlement boundary',
  ],
};

test('v27 stages the ported upstream fixes without promoting the release pin', () => {
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'c32365416643e860c17e89dc7c103a6b3bfada7befc3358cb85e39ffba5e0fdb');
  assert.equal(CTG_RUNTIME_PATCH_SHA256, '9a73eb1ded4d9914a554640226949d53caca986ef8b846ef8592fe75a9a1bf92');
  assert.notEqual(expected, CTG_RUNTIME_PATCH_SHA256);
  const release = JSON.parse(read('lib/opencode/runtime-release.json'));
  assert.deepEqual([release.patchSha256, release.sourceRevision], [CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE]);
  assert.equal(CTG_RUNTIME_SOURCE, '843a6c514e606b436a7fe713422ace0a93ad3d61');

  const doc = read('docs/staged-native-upstream-v27.md');
  for (const reference of [expected, candidatePath, ...portedUpstreamFixes]) assert.ok(doc.includes(reference), reference);
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [`EXPECTED_PATCH="${expected}"`, candidatePath, ...focusedSuites]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));
});

test('v27 preserves v26 except for the ported upstream fixes and their focused regressions', () => {
  const before = sections(previous);
  const after = sections(candidate);
  for (const [path, patch] of before) assert.equal(after.get(path), patch);
  assert.equal(after.size, before.size + 2);
  assert.ok(after.has('packages/core/src/tool/runtime.ts'));
  assert.ok(after.has('packages/core/test/tool-execute.test.ts'));
  for (const [path, markers] of Object.entries(portMarkers)) {
    for (const marker of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
  }
});
