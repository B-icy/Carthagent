# Staged native runtime upstream v44

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v44.patch`.
Candidate patch SHA-256: `332e311464b314d07b4de38c7c347540d278befd997eb1135797b0758a938760`.
Base revision: combined-v43 (`52b137721061e240c7152c31193c3677997031b24362bd009c74add8c86738d5`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 389 patch sections; combined-v43 had 380.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v38 until candidate promotion.

## Carried upstream fixes

v44 retains the v30-v33, v39-v42, and v43 upstream fixes, including:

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

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/72293 — keep late MCP responses out of disconnect errors

- Upstream merge commit: `6b09cd9dd0cfad6b186ed9d745feaf65783de382` (`fix(core): keep late MCP responses out of disconnect errors`).
- Applies at the pin because `packages/core/src/mcp/client.ts` treats every transport error as connection state. A server can answer a request after the SDK has removed that request ID during cancellation; that unmatched-response error then becomes the stored cause and can misdescribe a later clean disconnect.
- Ported the unmatched-response filter and the shutdown-only clearing of the stored transport error. The pin's MCP client does not expose upstream's newer attached in-memory transport target, so upstream's verbatim `test/mcp/client.test.ts` harness could not be ported. The regression instead uses a real stdio JSON-RPC fixture, verifies the unmatched late response is not logged as a transport error and does not close the connection, and verifies a later process exit keeps its own legitimate exit cause rather than the stale cancellation response.
- Regression coverage: `packages/core/test/mcp.test.ts` with `packages/core/test/fixture/mcp-late-response.ts` covers cancellation, late response, continued tool use, and later disconnect attribution.

### https://github.com/anomalyco/opencode/pull/72662 — send MCP headers on same-origin OAuth requests

- Upstream merge commit: `b82cfd4a481e74033a806ab7ab717fe7d18becfe` (`fix(core): send MCP headers on same-origin OAuth requests`).
- Applies at the pin because remote MCP configuration can already carry headers, but OAuth discovery, authorization, and token requests in `packages/core/src/mcp/oauth.ts` use unauthenticated fetches even when the OAuth endpoints share the MCP server's origin. Gateways such as Cloudflare Access can therefore block the OAuth flow while ordinary MCP requests carry the configured headers.
- Ported target-aware fetch wrapping for interactive authorization, configured authorization-server discovery, and MCP transport setup. Headers are forwarded only when the request origin equals the configured MCP origin; per-request headers still override configured values, and other origins receive neither. The pin's OAuth logging wrapper has a different shape from upstream, so the port threads the optional target through that wrapper rather than replacing it wholesale. Review validation additionally hardened redirects: configured headers survive same-origin redirects but are stripped before following a cross-origin redirect, and redirect-sensitive authorization/cookie headers follow the same cross-origin stripping rule, preventing credentials from being forwarded to another origin.
- Regression coverage: `packages/core/test/mcp-oauth.test.ts` proves same-origin discovery/token requests include the configured gateway header and complete an interactive authorization, and that same-origin redirects retain the configured header while cross-origin redirects do not forward it.

### https://github.com/anomalyco/opencode/pull/64886 — accept Entra's `{tenantid}` issuer template in MCP OAuth discovery

- Upstream merge commit: `195dafe51d92853d2d1d16bcc84d6101326bca02` (`fix(core): accept Entra's {tenantid} issuer template in MCP OAuth discovery`).
- Applies at the pin because MCP OAuth discovery uses the SDK issuer check. Microsoft Entra multi-tenant authorities such as `/organizations/v2.0` publish the literal `{tenantid}` template as their issuer, causing otherwise valid MCP OAuth discovery to fail before authorization starts.
- Ported the narrow issuer-template retry: only an issuer mismatch whose received value is exactly the expected authority with its first tenant segment replaced by `{tenantid}` is retried without SDK issuer validation, and the retry still requires the metadata issuer to equal that reported value. Other issuer mismatches continue to fail. Review validation exposed that connect-time providers had no persisted discovery state, so the provider now performs fallback discovery through the same forgiving path before a refresh instead of letting the SDK reject the template first.
- Regression coverage: `packages/core/test/mcp-oauth.test.ts` proves the Entra template completes authorization, token exchange, and a later persisted-credential refresh while a different issuer path is still rejected.

### https://github.com/anomalyco/opencode/pull/72910 — skip empty permission and form writes when syncing a session family

