#!/usr/bin/env bash
set -euo pipefail

# Reproducible native build for CTG's separately named OpenCode v2.0.32 runtime.
# Run from a clean checkout of the locked source revision with Bun 1.4.2.
ROOT="$(git rev-parse --show-toplevel)"
EXPECTED_SOURCE="843a6c514e606b436a7fe713422ace0a93ad3d61"
EXPECTED_LOCK="9d78379cd264584a495440a217b9d2ecab524c9a56f7f8b4b5bed3926daa330d"
EXPECTED_PATCH="e552356572be992490fb3bdc94187d2c2ac635d1ecfaf993b3b85369d5945dcb"
TARGET="${1:-opencode-linux-x64}"
HOST_PLATFORM="$(node -p 'process.platform')"
HOST_ARCH="$(node -p 'process.arch')"

cd "$ROOT"
if command -v sha256sum >/dev/null 2>&1; then
  HASH_COMMAND=(sha256sum)
elif command -v shasum >/dev/null 2>&1; then
  HASH_COMMAND=(shasum -a 256)
else
  echo "Need sha256sum or shasum to verify pinned inputs" >&2
  exit 1
fi
if [[ "$(git rev-parse HEAD)" != "$EXPECTED_SOURCE" ]]; then
  echo "Expected pristine OpenCode source $EXPECTED_SOURCE; got $(git rev-parse HEAD)" >&2
  exit 1
fi
# Reject staged edits and every tracked worktree edit other than a bun.lock
# line-ending conversion before restoring anything. On Windows, validate that
# normalizing CRLF to LF exactly reproduces the committed blob; this keeps
# checkout conversion distinct from user edits and fails closed on content
# changes. The blob itself must still match the pinned lock hash.
if ! git diff --cached --quiet HEAD --; then
  echo "Refusing to build with staged source changes" >&2
  exit 1
fi
expected_inputs=(
  "docs/patches/opencode-v2.0.32-session-ui-combined-v49.patch"
  "script/ctg/build-owned-runtime.sh"
  "tools/run-native-test-stress.mjs"
)
actual_status="$(git status --porcelain --untracked-files=all)"
unexpected=""
while IFS= read -r entry; do
  [[ -z "$entry" ]] && continue
  path="${entry:3}"
  allowed=false
  for input in "${expected_inputs[@]}"; do
    [[ "$path" == "$input" ]] && allowed=true
  done
  if [[ "$allowed" != true && "$path" != "bun.lock" ]]; then
    unexpected+="${entry}"$'\n'
  fi
done <<< "$actual_status"
if [[ -n "$unexpected" ]]; then
  echo "Expected pristine tracked source and only the reviewed CTG build inputs as untracked files" >&2
  git status --short >&2
  exit 1
fi
if ! git diff --quiet HEAD -- . ':(exclude)bun.lock'; then
  echo "Refusing to build with modified tracked source files" >&2
  git status --short >&2
  exit 1
fi
node - "$EXPECTED_LOCK" <<'NODE'
const { createHash } = require("node:crypto")
const { execFileSync } = require("node:child_process")
const { readFileSync } = require("node:fs")
const expectedHash = process.argv[2]
const committed = execFileSync("git", ["show", "HEAD:bun.lock"])
const current = readFileSync("bun.lock")
const normalized = Buffer.from(current.toString("utf8").replace(/\r\n/g, "\n"))
const hash = createHash("sha256").update(committed).digest("hex")
if (hash !== expectedHash || !normalized.equals(committed)) {
  console.error("Refusing to restore bun.lock: tracked content differs from the pinned blob")
  process.exit(1)
}
NODE
# Only after the fail-closed pristine check, restore Windows checkout line
# endings with conversion disabled so Bun sees the exact committed bytes.
git -c core.autocrlf=false checkout-index --force -- bun.lock
if [[ "$("${HASH_COMMAND[@]}" bun.lock | awk '{print $1}')" != "$EXPECTED_LOCK" ]]; then
  echo "Pinned bun.lock checksum mismatch" >&2
  exit 1
fi
if [[ "$(bun --version)" != "1.4.2" ]]; then
  echo "Expected Bun 1.4.2; got $(bun --version)" >&2
  exit 1
fi

