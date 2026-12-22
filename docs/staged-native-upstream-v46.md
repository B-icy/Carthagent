# Staged native runtime upstream v46

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v46.patch`.
Candidate patch SHA-256: `09a30f87385f2c2be10f61987719783f31293b76bc04ff846dc02426f4efce7a`.
Base revision: combined-v45 (`cbf50c8891545b1255397e7722b1f70651796f92946b9e7488d3e9e94fef5552`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 429 patch sections; combined-v45 had 400.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains unchanged until candidate promotion.

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/70395 — use the current line range when accepting a Mini file mention

- Upstream merge commit: `ac08649f5ea627f87d58c7ac094feb87cca272ed` (`fix(tui): use the current line range when accepting a Mini file mention`).
- Applies at the pin because Mini file mention lookup and footer acceptance have the same prompt/query architecture. Accepting while a line-range lookup was still pending could reuse the stale range from the original token rather than the digits typed since then.
- Ported current-query range parsing, selection refresh while lookup is pending, and the pending-lookup footer regression.
- Regression coverage: `packages/tui/test/mini/footer.view.test.tsx` covers typing `#1`, then `2`, then accepting before lookup completion and retaining `@notes.txt#12`.

### https://github.com/anomalyco/opencode/pull/69867 — keep apostrophes in custom command positional arguments

- Upstream merge commit: `41f88a550865c9e73a1764a6ad78af226958ec88` (`fix(core): keep apostrophes in custom command positional arguments`).
- Applies at the pin because both pin-local command parsers split positional arguments with the same quote-aware regular expression. Apostrophes inside ordinary words were treated as quote delimiters and corrupted arguments such as `it's` and `O'Brien`.
- Ported quote-aware positional parsing, then consolidated both duplicated parser implementations on a shared `Command.parseArguments` scanner. Review hardening keeps double-quoted filename suffixes and partially quoted paths together, treats a comma after a closing quote as an argument delimiter, keeps inch marks inside ordinary words literal, treats apostrophes inside words as literal even after a leading apostrophe, permits apostrophes inside intentionally single-quoted text, and keeps adjacent image placeholders as separate positional arguments.
- Regression coverage: `packages/core/test/config/command.test.ts` covers apostrophes in words, possessive text, intentionally quoted `'alpha beta'` arguments, and double-quoted filenames followed by punctuation or filename suffixes, partially quoted paths, inch marks in measurements, leading-apostrophe decades, contractions inside quoted text, and adjacent image placeholders.

### https://github.com/anomalyco/opencode/pull/69888 — stop webfetch escaping version numbers and flags in Markdown prose

- Upstream merge commit: `8e905cd58486373d37a68ad7f9db0031c39d1913` (`fix(core): stop webfetch escaping version numbers and flags in Markdown prose`).
- Applies at the pin because `packages/core/src/tool/html-markdown.ts` uses the same line-start escaping pass. Prose words that happened to begin with marker characters could be escaped even when they could not syntactically open Markdown constructs.
- Ported all-marker-only escaping for heading/list/rule starts and numbered-item escaping only when the whole word is a number plus period.
- Regression coverage: `packages/core/test/tool-webfetch.test.ts` covers version numbers, addresses, flags, and hashtags remaining unescaped in prose.

### https://github.com/anomalyco/opencode/pull/68701 — repair frontmatter values under hyphenated and dotted keys

- Upstream merge commit: `b89025611ca221a92ee63052c59b2f2f367e517a` (`fix(core): repair frontmatter values under hyphenated and dotted keys`).
- Applies at the pin because markdown frontmatter parsing accepts the same simple key/value shape but its key regex omitted hyphens and dots used by real configuration keys.
- Ported hyphenated and dotted key recognition in `packages/core/src/config/markdown.ts`.
- Regression coverage: `packages/core/test/config/markdown.test.ts` covers repaired values under hyphenated and dotted keys.

### https://github.com/anomalyco/opencode/pull/73502 — require a positive read limit in schema

- Upstream merge commit: `74db9df1b263c51e04ebb88fef72552927ffe90e` (`fix(core): require a positive read limit in schema`).
- Applies at the pin because the read tool's page input uses the same optional integer schema and a zero limit previously reached filesystem behavior instead of being rejected as invalid input.
- Ported `PositiveInt` for `limit` while retaining `NonNegativeInt` for `offset`.
- Regression coverage: `packages/core/test/tool-read.test.ts` covers rejecting a zero limit before any filesystem read.

### https://github.com/anomalyco/opencode/pull/70497 — explain web search configuration errors

