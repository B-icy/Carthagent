# Staged native runtime upstream v34

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v34.patch`.
Candidate patch SHA-256: `38c76598b95e85803bb5ae461f021f3eabe7c61e5cb2893038834529048b0494`.
Base revision: combined-v33 (`3d395b81e04d0ec0a8c59e698313a11591434df5d2ee83bf78cee2fa1153b7c1`), the upstream fix patch staged by #375.
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 317 patch sections; combined-v33 had 316.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v29 until candidate promotion.

## Carried upstream fixes

v34 retains the v30-v33 upstream fixes, including:

- https://github.com/anomalyco/opencode/pull/68827
- https://github.com/anomalyco/opencode/pull/69149
- https://github.com/anomalyco/opencode/pull/68947
- https://github.com/anomalyco/opencode/pull/68950
- https://github.com/anomalyco/opencode/pull/69017
- https://github.com/anomalyco/opencode/pull/69148
- https://github.com/anomalyco/opencode/pull/68824

## v34 repair scope

v34 does not port a new upstream fix. It repairs regressions exposed by the first five-platform v33 prebuild while preserving the reviewed UI redesign:

- Restores the session transcript's initial scroll restoration and first-message loading indicator behavior.
- Accounts for bordered dialog chrome when truncating error-detail paths and sizing the diff-help viewport.
- Uses compact shell-exit status text at narrow widths so the exit code remains visible.
- Updates new-session picker tests for the unified folder picker copy and interaction flow.
- Makes the service-contender descendant cleanup tolerate an already-exited child on Windows while keeping the descendant detached.
- Gives shell-permission tests enough time for cold PowerShell startup on shared runners without changing their permission assertions.

## Focused validation

Local patched-tree validation with Bun 1.4.2:

- `bun test --cwd packages/tui --timeout 60000 test/session-home.test.tsx` — 17 pass, 0 fail.
- `bun test --cwd packages/tui test/component/dialog-error-details.test.tsx` — 2 pass, 0 fail.
- `bun test --cwd packages/tui test/cli/tui/diff-viewer.test.tsx --test-name-pattern 'compact help scrolls'` — 1 pass, 0 fail.
- `bun test --cwd packages/tui --timeout 30000 test/new-session-id.test.tsx test/app-lifecycle.test.tsx --test-name-pattern 'first new session|uses the resolved launch directory'` — 3 pass, 0 fail.
- `bun test --cwd packages/tui --timeout 30000 test/component/dialog-shell-output.test.tsx --test-name-pattern 'shell output opens'` — 2 pass, 0 fail.
- `bun test --cwd packages/client --timeout 30000 test/service-contender-pool.test.ts` — 8 pass, 0 fail.
- `bun test --cwd packages/core --timeout 30000 test/tool-shell.test.ts` — 71 pass, 42 skip, 0 fail.

These focused results do not replace the required five-platform prebuild.
