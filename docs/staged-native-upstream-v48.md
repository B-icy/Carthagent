# Staged native runtime upstream v48

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v48.patch`.
Candidate patch SHA-256: `b39e54d1a4814ebe5405be61d241789c2d2698d30cfb97f78a1c416aeca07f26`.
Base revision: combined-v47 (`7d6ac8e6291b64dc627f5617a5691f2fd54cb1b9177a43d1c37aa7b635dc5d59`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 474 patch sections; combined-v47 had 450.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains unchanged until candidate promotion.

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/76493 — pick the stats number unit after rounding

- Upstream merge commit: `0f2820336d79c1d07cf8e37c7f6975b96aaa6163` (`fix(cli): pick the stats number unit after rounding`).
- Applies at the pin because CLI stats abbreviations selected `k` before rounding, so values such as 999,960 rendered as `1000k` instead of `1m`.
- Ported unit selection after one-decimal rounding while preserving compact formatting.
- Regression coverage: `packages/cli/test/stats.test.ts` covers rounding across the unit boundary.

### https://github.com/anomalyco/opencode/pull/68571 — time out when a standalone server never reports readiness

- Upstream merge commit: `dfc0b93b28f3ee06262deff9ec238f61ef666126` (`fix(cli): time out when the standalone server never reports readiness`).
- Applies at the pin because standalone startup waited indefinitely for a readiness line when the child process remained alive but never started the server.
- Ported the startup timeout and log hint while preserving owner-process cleanup.
- Regression coverage: `packages/cli/test/standalone.test.ts` covers a live child that never reports readiness.

### https://github.com/anomalyco/opencode/pull/71829 — log failed session title generation

- Upstream merge commit: `54fe816bffbf9c9ca9313c838850552b2c350488` (`fix(core): log failed session title generation`).
- Applies at the pin because title generation swallowed provider failures, leaving untitled sessions without diagnostics.
- Ported warning logging with session, model, and error context while preserving the existing fallback title behavior.
- Regression coverage: upstream did not add a focused regression; the pin core typecheck covers the changed effect error channel.

### https://github.com/anomalyco/opencode/pull/69760 — install a TUI plugin with no completed install on update

- Upstream merge commit: `e14884beeebbecff74194ec7bd68c637e8d2bcb7` (`fix(cli): install a TUI plugin with no completed install on plugin update`).
- Applies at the pin because an interrupted package installation can leave no install directory; checking that missing install as if it existed prevented update from reinstalling it.
- Ported existence checking before the npm update check and treats a missing directory as outdated.
- Intentionally not ported: upstream's inventory regression depends on post-pin command server injection and does not compile against the pin's `ServerConnection` architecture.
- Regression coverage: the pin CLI typecheck covers the filesystem/exit flow; no portable focused upstream regression exists at the pin.

### https://github.com/anomalyco/opencode/pull/76368 — honor an explicit `--title` when run forks a session

- Upstream merge commit: `c980275118799f94f0c7d7f6db6d71cdbfde7f50` (`fix(cli): honor an explicit --title when run forks a session`).
- Applies at the pin because resumed sessions correctly ignore a new title, but a fork creates a new session and should receive the explicit title.
- Ported the fork-aware title condition.
- Regression coverage: upstream did not add a focused regression; the pin CLI typecheck covers the branching.

### https://github.com/anomalyco/opencode/pull/68594 — show patch `Add File` over an existing file as modified

- Upstream merge commit: `3802e2fbb6e9336b293fa238dc7e146922ffc4a4` (`fix(core): show patch Add File over an existing file as modified`).
- Applies at the pin because patch `Add File` operations already overwrite existing targets but reported them as additions and lost the before/after modified metadata.
- Ported prewrite existence detection and modified status/content reporting.
- Regression coverage: `packages/core/test/tool-patch.test.ts` covers overwriting an existing target and a target appearing during permission approval.

### https://github.com/anomalyco/opencode/pull/68589 — let Promise plugin cleanup disposals join the reload batch

- Upstream merge commit: `6c979db475182bd33219549b6b2928f01fc0d52a` (`fix(plugin): let a Promise plugin's cleanup disposals join the reload batch`).
- Applies at the pin because plugin setup cleanup ran through `acquireRelease` without the unloading fiber context, so registrations disposed by cleanup did not join the host reload batch.
- Ported scoped finalizer cleanup with the unloading context exposed to registration disposal.
- Regression coverage: `packages/core/test/model-plugins.test.ts` covers a Promise plugin whose cleanup disposes a registration during reload.

