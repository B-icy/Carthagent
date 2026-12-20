# Carthagent Voyages rewards for Codex

A lightweight passive integration for stock [Codex CLI](https://github.com/openai/codex). It connects to Carthagent Cloud with a Voyages-only device session and reports everyday coding activity as Voyages Daily Goal progress.

It counts:

- one daily sign-in when a session starts
- changed lines from `apply_patch` edits, parsed from the patch text itself
- test commands, including failing test runs
- git commits, verified against the repository itself (a fresh commit must exist moments after the command) and never for `--dry-run`
- completed turns that changed code (tracked through Codex `Stop`/`SessionEnd` lifecycle events)

`reviews` and `verified` always stay 0: they only count through the full `ctg` workflow, which has the review evidence and declared checks those rewards depend on.

It does not read prompts, read file contents, intercept model or provider traffic, register a model provider, or make any AI request. Counting is a set of local regex and patch-header parses over tool metadata Codex already hands to every hook.

## How it works

Codex [lifecycle hooks](https://developers.openai.com/codex/hooks) are the whole integration surface:

| Hook | Use |
| --- | --- |
| `PostToolUse` (async) | count lines, tests, commits from `tool_input`/`tool_response` metadata |
| `Stop` (async) | count a completed task when the session changed code; flush counters |
| `SessionStart` (async) | count the daily sign-in; show pending goal-completion notices; flush counters |
| `SessionEnd` | final best-effort counter flush in the synchronous hook process, with a detached fallback |

Except for the final `SessionEnd` flush, hooks run in the background (`async: true`), so counting never blocks or slows a turn. The only output hooks ever produce is a `systemMessage` notice when the backend reports a completed daily goal; they never emit `additionalContext`, so nothing is ever added to the model's context.

## Install

```sh
npm install -g @carthagent/codex-rewards
codex-rewards install
codex-rewards login
```

`install` merges four hook entries into `~/.codex/hooks.json` (a backup is written to `hooks.json.bak`; existing hooks are preserved). `login` prints a device activation link — open it, check that the access shown is **Voyages** read/write, and approve.

Codex requires new hooks to be reviewed before they run: start `codex`, open `/hooks`, and trust the `codex-rewards` entries. Re-run this review after upgrading the package, because the hook command path is part of the trusted definition.

Useful commands:

```sh
codex-rewards status      # local counters, cached daily goals, last sync
codex-rewards sync        # flush counters now
codex-rewards uninstall   # remove the hooks
codex-rewards logout      # remove the stored credential
```

For a local or development API, set `CARTHAGENT_CLOUD_URL` or pass `--api-url` to `login`/`sync`. Plain HTTP is rejected except for loopback addresses.

## Optional footer status line

Codex's custom status line is an MCP-ui feature. To show the closest active daily goal in the TUI footer:

```sh
codex mcp add carthagent-voyages -- node "$(which codex-rewards)" statusline
```

Then enable **Custom status line** in `/experimental`, restart the TUI, open `/statusline`, and choose **Carthagent Voyages**. The footer is read-only local state refreshed by Codex roughly once a second; it never triggers network or model calls itself. It links to https://carthagent.xyz/voyages/.

## Data handling

- **Stored locally** under `$XDG_STATE_HOME/carthagent/codex-rewards/` (or `~/.local/state/carthagent/codex-rewards/`; `%LOCALAPPDATA%\carthagent\codex-rewards` on Windows): aggregate counters per account credential and UTC day, the cached goal list, and pending notices. All files are written `0600` with atomic rename and a mkdir lock; nothing is ever written into project directories.
- **Credentials** live in `credentials.json` in the same directory (`0600`). Codex has no credential store for third-party tokens, so the tokens never leave this user-only file. Refresh tokens rotate on use and the file is rewritten each time.
- **Sent to the backend**: only the UTC day and the seven aggregate metric totals, posted to `/v1/voyages/daily-goals/progress` over HTTPS. Never prompts, file contents, diffs, paths, command output, or model traffic.
- Voyages keeps the highest total reported for each metric on your account each day, so retries don't count twice. If one laptop reports 5 test runs and another reports 3 on the same day, Voyages counts 5, not 8.

## Limitations

- Counts are client-reported motivational rewards, not verification. They are small and capped by the Voyages backend.
- Hooks must be trusted in `/hooks` before they run (Codex's security model).
- A turn that changes code counts as one completed task when it stops; turns interrupted before `Stop` fires may not count.
- Codex strips shell exit codes from hook payloads entirely (verified on 0.172.0: passing and failing commands produce identical hook input). Commit counting therefore verifies the repository independently, which means a `git commit` outside the session working directory may be missed.
- Signing in again starts a fresh counter bucket for the new credential. The server keeps the per-day maximum, so already-synced progress is never lost, but small same-day increments after a re-login only count once they exceed what the previous credential already synced.
- Hooks run in the background so counting never blocks a turn. Codex cancels unfinished background hooks when a session ends, so activity in the final fraction of a second of a session can be missed; in practice sessions stay open far longer than the ~100ms hooks need.
- With OpenAI models, file edits use the `apply_patch` tool, which hooks observe directly. Codex editions where the model patches files through shell heredocs bypass tool hooks entirely (Codex intercepts them before the tool layer), so those lines cannot be counted.
- Counters accrued after the last sync of a UTC day are reset at midnight UTC rather than carried over; syncs happen at most every 20 seconds during active use and on session end, so the loss window is small.
- MCP-based editing tools (other servers writing files) are not counted — only Codex's built-in `apply_patch` and shell tools.
