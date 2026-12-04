# Carthagent 1.1.4

Draft notes for the next stable update to 1.1.3. This release is not published
yet. Once published, `ctg update` on the stable channel will install it.
No profile, sign-in or session migration is planned.

## Voyages rewards for other coding agents

- New passive Voyages rewards integrations for stock OpenCode, Pi, Claude Code,
  Codex CLI and Google Antigravity. They count everyday coding activity locally
  and sync only aggregate UTC daily totals after device authorization.
  ([#337](https://github.com/B-icy/Carthagent/pull/337),
  [#340](https://github.com/B-icy/Carthagent/pull/340),
  [#341](https://github.com/B-icy/Carthagent/pull/341),
  [#342](https://github.com/B-icy/Carthagent/pull/342),
  [#364](https://github.com/B-icy/Carthagent/pull/364))
- Counted activity includes changed lines, test runs, successful commits and
  completed coding tasks. Prompts, file contents, diffs, command output and
  model traffic are not sent. Reviews and verified delivery rewards still
  require the trusted `ctg` workflow.
- OpenCode and Pi show passive goal progress and completion feedback. Pi groups
  goals completed by the same sync into one notification.
  ([#339](https://github.com/B-icy/Carthagent/pull/339),
  [#357](https://github.com/B-icy/Carthagent/pull/357))
- Rewards fixes cover current stock OpenCode shell results, Claude Code stores
  without versioned entries, Codex's saved API URL and Codex hooks on Windows.
  ([#347](https://github.com/B-icy/Carthagent/pull/347),
  [#356](https://github.com/B-icy/Carthagent/pull/356),
  [#358](https://github.com/B-icy/Carthagent/pull/358),
  [#361](https://github.com/B-icy/Carthagent/pull/361))

## Carthagent Cloud plugins

- New stock OpenCode and Pi Cloud provider plugins connect with scoped device
  authorization, rotating OAuth credentials and dynamic managed-model discovery.
  ([#345](https://github.com/B-icy/Carthagent/pull/345),
  [#346](https://github.com/B-icy/Carthagent/pull/346))
- The Cloud and rewards packages are independently installable npm artifacts,
  with a manual publishing workflow and corrected OpenCode install guidance.
  ([#348](https://github.com/B-icy/Carthagent/pull/348),
  [#351](https://github.com/B-icy/Carthagent/pull/351),
  [#352](https://github.com/B-icy/Carthagent/pull/352),
  [#354](https://github.com/B-icy/Carthagent/pull/354),
  [#360](https://github.com/B-icy/Carthagent/pull/360))

## Runtime

- The candidate build recipe now selects combined runtime patch v29. It carries
  23 upstream OpenCode fixes staged in v22 through v29. This is a runtime
  candidate until the five-platform prebuild, exact artifact verification and
  draft acceptance complete; the published pin is promoted only with the final
  verified manifest.
  ([#327](https://github.com/B-icy/Carthagent/pull/327),
  [#329](https://github.com/B-icy/Carthagent/pull/329),
  [#330](https://github.com/B-icy/Carthagent/pull/330),
  [#331](https://github.com/B-icy/Carthagent/pull/331),
  [#338](https://github.com/B-icy/Carthagent/pull/338),
  [#349](https://github.com/B-icy/Carthagent/pull/349),
  [#355](https://github.com/B-icy/Carthagent/pull/355),
  [#363](https://github.com/B-icy/Carthagent/pull/363))
- Runtime assets are tied to each release version. First launch may download
  and verify the 1.1.4 runtime even if 1.1.3 is already cached.

## Fixes

- CLI session titles no longer split an emoji or another supplementary Unicode
  character at the 80-UTF-16-code-unit title limit. This applies to interactive,
  Ship and headless session creation.
  ([#318](https://github.com/B-icy/Carthagent/pull/318))
- Ship explains that plan artifacts are source, test, config and documentation
  roots, not generated directories such as `dist`. Individual generated files
  belong in outputs. Review guidance now spells out the capture ID, coverage,
  observed probes, explicit findings and limitations, and the returned finding
  IDs needed for resolutions. Verification gates are unchanged.
  ([#306](https://github.com/B-icy/Carthagent/pull/306))

## Diagnostics and reliability

- `ctg flags` lists feature flags, their state and the source of each decision.
  `--json` produces machine-readable output. Set `CTG_FLAG_<NAME>=on|off` or
  use `~/.carthagent/flags.json`. The native login dialog reads the same user
  settings despite running under a private runtime home directory.
- The `advanced-auth` flag exposes the Experiential API key option in the
  Carthagent Cloud login dialog. It defaults off; the existing
  `CARTHAGENT_ADVANCED_AUTH=1` switch still works.
- Uncaught CLI crashes save a local report. `ctg doctor` shows a recent-crash
  warning and a prefilled issue link; `ctg doctor --crash-report` prints the
  latest report. Reports are not uploaded automatically. Set
  `CTG_CRASH_REPORTS=0` to disable them. Review report contents before sharing.
- `CTG_LOG_LEVEL`, `CTG_LOG_FORMAT=json` and `CTG_LOG_FILE` control diagnostic
  logging. Logs go to stderr or a file, never stdout. Known secret patterns are
  redacted, but this is not a guarantee that every secret format is removed.
  `CARTHAGENT_DEBUG` now also enables debug logging.
- Update checks, runtime metadata requests and runtime downloads retry transient
  failures within the caller's existing time limit. Read-only requests use
  backoff; a per-host circuit breaker temporarily pauses repeated failures.
  Sign-in, billing, model calls and other POST requests are unchanged.
- Dashboard update-check failures and server errors now produce diagnostic logs.

These changes are included in
[#319](https://github.com/B-icy/Carthagent/pull/319).

## Evaluation reports

- Evaluation and benchmark reports count observed nested Code Mode operations
  and retain per-tool failures as `toolErrors`.
- Event fallback preserves observed calls after interruption or transcript-fetch
  failure. Tool IDs are scoped to each assistant message so reused provider IDs
  do not collapse separate calls.
- Input-only streaming is not counted as execution. A nested finish without an
  attributable result stays unknown rather than being reported as verified.

These are accounting fixes, not evidence of improved task success, speed or
cost. ([#305](https://github.com/B-icy/Carthagent/pull/305))

## For contributors

- Prettier formatting, stricter ESLint rules and checks for architecture,
  duplication, debt markers, unused dependencies and workspace dependency drift.
  Existing lint violations are baselined; new ones fail.
- Coverage thresholds, JUnit results, test and build timing budgets, test
  listing, profiling and credential-free QA smoke checks.
- Dashboard and Cloud OpenAPI specs, generated API documentation, `AGENTS.md`,
  a dev container and opt-in Git hooks (`npm run hooks:install`).
- Dependabot cooldowns, issue and PR templates, CODEOWNERS, release-note
  automation, CI alerts and release health monitoring.
- The post-publish health check waits for both npm and the update manifest.
  Automatic Droid review skips forks and runs without an available API key.
  Enabling it requires a `FACTORY_API_KEY` secret and the required Factory setup.

## Dependency updates

- Express 5.3.0, with the locked `body-parser` updated to 2.4.0 to fix a
  high-severity compressed-request denial of service. The lockfile also updates
  `qs` to 6.17.1.
  ([#323](https://github.com/B-icy/Carthagent/pull/323))
- jsdom 31.0.0, with DOM checks now rejecting incomplete document parsing
  instead of reporting success against only the first part of a page. Explicit
  static inspection remains available through `runScripts:false`.
  ([#324](https://github.com/B-icy/Carthagent/pull/324))
- string-width 9.0.0 for the native Voyages rail.
  ([#325](https://github.com/B-icy/Carthagent/pull/325),
  [#335](https://github.com/B-icy/Carthagent/pull/335))
- jsdom 31.0.1 and knip 6.48.0.
  ([#336](https://github.com/B-icy/Carthagent/pull/336),
  [#333](https://github.com/B-icy/Carthagent/pull/333))
- Locked `cross-spawn`, `tar` and `ws` patch updates address newly published
  audit findings where compatible fixes exist.
- Compatible lint tooling and GitHub Actions updates. Release-checkout
  regressions still enforce the checked commit, ancestry and credential rules
  without hardcoding the checkout action's version.
  ([#320](https://github.com/B-icy/Carthagent/pull/320),
  [#321](https://github.com/B-icy/Carthagent/pull/321))

The proposed TypeScript 7 update was deferred because its compiler API is not
supported by the lint tooling. The supported TypeScript 5 compiler remains.
([#322](https://github.com/B-icy/Carthagent/pull/322))

"Verified" means the declared required checks passed against the current code.
It is not independent proof of task completeness or freedom from bugs. See the
[release preparation checklist](release-preparation-1.1.4.md) for pending
final-artifact and platform acceptance.
