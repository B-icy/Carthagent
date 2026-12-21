# Staged native runtime upstream v45

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v45.patch`.
Candidate patch SHA-256: `cbf50c8891545b1255397e7722b1f70651796f92946b9e7488d3e9e94fef5552`.
Base revision: combined-v44 (`e84c18e72f203b751606f1e6bc191f44c13de31c7077ae87c4e88d7160ec996b`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 400 patch sections; combined-v44 had 389.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains unchanged until candidate promotion.

## Carried upstream fixes

v45 retains the v30-v33, v39-v42, v43, and v44 upstream fixes, including:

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
- https://github.com/anomalyco/opencode/pull/72170
- https://github.com/anomalyco/opencode/pull/72231
- https://github.com/anomalyco/opencode/pull/71748
- https://github.com/anomalyco/opencode/pull/72293
- https://github.com/anomalyco/opencode/pull/72662
- https://github.com/anomalyco/opencode/pull/64886
- https://github.com/anomalyco/opencode/pull/72910
- https://github.com/anomalyco/opencode/pull/72486

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/74399 — keep identifier order when a millisecond overflows the counter

- Upstream merge commit: `2a8a5a6baf308c6e2c6faba7b33fb4bd5587a950` (`fix(schema): keep identifier order when a millisecond overflows the counter`).
- Applies at the pin because `packages/schema/src/identifier.ts` has the same 12-bit counter and timestamp packing. More than 4096 identifiers in one millisecond can make the counter carry into timestamp bits, so later identifiers can sort before earlier ones.
- Ported the monotonic `lastTime` clock: once the counter is full the logical timestamp advances instead of corrupting a later millisecond, while explicitly supplied earlier timestamps still encode that timestamp. No broader upstream refactor was needed.
- Regression coverage: `packages/schema/test/identifier.test.ts` covers ascending and descending order across 4097 same-millisecond identifiers and explicit earlier timestamps.

### https://github.com/anomalyco/opencode/pull/74387 — keep OpenAI Chat history valid for strict templates and reused tool indexes

- Upstream merge commit: `ea60307c663a87ab674bca95ff65a3d2c1ecbb2d` (`fix(ai): keep OpenAI Chat history valid for strict templates and reused tool indexes`).
- Applies at the pin because `packages/ai/src/protocols/openai-chat.ts` lowers session history to Chat Completions messages and parses streamed tool calls by wire index. Strict templates can reject consecutive user messages, and providers that reuse a tool-call wire index for a new call can merge distinct parallel calls.
- Ported consecutive-user merging when strict role alternation is required, system-update bridging through that same path, and wire-index aliasing so a reused index with a new tool-call id starts a distinct call. The upstream consecutive-user regression was adapted because the pin intentionally preserves reasoning-only assistant history; it uses genuinely consecutive user messages instead.
- Regression coverage: `packages/ai/test/provider/openai-chat.test.ts` covers a system update after a tool result, consecutive user messages, and parallel streamed calls whose new identifiers reuse index zero.

### https://github.com/anomalyco/opencode/pull/74381 — show `!` output in mini and stop lost, early-wrapped and duplicated reply lines

- Upstream merge commit: `d92210574eecdc91695272b5b250dbd083fea5d4` (`fix(tui): show ! output in mini and stop lost, early-wrapped and duplicated reply lines`).
- Applies at the pin because the mini TUI has the same scrollback surface ownership, shell-commit transcript shape, and quiet text buffering behavior. Shell output was hidden with tool output, a spacer inserted before a surface could make the first text row narrower than the terminal, rows could lose newline ownership across split commits, and quiet completed replies could render twice or vanish depending on event ordering.
- Ported the shell exemption in the footer filter, surface creation after spacer calculation with `startOnNewLine` forced when a spacer is pending, trailing-newline preservation in both pin-local text and code row paths, and quiet-message whole-render/dedupe state. A review follow-up also tracks quiet text already present when replay-disabled startup hydration suppresses history: completed old replies stay hidden, while unfinished replies render only the suffix produced after attachment. Upstream had one trailing-newline site after later restructuring; the pin still has duplicated text/code paths, so both equivalent sites were changed.
- Regression coverage: `packages/tui/test/mini/footer.test.ts` covers visible shell transcripts with tools shown or hidden; `packages/tui/test/mini/scrollback.surface.test.ts` covers full-width first lines and newline ownership across split text commits; `packages/tui/test/mini/stream-v2.transport.test.ts` covers quiet replies whether settlement is read before or after live text, plus replay-disabled quiet history staying hidden or rendering only its live suffix through settlement and buffered live completion.

### https://github.com/anomalyco/opencode/pull/74368 — keep MCP OAuth sign-ins through refused and misnamed refreshes

- Upstream merge commit: `bad3ac130f17c1e17ca4bac69176de5188e85dff` (`fix(core): keep MCP OAuth sign-ins through refused, misnamed and scoped refreshes`).
- Applies at the pin because `connectProvider` removed the selected credential row after `invalid_grant`, allowing another saved account to take over, and the SDK recognizes only the RFC `error` field while some authorization servers return the same code as `code`.
- Ported invalidation in place: a refused refresh clears the OAuth tokens on the same credential and marks it rejected, keeping it selected without serving tokens; the existing rotation guard still prevents a stale connection from invalidating a row another connection already rotated. Any later sign-in replaces invalidated rows for that integration and inherits the replaced account label when no provider label applies. Also ported normalization of form-encoded token responses that use JSON `code`/`description` into the SDK's `error`/`error_description` shape, so `invalid_grant` invalidates the credential instead of looking like an unspecified server error.
- Intentionally not ported from this PR: upstream's custom scoped-refresh retry and closing-token cache target newer post-pin auth architecture. At the pin the MCP SDK owns refresh orchestration, its `OAuthClientProvider` surface does not expose upstream's simple cached-token close path, and its refresh helper does not offer a clean scoped-rewrite hook without duplicating client authentication. Those parts were not applicable as focused pin-compatible changes.
- Regression coverage: `packages/core/test/mcp-oauth.test.ts` covers in-place invalidation, rotation protection, token suppression after invalidation, and a misnamed `invalid_grant`; `packages/core/test/integration.test.ts` covers replacing an invalidated Personal account while leaving another Production account untouched.

## Intentionally not ported

- https://github.com/anomalyco/opencode/pull/69752 targets LiteLLM provider-discovery modules that do not exist at the pin.
- https://github.com/anomalyco/opencode/pull/70736 targets upstream's post-pin provider identity and keyless-auth architecture, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/73905 targets upstream's post-pin local GUI plugin bundle implementation, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/74358 targets upstream's newer noninteractive background-job/inbox waiting architecture. The pin still uses the earlier direct `session.wait` completion path, so the changed waiting state machine is absent.
- https://github.com/anomalyco/opencode/pull/74479 touches `packages/codemode`, outside the pinned package set for this staging process.
- LiteLLM gateway sign-ins, model enrichment, identity status, decision support, env-secret removal, idle-compaction removal, feature work, releases and refactors in this window are upstream-only features or require code absent at the pin.

## Focused validation

- Focused validation passed before the full build: `bun test --cwd packages/schema test/identifier.test.ts` (3 tests), `bun test --cwd packages/ai test/provider/openai-chat.test.ts` (82 tests), `bun test --cwd packages/tui test/mini/footer.test.ts test/mini/scrollback.surface.test.ts test/mini/stream-v2.transport.test.ts` (118 tests), and `bun test --cwd packages/core test/mcp-oauth.test.ts test/integration.test.ts` (42 tests).
- `bun typecheck` passed in `packages/core` after the MCP OAuth and integration port; the pristine build typechecks every touched package.
- `script/ctg/build-owned-runtime.sh opencode-linux-x64` passed in a pristine pin checkout: the patch hash and pinned source matched, the patch applied cleanly, every scripted typecheck, suite, stress run, and artifact smoke check completed with zero failures, and the Linux x64 artifact reported `opencode v0.0.0-ctg.2.0.32` with executable SHA-256 `18b14c88b750cadbb3cb4af2b5430560733e1c827146362804d446e2a5fd6ce7`.
- `bun install --frozen-lockfile` completed in the validation checkout (2155 packages).
- Typecheck passed for `packages/core`, `packages/server`, `packages/plugin`, `packages/client`, `packages/tui`, and `packages/cli`.

## Repository gate results

- `npm run quality`: passed, 1568 tests passing and 5 skipped.
- `npm run check:repo`: passed.
- `npm ci` was not rerun because dependencies were already installed from the lockfile and this staging change does not change npm dependencies.
