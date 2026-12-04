# Staged native runtime upstream v30

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v30.patch`.
Candidate patch SHA-256: `257d3032127341e2f90f82c772da9e653b5323169cb453836c1cefff3bb4ad94`.
Base revision: combined-v29 (`424eb96b1f03f1dc61c108e26d122716d3174e5db8e559538831792e82e00310`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 289 patch sections; combined-v29 had 284.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v29.

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/68281 — report startup failures when stderr stays open

- Upstream merge commit: `8b9000c6e5` (`fix(client): report startup failures when stderr stays open`).
- Applies at the pin because `packages/client/src/service-contender.ts` still treated `close` as the only successful-drain signal, so a descendant inheriting stderr can keep a failed server contender alive indefinitely.
- Ported the `exited` state with a 100 ms post-`exit` stderr drain before `contenderFinished` reports the attempt finished, while preserving the CTG AppImage environment scrub already present in the combined patch.
- Regression coverage: `packages/client/test/service-contender-pool.test.ts` adds a descendant-held-stderr case and asserts the startup failure is reaped.

### https://github.com/anomalyco/opencode/pull/68062 — accept compatibility.requireSignature in model and provider config

- Upstream merge commit: `061e8a8c9e` (`fix(schema): accept compatibility.requireSignature in model and provider config`).
- Applies at the pin because `packages/ai/src/schema/options.ts` and `packages/ai/src/protocols/anthropic-messages.ts` already consume `compatibility.requireSignature`, but `packages/schema/src/model-compatibility.ts` rejected the field in model/provider config.
- Ported the schema field plus the generated client/OpenAPI surface and schema/core resolver assertions. Upstream cli-rs and site/docs changes were not ported.
- Regression coverage: `packages/schema/test/model.test.ts` decodes `requireSignature: false`; `packages/core/test/model-resolver.test.ts` proves the override survives catalog resolution.

### https://github.com/anomalyco/opencode/pull/68184 — keep shell cwd as workdir through tool input repair

- Upstream merge commit: `bf38e372e8` (`fix(core): rename shell cwd input to workdir`).
- Applies at the pin because `packages/core/src/plugin/tool-input-repair.ts` closes shell inputs and would drop a model-supplied `cwd` before `packages/core/src/tool/plugin/shell.ts` can use `workdir`.
- Ported `renameCwd` before closed-object repair, adapted to the pin's helpers and older hook shape; it also handles stringified shell inputs, and an explicit `workdir` still wins.
- Regression coverage: `packages/core/test/plugin/tool-input-repair.test.ts` proves shell `cwd` becomes `workdir` for object and stringified inputs while other tools still drop it as an extra key.

### https://github.com/anomalyco/opencode/pull/68108 — roll back worktrees when start commands fail

- Upstream merge commit: `cf6b71a755` (`fix(core): roll back worktrees when start commands fail`).
- Applies at the pin because `packages/core/src/worktree.ts` creates the worktree and records it before running the configured start command, but a failed command left both the directory and stored row behind.
- Ported the `Effect.tapError` rollback that force-removes the strategy worktree and deletes the stored row when `AppProcess.requireSuccess` fails.
- Regression coverage: `packages/core/test/worktree.test.ts` uses a failing `exit 23` start command and asserts the create fails, the worktree list is unchanged, and the target directory is gone.

## Focused validation suites added for this candidate

- `bun test --cwd packages/client test/service-contender-pool.test.ts`
- `bun test --cwd packages/schema test/model.test.ts`
- `bun test --cwd packages/core test/model-resolver.test.ts`
- `bun test --cwd packages/core test/plugin/tool-input-repair.test.ts`
- `bun test --cwd packages/core test/worktree.test.ts`