patch_file="$ROOT/docs/patches/opencode-v2.0.32-session-ui-combined-v49.patch"
actual_patch="$("${HASH_COMMAND[@]}" "$patch_file" | awk '{print $1}')"
if [[ "$actual_patch" != "$EXPECTED_PATCH" ]]; then
  echo "Patch checksum mismatch: $actual_patch" >&2
  exit 1
fi
git apply --check "$patch_file"
git apply "$patch_file"

echo "source=$(git rev-parse HEAD)"
echo "patch_sha256=$actual_patch"
echo "license=$(grep -m1 '"license"' packages/cli/package.json | cut -d '"' -f4)"

bun install --frozen-lockfile
export GOMAXPROCS=2 GOMEMLIMIT=512MiB
bun run --cwd packages/core typecheck
bun run --cwd packages/server typecheck
bun run --cwd packages/plugin typecheck
bun run --cwd packages/client typecheck
bun run --cwd packages/tui typecheck
bun run --cwd packages/cli typecheck
bun test --cwd packages/core test/session-compaction.test.ts
bun test --cwd packages/core test/session-run-coordinator.test.ts
bun test --cwd packages/core test/shell-retention.test.ts
bun test --cwd packages/core test/plugin/promise-abort.test.ts test/plugin/promise-tool.test.ts test/plugin/session-remove.test.ts
bun test --cwd packages/core test/plugin/tool-input-repair.test.ts
bun test --cwd packages/core test/config/plugin-source.test.ts
bun test --cwd packages/core test/mcp-transient.test.ts
bun test --cwd packages/core test/environment.test.ts
bun test --cwd packages/plugin test/host.test.ts
bun test --cwd packages/core test/config/config.test.ts
bun test --cwd packages/core test/shell.test.ts
bun test --cwd packages/ai test/executor.test.ts
bun test --cwd packages/ai test/provider/openai-compatible-chat.test.ts
bun test --cwd packages/ai test/provider/openai-responses.test.ts
bun test --cwd packages/ai test/provider/openai-chat.test.ts
bun test --cwd packages/ai test/provider/bedrock-converse.test.ts
bun test --cwd packages/ai test/provider/venice.test.ts
bun test --cwd packages/ai test/provider/missing-tool-input.test.ts
bun test --cwd packages/ai test/provider-package.test.ts
bun test --cwd packages/ai test/provider/google-auth.test.ts
bun test --cwd packages/ai test/provider/cloudflare.test.ts
bun test --cwd packages/core test/plugin.test.ts
bun test --cwd packages/core test/model-plugins.test.ts
bun test --cwd packages/core test/tool-patch.test.ts test/tool-schema.test.ts
bun test --cwd packages/core test/agent.test.ts test/config/agent.test.ts
bun test --cwd packages/core test/github-copilot/models.test.ts
bun test --cwd packages/core test/plugin/provider-github-copilot.test.ts
bun test --cwd packages/core test/session-runner-recorded.test.ts
bun test --cwd packages/core test/session-runner-tool-events.test.ts
bun test --cwd packages/core test/session-system-prompt.test.ts
bun test --cwd packages/core test/permission.test.ts
bun test --cwd packages/ai test/provider-error.test.ts
bun test --cwd packages/ai test/auth.test.ts test/schema.test.ts
bun test --cwd packages/ai test/provider/gemini.test.ts
bun test --cwd packages/ai test/json.test.ts test/provider/anthropic-messages.test.ts
bun test --cwd packages/schema test/model.test.ts
bun test --cwd packages/schema test/schema.test.ts
bun test --cwd packages/schema test/identifier.test.ts
bun test --cwd packages/core test/session-error.test.ts
bun test --cwd packages/server test/shell-provenance.test.ts
bun test --cwd packages/server test/fs.test.ts
bun test --cwd packages/server test/integration-startup.test.ts
bun test --cwd packages/cli test/config.test.ts
bun test --cwd packages/cli test/carthagent-reconnect.test.ts
bun test --cwd packages/cli src/commands/handlers/api.test.ts
bun test --cwd packages/cli test/serve-port.test.ts
bun test --cwd packages/cli test/web-ui.test.ts
bun test --cwd packages/client test/service.test.ts
bun test --cwd packages/client test/solid-connection.test.ts
  bun test --cwd packages/client test/service-contender-pool.test.ts
