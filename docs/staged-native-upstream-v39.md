# Staged native runtime upstream v39

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v39.patch`.
Candidate patch SHA-256: `8cfdf35c0bda099570eaf5cc77ed370ce5fffb3d3691249577f1d86793094e70`.
Base revision: combined-v38 (`b3775c7d7621480ed7a48beee086e7ecb03187dbfaf0a26b5845c6aa300e8f90`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 333 patch sections; combined-v38 had 317.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v38 until candidate promotion.

## Carried upstream fixes

v39 retains the v30-v33 upstream fixes, including:

- https://github.com/anomalyco/opencode/pull/68827
- https://github.com/anomalyco/opencode/pull/69149
- https://github.com/anomalyco/opencode/pull/68947
- https://github.com/anomalyco/opencode/pull/68950
- https://github.com/anomalyco/opencode/pull/69017
- https://github.com/anomalyco/opencode/pull/69148
- https://github.com/anomalyco/opencode/pull/68824

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/69570 — frame the explore subagent around broad sweeps

- Upstream merge commit: `5fa771c4880e0a4909486570c181a6c0e7749292` (`fix(core): frame explore subagent description around broad sweeps`).
- Applies at the pin because `packages/core/src/plugin/agent.ts` has the same Explore prompt and subagent description, which still invited thoroughness labels and broad whole-file reading.
- Ported the upstream guidance verbatim: targeted excerpts instead of whole files, and a description scoped to broad searches where the caller needs the conclusion.
- Regression coverage: no upstream test changed; the pin's `packages/core/test/agent.test.ts` and `packages/core/test/config/agent.test.ts` suites validate the surrounding agent registration and configuration behavior.

### https://github.com/anomalyco/opencode/pull/70182 — treat a null Bedrock API key like an omitted key

- Upstream merge commit: `5821da133a21d53ca9a309ffc5d46cafa520f9c1` (`fix(ai): treat null apiKey like omitted in Amazon Bedrock provider`).
- Applies at the pin because JSON configuration can carry `apiKey: null` into `packages/ai/src/providers/amazon-bedrock.ts`; the pin treated null as a present key, so bearer auth bypassed the required-token check and SigV4 rejected the configuration.
- Ported the same nullish normalization onto the pin's `configuredRoute` destructuring. The regression was adapted into the pin's smaller `packages/ai/test/provider-package.test.ts` surface because the upstream test block did not exist at the pin.
- Regression coverage: `packages/ai/test/provider-package.test.ts` proves null behaves as omitted in both bearer and SigV4 modes.

### https://github.com/anomalyco/opencode/pull/70147 — drop blank text blocks in Bedrock Converse

- Upstream merge commit: `8659817bb64d587aba45b762d7823220f8568fd3` (`fix(ai): drop blank text blocks in Bedrock Converse`).
- Applies at the pin because `packages/ai/src/protocols/bedrock-converse.ts` emitted whitespace-only system, user, and assistant text blocks, which Bedrock rejects or treats as malformed content.
- Ported the upstream blank-text filtering and empty-message skipping. The regression test was adapted only for the pin's `LLM` and provider configuration names.
- Regression coverage: `packages/ai/test/provider/bedrock-converse.test.ts` proves whitespace-only blocks are dropped across system, user, and assistant messages while cache-point ordering is retained.

### https://github.com/anomalyco/opencode/pull/70192 — validate Responses image-generation items before decoding

- Upstream merge commit: `3b5e64ce8b6dc6ccef0c254e677285bafd8289e4` (`fix(ai): validate OpenAI Responses image_generation_call items before decoding`).
- Applies at the pin because `packages/ai/src/protocols/openai-responses.ts` trusted hosted `image_generation_call` item fields before base64 decoding, so a malformed provider item could become a defect instead of a typed provider-output failure.
- Ported the schema boundary and typed error path. The regression uses the pin's `InvalidProviderOutput` tag rather than upstream's later `InvalidOutput` name.
- Regression coverage: `packages/ai/test/provider/openai-responses.test.ts` proves a malformed item fails as an `AIError` instead of dying.

### https://github.com/anomalyco/opencode/pull/70086 — preserve Venice parallel-tool choices

- Upstream merge commit: `de5d4e243dec389e6f4b21c491a772b39850086f` (`fix(ai): preserve toolChoice.disableParallelToolUse in Venice Chat`).
- Applies at the pin because `packages/ai/src/protocols/venice-chat.ts` forwarded only the Venice-native `parallelToolCalls` option and dropped the canonical `toolChoice.disableParallelToolUse` flag; the pin's Mistral protocol already has the equivalent fallback.
- Ported the behavior using the pin's canonical request shape directly. Upstream's `native` request-option spelling does not exist at the pin, so the regression uses `providerOptions.parallelToolCalls` for the explicit override.
- Regression coverage: `packages/ai/test/provider/venice.test.ts` proves the canonical disable flag lowers to `parallel_tool_calls: false` and an explicit Venice provider option overrides it.

### https://github.com/anomalyco/opencode/pull/70177 — serialize missing Cohere/Mistral tool input as an empty object

- Upstream merge commit: `69b6a977a9b9141b2528c042ca3a39b1fd855e2a` (`fix(ai): serialize undefined tool call input as empty object in Mistral and Cohere`).
- Applies at the pin because schema-valid historical assistant tool calls may carry `input: undefined`; the pin's Cohere and Mistral lowerers serialized that as the literal string `undefined`, while their OpenAI routes already used an empty object.
- Ported the same empty-object substitution in both protocol lowerers. The regression was adapted from upstream's `ai`/`api` names to the pin's `LLM`/`route` names.
- Regression coverage: `packages/ai/test/provider/missing-tool-input.test.ts` proves both Cohere Chat and Mistral Chat emit `{}` for undefined historical tool input.

### https://github.com/anomalyco/opencode/pull/70027 — explain unsupported CPUs instead of a bare illegal instruction

- Upstream merge commit: `f2a31d549c28a2a633c812cb5402e79af4b3060b` (`fix: explain unsupported CPUs instead of a bare Illegal instruction`).
- Applies at the pin because `packages/cli/script/postinstall.mjs` already chooses x64 baseline binaries but cannot explain CPUs below Bun's baseline instruction requirements, and `packages/client/src/service-contender.ts` reports SIGILL or Windows `0xc000001d` as an unexplained startup failure.
- Ported the pinned-package pieces: CPU feature detection in postinstall and startup-error hints in the TypeScript service contender. The root `install` script and Rust `cli-rs` pieces were not ported because they are outside the pinned package set and the Rust service does not exist at the pin.
- Regression coverage: `packages/client/test/service.test.ts` proves a SIGILL contender points at the CPU requirements. The postinstall path has no package-level upstream regression.

### https://github.com/anomalyco/opencode/pull/70336 — keep the last good config when a reload fails

- Upstream merge commit: `c0f80679b017ee1b6d35dca4f8b5d18fc10eedab` (`fix(tui): keep the last good config when a reload fails`).
- Applies at the pin because `packages/cli/src/config/config.ts` rereads and decodes the global CLI config on every access; a partial save or invalid JSON can replace the last valid effective config or break reads during startup.
- Ported the upstream last-valid cache, invalid-read failure handling, migration existence propagation, and update path unchanged.
- Regression coverage: `packages/cli/test/config.test.ts` proves a partial save retains the last good config and the next valid edit applies.

## Intentionally not ported

- https://github.com/anomalyco/opencode/pull/70164 is already covered at the pin: the v33 port made the AI Gateway's `workers-ai/` compatibility apply through the package-level model path because that path delegates to `configure().model` here.
- https://github.com/anomalyco/opencode/pull/69212 primarily changes the upstream Rust `cli-rs` TUI, which is outside the pinned package set. Its TypeScript hunk references a `media.viewer()` state that does not exist in the pin's session frame or route.
- https://github.com/anomalyco/opencode/pull/70287 depends on the post-pin shell foreground/background escalation model and Code Mode timeout constants; the pin still has the older direct-timeout shell contract.
- Media generation, wait-tool, Go/app, voice, automation, persistent-terminal, GUI-bundle, desktop, and newer Code Mode fixes merged in this window require subsystems or public request shapes that do not exist at the v2.0.32 pin.

## Focused validation

Local patched-tree validation with Bun 1.4.2:

- `script/ctg/build-owned-runtime.sh opencode-linux-x64` verified the pinned source revision, Bun version, patch SHA-256 and `git apply --check`, then applied the patch cleanly in a pristine upstream worktree.
- `bun install --frozen-lockfile` installed 2,154 packages but exited 1 because the app-only `@solidjs/start` tarball at `https://pkg.pr.new/@solidjs/start@dfb2020` is outside the session network allowlist (`DNSResolveFailed`). No pinned runtime package install failure was observed.
- `bun run --cwd packages/ai typecheck` — pass.
- `bun run --cwd packages/core typecheck` — pass.
- `bun run --cwd packages/client typecheck` — pass.
- `bun run --cwd packages/cli typecheck` — pass.
- `bun test --cwd packages/ai test/provider/bedrock-converse.test.ts test/provider/openai-responses.test.ts test/provider-package.test.ts` — 288 pass, 0 fail.
- `bun test --cwd packages/ai test/provider/venice.test.ts` — 11 pass, 0 fail.
- `bun test --cwd packages/ai test/provider/missing-tool-input.test.ts` — 6 pass, 0 fail.
- `bun test --cwd packages/core test/agent.test.ts test/config/agent.test.ts` — 46 pass, 0 fail.
- `bun test --cwd packages/client test/service.test.ts` — 26 pass, 0 fail.
- `bun test --cwd packages/cli test/config.test.ts` — 19 pass, 0 fail.

Carthagent repository gates:

- `npm run quality` — 1,558 pass, 5 skip, 0 fail across 1,563 tests.
- `npm run check:repo` — pass.
- Focused runtime patch pointer tests — 25 pass, 0 fail.

These results validate the patched tree locally; they do not replace the required five-platform prebuild.
