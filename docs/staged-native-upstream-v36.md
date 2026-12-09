# Staged native runtime upstream v36

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v36.patch`.
Candidate patch SHA-256: `d39ea023140acbc1719d2cdca9058ee5e3e064d5c35656aee770c345b38a3615`.
Base revision: combined-v35 (`bb98e0f6eaa8e12d777a69ad182f9dfc797dd9f63c6bb0570a00ad29d874ce73`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 317 patch sections; combined-v35 also had 317.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v29 until candidate promotion.

## Carried upstream fixes

v36 retains the v30-v33 upstream fixes, including:

- https://github.com/anomalyco/opencode/pull/68827
- https://github.com/anomalyco/opencode/pull/69149
- https://github.com/anomalyco/opencode/pull/68947
- https://github.com/anomalyco/opencode/pull/68950
- https://github.com/anomalyco/opencode/pull/69017
- https://github.com/anomalyco/opencode/pull/69148
- https://github.com/anomalyco/opencode/pull/68824

## v36 repair scope

v36 does not port a new upstream fix. It carries the v34/v35 repairs for the first five-platform prebuilds and fixes the Windows folder-browser unit regressions exposed by v35:

- Folder-browser path resolution now follows the current server location's path style before interpreting rooted input. A rooted `/deep` typed against a Windows server resolves to that server's current drive, while POSIX server locations keep POSIX semantics on every client.
- The Windows-server regression covers drive-relative rooted input as well as drive-letter paths.

The v35 repairs carried forward are server-style-aware folder-browser paths and host-independent new-session preflight fixtures. The v34 repairs carried forward are scroll restoration, bordered-dialog sizing, compact shell-exit status, redesigned picker test waits, Windows service-contender cleanup, and cold PowerShell startup budget handling.

## Focused validation

Local patched-tree validation with Bun 1.4.2:

- `bun test --cwd packages/tui --timeout 60000` — 1691 pass, 2 skip, 0 fail across 199 files.
- `bun test --cwd packages/tui --timeout 30000 test/sidebar/folder-browser.test.ts test/sidebar/new-session-preflight.test.tsx` — 36 pass, 0 fail.
- `bun run check` from the OpenCode repository root — lint and 35 typechecks pass.

These results do not replace the required five-platform prebuild.
