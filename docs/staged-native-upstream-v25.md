# Staged native upstream fixes v25

This is staged source only. The published runtime, release manifest, package
versions and `CTG_RUNTIME_PATCH_SHA256` remain unchanged on combined-v21.
Selecting v25 for a release is a separate manual step.

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v25.patch`.
Candidate patch SHA-256: `ada1d588f3ac3bdfca0c288c8c35ce4e4161aa8901caded2a9db0b7dd7d354d8`.
Base revision: combined-v24 (`3fe2540c266ddb71c0b3dfb77c3c9945a1964479f2848c2233838b8f180d3a3a`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2. The lockfile and upstream MIT license are unchanged.

## Ported upstream fixes

- [OpenCode #66819](https://github.com/anomalyco/opencode/pull/66819),
  commit `31a291bd03a554f1dd9c74009b5d4c0b7a8ae281`: report MCP web search tool
  errors instead of empty results. MCP servers report tool failures, such as an
  exhausted keyless quota, as an HTTP 200 response whose result has
  `isError: true` and the reason in its text content. The pinned
  `WebSearchMcp.call` in `packages/core/src/plugin/websearch/mcp.ts` decodes
  that result with the provider's output schema. For Exa, Firecrawl and TinyFish
  the error text parses as zero results, so the model sees "No search results
  found" instead of the reason; Parallel fails its schema and reports a generic
  failure. The port decodes the result status first and fails with a new
  `WebSearchMcp.ToolError` carrying the server's message, and the pinned
  `websearch` tool reports it as `Web search failed: <message>`. The status
  schema only relaxes the provider `content` schemas. Only a non-boolean
  `isError`, which the MCP specification does not allow, newly fails to decode. The pinned `parseResponse` is kept as is; upstream's separate
  JSON-RPC message filtering is not part of this fix. The upstream provider and
  tool regressions are ported.
- [OpenCode #66665](https://github.com/anomalyco/opencode/pull/66665),
  commit `6d1bcacf9bf3dba967712c10a32fd84645874f38`: build an edit's
  `replaceAll` result in one pass. The pinned edit tool in
  `packages/core/src/tool/plugin/edit.ts` applies matches with a reversed
  `reduce` that slices and rebuilds the whole file once per match, so the work
  grows with the file size times the match count and a large `replaceAll` stalls
  the event loop. The port, identical to upstream, joins the unchanged spans and
  replacements once. The written bytes are identical. Upstream added no test; a
  focused regression replaces 20,000 matches and checks the exact result. It ran
  in about 150 ms with the port and 535 ms without it.
- [OpenCode #67060](https://github.com/anomalyco/opencode/pull/67060),
  commit `d63a39e272cd5503486d525a454fc61212486dd6`: cap grep output at the tool
  output byte limit. The pinned grep tool in
  `packages/core/src/tool/plugin/grep.ts` always sets `metadata.truncated`, and
  the generic `ToolOutput.truncate` bound in the session runner skips any result
  that already sets it. Grep content is therefore never bounded: with the default
  100-match limit and the pinned 2,000-character line preview, one call can put
  about 200 KB into the model context, and a larger `limit` puts in more. The port
  renders whole matches until the next one would pass `tool_output.max_bytes`
  (50 KB by default), leaving room for the truncation notice, and reports
  `truncated` when it stops early. The pinned rendering has no per-line
  submatch note, so that part of the upstream diff (from upstream #67042) is not
  ported. Upstream's regression sits in a `ripgrep.test.ts` case that is absent at
  the pin. Two regressions are added instead: a grep tool case in
  `test/tool-search.test.ts`, whose grep tool node now depends on `Config.node`
  as upstream's does, and a `GrepTool.toModelContent` case in the new
  `test/tool-grep-content.test.ts`. The tool-search suite needs a `rg` binary on
  `PATH`; without one it tries to download ripgrep, which the test preload
  blocks, so all 13 of its ripgrep cases fail on the prebuild runners. The
  build recipe therefore runs the ripgrep-free `test/tool-grep-content.test.ts`.
  As upstream, grep still sets `metadata.truncated`, so the generic bound does
  not apply `tool_output.max_lines` to it, and a `max_bytes` below the header and
  notice (about 130 bytes) still returns those two lines.
- [OpenCode #66881](https://github.com/anomalyco/opencode/pull/66881),
  commit `1a5b3804ac2c896ceb78cb078e65e234a2a8bbe3`: fail over random web
  search on quota and provider errors. With the `random` selection, the pinned
  `WebSearch.query` in `packages/core/src/websearch.ts` moves to another
  provider only on HTTP 429. A provider whose keyless quota is used up answers
  with an MCP `isError` result, which the #66819 port above now reports as
  `WebSearchMcp.ToolError`, or with HTTP 402 or 432. Each of those ended the
  search with an error even though other providers were available, and the
  session stayed on the exhausted provider. The port, whose code is identical to
  upstream (the upstream site docs change does not apply), cools such a provider down for 15 minutes and tries the next one; 429 keeps
  its `Retry-After` cooldown, and auth failures (401/403), other HTTP errors and
  fixed or explicit providers still fail without rotating. Upstream added no
  test; a focused regression in `test/websearch.test.ts` covers the MCP tool
  error, 402 and 432 cases and the exact 15-minute boundary.
- [OpenCode #67223](https://github.com/anomalyco/opencode/pull/67223),
  commit `e2350a42dc950fc3ef2d99fbedbb9f272db63835`: normalize tool errors
  replaced by `execute.after` hooks. The pinned `executeTool` in
  `packages/core/src/tool.ts` returns `yield* afterEvent.error` after the
  `tool.execute.after` hooks run. A plugin hook that replaces `event.error`
  with a plain `Error` or an object spread of the original (for example to
  redact the message) leaves a value that is not a yieldable `Tool.Error`, so
  the tool call does not fail with the hook's message. The port, identical to
  upstream, rebuilds a `Tool.Error` from the replacement's `message`, `error`
  and `metadata`, using the pinned `@opencode/ai/utils/record` `isRecord`. The
  upstream regression is ported to the pinned `test/tool-registry.test.ts`.
- [OpenCode #67146](https://github.com/anomalyco/opencode/pull/67146),
  commit `71b7284eca5fd20a31cd87bd87902b422640a980`: ignore
  `text_annotation_delta` in the Google Interactions stream. Gemini sends
  citation annotations, for example for grounded answers, as a
  `text_annotation_delta` step delta. The pinned parser in
  `packages/ai/src/protocols/google-interactions.ts` fails every delta type it
  does not know with "Unsupported Interactions delta", so such a response ends
  with an error instead of its text. The port adds the delta to the schema and
  skips it on `model_output` steps, adapted to the pinned `onDelta`; other
  unknown deltas still fail. Upstream's regression sits in
  `test/provider/google-interactions.test.ts`, which is absent at the pin, so it
  is added to the pinned `test/provider/google-vertex-interactions.test.ts`,
  which drives the same protocol through a fixed SSE response.
- [OpenCode #67085](https://github.com/anomalyco/opencode/pull/67085),
  commit `0963c4a3455c69280e6b0b78ecc2a5be21a8721b`: parse package names
  without prototype lookups. The pinned `AISDKNative.native` and `resolve` in
  `packages/core/src/aisdk-native.ts` look configured package and provider
  names up with `in` and plain indexing on object literals. A name such as
  `constructor`, `toString` or `__proto__` therefore matches an inherited
  `Object.prototype` member, and a function or object becomes the provider
  package instead of being left unmapped. The port uses `Object.hasOwn` for the
  `PACKAGES` and `HOSTS` lookups. The pin has no `LEGACY_VERTEX` table, so that
  part of the upstream diff does not apply. The upstream regression is ported
  without its legacy Vertex case and with the pinned `rewrite` signature.

Each fix is a separate commit that cites one upstream PR.

## Validation

- Regenerated with `git -c core.abbrev=40 diff --full-index` from a clean v2.0.32
  worktree with combined-v24 applied; that command reproduces the v24 bytes exactly.
  `git apply --check` passes on a separate clean checkout of the exact pin.
- Relative to v24, the existing `packages/core/src/tool/plugin/websearch.ts` and
  `packages/core/test/tool-websearch.test.ts` sections gain the #66819 port.
  Every other port adds new sections: `packages/ai/src/protocols/google-interactions.ts`,
  `packages/ai/test/provider/google-vertex-interactions.test.ts`,
  `packages/core/src/aisdk-native.ts`,
  `packages/core/src/plugin/websearch/mcp.ts`,
  `packages/core/src/tool.ts`,
  `packages/core/src/tool/plugin/edit.ts`,
  `packages/core/src/tool/plugin/grep.ts`,
  `packages/core/src/websearch.ts`,
  `packages/core/test/aisdk-native.test.ts`,
  `packages/core/test/plugin/websearch.test.ts`,
  `packages/core/test/tool-edit.test.ts`,
  `packages/core/test/tool-grep-content.test.ts`,
  `packages/core/test/tool-registry.test.ts`,
  `packages/core/test/tool-search.test.ts` and
  `packages/core/test/websearch.test.ts`. No other v24 section changes.
  `git apply --check` passes for each intermediate patch and the final one, and
  applying the final patch and regenerating gives identical bytes.
- Without the ports, the four MCP provider regressions, the websearch tool
  regression and both grep cap regressions fail. Exa, Firecrawl and TinyFish
  return an empty result list instead of an error. The edit regression passes
  either way, because its output is byte-identical; it guards correctness.
  Without the later ports, the three random failover cases (MCP tool error,
  402, 432), the hook-replaced tool error case, the annotation delta case and
  8 of the 10 package lookup cases fail; the remaining 2 package cases check
  that real packages still map.
- Bun 1.4.2 with `GOMAXPROCS=2 GOMEMLIMIT=512MiB`: `packages/core` and
  `packages/ai` typechecks pass locally. The build recipe typechecks
  `packages/core`, which covers the ported `packages/ai` source but not the
  `packages/ai` test file; Bun does not typecheck tests when it runs them. The recipe's focused suites pass with no `rg`
  on `PATH`: `test/plugin/websearch.test.ts` with `test/tool-websearch.test.ts`
  (27), `test/tool-edit.test.ts` (21), `test/tool-grep-content.test.ts` (2),
  `test/websearch.test.ts` (36), `test/tool-registry.test.ts` (41),
  `test/aisdk-native.test.ts` (33) and, in `packages/ai`,
  `test/provider/google-vertex-interactions.test.ts` (8).
  `test/tool-search.test.ts` and `test/ripgrep.test.ts` pass with `rg` on `PATH`.
- Core tool, websearch, provider and recipe suites (`test/tool-*.test.ts`,
  `test/plugin/websearch.test.ts`, `test/websearch.test.ts`,
  `test/aisdk-native.test.ts`, `test/provider*.test.ts`,
  `test/ripgrep.test.ts`, `test/session-compaction.test.ts`,
  `test/shell-retention.test.ts`, the plugin promise and session-remove suites,
  `test/config/plugin-source.test.ts`, `test/permission.test.ts` and
  `test/session-error.test.ts`): 660 pass, 42 skip, 0 fail across 32 files.
  `packages/ai` `test/provider`, `test/executor.test.ts` and
  `test/provider-error.test.ts`: 1,392 pass, 28 skip, 0 fail across 105 files.
Combined-v26 now supersedes v25 as the staged candidate; see
`docs/staged-native-upstream-v26.md`. When v25 merged, the candidate recipe and
prebuild workflow selected it, including the new focused regression suites.
Five-platform native build/prebuild and merge gates remain required. No runtime
artifact, tag, release, asset upload, or acceptance workflow is part of this
source staging change.
