# Staged native runtime upstream v49

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v49.patch`.
Candidate patch SHA-256: `fcae331b0d8cb643a58972700f7d5bc892d318f3edbca654e8f447587857a037`.
Base revision: combined-v48 (`6009e43c94a0677faa7dd53cb777087612cd3cff889011ff68e6c2a419f13fa3`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 487 patch sections; combined-v48 had 473.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains unchanged until candidate promotion.

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/68409 — name malformed fields skipped by config normalization

- Upstream merge commit: `d50b96e1ecdc7f1515893d11d2dd7dab43b6c56f` (`fix(core): name the malformed field when config normalization skips an entry`).
- Applies at the pin because malformed recognized config entries were skipped with a generic diagnostic, making large provider/agent configuration errors hard to locate.
- Ported pin-adapted standard-schema issue formatting and field-path aggregation for skipped values.
- Regression coverage: `packages/core/test/config/normalization.test.ts` covers naming the malformed provider field.

### https://github.com/anomalyco/opencode/pull/69650 — stop advertising Code Mode fetch when webfetch is denied

- Upstream merge commit: `8aca4939fab6770960cbf74fa2fba4d8ea61f8f8` (`fix(core): stop advertising fetch in Code Mode when webfetch is denied`).
- Applies at the pin because the execute tool description always advertised `fetch` even when permission policy wholly denied `webfetch`, causing models to attempt impossible calls.
- Ported permission-aware execute-tool descriptions and denial wording. Scoped rather than whole-tool `webfetch` denials still advertise fetch because some resources remain callable.
- Regression coverage: `packages/core/test/tool-registry.test.ts` covers scoped and whole-tool permission outcomes.

### https://github.com/anomalyco/opencode/pull/71662 — send `{}` for undefined Anthropic and Bedrock tool input

- Upstream merge commit: `7f1dc74a79593d146975b1310614ce9c95241e25` (`fix(ai): send {} for undefined tool call input in Anthropic and Bedrock`).
- Applies at the pin because schema-valid historical tool calls can have undefined input; omitting Anthropic/Bedrock `input` violates those provider APIs.
- Ported empty-object lowering for normal and server-side Anthropic tool calls, plus Bedrock input while retaining Bedrock's empty-key removal.
- Regression coverage: `packages/ai/test/provider/missing-tool-input.test.ts` covers Anthropic, Anthropic server tools, Bedrock, and unaffected OpenAI-compatible replay.

### https://github.com/anomalyco/opencode/pull/71775 — classify exact Bedrock input-length failures as payload-too-large

- Upstream merge commit: `86ff0b20d56053e211d6b17c069e8ffeefbeb70d` (`fix(ai): classify Bedrock Responses' 400 "Input is too long." as payload-too-large`).
- Applies at the pin because Bedrock Responses can return HTTP 400 with exactly `Input is too long.`; generic invalid-request classification prevented the runtime from treating it as a payload-size overflow.
- Ported the exact, case-insensitive payload-too-large pattern while leaving model-specific and field-specific input-length messages unclassified.
- Regression coverage: `packages/ai/test/provider-error.test.ts` covers the exact Bedrock message and negative variants.

### https://github.com/anomalyco/opencode/pull/71965 — remove a closed ACP session's MCP servers

- Upstream merge commit: `696f56c3df0c5dff0647545213cf7522bbe17113` (`fix(acp): remove a closed ACP session's MCP servers`).
- Applies at the pin because ACP `session/close` and `session/delete` dropped in-memory session state without removing per-directory MCP servers registered for that session, leaking tools into later sessions.
- Ported pin-adapted removal of servers registered by the closing session when no other attached session in the same normalized directory still registers them, serialized against registrations per directory.
- Review hardening: cleanup rechecks ownership after acquiring the directory lock, and ACP removal uses an additive `restore=true` experimental API option so a runtime replacement can reveal the configured server it shadowed while default DELETE removal semantics stay unchanged.
- Intentionally not ported: upstream's newer desired-server bookkeeping depends on post-pin ACP/server surfaces. The pin adaptation uses its existing per-session registered-config ledger plus the scoped restore option.
- Regression coverage: `packages/cli/test/acp/session.test.ts` covers close/delete removal, same-directory sharing, normalized directory scoping, removal/re-registration ordering, and the restore query; `packages/core/test/mcp.test.ts` covers default replacement removal and restorative configured-server recovery.

