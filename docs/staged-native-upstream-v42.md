# Staged native runtime upstream v42

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v42.patch`.
Candidate patch SHA-256: `8ccc60f6806ac76bd95fb7899560da1cd7e14c9302fa396ca5d845f411bc95c6`.
Base revision: combined-v41 (`d7e9bca0da1b810d36fc4b4e72952094fc7342cb7ce00021a05b8c0e3c4a4ebd`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 373 patch sections; combined-v41 had 364.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v38 until candidate promotion.

## Carried upstream fixes

v42 retains the v30-v33 and v39-v41 upstream fixes, including:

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

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/70516 — keep git diff context below Windows overflow

- Upstream merge commit: `1adcfaeac78f7e8574c79e54277dfd595756bdf6` (`fix(core): keep git diff context below Windows overflow`).
- Applies at the pin because `packages/core/src/vcs/patch.ts` still sets `PATCH_CONTEXT_LINES` to `2_147_483_647`, which git doubles into a 32-bit `long` overflow on Windows when merging nearby hunks.
- Ported the lowered context ceiling and the far-apart-changes regression verbatim.
- Regression coverage: `packages/core/test/vcs.test.ts` proves a file with distant edits is emitted once with one hunk.

### https://github.com/anomalyco/opencode/pull/71382 — prefer the local plugin copy in nested Git worktrees

- Upstream merge commit: `10838fa20c3daa07dcb3b4ab2d73384ad76297bf` (`fix(core): prefer the local plugin copy in nested Git worktrees`).
- Applies at the pin because `packages/core/src/config/plugin/source.ts` discovers canonical-checkout `.opencode` plugins for a nested git worktree without shadowing them when the worktree carries the same relative plugin, and `packages/util/src/path.ts` already provides `containsDirectory`/`sameDirectory`.
- Ported the shadowing evaluation verbatim. The supervisor regression applies verbatim except for its surrounding imports, which the pin orders differently.
- Regression coverage: `packages/core/test/plugin/supervisor-reload.test.ts` proves the worktree copy wins at the same relative path while unrelated, ineligible, explicit, parent, and nested-directory plugins still load.

### https://github.com/anomalyco/opencode/pull/71425 — prefer structured MCP errors in Code Mode and fall back to them in direct calls

- Upstream merge commit: `b38527ecc12ee64e279e21dcc8af9fad1a2c258b` (`fix(core): prefer structured MCP errors in Code Mode and fall back to them in direct calls`).
- Applies at the pin because `packages/core/src/tool/mcp.ts` flattens only text content into MCP error messages, losing structured error details when the server returns no text.
- Ported the structured-error selection adapted to the pin: upstream tests `context.codemode`, a post-pin execution-context flag; the pin marks Code Mode child invocations with `context.callIndex`, so the port uses `callIndex !== undefined` for the same predicate. Upstream's `test/mcp/tool.test.ts` harness does not exist at the pin, so its regression test was not ported.
- Regression coverage: typecheck plus the pin's `packages/core/test/mcp.test.ts` suite; no verbatim upstream regression harness exists at the pin.

### https://github.com/anomalyco/opencode/pull/71399 — make the background work hint clickable

- Upstream merge commit: `1cc0689dda8705d50eaf3c46228b264e946cb28a` (`fix(tui): make the background work hint clickable`).
- Applies at the pin because `packages/tui/src/routes/session/index.tsx` renders the same mouse-dead background-work hint and `packages/tui/src/ui/link.tsx` already carries the identical click predicate inline inside `clickedLink`.
- Ported the click-to-background behavior verbatim and extracted `plainClick` exactly as upstream did; the pin's hint keeps its Carthagent `canonicalToolName`/`subagent` detection. No upstream regression harness exists for this interaction.
- Regression coverage: typecheck plus `packages/tui/test/ui/link.test.tsx`; no verbatim upstream regression harness exists at the pin.

### https://github.com/anomalyco/opencode/pull/70223 — keep the system theme paste chip readable

- Upstream merge commit: `34daa57e57217b75cb14ed445b860c729a066534` (`fix(tui): keep the system theme paste chip readable`).
- Applies at the pin because `packages/theme/src/tui/syntax.ts` draws the paste chip on the warning-yellow background with a fixed foreground, which is unreadable on several light terminal palettes when the page is transparent.
- Ported the WCAG `contrast` helper and the `readableOn` candidate selection. The pin predates upstream's opaque-page color logic and deliberately preserves its V1-migration selected foreground for opaque themes, so the contrast-aware selection applies only when the page is transparent (the system theme), where the pin's behavior matched upstream's broken fallback. Upstream's `v1-migrate-new-designs.ts` deduplication does not exist at the pin and was not ported. The `paste-chip` regression was ported with the pin's theme resolution surface: no `newDesigns` dimension, no owner argument, and the pin's single `parseTheme` entry point.
- Regression coverage: `packages/tui/test/theme/v2/paste-chip.test.ts` proves a readable foreground on five terminal palettes, all at 4.5:1 or better.

## Intentionally not ported

- https://github.com/anomalyco/opencode/pull/70669, https://github.com/anomalyco/opencode/pull/71556, and https://github.com/anomalyco/opencode/pull/71388 target upstream's post-pin automation runtime (`packages/core/src/automation.ts` and `tool/plugin/automation.ts` do not exist at the pin).
- https://github.com/anomalyco/opencode/pull/71584 targets upstream's post-pin goal plugin, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/71479 depends on the post-pin persistent-shell reattach machinery; the pin's `tool/plugin/shell.ts` has no `reattach` path.
- https://github.com/anomalyco/opencode/pull/71400 depends on upstream's hosted OpenCode web search provider; the pin has no `opencode` websearch provider whose 402 the message could trigger on.
- https://github.com/anomalyco/opencode/pull/71385 depends on upstream's post-pin message pagination surface (`data.session.message.more`/`loadMore` with `beforePublish`), which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/71012 depends on upstream's post-pin `data.session.missing`/per-session `sync` data surface, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/71402 depends on upstream's post-pin `jobSessions` tracking in `runNonInteractivePrompt`; the pin has no active-session wait loop there.
- https://github.com/anomalyco/opencode/pull/71420, https://github.com/anomalyco/opencode/pull/71421, and https://github.com/anomalyco/opencode/pull/71422 depend on the post-pin OSC 7501 feature merged in the same window.
- https://github.com/anomalyco/opencode/pull/71425's verbatim test harness, https://github.com/anomalyco/opencode/pull/71647's video-job resume, and the window's `subagent_join`/cross-session features target post-pin modules as recorded above and in v41.
- Desktop, cli-rs, release-pipeline, documentation, feature, and site changes merged in this window are outside the pinned package set or are upstream-only features.

## Focused validation

- `script/ctg/build-owned-runtime.sh opencode-linux-x64` passed in a pristine pin checkout: the patch applied cleanly at the pinned revision, all scripted suites completed, and the Linux x64 artifact reported `opencode v0.0.0-ctg.2.0.32` with executable SHA-256 `3715583e6cf2a4eebad05dfcde613af6626bbe7cb99d89f8f8737a7d3fe31242`.
- `bun install --frozen-lockfile` completed in the validation checkout (2155 packages).
- Typecheck passed for `packages/core`, `packages/server`, `packages/plugin`, `packages/client`, `packages/tui`, and `packages/cli`.
- The first validation attempt failed `test/continue-startup.test.tsx` under concurrent machine load; the same failure reproduced on the unmodified combined-v41 baseline and passed on both trees once the machine was idle, so it is a pre-existing load-sensitive flake in the v41-era suite, not a v42 regression. The quiet-machine rerun passed all 100 scripted suite invocations with zero failures.
- Focused core suites passed: `bun test --cwd packages/core test/vcs.test.ts` (37 tests), `test/mcp.test.ts` (67 tests), and `test/plugin/supervisor-reload.test.ts` (9 tests) including the nested-worktree regression.
- Focused TUI suites passed: `bun test --cwd packages/tui test/theme/v2/paste-chip.test.ts` (5 tests) and `test/ui/link.test.tsx`.

## Repository gate results

- `npm run quality`: passed, 1565 tests passing and 5 skipped.
- `npm run check:repo`: passed.
- `npm ci` was not rerun because dependencies were already installed from the lockfile and this staging change does not change npm dependencies.