### https://github.com/anomalyco/opencode/pull/68734 — keep the error of a rejected Promise OAuth code callback

- Upstream merge commit: `e093eb35b2e141c0c53a687561b61bd77c3534c8` (`fix(plugin): keep the error of a rejected Promise OAuth code callback`).
- Applies at the pin because the Promise adapter converted OAuth callback rejection through an effect boundary that dropped the original authorization error.
- Ported error-preserving `Effect.tryPromise` adaptation.
- Regression coverage: `packages/core/test/plugin.test.ts` covers propagation of the authorization error.

### https://github.com/anomalyco/opencode/pull/67988 — title stash entries by their first nonblank line

- Upstream merge commit: `81616d0f74153ddd2e0b853ce0f845b09c382899` (`fix(tui): title stash entries by their first nonblank line`).
- Applies at the pin because stash labels used the first physical line, so prompts beginning with blank lines had empty titles.
- Ported first-nonblank-line preview extraction with the existing truncation limit.
- Regression coverage: `packages/tui/test/prompt/stash-preview.test.ts` covers leading blank lines, all-blank input, and truncation.

### https://github.com/anomalyco/opencode/pull/75697 — give field-less open tool inputs a properties key

- Upstream merge commit: `e843cfdcad7320d61e235ced3177b972c163b554` (`fix(core): give field-less open tool inputs a properties key`).
- Applies at the pin because open object tool schemas without fields serialized without `properties`; providers such as LM Studio reject that tool parameter shape.
- Ported `properties: {}` completion unless a schema-level JSON Schema override exists.
- Regression coverage: `packages/core/test/tool-schema.test.ts` covers open Effect inputs and record inputs without key checks.

### https://github.com/anomalyco/opencode/pull/76605 — explain invalid MCP resource-read responses

- Upstream merge commit: `5a23b312cc91642451614e606c171e4ee8fa26cb` (`fix(mcp): explain invalid resource read responses`).
- Applies at the pin because an MCP server returning malformed `resources/read` data surfaced a raw SDK validation failure even though the server connection and other tools may still work.
- Ported a targeted invalid-result error message while preserving other failure reporting.
- Regression coverage: upstream did not add a pin-compatible focused regression; the pin core typecheck covers the error construction.

### https://github.com/anomalyco/opencode/pull/71015 — report the default agent's pinned model variant for new sessions

- Upstream merge commit: `e80852923c7100e0f845af60b4cbf7845d042dd8` (`fix(acp): report the default agent's pinned model variant for new sessions`).
- Applies at the pin because ACP catalog defaults considered the server default model but not a default agent's configured model and variant before creating a session.
- Ported default-agent model resolution and variant reporting.
- Regression coverage: `packages/cli/test/acp/catalog.test.ts` covers the default agent's pinned model and variant.

### https://github.com/anomalyco/opencode/pull/76172 — give each assistant text part its own ACP message ID

- Upstream merge commit: `5a6a7fcbbd622b0fb1cbf7a06775d5edf9468515` (`fix(acp): give each text part of an assistant message its own message ID`).
- Applies at the pin because live and replayed assistant messages with multiple text parts reused one ACP message ID, causing clients to merge distinct parts.
- Ported per-text ordinal IDs in live translation and replay while retaining separate reasoning ordinals.
- Regression coverage: `packages/cli/test/acp/translate.test.ts` covers live and replayed multi-part text; `packages/cli/test/acp/prompt.test.ts` exercises the wire behavior.

