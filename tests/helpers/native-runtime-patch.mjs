import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE } from '../../lib/opencode/runtime.mjs';

export const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
export const digest = value => createHash('sha256').update(value).digest('hex');

export function assertReleasePin(expected, { published = false } = {}) {
  assert.equal(CTG_RUNTIME_PATCH_SHA256, 'b3775c7d7621480ed7a48beee086e7ecb03187dbfaf0a26b5845c6aa300e8f90');
  if (published) assert.equal(expected, CTG_RUNTIME_PATCH_SHA256);
  else assert.notEqual(expected, CTG_RUNTIME_PATCH_SHA256);
  const release = JSON.parse(read('lib/opencode/runtime-release.json'));
  assert.deepEqual([release.patchSha256, release.sourceRevision], [CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE]);
  assert.equal(CTG_RUNTIME_SOURCE, '843a6c514e606b436a7fe713422ace0a93ad3d61');
}
