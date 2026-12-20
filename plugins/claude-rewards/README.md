# Carthagent Voyages for Claude Code

Passive Voyages rewards counting for stock Claude Code. The plugin watches completed tool use, keeps aggregate local counters, and syncs only daily totals to Carthagent.

## Install

Requires Claude Code 2.1.287 or later.

```sh
claude plugin marketplace add B-icy/Carthagent
claude plugin install carthagent-voyages@carthagent
```

Start Claude Code, then run:

```text
/carthagent-voyages auth
```

Open the verification link, approve the device code, and return to Claude Code. Progress and goals are at <https://carthagent.xyz/voyages/>.

Useful commands:

```text
/carthagent-voyages status
/carthagent-voyages disconnect
```

For local development, start Claude Code with `--plugin-dir /path/to/Carthagent/plugins/claude-rewards`. Session-only `--plugin-dir` loads are not installed plugins, so Claude Code cannot persist the device credential for them; use the marketplace install for normal use.

## What counts

- Changed lines from successful `Write`, `Edit`, `MultiEdit`, and recognized patch tools.
- One daily sign-in when a session starts.
- Test commands, including test runs that fail.
- `git commit` commands that exit successfully, excluding `--dry-run`.
- One task for a completed assistant turn that changed code. If Claude Code ends before the turn completes, a changed session is counted once at session end.

`reviews` and `verified` stay `0`. They are counted only by trusted Carthagent workflows outside this passive integration.

## Data handling

The plugin stores counters locally in Claude Code's plugin store, keyed by credential session and UTC day. Store writes use Claude Code's versioned atomic store when the host provides it, and plain store writes on releases whose store is not versioned. Device tokens are declared as sensitive plugin configuration and stored by Claude Code's credential storage, not in project files. Refresh tokens rotate; the plugin writes rotated credentials back through Claude Code's plugin configuration.

The only progress payload sent to `https://api.carthagent.xyz` is:

```json
{
  "day": "YYYY-MM-DD",
  "metrics": {
    "lines": 0,
    "tests": 0,
    "reviews": 0,
    "commits": 0,
    "tasks": 0,
    "verified": 0,
    "signins": 0
  }
}
```

Voyages keeps the highest total reported for each metric on your account each day, so retries don't count twice. If one laptop reports 5 test runs and another reports 3 on the same day, Voyages counts 5, not 8. The plugin does not read prompts, send file contents, diffs, paths, command output, or make model requests. File text read before an edit is used only in memory to calculate a line count. HTTPS is required except for loopback development API URLs.

## Feedback and limitations

A compact status line shows the closest active daily goal. When the sync response reports a newly completed goal, the plugin sends a lightweight notification and includes the Voyages link.

Claude Code tool results do not expose a portable patch object for every editing tool, so exact line counts are calculated from successful edit inputs and the prior file text when available. Very large files or unreadable prior states can be undercounted. Counting is passive and best-effort; the server remains the authority for awarded goals.