### https://github.com/anomalyco/opencode/pull/74440 — handle string and message-less OpenAI Chat stream errors

- Upstream merge commit: `44d8fa1d534766b7b2d0544dea2c20ba022bfa83` (`fix(ai): handle string and message-less OpenAI Chat stream errors`).
- Applies at the pin because OpenAI-compatible streams may encode `error` as a string, omit `message`, or use numeric vendor codes outside HTTP status range; those events previously failed schema decoding or classification.
- Ported string/error schema admission, fallback messages, integer-status classification, and removal of Venice's now-duplicated narrower error override.
- Regression coverage: `packages/ai/test/provider/openai-compatible-chat.test.ts` covers string, message-less, numeric-status overflow, and normal provider errors. The pin adaptation uses the pin's `isRetryable(error)` helper rather than upstream's later property.

### https://github.com/anomalyco/opencode/pull/68550 — send ACP session modes alongside the mode config option

- Upstream merge commit: `efde5e180207450feac3e5508041ec3256324cd3` (`fix(cli): send ACP session modes alongside the mode config option`).
- Applies at the pin because ACP exposed mode selection only through the newer config-options surface; clients using the legacy modes surface did not see or receive mode state.
- Ported mirrored modes state, current-mode updates, and attach/load responses.
- Regression coverage: `packages/cli/test/acp/catalog.test.ts` and `packages/cli/test/acp/session.test.ts` cover mode mirroring and cross-client updates.

### https://github.com/anomalyco/opencode/pull/76601 — drop user-only ACP image and resource blocks from the prompt

- Upstream merge commit: `aee165ba6aaa14fb29543c46665bc347c64af423` (`fix(cli): drop user-only ACP image and resource blocks from the prompt`).
- Applies at the pin because ACP content blocks annotated only for the user were still forwarded to the model for non-text types.
- Ported audience filtering for image, audio, resource, and resource-link blocks, matching the pin's existing user-only text handling.
- Regression coverage: `packages/cli/test/acp/content.test.ts` covers user-only non-text blocks.

### https://github.com/anomalyco/opencode/pull/72487 — keep secret flag values out of the log

- Upstream merge commit: `ac35a26024792b4b66d08590883ec7bd931dc047` (`fix(cli): keep secret flag values out of the log`).
- Applies at the pin because startup logging copied raw command-line arguments, including token/password flag values, into logs.
- Ported pin-adapted argument redaction for separate and equals-form secret flags while preserving URL credential redaction.
- Regression coverage: upstream did not add a pin-compatible focused regression; `packages/cli/src/commands/handlers/api.ts` no longer echoes an invalid header value in its error path as part of the same secret-redaction port.

### https://github.com/anomalyco/opencode/pull/70767 — apply a new `mcp.use` deny before MCP rebuilds on the same config change

- Upstream merge commit: `f148f42f04d6c0531476ffa9ba65969df8dfc9af` (`fix(core): apply a new mcp.use deny before MCP rebuilds on the same config change`).
- Applies at the pin because the policy transform read the config observer's previous entries; another observer could rebuild MCP on the same update before the policy observer refreshed.
- Ported current-config reads inside policy evaluation using the captured effect context.
- Intentionally not ported: upstream's live MCP regression harness is post-pin. The pin has no `packages/core/test/mcp/config.test.ts` world fixture.
- Regression coverage: the pin core typecheck covers the synchronous policy boundary.

### https://github.com/anomalyco/opencode/pull/70267 — settle tool calls whose result metadata contains undefined

