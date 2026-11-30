import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sections } from './helpers/patch-sections.mjs';
import { CTG_RUNTIME_PATCH_SHA256, CTG_RUNTIME_SOURCE } from '../lib/opencode/runtime.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const digest = value => createHash('sha256').update(value).digest('hex');
const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v26.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v25.patch');
const expected = 'c32365416643e860c17e89dc7c103a6b3bfada7befc3358cb85e39ffba5e0fdb';
const portedUpstreamFixes = [
  'https://github.com/anomalyco/opencode/pull/67243',
  'https://github.com/anomalyco/opencode/pull/67159',
  'https://github.com/anomalyco/opencode/pull/67200',
];
const focusedSuites = [
  'bun test --cwd packages/core test/model-resolver.test.ts test/aisdk.test.ts',
  'bun test --cwd packages/core test/tool-shell.test.ts',
  'bun test --cwd packages/core test/models.test.ts',
];
const portMarkers = {
  'packages/core/src/provider.ts': [
    'export const LONG_HEADER_TIMEOUT_MS = 600_000',
    '(longHeaderFamilies.some((prefix) => family?.startsWith(prefix)) ? LONG_HEADER_TIMEOUT_MS : DEFAULT_TIMEOUT_MS)',
  ],
  'packages/core/src/aisdk.ts': [
    'const timeouts = Provider.timeouts(options, model.family)',
    'timeouts: Provider.timeouts(model.settings ?? {}, model.family),',
  ],
  'packages/core/test/aisdk.test.ts': ['isolates cached AISDK instances when models on the same provider have different default header timeouts'],
  'packages/core/src/model-resolver.ts': ['new HttpOptions({ ...Provider.timeouts(configured, resolved.family), encoding: Provider.encoding(configured) })'],
  'packages/core/test/model-resolver.test.ts': ['waits 10 minutes for headers from Gemini and DeepSeek models unless settings say otherwise'],
  'packages/core/src/shell.ts': [
    'function keepEnds(head: Buffer, tail: Buffer, tailFrom: number, size: number, maxBytes: number, maxLines: number)',
    'function cutNote(ends: ReturnType<typeof keepEnds>, total: number | undefined, file: string)',
  ],
  'packages/core/test/tool-shell.test.ts': [
    'keeps whole lines at both ends so the truncation note counts only whole lines',
    'cuts both ends on whole UTF-8 characters',
  ],
  'packages/core/src/models-dev.ts': ['const CacheMeta = Schema.Struct({', 'memory.pending = catalog', 'memory.meta = ok ? undefined : { updatedAt, digest }'],
  'packages/core/test/models.test.ts': [
    'refresh() hands its parsed catalog to get() without rereading KV',
    'refresh() serves the new catalog and keeps TTL/digest in memory when KV writes fail',
  ],
};

test('v26 stages the ported upstream fixes without promoting the release pin', () => {
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), 'ada1d588f3ac3bdfca0c288c8c35ce4e4161aa8901caded2a9db0b7dd7d354d8');
  assert.equal(CTG_RUNTIME_PATCH_SHA256, '9a73eb1ded4d9914a554640226949d53caca986ef8b846ef8592fe75a9a1bf92');
  assert.notEqual(expected, CTG_RUNTIME_PATCH_SHA256);
  const release = JSON.parse(read('lib/opencode/runtime-release.json'));
  assert.equal(release.patchSha256, CTG_RUNTIME_PATCH_SHA256);
  assert.equal(release.sourceRevision, CTG_RUNTIME_SOURCE);
  assert.equal(CTG_RUNTIME_SOURCE, '843a6c514e606b436a7fe713422ace0a93ad3d61');
  const doc = read('docs/staged-native-upstream-v26.md');
  assert.ok(doc.includes(expected));
  for (const reference of portedUpstreamFixes) assert.ok(doc.includes(reference), reference);
  const build = read('script/ctg/build-owned-runtime.sh');
  assert.ok(build.includes(`EXPECTED_PATCH="${expected}"`));
  assert.ok(build.includes(candidatePath));
  for (const suite of focusedSuites) assert.ok(build.includes(suite), suite);
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));
});

test('v26 preserves v25 except for the ported upstream fixes and their focused regressions', () => {
  const before = sections(previous);
  const after = sections(candidate);
  assert.deepEqual(
    [...before.keys()].filter(path => before.get(path) !== after.get(path)),
    ['packages/core/src/shell.ts'],
  );
  assert.deepEqual(
    [...after.keys()].filter(path => !before.has(path)),
    [
      'packages/core/src/aisdk.ts',
      'packages/core/src/model-resolver.ts',
      'packages/core/src/models-dev.ts',
      'packages/core/src/provider.ts',
      'packages/core/test/aisdk.test.ts',
      'packages/core/test/model-resolver.test.ts',
      'packages/core/test/models.test.ts',
      'packages/core/test/tool-shell.test.ts',
    ],
  );
  for (const [path, markers] of Object.entries(portMarkers)) {
    for (const marker of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
  }
});
