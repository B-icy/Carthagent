import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sections } from './helpers/patch-sections.mjs';
import { CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE } from '../lib/opencode/runtime.mjs';

const load = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v28.patch';
const candidate = load(candidatePath);
const previous = load('docs/patches/opencode-v2.0.32-session-ui-combined-v27.patch');

test('v28 stages three upstream fixes without moving the release pin', () => {
  const expected = 'e20df7cadb4a6078beea4274bff6fe362c0186c04d96a829c495b565f46ef78f';
  assert.equal(sha256(candidate), expected);
  assert.equal(sha256(previous), 'e3d9a070ba368666b3cd63e8d81ae8f61a641ba2a30aa471275dea225239d9c1');
  assert.equal(CTG_RUNTIME_PATCH_SHA256, '9a73eb1ded4d9914a554640226949d53caca986ef8b846ef8592fe75a9a1bf92');
  assert.notEqual(expected, CTG_RUNTIME_PATCH_SHA256);
  const release = JSON.parse(load('lib/opencode/runtime-release.json'));
  assert.deepEqual([release.patchSha256, release.sourceRevision], [CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE]);
  assert.equal(CTG_RUNTIME_SOURCE, '843a6c514e606b436a7fe713422ace0a93ad3d61');
  const doc = load('docs/staged-native-upstream-v28.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/67594',
    'https://github.com/anomalyco/opencode/pull/67666',
    'https://github.com/anomalyco/opencode/pull/67691',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = load('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/client test/service-contender-pool.test.ts',
    'bun test --cwd packages/core test/shell-retention.test.ts',
    'bun test --cwd packages/core test/session-title.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(load('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  assert.deepEqual(
    [...before.keys()].filter(path => before.get(path) !== after.get(path)),
    ['packages/core/src/shell.ts', 'packages/core/test/shell-retention.test.ts'],
  );
  assert.deepEqual(
    [...after.keys()].filter(path => !before.has(path)),
    ['packages/client/src/service-contender.ts', 'packages/client/test/service-contender-pool.test.ts', 'packages/core/src/session/history.ts'],
  );
  const markers = new Map([
    ['packages/client/src/service-contender.ts', 'env: { ...process.env, ...appImageEnv, ...env }'],
    ['packages/client/test/service-contender-pool.test.ts', 'drops AppImage runtime env from contenders'],
    ['packages/core/src/shell.ts', 'yield* forgetCommand(oldest)'],
    ['packages/core/test/shell-retention.test.ts', 'expect(existsSync(oldest.file)).toBe(true)'],
    ['packages/core/src/session/history.ts', '.limit(1)'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
