import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE } from '../../lib/opencode/runtime.mjs';

export const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
export const digest = value => createHash('sha256').update(value).digest('hex');

export function assertReleasePin(expected) {
  assert.equal(CTG_RUNTIME_PATCH_SHA256, '9a73eb1ded4d9914a554640226949d53caca986ef8b846ef8592fe75a9a1bf92');
  assert.notEqual(expected, CTG_RUNTIME_PATCH_SHA256);
  const release = JSON.parse(read('lib/opencode/runtime-release.json'));
  assert.deepEqual([release.patchSha256, release.sourceRevision], [CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE]);
  assert.equal(CTG_RUNTIME_SOURCE, '843a6c514e606b436a7fe713422ace0a93ad3d61');
}
