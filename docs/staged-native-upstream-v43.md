# Staged native runtime upstream v43

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v43.patch`.
Candidate patch SHA-256: `52b137721061e240c7152c31193c3677997031b24362bd009c74add8c86738d5`.
Base revision: combined-v42 (`8ccc60f6806ac76bd95fb7899560da1cd7e14c9302fa396ca5d845f411bc95c6`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 380 patch sections; combined-v42 had 373.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v38 until candidate promotion.

## Carried upstream fixes

v43 retains the v30-v33 and v39-v42 upstream fixes, including:

- https://github.com/anomalyco/opencode/pull/68827
- https://github.com/anomalyco/opencode/pull/69149
- https://github.com/anomalyco/opencode/pull/68947
- https://github.com/anomalyco/opencode/pull/68950
- https://github.com/anomalyco/opencode/pull/69017
- https://github.com/anomalyco/opencode/pull/69148
- https://github.com/anomalyco/opencode/pull/68824
- https://github.com/anomalyco/opencode/pull/69570
- https://github.com/anomalyco/opencode/pull/70182
- https://github.com/anomalyco/opencode/pull/70147
- https://github.com/anomalyco/opencode/pull/70192
- https://github.com/anomalyco/opencode/pull/70086
- https://github.com/anomalyco/opencode/pull/70027
- https://github.com/anomalyco/opencode/pull/70336
- https://github.com/anomalyco/opencode/pull/70177
- https://github.com/anomalyco/opencode/pull/70871
- https://github.com/anomalyco/opencode/pull/70887
- https://github.com/anomalyco/opencode/pull/70866
- https://github.com/anomalyco/opencode/pull/70867
- https://github.com/anomalyco/opencode/pull/70870
- https://github.com/anomalyco/opencode/pull/70891
- https://github.com/anomalyco/opencode/pull/70874
- https://github.com/anomalyco/opencode/pull/70869
- https://github.com/anomalyco/opencode/pull/70892
- https://github.com/anomalyco/opencode/pull/70879
- https://github.com/anomalyco/opencode/pull/70710
- https://github.com/anomalyco/opencode/pull/70997
- https://github.com/anomalyco/opencode/pull/71150
- https://github.com/anomalyco/opencode/pull/71300
- https://github.com/anomalyco/opencode/pull/71301
- https://github.com/anomalyco/opencode/pull/71304
- https://github.com/anomalyco/opencode/pull/71322
- https://github.com/anomalyco/opencode/pull/71333
- https://github.com/anomalyco/opencode/pull/70516
- https://github.com/anomalyco/opencode/pull/71382
- https://github.com/anomalyco/opencode/pull/71425
- https://github.com/anomalyco/opencode/pull/71399
- https://github.com/anomalyco/opencode/pull/70223

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/72170 — skip git snapshots on metadata-only revert stage

- Upstream merge commit: `43d47478c315c7fe87475d255f45274696c4941c` (`fix(core): skip git snapshots on metadata-only revert stage`).
- Applies at the pin because `packages/core/src/session/revert.ts` captures and diffs git snapshots even when `stage` is called with `files: false`, so a metadata-only revert can overwrite user edits made after staging when a later file revert is cleared.
- Ported the files-aware revert plan, conditional snapshot capture/diff, and omission of the staged snapshot for metadata-only reverts. The pin still brands stored snapshot IDs explicitly and does not have upstream's later `beforeRestore` hook or `SessionHistory` row decoder, so those unrelated upstream changes were not ported. The regression was adapted to the pin's direct git initialization fixture.
- Regression coverage: `packages/core/test/session-revert.test.ts` proves metadata-only staging preserves the working file, a later file revert restores the original, and clearing that revert preserves the user's post-staging edit. The verbatim `packages/core/test/session-owned.test.ts` mock regression proves `files: false` performs no capture or diff while still restoring a prior file revert before clearing it.

### https://github.com/anomalyco/opencode/pull/72231 — resolve configured shell for persistent terminals

- Upstream merge commit: `46334e0f2c28c40d13ab8b6e43c0e174505f874c` (`fix(server): resolve configured shell for persistent terminals`).
- Applies at the pin because `packages/server/src/handlers/persistent-pty.ts` passes an omitted terminal command directly to the machine-wide persistent PTY service, bypassing the session Location's configured `shell` even though `ShellSelect`, `LocationServiceMap`, and per-request Location resolution exist at the pin.
- Ported Location-aware shell resolution, session-location lookup, request-location fallback, plugin activation, and failure fallback semantics. The pin does not have upstream's newer server handoff, authorization, or persistent-terminal daemon test harness, so the port keeps the pin handler shape and extends its real-terminal integration test instead. The regression also disables model fetching, matching upstream's updated test setup.
- Regression coverage: `packages/server/test/persistent-pty.test.ts` proves a terminal created for a configured session uses that Location's shell and a missing session falls back to the request Location's shell.

### https://github.com/anomalyco/opencode/pull/71748 — keep allowed tool calls running across location reloads

- Upstream merge commit: `e20beddf29fe18b18fdf7ca13475f8309d734f10` (`fix(core): keep allowed tool calls running across location reloads`).
- Applies at the pin because `packages/core/src/permission.ts` treats Location shutdown as a user decline and `assert` stops evaluating even permission rules that would be allowed, while a running step still borrows the old Location long enough to hand off at a safe boundary.
- Ported the distinct `Permission.CancelledError`, shutdown cancellation of pending and late prompts, continued allow/deny evaluation after closure, interaction recovery in `SessionModelRequest`, and user-vs-shutdown classification in `SessionStep`. The pin lacks upstream's newer parallel batching cancellation field, stop-reason plumbing, `Permission.allows` API, and MCP view surface, so those parts were not ported; the pin's simpler tool-join shape was preserved. Regression coverage was adapted to the pin's permission and step harnesses.
- Regression coverage: `packages/core/test/permission.test.ts` proves allowed and denied rules still evaluate after prompt shutdown and that pending/new prompts fail as cancellation defects; `packages/core/test/session-step.test.ts` proves a location-closed permission cancellation is recorded as cancellation and completes for continuation rather than being treated as a user stop.

### Carried fix completion: https://github.com/anomalyco/opencode/pull/71300 — wait for the real session before mounting with `--continue`

- Upstream merge commit: `cd89b938140b1b03f7218ab3a8d9cb8a380631a6`.
- v42 already carried most of #71300, but validation of v43 exposed that the pin adaptation omitted upstream's `plugins.ready() && !resolving()` gate around the route content. The startup overlay could therefore hide a `Home` mount while a `--continue --fork` request was still unresolved, and `test/continue-startup.test.tsx` failed consistently in the fork case.
- Completed the carried upstream port by applying that missing route-content gate in `packages/tui/src/app.tsx`; no new upstream fix is counted for v43.
- Regression coverage: `packages/tui/test/continue-startup.test.tsx` now passes all 5 tests, including the delayed fork-resolution case.

## Intentionally not ported

- https://github.com/anomalyco/opencode/pull/70669 and https://github.com/anomalyco/opencode/pull/71556 target upstream's post-pin automation runtime (`packages/core/src/automation.ts` and `tool/plugin/automation.ts` do not exist at the pin).
- https://github.com/anomalyco/opencode/pull/71584 and https://github.com/anomalyco/opencode/pull/72057 target upstream's post-pin goal plugin, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/71479 depends on the post-pin persistent-shell reattach machinery; the pin's `tool/plugin/shell.ts` has no `reattach` path.
- https://github.com/anomalyco/opencode/pull/71012 depends on upstream's post-pin `data.session.missing`/per-session `sync` data surface, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/71647 targets upstream's post-pin video-job restart ownership surface.
- https://github.com/anomalyco/opencode/pull/71750, https://github.com/anomalyco/opencode/pull/71752, https://github.com/anomalyco/opencode/pull/71756, https://github.com/anomalyco/opencode/pull/71757, and https://github.com/anomalyco/opencode/pull/71758 depend on upstream's post-pin gateway provider-discovery module, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/71748's MCP view regression and `Permission.allows` assertion were not ported because those APIs do not exist at the pin; the applicable permission, model-request, and step behavior was ported.
- Desktop, cli-rs, release-pipeline, documentation, feature, site, and provider/model additions merged in this window are outside the pinned package set or are upstream-only features.

## Focused validation

- `script/ctg/build-owned-runtime.sh opencode-linux-x64` passed in a pristine pin checkout: the patch applied cleanly at the pinned revision, all 104 scripted suite invocations completed with zero failures, and the Linux x64 artifact reported `opencode v0.0.0-ctg.2.0.32` with executable SHA-256 `b9c6cf310d96d8124dc5372028cfbc1dd68a2c72a343609c46060b9a99a71740`.
- `bun install --frozen-lockfile` completed in the validation checkout (2155 packages).
- Typecheck passed for `packages/core`, `packages/server`, `packages/plugin`, `packages/client`, `packages/tui`, and `packages/cli`.
- Focused core suites passed: `bun test --cwd packages/core test/session-revert.test.ts` (2 tests), `test/permission.test.ts` (108 tests), and `test/session-step.test.ts` (4 tests).
- `bun test --cwd packages/core --test-name-pattern "SessionRevert operations" test/session-owned.test.ts` passed both revert tests (19 unrelated tests filtered out). The unfiltered suite still has the pre-existing `keeps prompt wakes independent of shell work across handles` timeout, reproduced on the unmodified combined-v42 baseline, so that unrelated legacy failure is not a v43 regression and is not newly gated here.
- `bun test --cwd packages/server test/persistent-pty.test.ts` passed all 4 tests, including the configured-shell regressions.
- `bun test --cwd packages/tui --timeout 30000 test/continue-startup.test.tsx` passed all 5 tests after completing the carried #71300 route-content gate.

## Repository gate results

- `npm run quality`: passed, 1566 tests passing and 5 skipped.
- `npm run check:repo`: passed.
- `npm ci` was not rerun because dependencies were already installed from the lockfile and this staging change does not change npm dependencies.