- Upstream merge commit: `5a2b95b2f141c43f6c358dfe0b30af446f869178` (`fix(core): explain web search configuration errors`).
- Applies at the pin because the websearch tool already translates provider failures into tool failures but exposed internal disabled/provider-required error names without user-actionable configuration guidance.
- Ported explicit messages for disabled web search and for having no configured provider. The pin's websearch state editor also gained a small `remove` operation so the no-provider regression can construct the actual empty-provider state; this is test-enablement infrastructure rather than a behavior change outside the ported fix.
- Regression coverage: `packages/core/test/tool-websearch.test.ts` covers both disabled configuration and no configured provider.

### https://github.com/anomalyco/opencode/pull/74397 — retry provider packages whose load failed

- Upstream merge commit: `3f9854da2bfaa374e1d0e6753faa4f86cb2ac1bd` (`fix(core): retry provider packages whose load failed`).
- Applies at the pin because provider package loading uses the same promise cache. A transient import failure was cached forever, so later resolution attempts reused the original rejection.
- Ported cache eviction only when the cached promise is still the failed load; successful loads and replaced entries are untouched.
- Regression coverage: `packages/core/test/provider.test.ts` covers retrying a provider package after an earlier load failure.

### https://github.com/anomalyco/opencode/pull/73974 — list files for an empty search query in non-Git locations

- Upstream merge commit: `af02de499126d05b1a939c6650793f25d986bd02` (`fix(core): list files for an empty search query in non-Git locations`).
- Applies at the pin because ripgrep-backed file search uses `fuzzysort` in the same way and a bare `@` in a non-Git location produced no candidates instead of the backend's normal unfiltered file list.
- Ported `all: true` for empty-query fuzzy search.
- Regression coverage: `packages/core/test/filesystem/search.test.ts` covers ripgrep entries for an empty query.

### https://github.com/anomalyco/opencode/pull/73825 — report grep patterns ripgrep refuses to build as invalid

- Upstream merge commit: `b8149edf7d979c2228f44669b7ec50bf40ce40ab` (`fix(core): report grep patterns ripgrep refuses to build as invalid`).
- Applies at the pin because the ripgrep wrapper already classifies parse failures but missed patterns that parse yet cannot be built, such as `\n` outside multiline mode and regexes beyond the size limit.
- Ported the additional ripgrep stderr classifications as invalid pattern errors.
- Regression coverage: `packages/core/test/tool-search.test.ts` covers both unbuildable pattern classes.

### https://github.com/anomalyco/opencode/pull/73178 — resolve the session model before generating a title

- Upstream merge commit: `7794afee731bd632328291618e8c20f6d9bbf16f` (`fix(core): resolve the session model before generating a title`).
- Applies at the pin because first-input delivery forked title generation before loading the session's primary model. An unavailable primary model could therefore still produce a title request before the main request failed.
- Ported primary model resolution before title-fiber startup. The regression was adapted to the pin's older resolver interface, which does not carry upstream's later request-kind discriminator: the first resolution fails and the test proves no second resolution or model request occurs.
- Regression coverage: focused `packages/core/test/session-runner.test.ts` title scenarios cover the unavailable-model ordering and existing title behavior.

### https://github.com/anomalyco/opencode/pull/71620 — escape closing tags in compaction checkpoints

- Upstream merge commit: `f03a54b6458367555d01d8bfe2598f1e0d1ed232` (`fix(core): escape closing tags in compaction checkpoints`).
- Applies at the pin because compaction checkpoints wrap model-visible summary and recent-context text in XML-like sentinel tags. Stored text containing a closing tag could terminate the wrapper early and become instructions outside the checkpoint.
- Ported case/spacing-tolerant closing-tag escaping for the pin's summary and recent-context wrappers.
- Intentionally not ported from this PR: upstream's subagent and background-work checkpoint blocks depend on post-pin checkpoint metadata/formatting architecture absent at the pin.
- Regression coverage: `packages/core/test/session-runner-message.test.ts` covers escaped closing checkpoint, summary, and recent-context tags while preserving non-tag lookalikes.

### https://github.com/anomalyco/opencode/pull/70910 — show a permission hook's reason in ACP permission requests

- Upstream merge commit: `879570b60350b1eb8e9851f1e02edde396fe00d9` (`fix(cli): show a permission hook's reason in ACP permission requests`).
- Applies at the pin because the permission event schema already carries the hook's optional `message`, but ACP permission requests omitted it from the client-visible content.
- Ported prepending the hook reason as text content before any file previews and extended the wire fixture with the optional message.
- Regression coverage: `packages/cli/test/acp/permission.test.ts` covers a reasoned request and an ordinary request without synthetic content.

