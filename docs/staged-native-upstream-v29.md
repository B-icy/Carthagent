# Staged native runtime upstream v29

Candidate patch: `docs/patches/opencode-v2.0.32-session-ui-combined-v29.patch`.
Candidate patch SHA-256: `424eb96b1f03f1dc61c108e26d122716d3174e5db8e559538831792e82e00310`.
Base revision: combined-v28 (`e20df7cadb4a6078beea4274bff6fe362c0186c04d96a829c495b565f46ef78f`).
Pinned source: `843a6c514e606b436a7fe713422ace0a93ad3d61` (v2.0.32).
Pinned Bun: 1.4.2.
Section count: 284 patch sections; combined-v28 had 278.

This is a staged source candidate only. `lib/opencode/runtime-release.json`, `CTG_RUNTIME_PATCH_SHA256` in `lib/opencode/runtime.mjs`, package versions and release tags are unchanged; the published runtime pin remains combined-v21.

## Ported upstream fixes

### https://github.com/anomalyco/opencode/pull/67585 — treat sensitive_words_detected as content policy

- Upstream merge commit: `ccfb851ae2216d293d83d0345b3852c04b53ece5` (`fix(ai): treat sensitive_words_detected as a content-policy rejection`).
- Applies at the pin because `packages/ai/src/provider-error.ts` still classifies provider failures from `error.code` sets, and NewAPI proxies report their word filter as HTTP 500 with `code: "sensitive_words_detected"`.
- Ported the code into `CONTENT_POLICY_CODES` so the failure classifies as `ContentPolicy` and is not retryable.
- Regression coverage: `packages/ai/test/provider-error.test.ts` asserts the NewAPI HTTP 500 body classifies as `ContentPolicy` and `isRetryable(...) === false`.

### https://github.com/anomalyco/opencode/pull/67856 — stream opencode api response bodies

- Upstream merge commit: `f1b673ca82112d036a1f2319e081761896bb82c8` (`fix(cli): stream response bodies in opencode api`).
- Applies at the pin because `packages/cli/src/commands/handlers/api.ts` still buffered the whole body with `response.text()` before writing stdout, which hangs for never-ending SSE responses such as `/api/event`.
- Ported `writeBody(body, output)` to write each `ReadableStream` chunk as it arrives, append a trailing newline only when needed, and cancel the reader when stdout errors or closes.
- Regression coverage: `packages/cli/src/commands/handlers/api.test.ts` proves chunks are written before the response ends, output ends with a newline, and an unending stream is cancelled when output closes.

### https://github.com/anomalyco/opencode/pull/67711 — validate serve --port range

- Upstream merge commit: `b1ac6603c94aa9b769900408bdb9284d4255bcae` (`fix(cli): validate serve --port range at flag parsing`).
- Applies at the pin because `packages/cli/src/commands/commands.ts` still accepts any integer for `serve --port`.
- Ported the `Schema.isBetween({ minimum: 0, maximum: 65_535 })` check on the port flag.
- Regression coverage: new `packages/cli/test/serve-port.test.ts` accepts undefined, 0, 4096 and 65535 and rejects 65536, 99999 and -1 before the handler runs.

### https://github.com/anomalyco/opencode/pull/64303 — allow blob media in the web UI CSP

- Upstream merge commit: `a09228373ac52b44f54332e8f24555aaec31595b` (`fix(cli): allow blob video and audio in web UI CSP`).
- Applies at the pin because `packages/cli/src/services/web-ui.ts` still serves `media-src 'self' data:` without `blob:`, which blocks authenticated media loaded through blob URLs on password-protected servers.
- Ported only the applicable `media-src ... blob:` token; the upstream parent already had unrelated `frame-src`/`object-src` entries that do not exist at the v2.0.32 pin.
- Regression coverage: `packages/cli/test/web-ui.test.ts` asserts the fallback CSP contains `media-src 'self' data: blob:`.

## Focused validation suites added for this candidate

- `bun test --cwd packages/cli src/commands/handlers/api.test.ts`
- `bun test --cwd packages/cli test/serve-port.test.ts`
- `bun test --cwd packages/cli test/web-ui.test.ts`
