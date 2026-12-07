# Staged native runtime upstream v32

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v32.patch`.
Candidate patch SHA-256: `5f7fc28e1faffacb0d752726cbfab7508854dd501805095655bd3a5e1e89f67e`.
Base revision: combined-v31 (`e297ea41026732b1ca346b018b4dffdfffb4a51ed689e0d8f741bea0c23377c5`), the UI/runtime patch staged by #373.
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 302 patch sections; combined-v31 had 292.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v29.

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/68610 — preserve Responses continuation when the output budget changes

- Upstream merge commit: `9b7738775e` (`fix(ai): preserve continuation when output budget changes`).
- Applies at the pin because `packages/ai/src/protocols/open-responses-continuation.ts` still stripped `max_output_tokens` from the continuation invariant, so a changed budget forced a full request instead of an incremental one.
- Ported the invariant field plus the changed/absent budget regression coverage; upstream cli-rs/app/site changes were not ported.
- Regression coverage: `packages/ai/test/provider/openai-responses.test.ts` proves changed budgets stay incremental and added/removed budget presence falls back to a full request.

### https://github.com/anomalyco/opencode/pull/68568 — run a resume that arrives while its session settles

- Upstream merge commit: `0d0dd1997b` (`fix(core): run a resume that arrives while its session settles`).
- Applies at the pin because `packages/core/src/session/run-coordinator.ts` only refused joiners for stopping executions, so a `run` during the settled hook could join an execution whose outcome was already decided.
- Ported the `execution.owner === undefined` settlement-window check while preserving the pin's `Promotable` wake scopes.
- Regression coverage: `packages/core/test/session-run-coordinator.test.ts` proves a resume during terminal settlement starts a fresh forced execution and settles twice.

### https://github.com/anomalyco/opencode/pull/68342 — load .opencode inside the global config directory

- Upstream merge commit: `d9c34f24e7` (`fix(core): load .opencode inside the global config directory`).
- Applies at the pin because `packages/core/src/config/discovery.ts` returned no project directories when the location was a global config root, hiding a nested `.opencode` project config.
- Ported the `[location.directory]` branch while keeping `project: false` and ancestor suppression intact.
- Regression coverage: `packages/core/test/config/config.test.ts` loads global + nested project config and rejects ancestor config files.

### https://github.com/anomalyco/opencode/pull/68332 — attach only the selected line for single-line file mentions

- Upstream merge commit: `6428330d6a` (`fix(tui): attach only the selected line for single-line file mentions`).
- Applies at the pin because `packages/tui/src/prompt/parse.ts`, `autocomplete.tsx`, and `mini/footer.prompt.tsx` treated `#7` as an open range and dropped the selected end line for single-line mentions.
- Ported the parser end-line semantics and both mention renderers, preserving the pin's CTG slash-command and glyph changes already present in those files.
- Regression coverage: `packages/tui/test/prompt/parse.test.ts` covers `#7`, `#12-`, `#12-12`, hashes inside filenames, and leading-hash paths.

### https://github.com/anomalyco/opencode/pull/68544 — read GEMINI_API_KEY for Google

- Upstream merge commit: `b1134be8f3` (`fix(ai): read GEMINI_API_KEY for Google`).
- Applies at the pin because `packages/ai/src/providers/google.ts` only fell back from explicit `apiKey` to `GOOGLE_GENERATIVE_AI_API_KEY`, unlike the newer `Provider.apiKey([...])` chain upstream now uses.
- Ported the same `GEMINI_API_KEY` then `GOOGLE_API_KEY` fallback order onto the pin's `Auth.optional(...).orElse(Auth.config(...))` auth chain.
- Regression coverage: `packages/ai/test/provider/google-auth.test.ts` proves `GEMINI_API_KEY` supplies `x-goog-api-key` when `GOOGLE_GENERATIVE_AI_API_KEY` is unset.

## Focused validation suites added for this candidate

- `bun test --cwd packages/ai test/provider/openai-responses.test.ts`
- `bun test --cwd packages/ai test/provider/google-auth.test.ts`
- `bun test --cwd packages/core test/session-run-coordinator.test.ts`
- `bun test --cwd packages/core test/config/config.test.ts`
- `bun test --cwd packages/tui test/prompt/parse.test.ts`
