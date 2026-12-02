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

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v28.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v27.patch');
const expected = 'e20df7cadb4a6078beea4274bff6fe362c0186c04d96a829c495b565f46ef78f';
const portedUpstreamFixes = [
  'https://github.com/anomalyco/opencode/pull/67594',
  'https://github.com/anomalyco/opencode/pull/67666',
  'https://github.com/anomalyco/opencode/pull/67691',
];
const focusedSuites = [
  'bun test --cwd packages/client test/service-contender-pool.test.ts',
  'bun test --cwd packages/core test/shell-retention.test.ts',
  'bun test --cwd packages/core test/session-title.test.ts',
];
const portMarkers = {
  'packages/client/src/service-contender.ts': ['const appImageEnv =', 'env: { ...process.env, ...appImageEnv, ...env }'],
  'packages/client/test/service-contender-pool.test.ts': ['drops AppImage runtime env from contenders'],
  'packages/core/src/shell.ts': ['const forgetCommand = Effect.fnUntraced(function* (id: Shell.ID, removeFile = false)', 'yield* forgetCommand(oldest)'],
  'packages/core/test/shell-retention.test.ts': ['expect(existsSync(oldest.file)).toBe(true)', 'expect(existsSync(removed.file)).toBe(false)'],
  'packages/core/src/session/history.ts': ['.limit(1)'],
};

test('v28 stages the ported upstream fixes without promoting the release pin', () => {
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'e3d9a070ba368666b3cd63e8d81ae8f61a641ba2a30aa471275dea225239d9c1');
  assert.equal(CTG_RUNTIME_PATCH_SHA256, '9a73eb1ded4d9914a554640226949d53caca986ef8b846ef8592fe75a9a1bf92');
  assert.notEqual(expected, CTG_RUNTIME_PATCH_SHA256);
  const release = JSON.parse(read('lib/opencode/runtime-release.json'));
  assert.deepEqual([release.patchSha256, release.sourceRevision], [CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE]);
  assert.equal(CTG_RUNTIME_SOURCE, '843a6c514e606b436a7fe713422ace0a93ad3d61');

  const doc = read('docs/staged-native-upstream-v28.md');
  for (const reference of [expected, ...portedUpstreamFixes]) assert.ok(doc.includes(reference), reference);
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [`EXPECTED_PATCH="${expected}"`, candidatePath, ...focusedSuites]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));
});

test('v28 preserves v27 except for the ported upstream fixes and their focused regressions', () => {
  const before = sections(previous);
  const after = sections(candidate);
  assert.deepEqual(
    [...before.keys()].filter(path => before.get(path) !== after.get(path)),
    ['packages/core/src/shell.ts', 'packages/core/test/shell-retention.test.ts'],
  );
  assert.deepEqual(
    [...after.keys()].filter(path => !before.has(path)),
    [
      'packages/client/src/service-contender.ts',
      'packages/client/test/service-contender-pool.test.ts',
      'packages/core/src/session/history.ts',
    ],
  );
  for (const [path, markers] of Object.entries(portMarkers)) {
    for (const marker of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
  }
});
