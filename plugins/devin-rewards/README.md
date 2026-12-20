# Carthagent Voyages for Devin

Passive Voyages rewards for Devin sessions. The plugin counts coding activity only; it does not add a model provider, meter model tokens, or track cost or value.

## Install

Requires Node.js on `PATH` or in the standard `~/.nvm/versions/node/` location. The launcher uses POSIX `sh`; on native Windows, use an environment where Git Bash or another `sh` is available.

```sh
devin plugins install B-icy/Carthagent#plugins/devin-rewards
```

Restart or start a Devin session, then ask:

```text
Connect Carthagent Voyages
```

Open the verification link, approve the device code, and return to Devin. Progress and goals are at <https://carthagent.xyz/voyages/>.

Useful requests:

```text
Show my Carthagent Voyages status
Sync my Carthagent Voyages progress
Disconnect Carthagent Voyages
```

For local development:

```sh
devin plugins install --local /path/to/Carthagent/plugins/devin-rewards
```

## What counts

- One daily sign-in when a session starts.
- Written lines from successful `write` calls.
- Changed lines from successful `edit` and multi-edit calls.
- Test commands, including test runs that fail.
- `git commit` commands that complete successfully, excluding `--dry-run`.
- One task for a completed turn that changed code.

`reviews` and `verified` stay `0`. They are counted only by trusted Carthagent workflows outside this passive integration.

Devin hook payloads do not include prior file contents. Counting is passive and best-effort: writes count written lines, while edits count differences between the replacement and target arguments.

## Data handling

Counters and the device credential are stored outside the workspace. Counters are machine-local cumulative totals, so reconnecting the plugin does not restart the day's count; if different Carthagent accounts use the same machine, the machine total can carry over between them. Devin plugin data is per device, so a fresh Devin cloud machine starts disconnected and needs its own device approval. The plugin uses Devin's `PLUGIN_DATA` directory when available, otherwise `$XDG_STATE_HOME/carthagent/devin-rewards/` (`%LOCALAPPDATA%\carthagent\devin-rewards` on Windows). Set `CARTHAGENT_DEVIN_REWARDS_HOME` to override that directory.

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

Voyages keeps the highest total reported for each metric on your account each day, so retries don't count twice. If one laptop reports 5 test runs and another reports 3 on the same day, Voyages counts 5, not 8. Hook payloads are processed in memory; prompts, file contents, diffs, paths, command output, token usage, and cost data are not persisted or sent. HTTPS is required except for loopback development API URLs.
