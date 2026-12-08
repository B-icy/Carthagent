# Staged native runtime upstream v33

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v33.patch`.
Candidate patch SHA-256: `3d395b81e04d0ec0a8c59e698313a11591434df5d2ee83bf78cee2fa1153b7c1`.
Base revision: combined-v32 (`5f7fc28e1faffacb0d752726cbfab7508854dd501805095655bd3a5e1e89f67e`), the upstream fix patch staged by #374.
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 316 patch sections; combined-v32 had 302.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v29.

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/68827 — keep the error of a rejected Promise OAuth authorize or refresh

- Upstream merge commit: `5f8fe0c4cc` (`fix(plugin): keep the error of a rejected Promise OAuth authorize or refresh`).
- Applies at the pin because `packages/plugin/src/promise/adapter.ts` wrapped OAuth `authorize`/`refresh` callbacks in `Effect.promise`, so a rejected promise died as a defect instead of failing with the plugin's authorization error.
- Ported the same `Effect.tryPromise({ try, catch: (error) => error })` conversion onto the pin's `authorization.mode === "auto"` adapter shape; the unrelated upstream `mode === "code"` rename was not ported.
- Regression coverage: `packages/core/test/plugin.test.ts` proves a rejected authorize or refresh surfaces as `Integration.AuthorizationError` carrying the plugin error message.

### https://github.com/anomalyco/opencode/pull/69149 — treat Copilot's 408 user_request_timeout as payload too large

- Upstream merge commit: `8f45ffc4ea` (`fix(ai): treat Copilot's 408 user_request_timeout as payload too large`).
- Applies at the pin because `packages/ai/src/provider-error.ts` classified every HTTP 408 as a retryable provider-internal error, so Copilot's deterministic body-too-large 408 retried instead of compacting.
- Ported the `user_request_timeout` code and `use a smaller request size` payload hints onto the pin's `input.status === 413 || isPayloadTooLarge(text)` payload-too-large branch; the pin keeps its own context-overflow and rate-limit branch shapes.
- Regression coverage: `packages/ai/test/provider-error.test.ts` proves 408s carrying the code or hint classify as `payload-too-large` while a plain 408 stays retryable.

### https://github.com/anomalyco/opencode/pull/68947 — say parallel tool calls can't depend on each other

- Upstream merge commit: `95234dc1fb` (`fix(core): say parallel tool calls can't depend on each other`).
- Applies at the pin because `packages/core/src/plugin/system-prompt/gpt.txt`, `gpt-astra.txt` and `packages/core/src/session/runner/prompt/system.txt` told the model only to "prefer parallelizing independent tool calls" without warning that parallel calls cannot depend on each other.
- Ported the replacement guidance line into the three prompt files that exist at the pin; upstream's `gpt-6.2.txt` does not exist at the pin and was not ported, and the re-recorded session-runner cassette was updated in place rather than re-recorded.
- Regression coverage: `packages/core/test/session-runner-recorded.test.ts` replays the updated cassette against the new prompt text, and `packages/core/test/session-system-prompt.test.ts` covers prompt assembly.

### https://github.com/anomalyco/opencode/pull/68950 — tell Code Mode to keep dependent steps in one script

- Upstream merge commit: `e3d94d7cfb` (`fix(core): tell Code Mode to keep dependent steps in one script`).
- Applies at the pin because `packages/core/src/codemode/tool.ts` carried the same "Run independent calls concurrently with `Promise.allSettled`" instruction without the dependent-steps guidance.
- Ported the instruction line verbatim.
- Regression coverage: `packages/core/test/tool-execute.test.ts` embeds and asserts the updated Code Mode description.

### https://github.com/anomalyco/opencode/pull/69017 — send empty assistant content on Workers AI tool calls

- Upstream merge commit: `d41bc7a574` (`fix(ai): send empty assistant content on Workers AI tool calls`).
- Applies at the pin because `packages/ai/src/protocols/openai-chat.ts` lowered a tool-call-only assistant message to `content: null`, which Workers AI rejects, and the pin already has the `LanguageModelCompatibility` plumbing the upstream fix uses.
- Ported the `requireAssistantContent` compatibility flag onto the pin's route/model compatibility path: `cloudflare-workers-ai` sets it for every model and the AI Gateway sets it for `workers-ai/` models. Upstream's `cloudflare-shared.ts` helper module does not exist at the pin, so the flag is declared inline in both providers.
- Regression coverage: `packages/ai/test/provider/cloudflare.test.ts` proves replayed tool-call-only assistant messages send `""` for direct Workers AI and gateway `workers-ai/` models but keep `null` elsewhere.

### https://github.com/anomalyco/opencode/pull/69148 — stop advertising PDF input on Copilot chat completions

- Upstream merge commit: `33478135fa` (`fix(core): stop advertising PDF input on Copilot chat completions`).
- Applies at the pin because `packages/core/src/github-copilot/models.ts` advertised PDF input for any Copilot model whose `/models` entry lists `application/pdf`, while `/chat/completions` rejects PDF parts, and the models.dev fallback in `packages/core/src/plugin/provider/github-copilot.ts` kept the same input list on the chat route.
- Ported the endpoint gate onto the pin's `endpoint` local in `build` and the fallback route rewrite (`responses` keeps PDF, everything else drops it). Upstream's `copilotToken` connection changes from #69152 were not ported because token-based Copilot credentials do not exist at the pin.
- Regression coverage: `packages/core/test/github-copilot/models.test.ts` proves only the Messages and Responses routes offer PDF input, and `packages/core/test/plugin/provider-github-copilot.test.ts` proves the models.dev fallback strips PDF on the chat route.

### https://github.com/anomalyco/opencode/pull/68824 — recover sessions from payload-too-large errors (partial)

- Upstream merge commit: `a0992364c5` (`fix(core): recover sessions from media count and payload-too-large errors`).
- Applies at the pin because `packages/core/src/session/runner/step.ts` only triggered overflow compaction for `context-overflow` failures, so a deterministic body-size rejection failed the turn even though the pin's compaction already shrinks payload-too-large retries.
- Ported only the compaction-recovery half: payload-too-large provider errors join context-overflow in both the pre-output capture and the recovery condition. The media-limit classification, media trimming and learned caps were not ported because they depend on upstream media-count subsystems that do not exist at the pin.
- Regression coverage: `packages/core/test/session-runner.test.ts` proves a payload-too-large rejection before output compacts and recovers the turn.

## Intentionally not ported

- https://github.com/anomalyco/opencode/pull/68992 (replay Responses tool calls with status "completed"): the upstream regression evidence is a rewrite of recorded cassettes whose exact-body replay matching cannot be reproduced at the pin without provider credentials; porting the lowering change without re-recording would break every pinned Responses cassette that replays a tool loop.
- Media, artifact, PDF-document, automation and cli-rs/app/desktop fixes merged upstream in the window (#68645, #68762, #68911, #68973, #69022, #69023, #69107, #69152, #69153 and others) require upstream-only subsystems that do not exist at the v2.0.32 pin.

## Focused validation suites added for this candidate

- `bun test --cwd packages/ai test/provider/cloudflare.test.ts`
- `bun test --cwd packages/core test/plugin.test.ts`
- `bun test --cwd packages/core test/github-copilot/models.test.ts`
- `bun test --cwd packages/core test/plugin/provider-github-copilot.test.ts`
- `bun test --cwd packages/core test/session-runner-recorded.test.ts`
- `bun test --cwd packages/core test/session-system-prompt.test.ts`