### https://github.com/anomalyco/opencode/pull/69012 — keep ACP slash command arguments verbatim

- Upstream merge commit: `935f4e63c5923e180e47aa33e1e2dd1f653d8049` (`fix(cli): keep ACP slash command arguments verbatim`).
- Applies at the pin because ACP slash parsing split all whitespace and rejoined arguments with single spaces, losing escaped or otherwise significant whitespace.
- Ported first-whitespace separation of the command name from the untouched argument suffix.
- Regression coverage: `packages/cli/test/acp/prompt.test.ts` covers preserving `alpha\ beta` verbatim.

### https://github.com/anomalyco/opencode/pull/68434 — keep MCP protocol for servers in the top-level mcp layout

- Upstream merge commit: `7b502d47e20aa536a8030a3752ed24cfe2d2f9c5` (`fix(core): keep MCP protocol for servers in the top-level mcp layout`).
- Applies at the pin because legacy MCP server schemas and migration are present, but `protocol` was omitted even though the current MCP server contract already supports it.
- Ported optional protocol fields in legacy local/remote schemas and preservation through migration.
- Regression coverage: `packages/core/test/config/normalization.test.ts` covers local and remote servers in the top-level `mcp` layout.

### https://github.com/anomalyco/opencode/pull/67847 — resolve symlinks in session move destinations

- Upstream merge commit: `3d832909ae97494f4b053dec12bfa4feeaf5dd1d` (`fix(core): resolve symlinks in session move destinations`).
- Applies at the pin because session moves validate and store the user-supplied absolute path without canonicalizing symlinked directories, splitting project and location identity between a symlink and its target.
- Ported canonical path resolution before project resolution and storage. Review hardening validates the requested path first, so a destination below a regular file returns `DestinationNotFoundError` instead of surfacing a filesystem defect.
- Regression coverage: `packages/core/test/session-move.test.ts` covers moving through a symlinked destination and storing its real path, plus rejecting a destination below a regular file as missing.

### https://github.com/anomalyco/opencode/pull/73836 — report the OAuth error when error_description is empty

- Upstream merge commit: `d09b31cc0cebd636762327f3c4cfc653ca1f9948` (`fix(core): report the OAuth error when error_description is empty`).
- Applies at the pin in the MCP OAuth loopback and the existing ChatGPT/OpenAI provider callbacks: all three use nullish fallback, so an empty `error_description` hides the actual `error` value.
- Ported empty-string-aware fallback in those three pin-present implementations.
- Intentionally not ported from this PR: upstream's identity OIDC, pasted redirect helper, and LiteLLM provider callback files do not exist at the pin.
- Regression coverage: `packages/core/test/mcp-oauth.test.ts` covers an empty `error_description` surfacing `access_denied` on the callback page and callback failure.

### https://github.com/anomalyco/opencode/pull/68405 — apply only the newest queued config save

- Upstream merge commit: `85aef99118be499bff1d8494cf245cd7af785a19` (`fix(tui): apply only the newest queued config save`).
- Applies at the pin because the TUI config provider exposes asynchronous host updates and file reloads. The pin had no save queue at all, so overlapping saves could complete and apply out of order; upstream's queued-save ordering fix was adapted by introducing the same serialization and newest-result settlement semantics.
- Ported ordered saves, suppression of superseded successful results, fallback to the newest successful result when the newest save fails, and reload settlement that cannot overwrite a newer queued save.
- Regression coverage: `packages/tui/test/config-update.test.tsx` covers applying only the newest queued save and restoring the last successful save after a newest-save failure.

## Intentionally not ported

