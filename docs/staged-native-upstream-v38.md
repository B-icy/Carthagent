# Staged native runtime upstream v38

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v38.patch`.
Candidate patch SHA-256: `b3775c7d7621480ed7a48beee086e7ecb03187dbfaf0a26b5845c6aa300e8f90`.
Base revision: combined-v37 (`7d33592e7f644bc167930e16933ffb84aac08c1c7cd415bba39afb3bcacfb38e`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 317 patch sections; combined-v37 also had 317.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v29 until candidate promotion.

## Carried upstream fixes

v38 retains the v30-v33 upstream fixes, including:

- https://github.com/anomalyco/opencode/pull/68827
- https://github.com/anomalyco/opencode/pull/69149
- https://github.com/anomalyco/opencode/pull/68947
- https://github.com/anomalyco/opencode/pull/68950
- https://github.com/anomalyco/opencode/pull/69017
- https://github.com/anomalyco/opencode/pull/69148
- https://github.com/anomalyco/opencode/pull/68824

## v38 repair scope

v38 does not port a new upstream fix. It carries the v34-v38 prebuild repairs and fixes the remaining Windows namespace mismatch exposed by v37:

- Folder-browser fixture responses now use the same path style as the simulated server location instead of mixing POSIX response locations with Windows target paths.
- The explicit cross-style regression now gives the POSIX case a POSIX server location even when the test host is Windows.
- New-session and Home folder-switch fixtures type POSIX logical server paths because their fake server location is the fixed POSIX `/tmp/opencode` tree. They no longer type host-native Windows temp paths into a POSIX server namespace.
- The new-session fake server now maps the host process working directory used during app bootstrap into its fixed POSIX namespace. This keeps the app bootstrap location, folder-browser base and typed logical paths in one server path style on Windows.

The v37 repairs carried forward are host-independent logical server fixture paths. The v36 repair carried forward is server-location-owned rooted path resolution. The v35 repairs carried forward are server-style-aware folder-browser paths and host-independent new-session preflight fixtures. The v34 repairs carried forward are scroll restoration, bordered-dialog sizing, compact shell-exit status, redesigned picker test waits, Windows service-contender cleanup, and cold PowerShell startup budget handling.

## Focused validation

Local patched-tree validation with Bun 1.4.2:

- `bun test --cwd packages/tui --timeout 30000 test/sidebar/folder-browser.test.ts test/sidebar/folder-switch-onboarding.test.tsx test/sidebar/new-session-flow.test.tsx` — 31 pass, 0 fail.
- `bun test --cwd packages/tui --timeout 60000` — 1691 pass, 2 skip, 0 fail across 199 files.
- `bun run check` from the OpenCode repository root — lint and 35 typechecks pass.

These results validate the patched tree locally; they do not replace the required five-platform prebuild.