### https://github.com/anomalyco/opencode/pull/76675 — let caller HTTP headers override provider auth headers

- Upstream merge commit: `72d5ca5763b0f6338efecbdda872ff623b43b505` (`fix(ai): let caller http.headers override auth headers`).
- Applies at the pin because credential-rendered auth headers overwrote caller-supplied `http.headers`, while explicit request overlays are intended to be the outermost transport override.
- Ported caller-header precedence in credential auth, preserved caller JSON content types in protocol POST helpers and media JSON bodies, and preserved existing content types before Bedrock SigV4 signing. Bedrock signing headers remain provider-owned.
- Intentionally not ported: upstream realtime transport options use post-pin realtime request plumbing absent at the pin.
- Regression coverage: `packages/ai/test/auth.test.ts` covers caller authorization precedence and case-insensitive JSON content-type preservation at the shared auth/protocol seam; `packages/ai/test/provider/openai-chat.test.ts` updates the serializable-overlay expectation.

### https://github.com/anomalyco/opencode/pull/76687 — raise SSE pending-event capacity to 64 MiB

- Upstream merge commit: `6dbf2a977fdcdf561f5ec3a141cae9a7ca15c0df` (`fix(ai): align SSE max event size to 64 MiB and use lossy UTF-8`).
- Applies at the pin because the SSE parser retained its small default pending-event limit, so valid large provider events failed as decoder errors.
- Ported the shared 64 MiB default and injectable `maxEventSize` parser option. UTF-8 decoding already uses the pin Effect stream decoder; upstream's lossy regression is retained.
- Regression coverage: `packages/ai/test/schema.test.ts` covers the configured failure boundary, events over 10 MiB, split multi-byte UTF-8, and invalid-byte replacement.

### https://github.com/anomalyco/opencode/pull/76744 — align stream event ordering and preserve raw usage metadata

- Upstream merge commit: `730406d683bfbdaba14f32047fb4b9a8aa019650` (`fix(ai): align TS and Rust stream event order, raw usage, and error route`).
- Applies at the pin because OpenAI Chat could flush buffered tool calls before closing an open text part, and Bedrock/Gemini usage schemas dropped provider fields their type schemas did not model.
- Ported text-before-tool-call stream finalization plus open Bedrock/Gemini usage schemas that retain unmodeled fields in pin `providerMetadata` (upstream calls the newer surface `native`).
- Intentionally not ported: upstream Rust replay parity and post-pin `native` metadata naming; the pin keeps its existing provider-metadata vocabulary.
- Regression coverage: `packages/ai/test/provider/openai-chat.test.ts` covers text closure before end-of-stream tool flushing; Gemini and Bedrock provider tests cover unmodeled usage fields.

### https://github.com/anomalyco/opencode/pull/76761 — retry Gemini short-term quota 429s with RetryInfo delays

- Upstream merge commit: `e13c53ef3e15c9d015796489b21bbf4c74d88ea3` (`fix(ai): retry Gemini per-minute 429s and parse RetryInfo delay`).
- Applies at the pin because every Gemini 429 quota response was classified as nonretryable quota exhaustion even when Google `QuotaFailure` metadata identified a per-minute limit and `RetryInfo` supplied a retry delay.
- Ported Google RPC detail decoding, short-term quota detection, RetryInfo delay extraction, retryable rate-limit classification, and optional retry delay propagation on quota exhaustion.
- Regression coverage: `packages/ai/test/provider-error.test.ts` covers per-minute retry delays, explicit header precedence, per-day, zero-limit, and non-quota exhaustion.

## Intentionally not ported or deferred

