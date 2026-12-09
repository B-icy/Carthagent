# Carthagent 1.1.5

Draft notes for the next stable update to 1.1.4. This release is not published
yet. Once published, `ctg update` on the stable channel will install it.
No profile, sign-in or session migration is planned.

## Voyages daily sign-ins

- `/quests` now starts with a fixed once-per-UTC-day **Sign in today** goal
  beside the three rotating work goals. It pays 5 coins and 25 XP and never
  scales into a bigger or stretch quota.
- Starting or resuming a supported coding-agent session counts the sign-in in
  `ctg`, OpenCode, Pi, Claude Code, Codex CLI, Google Antigravity and Devin.
  Restarted or reconnected plugins retry a waiting sign-in sync, and a
  long-lived `ctg` service counts again after UTC midnight.
  ([#383](https://github.com/B-icy/Carthagent/pull/383))
- The companion backend change is required before connected clients can receive
  the reward. Older `ctg` builds can fail to render the daily-goals panel when
  the backend returns the new metric; update to 1.1.5 before relying on the new
  daily slate.

## Devin rewards

- New passive Voyages rewards plugin for Devin sessions. It counts written or
  edited lines, test commands, successful commits and completed coding tasks,
  and syncs only aggregate UTC daily totals after device authorization.
  Prompts, file contents, diffs, command output, token usage and cost data are
  not sent. Reviews and verified delivery rewards still require the trusted
  `ctg` workflow.
  ([#370](https://github.com/B-icy/Carthagent/pull/370))

## Runtime

- The candidate build recipe selects combined runtime patch v38. It carries
  upstream OpenCode fixes staged in v30 through v33 plus the v34-v38
  prebuild repairs, including shell working directory handling, startup-failure reporting, session resume ordering,
  project configuration loading, single-line file mentions, Google credential
  discovery, parallel tool-call guidance, Workers AI empty assistant content,
  Copilot PDF capability advertising and payload-too-large recovery.
  ([#372](https://github.com/B-icy/Carthagent/pull/372),
  [#373](https://github.com/B-icy/Carthagent/pull/373),
  [#374](https://github.com/B-icy/Carthagent/pull/374),
  [#381](https://github.com/B-icy/Carthagent/pull/381))
- Runtime assets are tied to each release version. First launch may download
  and verify the 1.1.5 runtime even if 1.1.4 is already cached. This is a
  runtime candidate until the five-platform prebuild, exact artifact
  verification and draft acceptance complete; the published pin is promoted
  only with the final verified manifest.

## Plugin reliability

- The OpenCode Cloud provider discovers credentials shared by another local
  OpenCode process and retries incomplete managed-model catalog publication.
  ([#380](https://github.com/B-icy/Carthagent/pull/380))
- The Claude Code rewards plugin test hook supports stable plugin stores. This
  is test-support coverage for the shipping plugin, not a behavior change.
  ([#379](https://github.com/B-icy/Carthagent/pull/379))

## Terminal UI

- Folder setup and new-session pickers use one flow, upgrade popups are less
  intrusive, Voyages tab highlighting follows the active view, slash commands
  submit with one Enter, resume scroll behavior is corrected, and Ship framing
  is hidden where it does not apply.
  ([#373](https://github.com/B-icy/Carthagent/pull/373))

## Security and contributor tooling

- GitHub Actions are pinned to commit SHAs.
  ([#368](https://github.com/B-icy/Carthagent/pull/368))
- Ship credential writes and Cloud gateway request fields have stricter
  validation and filesystem permissions.
  ([#369](https://github.com/B-icy/Carthagent/pull/369))

**Full changelog**: https://github.com/B-icy/Carthagent/compare/v1.1.4...v1.1.5