- Upstream merge commit: `99ba3b9f95e19907a32a5cb897a7a35335d1753f` (`fix(core): settle tool calls whose result metadata contains undefined`).
- Applies at the pin because tool result metadata passed through without JSON normalization. `undefined`, cyclic, BigInt, or throwing accessor values could fail serialization or prevent progress/failure events from settling.
- Ported pin-adapted JSON metadata normalization at tool execution, post-hook execution, progress publication, and failure snapshots. Undefined object fields are dropped, undefined array items become null, invalid result metadata fails the tool, and invalid display-only progress/failure metadata is omitted.
- Regression coverage: `packages/core/test/tool-execute.test.ts` covers sparse, cyclic, BigInt, and throwing metadata; `packages/core/test/session-runner-tool-events.test.ts` covers progress and failure snapshots.

## Intentionally not ported or deferred

- https://github.com/anomalyco/opencode/pull/76466 targets `packages/core/src/push/watcher.ts`, which does not exist at the pin.
- https://github.com/anomalyco/opencode/pull/67954 targets post-pin plugin-startup service architecture (`packages/cli/src/services/plugin-startup.ts`) absent at the pin.
- https://github.com/anomalyco/opencode/pull/76363 and https://github.com/anomalyco/opencode/pull/76361 target the post-pin Claude Agent provider architecture absent at the pin.
- https://github.com/anomalyco/opencode/pull/76420 depends on post-pin form-host/session form architecture and `locations.has` APIs absent at the pin.
- https://github.com/anomalyco/opencode/pull/76421 depends on post-pin permission-location parts, `LocationServiceMap.has`, and a newer permission test harness absent at the pin.
- https://github.com/anomalyco/opencode/pull/76460 depends on post-pin background compaction precomputation (`SessionCompaction.precompute`) and instance lifetime machinery absent at the pin.
- https://github.com/anomalyco/opencode/pull/68904 depends on post-pin config reference/input tracking absent at the pin.
- https://github.com/anomalyco/opencode/pull/70483 depends on the post-pin stdio protocol negotiation pool/private-connection flow; the pin has no equivalent retry seam to port without rearchitecting MCP connect.
- https://github.com/anomalyco/opencode/pull/70441 depends on post-pin credential refresh locking and shared in-flight refresh fibers absent at the pin.
- https://github.com/anomalyco/opencode/pull/71493 depends on post-pin inline-math plugin renderers and `/btw` plugin UI infrastructure absent at the pin.

## Focused validation

Validation completed with Bun 1.4.2 in the cumulative pin worktree:

- `bun install --frozen-lockfile`: passed, 2155 packages.
- `bun run typecheck` (through each package's typecheck script): passed in `packages/core`, `packages/plugin`, `packages/ai`, `packages/tui`, and `packages/cli`.
- `bun test --cwd packages/core test/model-plugins.test.ts test/plugin.test.ts test/session-runner-tool-events.test.ts test/tool-execute.test.ts test/tool-patch.test.ts test/tool-schema.test.ts`: passed, 133 tests.
- `bun test --cwd packages/cli test/acp/catalog.test.ts test/acp/content.test.ts test/acp/prompt.test.ts test/acp/session.test.ts test/acp/translate.test.ts`: passed, 72 tests.
- `bun test --cwd packages/cli test/stats.test.ts test/standalone.test.ts`: passed, 15 tests.
- `bun test --cwd packages/ai test/provider/openai-compatible-chat.test.ts`: passed, 24 tests.
- `bun test --cwd packages/tui test/prompt/stash-preview.test.ts`: passed, 4 tests.
- `packages/cli/test/plugin-inventory.test.ts` is intentionally absent because its post-pin server-injection harness is not portable to the pin.

## Repository gate results

- Pristine `script/ctg/build-owned-runtime.sh opencode-linux-x64` in `/home/ubuntu/repos/opencode-build-v48`: passed for the final patch; Linux x64 artifact SHA-256 `f9d6da1e86700ae402c7c41f4c97aece5b2ed095d442b1e384cf744f20094d34`.
- `npm run quality`: passed.
- `npm run check:repo`: passed.
- `npm ci` was not rerun because npm dependencies did not change.