- https://github.com/anomalyco/opencode/pull/70481 depends on post-pin per-API modality capability plumbing. The pin's `unsupportedParts` receives provider but no API identity, so the API-versus-model distinction cannot be represented without a broader backport.
- https://github.com/anomalyco/opencode/pull/69819 targets the newer `model.dialog.usage` keybind, which is absent from the pin's keybind definitions.
- https://github.com/anomalyco/opencode/pull/74465 and https://github.com/anomalyco/opencode/pull/74441 are large replay/ACP event-sequencing redesigns whose hunks conflict with materially different pin implementations; they require post-pin replay/background-turn architecture rather than focused pin-compatible fixes.
- https://github.com/anomalyco/opencode/pull/74828 targets upstream's newer multi-snapshot models.dev cache/normalization architecture. The pin's smaller models-dev implementation does not contain the changed snapshot-array machinery.
- https://github.com/anomalyco/opencode/pull/72674 targets tool-input-repair result wrapping and codemode job truncation paths that do not exist at the pin; the pin already recursively unwraps tool error causes in `toSessionError`.
- https://github.com/anomalyco/opencode/pull/74596 and https://github.com/anomalyco/opencode/pull/74896 target newer provider connection-settings inheritance architecture absent from the pin.
- https://github.com/anomalyco/opencode/pull/74439 targets MCP target/quirks modules absent at the pin.
- https://github.com/anomalyco/opencode/pull/73127, https://github.com/anomalyco/opencode/pull/74882, https://github.com/anomalyco/opencode/pull/74993, and https://github.com/anomalyco/opencode/pull/75024 target the post-pin Claude Agent provider/process architecture absent at the pin.
- https://github.com/anomalyco/opencode/pull/69752, https://github.com/anomalyco/opencode/pull/75209, and https://github.com/anomalyco/opencode/pull/75220 target LiteLLM discovery/gateway architecture absent at the pin.
- https://github.com/anomalyco/opencode/pull/70736 targets provider identity/keyless-auth architecture absent at the pin.
- https://github.com/anomalyco/opencode/pull/73649 targets automation tool modules absent at the pin.
- https://github.com/anomalyco/opencode/pull/72069 targets project-icon discovery files absent at the pin.
- https://github.com/anomalyco/opencode/pull/74971 targets the post-pin GUI plugin host architecture absent at the pin.
- https://github.com/anomalyco/opencode/pull/75019 targets newer multi-selection clipboard handling; the pin uses the older single clipboard write path.
- https://github.com/anomalyco/opencode/pull/68720 targets the newer event-bus warming loop; the pin uses the older warming hook/interval architecture.
- https://github.com/anomalyco/opencode/pull/68535 targets plugin session form publication APIs absent at the pin.
- https://github.com/anomalyco/opencode/pull/68755 and https://github.com/anomalyco/opencode/pull/71315 touch `packages/util`, outside the pinned package set for this staging process.
- Feature work, releases, documentation-only changes, bundled catalog refreshes, and refactors in the window were not fixes eligible for this port.

## Focused validation

Validation completed with Bun 1.4.2. Focused results in the cumulative pin worktree:

- `bun test` passed for `test/config/command.test.ts`, `test/config/markdown.test.ts`, `test/config/normalization.test.ts`, `test/tool-read.test.ts`, `test/tool-webfetch.test.ts`, `test/provider.test.ts`, `test/filesystem/search.test.ts`, `test/session-runner-message.test.ts`, `test/session-move.test.ts`, `test/mcp-oauth.test.ts`, `test/tool-search.test.ts`, and `test/tool-websearch.test.ts` in `packages/core` (the grouped run had 309 passing tests before the two initial port-adaptation failures were fixed; the fixed suites were rerun green).
- `bun test --test-name-pattern "title" test/session-runner.test.ts`: passed, 5 tests. The full pin-local session-runner file still has two pre-existing ephemeral-delta batching failures unrelated to this port (they reproduce with the v46 title-order source change temporarily reverted), so validation uses the focused title scenarios for this ported area.
- `bun test test/config/command.test.ts test/session-move.test.ts` in `packages/core`: passed, 61 tests, including the review hardening regressions.
- `bun test test/acp/permission.test.ts test/acp/prompt.test.ts` in `packages/cli`: passed, 19 tests.
- `bun test test/mini/footer.view.test.tsx test/config-update.test.tsx` in `packages/tui`: passed, 79 tests and 2 skipped.
- `bun typecheck` passed in `packages/core`, `packages/cli`, and `packages/tui`.
- `bun install --frozen-lockfile` completed in the validation checkout (2155 packages).

## Repository gate results

- Pristine `script/ctg/build-owned-runtime.sh opencode-linux-x64` in `/tmp/opencode-v46-build`: passed. It verified source revision `843a6c514e606b436a7fe713422ace0a93ad3d61`, patch SHA-256 `09a30f87385f2c2be10f61987719783f31293b76bc04ff846dc02426f4efce7a`, Bun 1.4.2, applied the patch with `git apply --check`, installed dependencies, typechecked, ran the configured upstream suites, and built `opencode v0.0.0-ctg.2.0.32` for `cli-linux-x64` with executable SHA-256 `958cd1bcaf855d0b8fbb98e9b5931a6db63c003aba75db152c6176f6510aaf75`.
- `npm run quality`: passed, 1574 tests with 1569 passing and 5 skipped.
- `npm run check:repo`: passed.
- `npm ci` was not rerun because npm dependencies did not change.
