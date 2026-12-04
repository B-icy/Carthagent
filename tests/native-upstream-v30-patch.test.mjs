import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v30.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v29.patch');

test('v30 stages four upstream fixes without moving the release pin', () => {
  const expected = '257d3032127341e2f90f82c772da9e653b5323169cb453836c1cefff3bb4ad94';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '424eb96b1f03f1dc61c108e26d122716d3174e5db8e559538831792e82e00310');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v30.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/68281',
    'https://github.com/anomalyco/opencode/pull/68062',
    'https://github.com/anomalyco/opencode/pull/68184',
    'https://github.com/anomalyco/opencode/pull/68108',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/client test/service-contender-pool.test.ts',
    'bun test --cwd packages/schema test/model.test.ts',
    'bun test --cwd packages/core test/model-resolver.test.ts',
    'bun test --cwd packages/core test/plugin/tool-input-repair.test.ts',
    'bun test --cwd packages/core test/worktree.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  assert.deepEqual(
    [...before.keys()].filter(path => before.get(path) !== after.get(path)),
    [
      'packages/client/src/promise/generated/types.ts',
      'packages/client/src/service-contender.ts',
      'packages/client/test/service-contender-pool.test.ts',
      'packages/core/test/model-resolver.test.ts',
      'packages/protocol/openapi.json',
      'packages/schema/src/model-compatibility.ts',
    ],
  );
  assert.deepEqual(
    [...after.keys()].filter(path => !before.has(path)),
    [
      'packages/core/src/plugin/tool-input-repair.ts',
      'packages/core/src/worktree.ts',
      'packages/core/test/plugin/tool-input-repair.test.ts',
      'packages/core/test/worktree.test.ts',
      'packages/schema/test/model.test.ts',
    ],
  );
  const markers = new Map([
    ['packages/client/src/service-contender.ts', 'const stderrDrain = 100'],
    ['packages/client/test/service-contender-pool.test.ts', 'reports a startup failure while a descendant keeps stderr open'],
    ['packages/schema/src/model-compatibility.ts', 'requireSignature: Schema.Boolean.pipe(optional)'],
    ['packages/client/src/promise/generated/types.ts', 'requireSignature?: boolean'],
    ['packages/protocol/openapi.json', '"requireSignature"'],
    ['packages/core/test/model-resolver.test.ts', 'requireSignature: false'],
    ['packages/schema/test/model.test.ts', 'requireSignature: false'],
    ['packages/core/src/plugin/tool-input-repair.ts', 'typeof input === "string" ? Option.getOrUndefined(decodeJson(input))'],
    ['packages/core/test/plugin/tool-input-repair.test.ts', 'Only shell keeps a `cwd` as its `workdir`'],
    ['packages/core/src/worktree.ts', 'selected.remove({ directory: result.directory, force: true })'],
    ['packages/core/test/worktree.test.ts', 'rolls back a worktree when the start command fails'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
