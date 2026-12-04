# Staged native upstream fixes v26

This is staged source only. The published runtime, release manifest, package
versions and `CTG_RUNTIME_PATCH_SHA256` remain unchanged on combined-v21.
Selecting v26 for a release is a separate manual step.

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v26.patch`.
Candidate patch SHA-256: `c32365416643e860c17e89dc7c103a6b3bfada7befc3358cb85e39ffba5e0fdb`.
Base revision: combined-v25 (`ada1d588f3ac3bdfca0c288c8c35ce4e4161aa8901caded2a9db0b7dd7d354d8`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2. The lockfile and upstream MIT license are unchanged.

## Ported upstream fixes

- [OpenCode #67243](https://github.com/anomalyco/opencode/pull/67243),
  commit `7badd5f1ff817201dc1f46e6fe59b90d72dea32b`: wait 10 minutes for
  response headers on Gemini and DeepSeek models. The pinned
  `Provider.timeouts` in `packages/core/src/provider.ts` defaults
  `headerTimeout` to 5 minutes (`300_000` ms) for all models, even though
  Gemini models can think for nearly 5 minutes before emitting headers on large
  tool calls and DeepSeek can queue requests for up to 10 minutes before
  inference begins. The port adds `LONG_HEADER_TIMEOUT_MS = 600_000` for
  catalog families starting with `"gemini"` or `"deepseek"` and passes
  `model.family` / `resolved.family` from `packages/core/src/aisdk.ts` and
  `packages/core/src/model-resolver.ts`, and includes resolved `timeouts` in the
  `AISDK.language` SDK cache key (plus `family` in the language cache key) so
  multi-family providers sharing SDK settings do not reuse a 5-minute fetch
  callback for Gemini/DeepSeek models or vice versa. Explicit `headerTimeout`
  settings (number or `false`) still win; `chunkTimeout` and `timeout` are
  unchanged. Upstream's `fromCatalogMedia` helper and site docs do not exist at
  the pin and are not ported. Regressions are ported to
  `packages/core/test/model-resolver.test.ts` (asserting
  `resolved.defaults?.http?.headerTimeout` at the pin) and
  `packages/core/test/aisdk.test.ts` (SDK cache isolation across families).
- [OpenCode #67159](https://github.com/anomalyco/opencode/pull/67159),
  commit `5b287daab0190091d5b88c9b2397d5def38cdef7`: keep the start and end of
  long shell output. When shell output exceeds `tool_output` (`2,000` lines or
  `50` KiB by default), the pinned `Shell.result` in
  `packages/core/src/shell.ts` kept only the tail and placed a `[showing lines
  ...]` notice at the bottom, dropping early matches and headers. The port
  reads raw bytes from both ends (each up to half of `max_bytes` and
  `max_lines`), cuts on whole lines (or whole UTF-8 characters / CRLF
  boundaries for a single oversized line), and places a `[lines a-b of N cut
  (size); full output saved to ...]` notice between the kept start and end.
  Upstream's `shell/capture.ts`, `shell-daemon.test.ts`, `shell-remote.test.ts`
  and `packages/util/src/text-boundary.ts` do not exist at the pin and are not
  ported. The updated and added truncation regressions are ported to
  `packages/core/test/tool-shell.test.ts`.
- [OpenCode #67200](https://github.com/anomalyco/opencode/pull/67200),
  commit `095d8634f8ffb5041b74726b4fe7c0f76efb7c5d`: reuse the parsed models.dev
  catalog across `refresh()` and `get()`. The pinned `ModelsDev` service in
  `packages/core/src/models-dev.ts` decoded the multi-MB catalog in `refresh()`,
  discarded it, invalidated the cache, and made the next `get()` reread and
  re-parse the entry from KV (or fall back to the bundled snapshot when KV
  rejects the payload, while losing TTL/digest tracking). The port hands the
  parsed catalog directly from `refresh()` to `populate()` via an in-memory
  `pending` handoff, clears `pending` on unchanged polls, falls back to
  in-memory `meta` (`updatedAt` / `digest`) when KV writes fail, and uses
  `Clock.currentTimeMillis` for TTL checks. Upstream's `speeds` dual-slot cache,
  `v4` cache key migration, and `metaKey` / ETag handling do not exist at the
  pin and are not ported. Regressions for the KV-free handoff and KV-write
  failure fallback are ported to `packages/core/test/models.test.ts`.

Each fix is a separate commit that cites one upstream PR.

## Validation

- Regenerated with `git -c core.abbrev=40 diff --full-index` from a clean v2.0.32
  worktree with combined-v25 applied; that command reproduces the v25 bytes exactly.
  `git apply --check` passes on a separate clean checkout of the exact pin.
- Relative to v25, the existing `packages/core/src/shell.ts` section gains the
  #67159 port, and the new sections are `packages/core/src/aisdk.ts`,
  `packages/core/src/model-resolver.ts`, `packages/core/src/models-dev.ts`,
  `packages/core/src/provider.ts`, `packages/core/test/aisdk.test.ts`,
  `packages/core/test/model-resolver.test.ts`, `packages/core/test/models.test.ts`
  and `packages/core/test/tool-shell.test.ts`. No other v25 section changes.
- Without the ports, the Gemini/DeepSeek header timeout regression fails
  (`300000` instead of `600000`), the shell truncation regressions keep only
  the tail instead of both ends, and `ModelsDev.get()` after `refresh()` rereads
  KV or falls back to the bundled snapshot when KV writes fail.
- Bun 1.4.2 with `GOMAXPROCS=2 GOMEMLIMIT=512MiB`: full
  `script/ctg/build-owned-runtime.sh opencode-linux-x64` passes from a clean
  `843a6c514e606b436a7fe713422ace0a93ad3d61` checkout, including all 6 package
  typechecks, all focused suites (`test/model-resolver.test.ts` +
  `test/aisdk.test.ts`: 93 pass, 0 fail; `test/tool-shell.test.ts` +
  `test/shell-retention.test.ts`: 74 pass, 42 skip, 0 fail;
  `test/models.test.ts`: 18 pass, 0 fail), and the Linux x64 binary build.
- Carthagent repo gates: `npm run quality` and `npm run check:repo` pass.

The candidate recipe and prebuild workflow select v26, including the new focused
regression suites. Five-platform native build/prebuild and merge gates remain
required. No runtime artifact, tag, release, asset upload, or acceptance workflow
is part of this source staging change.