bun test --cwd packages/theme test/theme.test.ts
bun test --cwd packages/tui test/plugin-source.test.ts
bun test --cwd packages/tui test/context/session-tabs.test.tsx
bun test --cwd packages/tui test/prompt/history-provider.test.tsx
bun test --cwd packages/tui test/clear-session.test.tsx
bun test --cwd packages/tui --timeout 30000 test/cli/tui/data.test.tsx
bun test --cwd packages/tui test/prompt/parse.test.ts
bun test --cwd packages/tui test/mini/footer.test.ts test/mini/scrollback.surface.test.ts test/mini/stream-v2.transport.test.ts
bun test --cwd packages/tui --timeout 30000 test/plugin-structure.test.ts
bun test --cwd packages/core test/plugin/websearch.test.ts test/tool-websearch.test.ts
bun test --cwd packages/core test/tool-edit.test.ts
bun test --cwd packages/core test/tool-grep-content.test.ts
bun test --cwd packages/core test/websearch.test.ts
bun test --cwd packages/core test/tool-registry.test.ts
bun test --cwd packages/ai test/provider/google-vertex-interactions.test.ts
bun test --cwd packages/core test/aisdk-native.test.ts
bun test --cwd packages/core test/model-resolver.test.ts test/aisdk.test.ts
bun test --cwd packages/core --timeout 30000 test/tool-shell.test.ts
bun test --cwd packages/core test/models.test.ts
bun test --cwd packages/core test/worktree.test.ts
bun test --cwd packages/core test/session-title.test.ts
  bun test --cwd packages/core test/tool-execute.test.ts
# Beta.8 release-owner waiver: Intel macOS has a reproduced intermittent Rename
# click failure after context-menu resize/reopen. Keep all other checks required;
# the exact excluded case remains required on every other supported platform.
tui_test_args=(--test-name-pattern '.')
if [[ "$HOST_PLATFORM" == darwin && "$HOST_ARCH" == x64 ]]; then
  echo "Accepted beta.8 limitation: Intel macOS context-menu Rename after resize/reopen"
  tui_test_args=(--test-name-pattern '^(?!a session context menu closes when a resize hides or reflows the rail, and reopens on the right row$)')
fi
bun test --cwd packages/core test/config/command.test.ts test/config/markdown.test.ts test/config/normalization.test.ts
bun test --cwd packages/core test/tool-read.test.ts test/tool-webfetch.test.ts test/provider.test.ts test/filesystem/search.test.ts
bun test --cwd packages/core test/session-runner-message.test.ts test/session-move.test.ts
bun test --cwd packages/core --test-name-pattern "title" test/session-runner.test.ts
bun test --cwd packages/cli test/acp/permission.test.ts test/acp/prompt.test.ts
bun test --cwd packages/cli test/acp/catalog.test.ts test/acp/content.test.ts test/acp/session.test.ts test/acp/translate.test.ts
bun test --cwd packages/cli test/stats.test.ts test/standalone.test.ts
bun test --cwd packages/tui test/prompt/stash-preview.test.ts
bun test --cwd packages/tui test/mini/footer.view.test.tsx test/config-update.test.tsx
bun test --cwd packages/core test/session-stats.test.ts
bun test --cwd packages/core test/tool-search.test.ts
bun test --cwd packages/core test/ripgrep.test.ts
bun test --cwd packages/core test/job.test.ts
bun test --cwd packages/core test/session-store.test.ts
bun test --cwd packages/core test/session-projector.test.ts
bun test --cwd packages/core test/v1-migration.test.ts
bun test --cwd packages/core test/plugin/plan.test.ts
bun test --cwd packages/core test/tool-question.test.ts
bun test --cwd packages/core test/tool-opencode.test.ts
bun test --cwd packages/tui test/util/tool-display.test.ts
bun test --cwd packages/tui test/cli/tui/inline-tool-wrap-snapshot.test.tsx
bun test --cwd packages/tui --timeout 30000 test/cli/tui/dialog-integration.test.tsx
bun test --cwd packages/tui --timeout 30000 test/continue-startup.test.tsx
bun test --cwd packages/core test/vcs.test.ts
bun test --cwd packages/core test/mcp.test.ts test/mcp-oauth.test.ts
bun test --cwd packages/core test/integration.test.ts
bun test --cwd packages/core test/plugin/supervisor-reload.test.ts
bun test --cwd packages/tui test/theme/v2/paste-chip.test.ts
bun test --cwd packages/tui test/ui/link.test.tsx
bun test --cwd packages/core test/session-revert.test.ts
bun test --cwd packages/core --test-name-pattern "SessionRevert operations" test/session-owned.test.ts
bun test --cwd packages/core test/session-step.test.ts
bun test --cwd packages/server test/persistent-pty.test.ts
bun test --cwd packages/tui --timeout 60000 "${tui_test_args[@]}"
node tools/run-native-test-stress.mjs 10 180000 bun test --cwd packages/tui --timeout 30000 test/navigation-rail.test.tsx "${tui_test_args[@]}"
bun test --cwd packages/tui --timeout 30000 test/sidebar
node tools/run-native-test-stress.mjs 10 180000 bun test --cwd packages/tui --timeout 30000 test/component/seascape-render.test.tsx
bun test --cwd packages/tui --timeout 30000 test/app-lifecycle.test.tsx test/session-panel.test.tsx
bun test --cwd packages/tui test/util/renderer.test.ts
bun test --cwd packages/tui test/component/plan-view.test.tsx test/component/transcript-scrollbox.test.ts test/component/seascape.test.ts test/component/session-tabs-rail.test.tsx test/component/session-tabs-marquee.test.ts test/component/session-tabs-mouse.test.tsx test/context/session-tabs-model.test.ts test/ui/layout.test.ts
bun test --cwd packages/tui --timeout 60000 test/glyphs.test.ts test/plugin-keymap.test.tsx test/plugin-theme.test.tsx test/plugin-theme-provider.test.tsx

