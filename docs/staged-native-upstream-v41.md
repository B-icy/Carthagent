# Staged native runtime upstream v41

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v41.patch`.
Candidate patch SHA-256: `d7e9bca0da1b810d36fc4b4e72952094fc7342cb7ce00021a05b8c0e3c4a4ebd`.
Base revision: combined-v40 (`d219bf47405551ae84828c91d5e5fca0b9298debcf609c45941465cfca6dcfc5`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 364 patch sections; combined-v40 had 351.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v38 until candidate promotion.

## Carried upstream fixes

v41 retains the v30-v33 and v39-v40 upstream fixes, including:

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

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/70997 — cancel sign-in when its status check fails

- Upstream merge commit: `cc19335e6308650b40bbc4b192225f01928ac74d` (`fix(tui): cancel sign-in when its status check fails`).
- Applies at the pin because `packages/server/src/handlers/integration.ts` still rejects OAuth and command status/complete routes before looking up the attempt when the integration registration is temporarily absent, and `packages/tui/src/component/dialog-integration.tsx` treats a failed status poll as terminal without cancelling the attempt.
- Ported the server registration pre-check removal, late-start cancellation, late-response disposal, and retry of not-found integration status polls. The pin uses Carthagent glyphs/labels, so those surrounding UI customizations were preserved. Upstream's server route fixture does not exist at the pin; the TUI dialog fixture was not expanded because its harness differs substantially.
- Regression coverage: the changed behavior is typechecked in the patched tree; no verbatim upstream regression harness exists at the pin.

### https://github.com/anomalyco/opencode/pull/71150 — only enter shell mode for a bang typed into an empty prompt

- Upstream merge commit: `2c842efcc859f37c15de0fb7c225ac762b10c4d9` (`fix(tui): only enter shell mode for a ! typed into an empty prompt`).
- Applies at the pin because `packages/tui/src/component/prompt/index.tsx` has the same `!` command whose keymap-layer enabled state can lag a burst of typed keys.
- Ported the live input guard verbatim. Upstream's `prompt-shell-failure.test.tsx` harness does not exist at the pin, so its regression test was not ported.
- Regression coverage: the pin's TUI prompt suites typecheck and exercise the surrounding composer; no focused harness exists for this exact regression at the pin.

### https://github.com/anomalyco/opencode/pull/71300 — wait for the real session before mounting with `--continue`

- Upstream merge commit: `cd89b938140b1b03f7218ab3a8d9cb8a380631a6` (`fix(tui): wait for the real session before mounting with --continue`).
- Applies at the pin because `packages/tui/src/app.tsx` navigates `--continue` through a synthetic `dummy` session route before the real session lookup resolves, and `packages/tui/src/context/session-tabs.tsx` carries matching dummy-session exclusions.
- Ported the resolving startup state, terminal navigation through `finishStartup`, continued-session dummy-route removal, and loading label behavior. The port includes upstream's `takePrompt` startup-prompt consumption prerequisite in `context/args.tsx` and `routes/home.tsx`; without it, fallback navigation home would immediately auto-submit the preserved prompt. Carthagent's startup labels were preserved. The upstream cleanup that removed literal `dummy` session guards from `session-tabs.tsx` was intentionally not ported: no continued startup now creates that route, while the pin's app-lifecycle fixtures still use `dummy` as an ordinary session id and depend on the existing guards. Upstream's `continue-startup.test.tsx` was ported and covers unresolved mounting, forked continuation, empty history, and list/fork failure fallback; its negative render assertions use bounded immediate-drain waits because the pin's OpenTUI `renderOnce()` can wait forever when the correct behavior is that no new frame is produced. Upstream's broader `startup-prompt.test.tsx` was not ported because the pin's Carthagent new-session folder-selection flow differs from the upstream F6 flow.
- Regression coverage: typecheck plus the pin's existing startup/navigation TUI suites; no verbatim upstream regression fixture exists at the pin.

### https://github.com/anomalyco/opencode/pull/71301 — guide agents to use the question tool for user decisions

- Upstream merge commit: `89241176ad5d3c8312c7246b6247cd5394e638e8` (`fix(core): guide agents to use the question tool for user decisions`).
- Applies at the pin because the Trinity prompt unconditionally tells agents to use `question` only for vague initial requests, while `packages/core/src/session/system-prompt.ts` already has the tool-aware `${OPENCODE_TOOL_GUIDANCE}` rendering hook.
- Ported the dynamic question guidance, Plan-mode wording, and question-tool description. The pin's Plan plugin still uses reminder text instead of upstream's later selected/unselected instruction object, so the equivalent reminder sentence was changed. Upstream's optimize-plugin catalog regression depends on post-pin model IDs and was not ported.
- Regression coverage: `packages/core/test/session-system-prompt.test.ts`, `packages/core/test/plugin/plan.test.ts`, and `packages/core/test/tool-question.test.ts` prove availability-gated guidance, Plan wording, and the tool description.

### https://github.com/anomalyco/opencode/pull/71304 — treat an empty project filter as omitted in session stats

- Upstream merge commit: `dc83e8ddd62d6d7c5ba154ce1b8699d12d718912` (`fix(core): treat an empty project filter as omitted in session stats`).
- Applies at the pin because `packages/cli/src/commands/handlers/stats.ts` forwards an empty `--project` value and `packages/core/src/session/stats.ts` treats it as a real project filter in both SQL paths.
- Ported the empty-string normalization and regression test verbatim; the pin already had the test helper surface needed by the v40 stats regression.
- Regression coverage: `packages/core/test/session-stats.test.ts` proves an empty project filter equals an omitted filter.

### https://github.com/anomalyco/opencode/pull/71322 — refresh worktrees before listing them

- Upstream merge commit: `4f76b6bdcf9f4891d4fcd46113fe35addb0de4cd` (`fix(core): refresh worktrees before listing them`).
- Applies at the pin because `packages/core/src/tool/plugin/opencode.ts` exposes the same `worktree_list` tool and `packages/core/src/worktree.ts` already provides the `refresh` operation.
- Ported the refresh-before-list behavior and external-worktree regression verbatim.
- Regression coverage: `packages/core/test/tool-opencode.test.ts` proves externally added and removed git worktrees are reconciled by list.

### https://github.com/anomalyco/opencode/pull/71333 — preserve URL hostnames in collapsed execute calls

- Upstream merge commit: `31b127dd40c3da048cd38a00fa5fdc536f85b154` (`fix(tui): preserve URL hostnames in collapsed execute calls`).
- Applies at the pin because collapsed execute rows truncate the flattened argument summary from the right, so long URLs lose their hostname while preserving less useful path tail text.
- Ported the width-aware URL fitting helper, row measurement, and regressions. The pin's row keeps Carthagent's `chromeGlyph` rendering and its `ExecuteCall` status union does not include upstream's later `interrupted` status; those unrelated upstream changes were not ported.
- Regression coverage: `packages/tui/test/util/tool-display.test.ts` proves URL host and final-segment preservation, userinfo elision, sibling-argument trimming, and wide-character width handling; `packages/tui/test/cli/tui/inline-tool-wrap-snapshot.test.tsx` proves the rendered collapsed row.

## Intentionally not ported

- https://github.com/anomalyco/opencode/pull/70208 remains post-pin as recorded in v40: it depends on upstream's `Auth.withKey`/`Auth.fromApiKey` credential model.
- https://github.com/anomalyco/opencode/pull/70513, https://github.com/anomalyco/opencode/pull/71074, and https://github.com/anomalyco/opencode/pull/71173 target upstream's post-pin CodeMode/cross-session modules, which do not exist at the pin.
- https://github.com/anomalyco/opencode/pull/70935 depends on the post-pin `waitForPlugins` CLI startup service.
- https://github.com/anomalyco/opencode/pull/71009, https://github.com/anomalyco/opencode/pull/71135, https://github.com/anomalyco/opencode/pull/71151, and https://github.com/anomalyco/opencode/pull/71162 target the post-pin Claude Agent provider tree.
- https://github.com/anomalyco/opencode/pull/71000, https://github.com/anomalyco/opencode/pull/71024, https://github.com/anomalyco/opencode/pull/71229, https://github.com/anomalyco/opencode/pull/71237, https://github.com/anomalyco/opencode/pull/71244, https://github.com/anomalyco/opencode/pull/71246, and https://github.com/anomalyco/opencode/pull/71252 depend on post-pin identity, gateway-provider, shared-cache, or Console sign-in surfaces.
- https://github.com/anomalyco/opencode/pull/71223 depends on upstream's merged config observer and `ConfigIntegration` document model; the pin still uses separate image/compaction config plugins.
- https://github.com/anomalyco/opencode/pull/71235 depends on post-pin command identity plumbing in MCP.
- https://github.com/anomalyco/opencode/pull/71245 depends on upstream's post-pin `SubagentReport` settlement architecture.
- https://github.com/anomalyco/opencode/pull/71258 depends on the post-pin connected-model picker and gateway discovery flow.
- https://github.com/anomalyco/opencode/pull/71261 was not ported because the pin's OpenAI-compatible lowerer already carries structured `reasoning_details` independently and its OpenRouter provider has a different composition from the upstream pre-fix surface; the upstream regression targets that later composition.
- https://github.com/anomalyco/opencode/pull/71268 depends on upstream's `ConfigIntegration` agent rule surface.
- https://github.com/anomalyco/opencode/pull/71285 depends on upstream's cache-TTL warming decision model; the pin's warming plugin still uses the older fixed interval/expiry loop.
- https://github.com/anomalyco/opencode/pull/71305 depends on upstream's `reference-completion` module, which does not exist at the pin.
- Desktop, cli-rs, release-pipeline, documentation, feature, and site changes merged in this window are outside the pinned package set or are upstream-only features.

## Focused validation

- `script/ctg/build-owned-runtime.sh opencode-linux-x64` passed in a pristine pin checkout: the patch applied cleanly at the pinned revision, all scripted suites completed, and the Linux x64 artifact reported `opencode v0.0.0-ctg.2.0.32` with executable SHA-256 `df008bd7c7c95cc3ef1b74cf6f216f417e04a85f0c9c3d8a783062433a959577`.
- `bun install --frozen-lockfile` completed in the validation checkout (2155 packages); the earlier `pkg.pr.new` network blocker did not occur in this environment.
- Typecheck passed for `packages/core`, `packages/server`, `packages/plugin`, `packages/client`, `packages/tui`, and `packages/cli`.
- Focused core suites passed: `bun test --cwd packages/core test/session-stats.test.ts test/session-system-prompt.test.ts test/plugin/plan.test.ts test/tool-question.test.ts test/tool-opencode.test.ts` (24 tests).
- Focused TUI suites passed on sequential rerun: `test/continue-startup.test.tsx` (5 tests), `test/cli/tui/dialog-integration.test.tsx`, `test/app-lifecycle.test.tsx`, `test/util/tool-display.test.ts`, and `test/cli/tui/inline-tool-wrap-snapshot.test.tsx`. The verbatim upstream test intermittently deadlocked in the pin because `renderOnce()` can wait for a frame when correct behavior produces none; after the bounded-drain adaptation, the suite passed repeated sequential runs.
- `test/startup-prompt.test.tsx` was not ported because its upstream F6 flow conflicts with the pin's Carthagent new-session folder-selection flow.

## Repository gate results

- `npm run quality`: passed, 1560 tests passing and 5 skipped.
- `npm run check:repo`: passed.
- `npm ci` was not rerun because dependencies were already installed from the lockfile and this staging change does not change npm dependencies.
