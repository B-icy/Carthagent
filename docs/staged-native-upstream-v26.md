# Staged native upstream fixes v26

This is staged source only. The published runtime, release manifest, package
versions and `CTG_RUNTIME_PATCH_SHA256` remain unchanged on combined-v21.
Selecting v26 for a release is a separate manual step.

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v26.patch`.
Candidate patch SHA-256: `9069369c40a93a5e12c6fd5cb09fc30ec85bb208bf54300f37dd53853896de16`.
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
  `packages/core/src/model-resolver.ts`. Explicit `headerTimeout` settings
  (number or `false`) still win; `chunkTimeout` and `timeout` are unchanged.
  Upstream's `fromCatalogMedia` helper and site docs do not exist at the pin
  and are not ported. The upstream regression is ported to
  `packages/core/test/model-resolver.test.ts` (asserting
  `resolved.defaults?.http?.headerTimeout` at the pin).

Each fix is a separate commit that cites one upstream PR.

## Validation

- Regenerated with `git -c core.abbrev=40 diff --full-index` from a clean v2.0.32
  worktree with combined-v25 applied; that command reproduces the v25 bytes exactly.
  `git apply --check` passes on a separate clean checkout of the exact pin.
- Relative to v25, the new sections are `packages/core/src/aisdk.ts`,
  `packages/core/src/model-resolver.ts`, `packages/core/src/provider.ts` and
  `packages/core/test/model-resolver.test.ts`. No existing v25 section changes.
- Without the port, the Gemini/DeepSeek header timeout regression fails
  (`300000` instead of `600000`).
- Bun 1.4.2 with `GOMAXPROCS=2 GOMEMLIMIT=512MiB`: `packages/core` typecheck
  and `test/model-resolver.test.ts` + `test/aisdk.test.ts` (92 pass, 0 fail).

The candidate recipe and prebuild workflow select v26, including the new focused
regression suites. Five-platform native build/prebuild and merge gates remain
required. No runtime artifact, tag, release, asset upload, or acceptance workflow
is part of this source staging change.
