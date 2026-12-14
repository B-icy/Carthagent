import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v40.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v39.patch');

test('v40 stages eleven upstream fixes without moving the release pin', () => {
  const expected = 'd219bf47405551ae84828c91d5e5fca0b9298debcf609c45941465cfca6dcfc5';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '8cfdf35c0bda099570eaf5cc77ed370ce5fffb3d3691249577f1d86793094e70');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v40.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/70871',
    'https://github.com/anomalyco/opencode/pull/70887',
    'https://github.com/anomalyco/opencode/pull/70866',
    'https://github.com/anomalyco/opencode/pull/70867',
    'https://github.com/anomalyco/opencode/pull/70870',
    'https://github.com/anomalyco/opencode/pull/70891',
    'https://github.com/anomalyco/opencode/pull/70874',
    'https://github.com/anomalyco/opencode/pull/70869',
    'https://github.com/anomalyco/opencode/pull/70892',
    'https://github.com/anomalyco/opencode/pull/70879',
    'https://github.com/anomalyco/opencode/pull/70710',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/core test/session-stats.test.ts',
    'bun test --cwd packages/core test/tool-search.test.ts',
    'bun test --cwd packages/core test/ripgrep.test.ts',
    'bun test --cwd packages/core test/job.test.ts',
    'bun test --cwd packages/core test/session-store.test.ts',
    'bun test --cwd packages/core test/session-projector.test.ts',
    'bun test --cwd packages/core test/v1-migration.test.ts',
    'test/plugin/session-remove.test.ts',
    'bun test --cwd packages/core test/plugin/websearch.test.ts test/tool-websearch.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/cli/script/build.ts',
    'packages/cli/script/service-smoke.ts',
    'packages/core/src/bus.ts',
    'packages/core/src/database/migration/20260804233008_loose_psylocke.ts',
    'packages/core/src/database/v1-migration.bun.ts',
    'packages/core/src/filesystem/search.ts',
    'packages/core/src/job.ts',
    'packages/core/src/plugin/websearch/mcp.ts',
    'packages/core/src/ripgrep.ts',
    'packages/core/src/session/stats.ts',
    'packages/core/src/session/store.ts',
    'packages/core/src/tool/plugin/glob.ts',
    'packages/core/test/job.test.ts',
    'packages/core/test/plugin/session-remove.test.ts',
    'packages/core/test/plugin/websearch.test.ts',
    'packages/core/test/ripgrep.test.ts',
    'packages/core/test/session-projector.test.ts',
    'packages/core/test/session-stats.test.ts',
    'packages/core/test/session-store.test.ts',
    'packages/core/test/tool-search.test.ts',
    'packages/core/test/v1-migration.test.ts',
    'packages/plugin/src/promise/adapter.ts',
  ]);
  const markers = new Map([
    ['packages/cli/script/build.ts', 'return baselineFlag ? item.avx2 === false : item.avx2 !== false'],
    ['packages/cli/script/service-smoke.ts', '[^"?#]+\\.js(?:\\?[^"#]*)?'],
    ['packages/core/src/bus.ts', 'coalesce((SELECT max(enqueued_seq) FROM ${SessionInboxTable}'],
    ['packages/core/src/database/migration/20260804233008_loose_psylocke.ts', 'CREATE TABLE migration_v1_api_message AS'],
    ['packages/core/src/database/v1-migration.bun.ts', 'FROM migration_v1_api_message WHERE session_id = ${next.id}'],
    ['packages/core/src/filesystem/search.ts', 'path.sep === "\\\\" ? item.path.replaceAll'],
    ['packages/core/src/job.ts', 'if (!job || job.scope !== generation || job.info.status !== "running" || job.isBackgrounded) return jobs'],
    ['packages/core/src/plugin/websearch/mcp.ts', 'parser.feed(body + "\\n\\n")'],
    ['packages/core/src/ripgrep.ts', 'const separators = path.sep === "\\\\" ? value.replaceAll("\\\\", "/") : value'],
    ['packages/core/src/session/stats.ts', 'const count = (value: number | null) => Math.max(0, value ?? 0)'],
    ['packages/core/src/session/store.ts', "Only the project's own directory proves that such a row is at the root"],
    ['packages/core/src/tool/plugin/glob.ts', 'const searchPath = input.path ?? "."'],
    ['packages/core/test/job.test.ts', 'keeps a same-ID replacement blocked when the cancelled job'],
    ['packages/core/test/plugin/session-remove.test.ts', '_tag: "SessionNotFoundError"'],
    ['packages/core/test/plugin/websearch.test.ts', 'reads compact and multiline SSE data fields as complete MCP responses'],
    ['packages/core/test/ripgrep.test.ts', 'preserves leading and embedded backslashes in search results'],
    ['packages/core/test/session-projector.test.ts', 'publishes after existing messages when the session counter is missing'],
    ['packages/core/test/session-stats.test.ts', 'never returns negative token counters from stored messages'],
    ['packages/core/test/session-store.test.ts', 'includes migrated root sessions without treating every missing subpath as the root'],
    ['packages/core/test/tool-search.test.ts', 'glob treats null and undefined as literal directory names'],
    ['packages/core/test/v1-migration.test.ts', 'keeps V1 API history alongside legacy sessions through upgrade'],
    ['packages/plugin/src/promise/adapter.ts', 'isMissingSession(error)'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
