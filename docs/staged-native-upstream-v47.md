# Staged native runtime upstream v47

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v47.patch`.
Candidate patch SHA-256: `7d6ac8e6291b64dc627f5617a5691f2fd54cb1b9177a43d1c37aa7b635dc5d59`.
Base revision: combined-v46 (`fc42a89397c7a7c429a8305eaf5277f6a2799a847f18748fa86a4faee8afa50a`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 450 patch sections; combined-v46 had 429.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains unchanged until candidate promotion.

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/69072 — retry MCP connects on Node fetch failures

- Upstream merge commit: `a258b4aceb3fbf8db1320445545d0a7ebd911a4b` (`fix(core): retry MCP connects on Node fetch failures that carry their code on the cause`).
- Applies at the pin because the MCP remote connector already retries transient startup failures, but only recognized a system error code carried directly on the fetch `TypeError`; Node's undici carries that code on the error cause and was treated as permanent.
- Ported network-code extraction from either the TypeError or its cause, preserving the pin's existing retry schedule and error descriptions.
- Regression coverage: `packages/core/test/mcp-transient.test.ts` covers direct Bun-style codes, cause-carried undici codes, and TypeErrors without a network code.

### https://github.com/anomalyco/opencode/pull/75515 — resolve the default shell without a stale permanent cache

- Upstream merge commit: `737919fde58f1246dd8fe7b26005d94a4c7733c2` (`fix(core): resolve default shell without stale permanent cache`).
- Applies at the pin because shell selection cached the first resolved default shell permanently, so deleting or replacing that executable left later terminal launches pointed at a stale path.
- Ported removal of the unconditional cached resolution and reset hook.
- Regression coverage: `packages/core/test/shell.test.ts` covers falling back after a configured or environment shell can no longer be resolved.

### https://github.com/anomalyco/opencode/pull/75525 — keep a validated default-shell cache

- Upstream merge commit: `46a94d48d5531ac7c1daacb4d5fc26c0e69d5e7c` (`fix(core): keep resolved default shell cached while binary exists`).
- Applies at the pin as the corrective follow-up to #75515: repeated shell resolution is useful, but the cache must be keyed by the active shell/environment inputs and invalidated when the executable disappears.
- Ported the validated cache record, executable-existence check, and cache-key comparison while preserving the pin's rooted-path and executable-search behavior.
- Intentionally not ported: #75526's Windows App Execution Alias refinement because the pin's `which` implementation does not have upstream's alias-detection machinery.
- Regression coverage: `packages/core/test/shell.test.ts` covers retaining a valid resolution and falling back when a symlinked shell target is removed.

### https://github.com/anomalyco/opencode/pull/75518 — substitute config environment and file tokens in one pass

- Upstream merge commit: `3d7c75d359bdad7855eb35bc81b3e53548046eec` (`fix(core): substitute config env and file tokens in a single pass`).
- Applies at the pin because configuration substitution ran separate nested passes, allowing a substituted environment value to introduce a second `{file:...}` or `{env:...}` token that was then expanded unintentionally.
- Ported single-pass token scanning and substitution while preserving pin behavior for missing files, absolute-path enforcement, and escaping only when the substituted JSON would otherwise fail to parse.
- Regression coverage: `packages/core/test/config/config.test.ts` covers an environment value containing `{file:secret}` remaining literal.

### https://github.com/anomalyco/opencode/pull/75520 — honor disabled-agent overrides across configuration layers

- Upstream merge commit: `efc57a2473f0c83e9995be7295eac26d32c2b011` (`fix(core): honor agent disabled overrides across Markdown and built-in agents`).
- Applies at the pin because a disabled agent definition was removed before later configuration layers merged, so re-enabling it in a higher-priority layer lost fields from the lower-priority definition.
- Ported pin-adapted ordering that records disabled state separately, continues merging definitions, and removes only agents whose final disabled state is true.
- Regression coverage: `packages/core/test/config/agent.test.ts` covers a disabled configured agent re-enabled by a later layer while preserving its system prompt and description.

### https://github.com/anomalyco/opencode/pull/75521 — reject out-of-range DateTime timestamps

- Upstream merge commit: `176e95d3a6f4ac78d9f1e2102abb65219419c7e9` (`fix(schema): fail schema decode on out-of-range DateTime timestamps`).
- Applies at the pin because the shared schema decoded millisecond timestamps with an unsafe constructor, accepting values outside the representable DateTime range and failing later away from the input boundary.
- Ported `SchemaGetter.dateTimeUtcFromInput()` in the shared schema package.
- Intentionally not ported: upstream's automation call-site changes because the pin does not contain the newer automation modules.
- Regression coverage: `packages/schema/test/schema.test.ts` covers accepted range boundaries and rejection of out-of-range, scientific-notation-overflow, infinite, NaN, and non-number inputs.

### https://github.com/anomalyco/opencode/pull/72456 — keep room for the compaction summary when the buffer is small

- Upstream merge commit: `09ff3e126f400b9a012ac8798fe206d9fd412d7e` (`fix(core): keep room for the compaction summary when the buffer is small`).
- Applies at the pin because compaction request sizing treated the configured buffer as the available input size. A buffer below the normal 16k summary reserve could therefore shrink the summary output limit to that small buffer.
- Ported the upstream semantics in pin-local form by capping measured compaction input at the window minus `RESERVE_MIN`; the pin does not have upstream's newer `inputWindow` abstraction, so the helper follows the pin's existing input/context window selection.
- Regression coverage: `packages/core/test/session-compaction.test.ts` covers a 2k buffer still producing a 16k summary output limit.

### https://github.com/anomalyco/opencode/pull/73288 — do not keep a tab busy for input abandoned by a failed run

- Upstream merge commit: `5cd0747733c37ad94cdb547c7f1c7cb1d6c650ce` (`fix(tui): stop a prompt left by a failed run from keeping the tab busy`).
- Applies at the pin because session tabs mark any non-synthetic pending inbox item as busy, including an item admitted before a run failed before promotion and settled idle without consuming it.
- Ported comparison of pending-item creation time with the session's latest idle time so only fresh pending work keeps the tab busy.
- Regression coverage: `packages/tui/test/context/session-tabs.test.tsx` covers the failed-before-promotion case and confirms a later admitted input becomes busy again.

### https://github.com/anomalyco/opencode/pull/75796 — keep redirected `opencode api` output byte-exact

- Upstream merge commit: `a71447e7e9a237b768cffeb7eb1a5974000a3c9e` (`fix(cli): only add a trailing newline to opencode api output in a terminal`).
- Applies at the pin because the CLI API handler always appended a final newline, corrupting redirected binary responses and byte-exact text pipelines.
- Ported terminal-only newline behavior while preserving streamed output ordering and closed-output handling.
- Regression coverage: `packages/cli/src/commands/handlers/api.test.ts` covers binary bytes, text without a final newline, terminal newline behavior, and early output close.

### https://github.com/anomalyco/opencode/pull/75889 — end Anthropic replies at `message_stop`

- Upstream merge commit: `ccc677e3ffc5d03e7ae2c90d35320df7d9f48a44` (`fix(ai): end Anthropic replies at message_stop`).
- Applies at the pin because the Anthropic Messages stream parser already has terminal-event support but did not mark `message_stop` terminal. A connection that dropped or stalled after that event could be treated as incomplete even though the reply was complete.
- Ported the terminal-event declaration.
- Regression coverage: `packages/ai/test/provider/anthropic-messages.test.ts` covers a dropped stream and an open stalled stream finishing after `message_stop`.

### https://github.com/anomalyco/opencode/pull/75907 — classify additional provider context-limit messages

- Upstream merge commit: `da459356658cc5b30365c74962bfa09eeb7ced4a` (`fix(ai): classify additional model context limit overflow messages`).
- Applies at the pin because provider error classification already recognizes context overflow but missed common TokenHub and model-context-limit phrasings, causing recoverable overflow failures to remain unclassified.
- Ported the two additional context-limit regular expressions.
- Regression coverage: `packages/ai/test/provider-error.test.ts` covers TokenHub 400001 and both `model context limit ... exceeded` forms.

### https://github.com/anomalyco/opencode/pull/75930 — preserve omitted Anthropic server tool results as JSON null

- Upstream merge commit: `cd1e88acf3d2fd1b0bdab8092d0ee5db5c63e70e` (`fix(ai): use JSON.stringify in encodeJson and null omitted server tool results`).
- Applies at the pin because Anthropic server tool result blocks may omit `content`; the pin propagated `undefined`, which is not representable in JSON replay and could be dropped or serialized inconsistently.
- Ported null normalization for omitted server tool content and made `encodeJson` use native `JSON.stringify` semantics with an explicit undefined error.
- Regression coverage: `packages/ai/test/provider/anthropic-messages.test.ts` covers decoding and replaying omitted content as null; `packages/ai/test/json.test.ts` covers undefined, circular, BigInt, and throwing `toJSON` inputs.

### https://github.com/anomalyco/opencode/pull/75948 — expand `~` in configured plugin paths

- Upstream merge commit: `4c07f80c9b968d7a7bad0d847afbec57f438ad31` (`fix(core): expand ~/ in configured plugin paths`).
- Applies at the pin because configured relative plugin paths were resolved but home-relative `~` paths were passed through literally and could not load the intended plugin.
- Ported home-directory expansion through the pin-local plugin source. The port also covers Windows backslash home spellings for Windows-style homes, matching the plugin-source portion of upstream's later #75970 hardening; the rest of #75970 is not ported.
- Regression coverage: `packages/core/test/config/plugin-source.test.ts` covers `~`, `~/`, non-owner `~other`, POSIX homes, and Windows-style homes.

### https://github.com/anomalyco/opencode/pull/75966 — create local file parents only after `ENOENT`

- Upstream merge commit: `14f64284027b422e1082b4256e4badca591d8c1a` (`fix(core): create parent dirs only on ENOENT when writing local files`).
- Applies at the pin because local file writes recursively created parent directories before writing, so Windows volume-root `EPERM`/`EEXIST` behavior and non-`ENOENT` parent failures could be masked before the actual write.
- Ported the pin-local write/mkdir behavior: write first, create parents only after `ENOENT`, and tolerate recursive mkdir `EEXIST`/access errors only when the target is an existing directory. Upstream's `packages/util` companion is outside the pinned package set and was not ported.
- Regression coverage: upstream did not add a dedicated regression; `packages/core/test/environment.test.ts` covers the pin local filesystem implementation and the pin typecheck covers the changed control flow.

### https://github.com/anomalyco/opencode/pull/76104 — keep provider-executed string tool results as text

- Upstream merge commit: `4c163bcbf846e4d87aa36758853ad3d8c9e544aa` (`fix(core): keep provider-executed string tool results as text`).
- Applies at the pin because provider-executed AI SDK tool results were always wrapped as JSON; plain string results then gained JSON string syntax instead of remaining text content.
- Ported string-aware result typing in the pin's AI SDK stream conversion, preserving error results as errors and object results as JSON.
- Regression coverage: `packages/core/test/aisdk.test.ts` covers adjacent string and object provider-executed results.

### https://github.com/anomalyco/opencode/pull/76150 — match ripgrep globs that start with `./`

- Upstream merge commit: `ee01719992414e18ac0970169a449c4c974356d2` (`fix(core): match globs that start with ./`).
- Applies at the pin because ripgrep is invoked from the searched directory with relative paths; a user glob such as `./src/**/*.ts` does not match those relative results.
- Ported normalization of leading `./` glob segments to rooted ripgrep globs for glob, find, and grep inclusion/exclusion paths while preserving negation.
- Regression coverage: `packages/core/test/ripgrep.test.ts` covers `./src/**/*.ts`, `./*.ts`, and negated `./src/**` patterns.

### https://github.com/anomalyco/opencode/pull/76151 — load frontmatter values starting with YAML indicators

- Upstream merge commit: `34348762e23d84246825d1941d0fb5f1022b90d6` (`fix(core): load markdown frontmatter values that start with a YAML indicator`).
- Applies at the pin because the existing frontmatter sanitizer repaired colon-containing plain values but not values beginning with backticks, `@`, `*`, or `%`, which YAML treats as indicators.
- Ported a pin-adapted validity probe and block-scalar fallback. Unlike upstream's newer flow-collection machinery, the pin deliberately preserves its existing single-line unclosed-flow rejection; invalid flow text without the colon repair case is still not rewritten.
- Regression coverage: `packages/core/test/config/markdown.test.ts` covers indicator-leading scalar values, an existing literal block, hyphenated/dotted keys, and repeated unclosed-flow failures.

### https://github.com/anomalyco/opencode/pull/76153 — keep other terminals' prompts when trimming a full history

- Upstream merge commit: `f28c8e8267d7627523864f6b842b2d5ffa6031e9` (`fix(tui): keep other terminals' prompts when trimming a full history`).
- Applies at the pin because each TUI kept an in-memory history copy and rewrote a full history from that copy, discarding entries another terminal had appended after the first terminal loaded.
- Ported locked read-modify-write persistence in pin-local form: appends are serialized, a full file is reread before trimming, and newer entries from other terminals are retained. Upstream's media pruning does not exist in the pin's simpler prompt-history implementation.
- Regression coverage: `packages/tui/test/prompt/history-provider.test.tsx` covers two terminal instances sharing one full history file.

### https://github.com/anomalyco/opencode/pull/76125 — replay MCP list changes announced before handlers register

- Upstream merge commit: `c53fb1b40b37d924e35dc1fc4ebb65afa4ecd104` (`fix(core): replay MCP list changes announced before a handler registers`).
- Applies at the pin because MCP tool/prompt/resource change notifications are wired through mutable handlers installed after connect; a notification observed before registration replaced the no-op handler was lost.
- Ported pin-local missed-change tracking and one-shot replay when each consumer registers. Upstream's attached-transport regression harness is post-pin, so the regression uses the pin's live Streamable HTTP MCP fixture.
- Regression coverage: `packages/core/test/mcp.test.ts` covers a resource change sent before handler registration being replayed once.

### https://github.com/anomalyco/opencode/pull/76149 — resolve plugin entrypoints from directory real paths

- Upstream merge commit: `8b06d4f822e152e660bc343d52481965814330c0` (`fix(plugin): resolve plugin entrypoints from directory real path`).
- Applies at the pin because runtime module resolution can cache a symlinked plugin directory target for the process lifetime, so retargeting the symlink continued resolving the old entrypoint.
- Ported canonical directory resolution before module resolution and warning context when a manifest entrypoint escapes its directory. Upstream's newer local package self-reference/export reshaping is not present in the pin host and was not backported.
- Regression coverage: `packages/plugin/test/host.test.ts` covers retargeting a directory symlink and resolving the current target.

### https://github.com/anomalyco/opencode/pull/76155 — reload local plugins through symlinked paths

- Upstream merge commit: `0bbdc89b92c42e264fef0dea19819d08bb3d3d62` (`fix(plugin): reload local plugins through symlinked paths`).
- Applies at the pin because plugin source digests and Bun/Node module invalidation used the symlink path rather than its current target, so edits or retargeting behind a stable symlink could reuse stale modules.
- Ported realpath resolution for source identity, digest inputs, watched dependency targets, and Bun/Node cache invalidation while preserving query/hash module identity.
- Intentionally not ported: upstream's separate core module-loader test architecture, which does not exist at the pin.
- Regression coverage: `packages/tui/test/plugin-source.test.ts` covers symlinked plugin directories and retargeted symlinked entrypoints.

### https://github.com/anomalyco/opencode/pull/76165 — omit Google Interactions metadata for unsigned steps

- Upstream merge commit: `d61c1913939383a86744bcd491cfd2e1984373c6` (`fix(ai): omit Google Interactions native metadata for unsigned steps`).
- Applies at the pin because Google Interactions stream steps always emitted provider metadata containing `interactionSignature: undefined`; replay consumers could mistake that object for meaningful signed state.
- Ported omission of step metadata when no signature exists.
- Regression coverage: `packages/ai/test/provider/google-vertex-interactions.test.ts` covers unsigned thought and function-call steps carrying no provider metadata property.

### https://github.com/anomalyco/opencode/pull/76194 — finish restoring files when a path became a directory

- Upstream merge commit: `0ea2fa70fa88fbd7b9dbb0108ba36475ea41fc51` (`fix(core): finish restoring files when a file had become a directory`).
- Applies at the pin because restore cleanup used force removal semantics that ignore missing paths but not `ENOTDIR`; when an ancestor path had changed type, restoration stopped before completing remaining files.
- Ported typed `ENOTDIR` tolerance around removal.
- Regression coverage: upstream did not add a dedicated regression; the pin typecheck and full runtime build exercise the restore path compilation.

## Intentionally not ported or deferred

- https://github.com/anomalyco/opencode/pull/70580 was evaluated and intentionally dropped: it depends on `CodeModeAgents` closed/stopping child APIs that do not exist at the pin. A partial application would have produced a non-building runtime, so no part of it remains in v47.
- https://github.com/anomalyco/opencode/pull/75526 depends on Windows App Execution Alias detection absent from the pin's `which` implementation.
- https://github.com/anomalyco/opencode/pull/76357, https://github.com/anomalyco/opencode/pull/76354, https://github.com/anomalyco/opencode/pull/76272, and https://github.com/anomalyco/opencode/pull/76283 target the post-pin Claude Agent provider architecture absent at the pin.
- https://github.com/anomalyco/opencode/pull/75959, https://github.com/anomalyco/opencode/pull/75802, https://github.com/anomalyco/opencode/pull/75794, and https://github.com/anomalyco/opencode/pull/75941 target codemode/opencode-URL architecture absent at the pin.
- https://github.com/anomalyco/opencode/pull/76034 and https://github.com/anomalyco/opencode/pull/75954 target upstream's newer session-search implementation, which is absent at the pin.
- https://github.com/anomalyco/opencode/pull/76044 and https://github.com/anomalyco/opencode/pull/75746 target upstream's newer warming/event architecture rather than the pin's warming implementation.
- https://github.com/anomalyco/opencode/pull/76317, https://github.com/anomalyco/opencode/pull/76123, and https://github.com/anomalyco/opencode/pull/76122 are bound to substantial post-pin session history/compaction redesigns; they are deferred rather than partially backported.
- https://github.com/anomalyco/opencode/pull/75506 is deferred because upstream's fitted generation token accounting depends on post-pin generation, attachment, and compaction-estimation plumbing; the pin's generate path does not expose the same input-token estimate to `SessionModelRequest`.
- Broader AI protocol lifecycle changes such as https://github.com/anomalyco/opencode/pull/76258, https://github.com/anomalyco/opencode/pull/76121, https://github.com/anomalyco/opencode/pull/75447, and https://github.com/anomalyco/opencode/pull/74845 are deferred because their upstream implementations span post-pin protocol/ai-rs restructuring and require separate pin-level validation.
- https://github.com/anomalyco/opencode/pull/75956, https://github.com/anomalyco/opencode/pull/76076, https://github.com/anomalyco/opencode/pull/76093, and https://github.com/anomalyco/opencode/pull/76018 target post-pin modules or consumer architecture absent at the pin.
- https://github.com/anomalyco/opencode/pull/76199 and https://github.com/anomalyco/opencode/pull/76286 require newer OAuth/plugin-host service architecture; https://github.com/anomalyco/opencode/pull/76166 and https://github.com/anomalyco/opencode/pull/76358 build on post-pin runner outcomes; https://github.com/anomalyco/opencode/pull/76371 is deferred pending a pin-level plugin-order regression harness.
- https://github.com/anomalyco/opencode/pull/75970 is only represented by its plugin-source Windows home-expansion semantics, subsumed in the #75948 port; its wider config/agent/instruction path expansion is deferred.
- Feature work, releases, documentation-only changes, catalog refreshes, refactors, Rust/desktop-only changes, and fixes outside the pinned TypeScript packages were not eligible for this port.

## Focused validation

Validation completed with Bun 1.4.2 in the cumulative pin worktree:

- `bun install --frozen-lockfile`: passed, 2155 packages.
- `bun run typecheck` (through each package's typecheck script): passed in `packages/schema`, `packages/plugin`, `packages/ai`, `packages/core`, `packages/cli`, and `packages/tui`.
- `bun test --cwd packages/schema test/schema.test.ts`: passed, 1 test.
- `bun test --cwd packages/ai test/provider-error.test.ts test/json.test.ts`: passed, 43 tests.
- `bun test --cwd packages/ai test/provider/anthropic-messages.test.ts`: passed, 77 tests.
- `bun test --cwd packages/ai test/provider/google-vertex-interactions.test.ts`: passed, 9 tests.
- `bun test --cwd packages/cli src/commands/handlers/api.test.ts`: passed, 8 tests.
- `bun test --cwd packages/core test/config/config.test.ts test/config/agent.test.ts test/ripgrep.test.ts test/shell.test.ts`: passed as part of the grouped focused run.
- `bun test --cwd packages/core test/config/plugin-source.test.ts`: passed, 3 tests.
- `bun test --cwd packages/core test/mcp-transient.test.ts`: passed, 3 tests.
- `bun test --cwd packages/core test/environment.test.ts`: passed, 32 tests.
- `bun test --cwd packages/core test/mcp.test.ts`: passed, 69 tests.
- `bun test --cwd packages/plugin test/host.test.ts`: passed, 10 tests.
- `bun test --cwd packages/core test/config/markdown.test.ts`: passed, 8 tests after preserving aliases and italic markdown and the pin's unclosed-flow behavior.
- `bun test --cwd packages/core test/session-compaction.test.ts test/aisdk.test.ts`: passed, 60 tests before review follow-up; the final focused `test/config/markdown.test.ts test/session-compaction.test.ts` run passed 24 tests.
- `bun test --cwd packages/tui test/context/session-tabs.test.tsx test/plugin-source.test.ts`: passed, 91 tests.
- `bun test --cwd packages/tui test/prompt/history-provider.test.tsx`: passed, 4 tests.

## Repository gate results

- Pristine `script/ctg/build-owned-runtime.sh opencode-linux-x64` in `/tmp/opencode-v47-validate`: passed for the pre-review-follow-up patch; rerun pending for the final hash. The prior Linux x64 artifact SHA-256 was `10ffd712812b7c40b31ca10aa5cae2b261080e7161d4da00522254384bae3d41`.
- `npm run quality`: passed.
- `npm run check:repo`: passed.
- `npm ci` was not rerun because npm dependencies did not change.
