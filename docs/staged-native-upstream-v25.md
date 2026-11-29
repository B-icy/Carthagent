# Staged native upstream fixes v25

This is staged source only. The published runtime, release manifest, package
versions and `CTG_RUNTIME_PATCH_SHA256` remain unchanged on combined-v21.
Selecting v25 for a release is a separate manual step.

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v25.patch`.
Candidate patch SHA-256: `8bd8a3b5f078ecc40e80fb4a87ce2a8ad2c2986c0e7bd77c7ad24e3515667b52`.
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
  schema only relaxes the provider schemas, so a response that decoded before
  still decodes. The pinned `parseResponse` is kept as is; upstream's separate
  JSON-RPC message filtering is not part of this fix. The upstream provider and
  tool regressions are ported.

Each fix is a separate commit that cites one upstream PR.

## Validation

- Regenerated with `git -c core.abbrev=40 diff --full-index` from a clean v2.0.32
  worktree with combined-v24 applied; that command reproduces the v24 bytes exactly.
  `git apply --check` passes on a separate clean checkout of the exact pin.
- Relative to v24, the existing `packages/core/src/tool/plugin/websearch.ts` and
  `packages/core/test/tool-websearch.test.ts` sections gain the port, and the new
  sections are `packages/core/src/plugin/websearch/mcp.ts` and
  `packages/core/test/plugin/websearch.test.ts`.
- Without the port, the four provider regressions and the tool regression fail:
  Exa, Firecrawl and TinyFish return an empty result list instead of an error.
- Bun 1.4.2 with `GOMAXPROCS=2 GOMEMLIMIT=512MiB`: `packages/core` typecheck
  passes; the websearch suites pass with 0 failures.

The candidate recipe and prebuild workflow select v25, including the new focused
regression suites. Five-platform native build/prebuild and merge gates remain
required. No runtime artifact, tag, release, asset upload, or acceptance workflow
is part of this source staging change.
