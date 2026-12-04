# Staged native runtime upstream v28

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v28.patch`.
Candidate patch SHA-256: `e20df7cadb4a6078beea4274bff6fe362c0186c04d96a829c495b565f46ef78f`.
Base revision: combined-v27 (`e3d9a070ba368666b3cd63e8d81ae8f61a641ba2a30aa471275dea225239d9c1`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 278 patch sections; combined-v27 had 275.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v21.

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/67594 — keep AppImage runtime env out of the background service

- Upstream merge commit: `18f5774097cdc2ac48ed96fa7eb1559f902d775b` (`fix(client): keep AppImage runtime env out of the background service`).
- Applies at the pin because `packages/client/src/service-contender.ts` is byte-identical between the v2.0.32 pin and the upstream parent, and the spawned contender inherits `process.env` directly.
- Ported `appImageEnv` (`APPIMAGE`, `APPDIR`, `ARGV0`, `OWD` cleared) into the contender spawn environment while preserving explicit `env` overrides.
- Not ported: no upstream test existed; added a focused regression in `packages/client/test/service-contender-pool.test.ts` proving contenders do not inherit AppImage variables.

### https://github.com/anomalyco/opencode/pull/67666 — keep saved shell output when old commands are evicted

- Upstream merge commit: `83fffc8b53deb490ee9f761190edef3965a4be71` (`fix(core): keep saved shell output when old commands are evicted`).
- Applies at the pin because `packages/core/src/shell.ts` still has the same exited-command retention cap (`EXITED_LIMIT = 25`) and `removeCommand` deleted both the in-memory command and its output file on eviction.
- Ported the upstream `forget(id, removeFile = false)` split as `forgetCommand(id, removeFile = false)`: eviction forgets the command but keeps `command.file`; explicit `Shell.remove` still deletes the file, and the age sweep remains responsible for later file cleanup.
- Not ported: upstream's remote-sweep bookkeeping and newer shell test files, which are absent at the pin.
- Regression coverage: extended `packages/core/test/shell-retention.test.ts` to assert explicit removal deletes the output file while eviction leaves it on disk.

### https://github.com/anomalyco/opencode/pull/67691 — stop reading every user message to find the first

- Upstream merge commit: `81e5d488bcc24575cf27c8fd5754b70f598ff27b` (`perf(core): stop reading every user message to find the first`).
- Applies at the pin because `packages/core/src/session/history.ts` `firstUserMessage` still selects every user row for the session, orders by `seq`, and only then takes the first decoded message.
- Ported the upstream `.limit(1)` to the Drizzle query. The pin returns a decoded `SessionMessage.Info` rather than upstream's current row text, so only the query-level limit was applicable.
- Regression coverage: `packages/core/test/session-title.test.ts` exercises title generation through `SessionHistory.firstUserMessage`; it is now in the focused build suites.

## Focused validation suites added for this candidate

- `bun test --cwd packages/client test/service-contender-pool.test.ts`
- `bun test --cwd packages/core test/shell-retention.test.ts`
- `bun test --cwd packages/core test/session-title.test.ts`
