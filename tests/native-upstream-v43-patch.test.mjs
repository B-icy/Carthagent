import test from 'node:test';
import assert from 'node:assert/strict';
import { sections } from './helpers/patch-sections.mjs';
import { assertReleasePin, digest, read } from './helpers/native-runtime-patch.mjs';

const candidatePath = 'docs/patches/opencode-v2.0.32-session-ui-combined-v43.patch';
const candidate = read(candidatePath);
const previous = read('docs/patches/opencode-v2.0.32-session-ui-combined-v42.patch');

test('v43 stages three upstream fixes without moving the release pin', () => {
  const expected = '52b137721061e240c7152c31193c3677997031b24362bd009c74add8c86738d5';
  assert.equal(digest(candidate), expected);
  assert.equal(digest(previous), '8ccc60f6806ac76bd95fb7899560da1cd7e14c9302fa396ca5d845f411bc95c6');
  assertReleasePin(expected);
  const doc = read('docs/staged-native-upstream-v43.md');
  for (const reference of [
    expected,
    'https://github.com/anomalyco/opencode/pull/72170',
    'https://github.com/anomalyco/opencode/pull/72231',
    'https://github.com/anomalyco/opencode/pull/71748',
  ]) {
    assert.ok(doc.includes(reference), reference);
  }
  const build = read('script/ctg/build-owned-runtime.sh');
  for (const reference of [
    `EXPECTED_PATCH="${expected}"`,
    candidatePath,
    'bun test --cwd packages/core test/permission.test.ts',
    'bun test --cwd packages/core test/session-revert.test.ts',
    'bun test --cwd packages/core --test-name-pattern "SessionRevert operations" test/session-owned.test.ts',
    'bun test --cwd packages/core test/session-step.test.ts',
    'bun test --cwd packages/server test/persistent-pty.test.ts',
  ]) {
    assert.ok(build.includes(reference), reference);
  }
  assert.ok(read('.github/workflows/publish-owned-opencode-runtime.yml').includes(candidatePath));

  const before = sections(previous);
  const after = sections(candidate);
  const changed = [...after.keys()].filter(path => before.get(path) !== after.get(path)).sort();
  assert.deepEqual(changed, [
    'packages/core/src/permission.ts',
    'packages/core/src/session/model-request.ts',
    'packages/core/src/session/revert.ts',
    'packages/core/src/session/runner/step.ts',
    'packages/core/test/permission.test.ts',
    'packages/core/test/session-owned.test.ts',
    'packages/core/test/session-revert.test.ts',
    'packages/core/test/session-step.test.ts',
    'packages/server/src/handlers/persistent-pty.ts',
    'packages/server/test/persistent-pty.test.ts',
    'packages/tui/src/app.tsx',
  ]);
  const markers = new Map([
    ['packages/core/src/permission.ts', 'Permission.CancelledError'],
    ['packages/core/src/session/model-request.ts', 'export type InteractionError'],
    ['packages/core/src/session/revert.ts', 'snapshot: revertFiles ? original : undefined'],
    ['packages/core/src/session/runner/step.ts', 'function classifyInteraction'],
    ['packages/core/test/permission.test.ts', 'cancels pending and new prompts on location shutdown'],
    ['packages/core/test/session-owned.test.ts', 'skips snapshot capture and diff when staging with files: false'],
    ['packages/core/test/session-revert.test.ts', 'preserves edits made after staging files: false'],
    ['packages/core/test/session-step.test.ts', 'continues after a location-closed permission cancellation'],
    ['packages/server/src/handlers/persistent-pty.ts', 'configuredShell(session?.location ?? requestRef(ctx.request))'],
    ['packages/server/test/persistent-pty.test.ts', 'expect(configured.command).toBe(configuredShell)'],
    ['packages/tui/src/app.tsx', '<Show when={plugins.ready() && !resolving()}>'],
  ]);
  for (const [path, marker] of markers) assert.ok(after.get(path).includes(marker), `${path}: ${marker}`);
});
