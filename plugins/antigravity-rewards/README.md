# Carthagent Voyages for Antigravity

Passive Voyages rewards counting for Google Antigravity. The plugin watches completed tool use, keeps aggregate local counters, and syncs only daily totals to Carthagent.

## Install

Requires Antigravity CLI or an Antigravity surface with plugin support, plus Node.js on `PATH`.

```sh
agy plugin install https://github.com/B-icy/Carthagent/tree/main/plugins/antigravity-rewards
```

Restart Antigravity, then ask:

```text
Connect Carthagent Voyages
```

Open the verification link, approve the device code, and return to Antigravity. Progress and goals are at <https://carthagent.xyz/voyages/>.

Useful requests:

```text
Show my Carthagent Voyages status
Sync my Carthagent Voyages progress
Disconnect Carthagent Voyages
```

For local development:

```sh
agy plugin install /path/to/Carthagent/plugins/antigravity-rewards
```

## What counts

- One daily sign-in when a session starts.
- Written lines from successful `write_file` calls.
- Changed lines from successful `edit_file` calls.
- Test commands, including test runs that fail.
- `git commit` commands that complete successfully, excluding `--dry-run`.
- One task for a completed agent turn that changed code.

`reviews` and `verified` stay `0`. They are counted only by trusted Carthagent workflows outside this passive integration.

Antigravity `PostToolUse` hooks do not include command output or prior file contents. Counting is therefore passive and best-effort: overwritten files count written lines, while edit calls count differences between the replacement and target arguments.

## Data handling

Counters and the device credential are stored locally outside the workspace under the user's state directory (`$XDG_STATE_HOME/carthagent/antigravity-rewards/`, or `%LOCALAPPDATA%\carthagent\antigravity-rewards` on Windows). Files are written `0600` with atomic rename and a cross-process lock. Set `CARTHAGENT_ANTIGRAVITY_REWARDS_HOME` to override that directory for development.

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

Voyages keeps the highest total reported for each metric on your account each day, so retries don't count twice. If one laptop reports 5 test runs and another reports 3 on the same day, Voyages counts 5, not 8. Hook payloads are processed in memory; prompts, file contents, diffs, paths, and command output are not persisted or sent. The plugin does not make model requests. HTTPS is required except for loopback development API URLs.

## Feedback and limitations

Use the plugin's MCP tools for connection and progress status. Antigravity hook output has no passive UI-only notification channel, so completed goals are not injected into the model conversation; they appear in `status` after sync.

Counters recorded after the final sync of a UTC day reset at midnight rather than carrying over. Active sessions normally sync within 20 seconds and at stop.

The MCP connection tools are the supported interface. Direct script use is intended for development and automation.
