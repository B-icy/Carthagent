# Staged native runtime upstream v35

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v35.patch`.
Candidate patch SHA-256: `bb98e0f6eaa8e12d777a69ad182f9dfc797dd9f63c6bb0570a00ad29d874ce73`.
Base revision: combined-v34 (`38c76598b95e85803bb5ae461f021f3eabe7c61e5cb2893038834529048b0494`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 317 patch sections; combined-v34 also had 317.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v29 until candidate promotion.

## Carried upstream fixes

v35 retains the v30-v33 upstream fixes, including:

- https://github.com/anomalyco/opencode/pull/68827
- https://github.com/anomalyco/opencode/pull/69149
- https://github.com/anomalyco/opencode/pull/68947
- https://github.com/anomalyco/opencode/pull/68950
- https://github.com/anomalyco/opencode/pull/69017
- https://github.com/anomalyco/opencode/pull/69148
- https://github.com/anomalyco/opencode/pull/68824

## v35 repair scope

v35 does not port a new upstream fix. It carries the v34 repairs for the first five-platform prebuild and fixes the Windows prebuild's new-session picker failures:

- Folder-browser path operations now follow the server path style instead of the client host operating system. POSIX server locations such as `/tmp/opencode` are no longer rewritten to a Windows drive path on a Windows client, while Windows server locations such as `D:\srv` keep Windows path semantics on every client.
- The new-session preflight fixture no longer resolves logical POSIX server paths through the host operating system.
- A regression covers POSIX and Windows server path styles independent of the host running the TUI.

The v34 repairs carried forward are scroll restoration, bordered-dialog sizing, compact shell-exit status, redesigned picker test waits, Windows service-contender cleanup, and cold PowerShell startup budget handling.

## Focused validation

Local patched-tree validation with Bun 1.4.2:

- `bun test --cwd packages/tui --timeout 60000` — 1691 pass, 2 skip, 0 fail across 199 files.
- `bun test --cwd packages/tui --timeout 30000 test/sidebar/folder-browser.test.ts test/sidebar/new-session-preflight.test.tsx` — 36 pass, 0 fail.
- `bun test --cwd packages/tui --timeout 30000 test/sidebar/new-session-preflight.test.tsx test/new-session-id.test.tsx test/app-lifecycle.test.tsx --test-name-pattern 'starts the current folder|typed direct path|Ctrl\+S starts|browse mode opens|model unavailable|uses the resolved launch directory|first new session uses'` — 8 pass, 0 fail.
- `bun typecheck` from `packages/tui` — pass.
- `bun test --cwd packages/client --timeout 30000 test/service-contender-pool.test.ts` — 8 pass, 0 fail.
- `bun test --cwd packages/core --timeout 30000 test/tool-shell.test.ts` — 71 pass, 42 skip, 0 fail.

These focused results do not replace the required five-platform prebuild.