- Upstream merge commit: `18614e00c9a44acc9a6536e3a2ba4b8b566a8779` (`fix(tui): skip empty permission and form writes when syncing a session family`).
- Applies at the pin because `packages/client/src/solid/data.ts` writes every permission/form sync result into the Solid store. TUI family views poll whole subagent trees, so dozens of empty arrays still invalidate every reactive reader even when no session has pending input.
- Ported the empty-result fast path for both permission and form syncs: an empty response is not stored when no list already exists, while a non-empty response and a transition from non-empty to empty still write normally.
- Regression coverage: `packages/tui/test/cli/tui/data.test.tsx` proves a 50-child family wakes aggregate readers only for children with pending permission/form input and still wakes once when existing input clears.

### https://github.com/anomalyco/opencode/pull/72486 — publish the first streamed delta without waiting

- Upstream merge commit: `361dd79342826795a657ea0d1aae51648410be48` (`fix(core): publish the first streamed delta without waiting`).
- Applies at the pin because `packages/core/src/session/runner/publish-llm-event.ts` batches text and reasoning deltas only on the batching timer, hiding the first streamed chunk until the interval elapses even when no publication is already in flight.
- Ported leading-edge publication followed by trailing batching: the first pending chunk publishes immediately, the provider fiber owns repeated trailing flushes while chunks remain pending, and terminal events still flush before completion. Upstream's file is named `publish-stream-event.ts` after later restructuring and includes broader `session-runner.test.ts` expectations; the pin retains the earlier `publish-llm-event.ts` shape, so only the equivalent batching implementation and matching tool-event regressions were ported.
- Regression coverage: `packages/core/test/session-runner-tool-events.test.ts` covers immediate leading text, batched trailing text and reasoning, ordering before terminal events, and chunks arriving while a timer publication is paused.

## Intentionally not ported

- https://github.com/anomalyco/opencode/pull/72317, https://github.com/anomalyco/opencode/pull/72241, and https://github.com/anomalyco/opencode/pull/73106 target upstream's post-pin Claude Agent provider implementation, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/71864 targets upstream's post-pin held-subagent/subagent_join machinery, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/71528 depends on upstream's post-pin persistent-shell quiet-cancel surface and Rust CLI client types.
- https://github.com/anomalyco/opencode/pull/72318 targets upstream's post-pin Windows service port-owner module, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/72432 targets upstream's post-pin provider context-cap plugins, which do not exist at the pin.
- https://github.com/anomalyco/opencode/pull/72755 depends on upstream's substantially newer watcher identity/resubscribe architecture and skill invalidation behavior; the pin has the earlier watcher lifecycle, so the large rewrite was not applicable as a focused fix.
- https://github.com/anomalyco/opencode/pull/72908 requires upstream's newer `instances.live` capability check, which does not exist at the pin.
- Provider/model additions, gateway discovery, GUI/desktop features, Tear model scaffolding, documentation, releases, upstream-only feature work, and refactors merged in this window are outside the pinned package set or require code absent at the pin.

## Focused validation

- `script/ctg/build-owned-runtime.sh opencode-linux-x64` passed in a pristine pin checkout: the patch hash and pinned source matched, the patch applied cleanly, every scripted typecheck, suite, stress run, and artifact smoke check completed with zero failures, and the Linux x64 artifact reported `opencode v0.0.0-ctg.2.0.32` with executable SHA-256 `121031c33b3a4dbe44c14a9bff6caabbc2da3d185ed2ee90198f86be6a13fbc9`.
- `bun install --frozen-lockfile` completed in the validation checkout (2155 packages).
- Typecheck passed for `packages/core`, `packages/server`, `packages/plugin`, `packages/client`, `packages/tui`, and `packages/cli`.
- Focused validation before the full build passed: `bun test --cwd packages/core test/session-runner-tool-events.test.ts` (27 tests), `bun test --cwd packages/core test/mcp.test.ts test/mcp-oauth.test.ts` (91 tests), and `bun test --cwd packages/tui --timeout 30000 test/cli/tui/data.test.tsx` (51 tests).

## Repository gate results

- `npm run quality`: passed, 1567 tests passing and 5 skipped.
- `npm run check:repo`: passed.
- `npm ci` was not rerun because dependencies were already installed from the lockfile and this staging change does not change npm dependencies.