- https://github.com/anomalyco/opencode/pull/76710 depends on post-pin replay/context-usage architecture (`packages/core/src/session/context-usage.ts`, attachment paths, credential-aware lowering, and compaction-native windows) absent at the pin.
- https://github.com/anomalyco/opencode/pull/76664 targets post-pin Code Mode agent plumbing (`codemode/agents.ts`, `tool/plugin/codemode-agents.ts`, and generate orchestration) absent at the pin.
- https://github.com/anomalyco/opencode/pull/76799 targets post-pin native tool-update encoding (`ToolUpdateEncoding` and `tool-updates.test.ts`) absent from the pin's Anthropic protocol.
- https://github.com/anomalyco/opencode/pull/76647 targets post-pin MCP connection pooling/catalog refresh architecture absent at the pin.
- https://github.com/anomalyco/opencode/pull/76815 targets post-pin environment-aware instruction discovery; the pin has only explicit path injection in `session/instructions.ts`.
- https://github.com/anomalyco/opencode/pull/71639 targets the post-pin Copilot Auto router and provider refresh orchestration; neither the Auto model surface nor `plugin/provider/refresh.ts` exists at the pin.
- The Vertex/Gemini fix stack https://github.com/anomalyco/opencode/pull/76705, https://github.com/anomalyco/opencode/pull/76708, https://github.com/anomalyco/opencode/pull/76709, and https://github.com/anomalyco/opencode/pull/71993 was reverted upstream by https://github.com/anomalyco/opencode/pull/76861, so it is not staged.
- https://github.com/anomalyco/opencode/pull/76677 targets the post-pin unified `RequestTimeout`/duration parser; the pin uses millisecond `headerTimeout` and `chunkTimeout` options instead.
- https://github.com/anomalyco/opencode/pull/76859 is a test-only upstream identity-expiry flake adjustment with no runtime behavior change.
- Feature/catalog changes such as https://github.com/anomalyco/opencode/pull/69799, https://github.com/anomalyco/opencode/pull/76789, https://github.com/anomalyco/opencode/pull/76688, https://github.com/anomalyco/opencode/pull/76758, https://github.com/anomalyco/opencode/pull/76663, and desktop-only work are outside this fix-only pinned-package port.

## Focused validation

Validation completed with Bun 1.4.2 in the cumulative pin worktree:

- `bun install --frozen-lockfile`: passed, 2155 packages.
- `bun run generate` in `packages/client`: passed after the additive MCP restore query change.
- `bun run typecheck` (through each package's typecheck script): passed in `packages/core`, `packages/ai`, `packages/cli`, `packages/protocol`, `packages/server`, and `packages/client` for the changed areas; the pristine build also typechecked plugin and TUI.
- `bun test --cwd packages/ai test/auth.test.ts test/schema.test.ts test/provider-error.test.ts test/provider/missing-tool-input.test.ts test/provider/gemini.test.ts test/provider/bedrock-converse.test.ts`: passed, 258 tests.
- `bun test --cwd packages/ai test/provider/openai-chat.test.ts`: passed, 83 tests.
- `bun test --cwd packages/core test/config/normalization.test.ts test/tool-registry.test.ts`: passed, 81 tests.
- `bun test --cwd packages/core test/mcp.test.ts`: passed, 69 tests.
- `bun test --cwd packages/cli test/acp/session.test.ts`: passed, 8 tests.

## Repository gate results

- Pristine `script/ctg/build-owned-runtime.sh opencode-linux-x64` in `/home/ubuntu/repos/opencode-build-v49`: passed on the quiet-machine rerun; Linux x64 artifact SHA-256 `38a04162a7d427178cd38e882cd86b9982585288502057e771f6c8d1de67cabd`.
- Earlier validation attempts stopped on one intermittent suite outside the changed MCP/ACP areas (`test/sidebar/new-session-ownership.test.tsx`, then `test/plugin/supervisor-reload.test.ts`); both files passed isolated reruns before the end-to-end pass.
- `npm run quality`: passed, 1572 tests passed and 5 skipped.
- `npm run check:repo`: passed.
- `npm ci` was not rerun because npm dependencies did not change.
