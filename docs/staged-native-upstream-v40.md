# Staged native runtime upstream v40

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v40.patch`.
Candidate patch SHA-256: `d219bf47405551ae84828c91d5e5fca0b9298debcf609c45941465cfca6dcfc5`.
Base revision: combined-v39 (`8cfdf35c0bda099570eaf5cc77ed370ce5fffb3d3691249577f1d86793094e70`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 351 patch sections; combined-v39 had 333.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v38 until candidate promotion.

## Carried upstream fixes

v40 retains the v30-v33 and v39 upstream fixes, including:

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

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/70871 — select only the baseline binary for single x64 builds

- Upstream merge commit: `6c189be17fa4817199116a31c907f246dcf7d2d8` (`fix(cli): select only the baseline binary for single x64 builds`).
- Applies at the pin because `packages/cli/script/build.ts` has the same single-target selection logic, which could pick both the baseline and the AVX2 x64 binaries (or neither) instead of exactly one.
- Ported the upstream target filter verbatim; the pin's surrounding build targets are unchanged.
- Regression coverage: no upstream test changed; the build script itself is the covered surface and the pin's CLI test suites validate the surrounding commands.

### https://github.com/anomalyco/opencode/pull/70887 — clamp stored token counters in session stats

- Upstream merge commit: `e454d47935d3c641d99f97e70e3c74d54a9a204c` (`fix(core): clamp stored token counters in session stats`).
- Applies at the pin because `packages/core/src/session/stats.ts` reads stored token columns with the identical `rowTokens` shape, and rows migrated from v1 can carry negative counters that predate the non-negative clamp in SessionUsage.
- Ported the upstream clamp verbatim. The regression test was adapted only for the pin's smaller `session-stats.test.ts` helper surface (`messageRow`/`assistant` are identical).
- Regression coverage: `packages/core/test/session-stats.test.ts` proves negative stored counters aggregate as zero.

### https://github.com/anomalyco/opencode/pull/70866 — respect literal null and undefined directories in glob

- Upstream merge commit: `746e8f37f063e868c710d7870a78041b76203779` (`fix(core): respect literal null and undefined directories in glob`).
- Applies at the pin because `packages/core/src/tool/plugin/glob.ts` special-cases the literal strings `"undefined"` and `"null"` as absent paths, so a real directory named `null` or `undefined` can never be searched.
- Ported the behavior onto the pin's older executor shape: the pin still uses `Environment.typeFollowing` and inline permission sources instead of upstream's later `ToolSearch` helpers, so only the literal-string removal and `??` fallback folding were taken; the regression test matches upstream verbatim against the pin's identical `withTools`/`executeTool` harness.
- Regression coverage: `packages/core/test/tool-search.test.ts` proves `null` and `undefined` directories are searched literally.

### https://github.com/anomalyco/opencode/pull/70867 — preserve backslashes in Unix filenames returned by ripgrep

- Upstream merge commit: `f7cd84acddbef36d9a16f96569a120be2c078871` (`fix(core): preserve backslashes in Unix filenames returned by ripgrep`).
- Applies at the pin because `packages/core/src/ripgrep.ts` and `packages/core/src/filesystem/search.ts` unconditionally fold `\\` into `/`, corrupting POSIX filenames that legitimately contain backslashes.
- Ported the separator-aware normalization. Upstream keys the decision on a per-call `input.environment` that does not exist at the pin; the pin runs ripgrep through a single Location environment without an exposed path separator, so the port uses the process `path.sep`, which is exact for the pin's in-process fff picker and local ripgrep execution. The fff end-to-end regression was not ported because the pin's `filesystem/search.test.ts` lacks upstream's later `fff-lazy` harness.
- Regression coverage: `packages/core/test/ripgrep.test.ts` proves leading and embedded backslashes survive glob, find, and grep on POSIX.

### https://github.com/anomalyco/opencode/pull/70870 — keep cancelled waiters from unblocking replacement jobs

- Upstream merge commit: `b2bb625390a5a69b335a4e46a8c28456c90f30d1` (`fix(core): keep cancelled waiters from unblocking replacement jobs`).
- Applies at the pin because `packages/core/src/job.ts` has the identical pre-fix `removeBlock`/`Effect.ensuring` shape: a cancelled job's waiter cleanup can decrement the blocking session count of a same-ID replacement job.
- Ported the generation-scoped removal verbatim; the pin already threads `job.scope` generations through `consume`. The regression test is verbatim.
- Regression coverage: `packages/core/test/job.test.ts` proves a same-ID replacement stays blocked when the cancelled job's waiter exits.

### https://github.com/anomalyco/opencode/pull/70891 — show migrated root sessions with missing subpaths

- Upstream merge commit: `6d41004b8411e8402b891102e6bcaa08770c0dad` (`fix(core): show migrated root sessions with missing subpaths`).
- Applies at the pin because `packages/core/src/session/store.ts` filters `subpath` with a bare equality, hiding V1-migrated rows whose `path` was never set even when they belong to the project root.
- Ported the upstream root-directory disambiguation verbatim; the pin already imports the required drizzle helpers. The regression test was adapted only for the pin's smaller `session-store.test.ts` import surface.
- Regression coverage: `packages/core/test/session-store.test.ts` proves missing-subpath rows at the project root are listed without treating nested missing-subpath rows as root.

### https://github.com/anomalyco/opencode/pull/70874 — return the public missing-session error from Promise methods

- Upstream merge commit: `0ed90ca85deaece28393427690c6e0508abcf675` (`fix(plugin): return the public missing-session error from Promise methods`).
- Applies at the pin because `packages/plugin/src/promise/adapter.ts` invokes Promise methods with the identical pre-fix shape, so plugin code rejecting with the internal `Session.NotFoundError` shape surfaces an internal tag instead of the public `SessionNotFoundError`.
- Ported the upstream conversion verbatim; the pin's protocol already exports `SessionNotFoundError`. Upstream's `session-instructions.test.ts` expectations were not ported because that test file does not exist at the pin.
- Regression coverage: `packages/core/test/plugin/session-remove.test.ts` proves get, update, context, and remove reject with the public error shape.

### https://github.com/anomalyco/opencode/pull/70869 — parse complete SSE events in MCP web search

- Upstream merge commit: `9bb8cb00280e36a320806f6e6e9be3fc6fd58821` (`fix(core): parse complete SSE events in MCP web search`).
- Applies at the pin because `packages/core/src/plugin/websearch/mcp.ts` scans `data: ` line prefixes one line at a time, so compact `data:` fields, CRLF framing, and multiline data fields never assemble into a complete MCP response.
- Ported the behavior onto the pin's Effect-based `parseResponse`: the same `effect/encoding/Sse` parser (present in the pin's effect 4.0.1) assembles complete events, with undecodable events skipped to match upstream's total `parse`. The regression test was adapted for the pin's fixture-driven `websearch.test.ts` surface.
- Regression coverage: `packages/core/test/plugin/websearch.test.ts` proves compact, multiline, and unterminated SSE data fields decode as complete responses.

### https://github.com/anomalyco/opencode/pull/70879 — recover session sequence numbers before local writes

- Upstream merge commit: `89b914ca537df004aaf0b4261bf3bd330c329011` (`fix(core): recover session sequence numbers before local writes`).
- Applies at the pin because `packages/core/src/bus.ts` derives new session sequences only from the `event_sequence` cursor; a missing or rewound cursor reuses sequence numbers still occupied by retained events, projected messages, or pending inbox rows.
- Ported the upstream `cursor` extraction, the session-aware `latestSequence` floor across the event/message/inbox tails, and both publish call sites verbatim. The regression tests are verbatim except upstream's unrelated `subagent-report.test.ts` fixture rewrites, which depend on post-pin execution helpers.
- Regression coverage: `packages/core/test/session-projector.test.ts` proves publishes recover above existing messages, reserved sequences, retained events, and pending inbox entries.

### https://github.com/anomalyco/opencode/pull/70892 — preserve V1 API session history during upgrades

- Upstream merge commit: `5b7b7999f81e7ae8c4d67892c6bf27132404be98` (`fix(core): preserve V1 API session history during upgrades`).
- Applies at the pin because the pin carries the identical `20260804233008_loose_psylocke` migration and `v1-migration.bun.ts` import loop: V1 `/api/session` rows written directly to `session_message` have no `message`/`part` source, so the foreign-key rebuild silently dropped them.
- Ported the migration snapshot table, the per-session restore with conflict tolerance, the sequence watermark, and the cleanup verbatim. The regression test was adapted for the pin's harness (`decodeMessageRow` is effectful at the pin; upstream uses the later `decodeMessageRowSync`).
- Regression coverage: `packages/core/test/v1-migration.test.ts` proves fresh, resumed, and overlapping upgrades keep API history alongside legacy sessions.

### https://github.com/anomalyco/opencode/pull/70710 — check versioned web entry URLs in the service smoke test

Upstream commit `511a19c58f97061420cd2c73326b90fce1a009f5`. The CLI service smoke test at `packages/cli/script/service-smoke.ts` fetched a bare web entry URL; upstream made it check versioned entry URLs so the smoke test matches what the served app actually references. `packages/cli` exists at the pin with the same smoke harness, so the fix applies directly. Ported the versioned-entry URL matching in the smoke script. Nothing intentionally omitted.

## Intentionally not ported

- https://github.com/anomalyco/opencode/pull/70876 fixes canonically equivalent Unicode matching in `packages/util/src/patch.ts`; `packages/util` is outside the pinned package set, and the pin's core patch pipeline delegates to that package unmodified.
- https://github.com/anomalyco/opencode/pull/70868 targets upstream's count/byte media-trimming machinery (`bound`, `sizes`, `trigger.count`) in `session/model-request.ts`; the pin still has the older byte-only image trimming, so the fix has no applicable surface.
- https://github.com/anomalyco/opencode/pull/70872 depends on `Npm.installs` in `@opencode/util/npm`; the pin's util package has only `isRegistryPackage`/`isInstallablePackage`, and `packages/util` is outside the pinned package set.
- https://github.com/anomalyco/opencode/pull/70208 depends on the post-pin `Auth.withKey`/`Auth.fromApiKey` credential model in `packages/ai`; the pin's Azure and Vertex providers still use the older route-auth composition.
- https://github.com/anomalyco/opencode/pull/70811 rewrites `openai-subscription-models.ts`, which does not exist at the pin; the pin's OpenAI subscription handling lives in a different, already-patched shape.
- https://github.com/anomalyco/opencode/pull/70886 depends on upstream's `safeWatch` TUI utility and the Rust-shared stash file format, neither of which exists at the pin.
- https://github.com/anomalyco/opencode/pull/70890 keys TUI tab storage per server through upstream's current `StorageProvider`/`service-config` surfaces, which the pin's heavily patched TUI does not share.
- Desktop, cli-rs, release-pipeline, and site fixes merged in this window are outside the pinned package set.

## Focused validation

Local patched-tree validation with Bun 1.4.2:

- `script/ctg/build-owned-runtime.sh opencode-linux-x64` verified the pinned source revision, Bun version, patch SHA-256 and `git apply --check`, then applied the patch cleanly in a pristine upstream worktree.
- `bun install --frozen-lockfile` installed 2,154 packages but exited 1 because the app-only `@solidjs/start` tarball at `https://pkg.pr.new/@solidjs/start@dfb2020` is outside the session network allowlist (`DNSResolveFailed`). No pinned runtime package install failure was observed.
- - `script/ctg/build-owned-runtime.sh` verifies the pristine pin revision, Bun 1.4.2, patch hash `d219bf47405551ae84828c91d5e5fca0b9298debcf609c45941465cfca6dcfc5`, and applies combined-v40 cleanly via `git apply --check`/apply; the script then stops at `bun install --frozen-lockfile` because the app-only `@solidjs/start` tarball is hosted on `pkg.pr.new`, which is outside the network allowlist (`DNSResolveFailed`) — the same recorded blocker as earlier staged versions. The focused core suites below were run in the patched pin tree and do not need that package.
- Typecheck passes for `packages/core`, `packages/server`, `packages/plugin`, `packages/client`, `packages/tui`, and `packages/cli` in the patched pin tree.
- Focused upstream suites all pass in the patched pin tree: `test/session-stats.test.ts`, `test/tool-search.test.ts`, `test/ripgrep.test.ts`, `test/job.test.ts`, `test/session-store.test.ts`, `test/session-projector.test.ts`, `test/v1-migration.test.ts`, `test/plugin/session-remove.test.ts`, `test/plugin/websearch.test.ts` + `test/tool-websearch.test.ts`, `test/session-compaction.test.ts`, `test/session-run-coordinator.test.ts`, `test/plugin/promise-abort.test.ts` + `test/plugin/promise-tool.test.ts` (packages/core); `test/provider/bedrock-converse.test.ts`, `test/provider/openai-responses.test.ts`, `test/provider-package.test.ts` (packages/ai); `test/config.test.ts` (packages/cli); `test/service.test.ts` (packages/client).
- Effect 4.0.1 at the pin has `makeParser` in `effect/encoding/Sse` but no `Effect.catch`/`catchAll` compatible with the upstream formulation, so the MCP SSE port uses `Effect.exit` to bound each per-event decode instead of upstream's `Effect.catch` combinator; behavior is identical (malformed events are skipped, complete events decode).

## Repository gate results

- `npm run quality` passes (ESLint/Prettier, syntax and TypeScript checks, Node test suite).
- `npm run check:repo` passes (file sizes, debt markers, jscpd duplication, knip, version drift, feature-flag lifecycle, API docs, AGENTS.md validator).