cd packages/cli
# A CTG build is intentionally detached from upstream updater channels and
# receives an explicit non-upstream identity; it must never masquerade as 2.0.32.
if [[ "$TARGET" == opencode-windows-* ]]; then
  BUILD_OS=win32
  MANIFEST_PLATFORM="windows-${TARGET#opencode-windows-}"
  BINARY=opencode.exe
elif [[ "$TARGET" == opencode-darwin-* ]]; then
  BUILD_OS=darwin
  MANIFEST_PLATFORM="darwin-${TARGET#opencode-darwin-}"
  BINARY=opencode
else
  BUILD_OS=linux
  MANIFEST_PLATFORM="linux-${TARGET#opencode-linux-}"
  BINARY=opencode
fi
BUILD_ARCH="$(sed -E 's/^opencode-(linux|darwin|windows)-([^-]+).*$/\2/' <<< "$TARGET")"
if [[ "$BUILD_OS" != "$HOST_PLATFORM" || "$BUILD_ARCH" != "$HOST_ARCH" ]]; then
  echo "Cross-compiling target $TARGET is not supported by this recipe; run on matching native CI (host $HOST_PLATFORM-$HOST_ARCH)" >&2
  exit 1
fi
OPENCODE_VERSION=0.0.0-ctg.2.0.32 OPENCODE_CHANNEL=ctg.2.0.32 \
  bun run script/build.ts --single --target="$TARGET" --skip-web-ui --outdir="$ROOT/packages/cli/dist-ctg"

cd "$ROOT"
artifact="${TARGET#opencode-}"
binary="$ROOT/packages/cli/dist-ctg/cli-$artifact/bin/$BINARY"
test -x "$binary"
"$binary" --version
cp "$ROOT/LICENSE" "$ROOT/packages/cli/dist-ctg/LICENSE"
relative_binary="cli-$artifact/bin/$BINARY"
cd "$ROOT/packages/cli/dist-ctg"
"${HASH_COMMAND[@]}" "$relative_binary" | tee SHA256SUMS
cat > ctg-runtime.json <<EOF
{
  "owner": "Carthagent",
  "sourceRepository": "https://github.com/anomalyco/opencode",
  "sourceRevision": "$EXPECTED_SOURCE",
  "lockSha256": "$EXPECTED_LOCK",
  "patchSha256": "$EXPECTED_PATCH",
  "compatibilityVersion": "2.0.32",
  "runtimeVersion": "0.0.0-ctg.2.0.32",
  "channel": "ctg.2.0.32",
  "platform": "$MANIFEST_PLATFORM",
  "webUI": false
}
EOF
