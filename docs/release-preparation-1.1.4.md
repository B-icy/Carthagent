# Release preparation: Carthagent 1.1.4

This is preparation only. No tag, GitHub release, asset upload, npm publication
or control-plane update is authorized or performed by this change.

## Scope

Includes the changes since 1.1.3 through
[#336](https://github.com/B-icy/Carthagent/pull/336): passive Voyages rewards
integrations for stock OpenCode, Pi, Claude Code, Codex CLI and Google
Antigravity; stock OpenCode and Pi Cloud provider plugins; npm package
publishing support; the November reliability, evaluation and dependency work;
and staged native runtime upstream patches v22 through v29. See
[draft release notes](release-notes-1.1.4.md).

The root package and both root lockfile versions become 1.1.4. Private plugin
package versions remain independent. The runtime manifest's `releaseVersion`
also becomes 1.1.4 because the resolver requires it to match the installed
package.

## Dependency audit

The refreshed lockfile fixes the critical `cross-spawn` finding and the `ws`
finding, and raises `tar` from 7.5.22 to 7.5.24. The fresh audit reports
23 moderate, 1 high and 0 critical advisories. The remaining high finding is
upstream `tar` reached through `pacote`/`node-gyp`; tar 8 is not compatible
with their stream-based tar 7 usage, so there is no safe local override yet.
The moderate findings are mostly transitive glob/minimatch/seroval advisories
and have not been suppressed. This is an audit snapshot, not a claim of a
vulnerability-free release.

## Runtime identity

The build recipe and prebuild workflow select combined patch v29, SHA-256
`424eb96b1f03f1dc61c108e26d122716d3174e5db8e559538831792e82e00310`. It carries
23 upstream OpenCode fixes staged in v22 through v29. The corrected
five-platform prebuild
[run 47277048632](https://github.com/B-icy/Carthagent/actions/runs/47277048632)
succeeded at source `e7dd97f9ec38a6c3c33e886f3a576e387ceed69e` and produced
`ctg-runtime-candidate-1.1.4` with matching provenance. The candidate file set,
archive checksums, build records, executable digests, source revision, lockfile
digest and patch digest were independently verified.

The checked-in asset manifest is now a byte-for-byte copy of that candidate
manifest, whose SHA-256 is
`f49f4920e73a557b4a400a399d938d3aab17eb6a96cefff57220ed9a61111be4`.
`CTG_RUNTIME_PATCH_SHA256` and the runtime-pin regression tests are promoted in
the same change. The release assets themselves still have not been uploaded or
published.

Do not bypass the manifest version check, reuse 1.1.3 asset URLs, weaken the
resolver, or point the new package at an old release to make CI pass.

## First prebuild validation failure

The first correctly scoped five-platform prebuild,
[run 47272301166](https://github.com/B-icy/Carthagent/actions/runs/47272301166)
at source `1b36621634bd77b5b3e0b315c6dd51c8e8b7f956`, passed Windows and Linux
ARM64 but failed validation before candidate assembly. Both macOS jobs used the
runner images' default Bash 3.2, which cannot correctly execute several modern
Bash scanner fixtures, and Linux x64 hit a five-second cold-start timeout in one
legacy PowerShell substitution test even though the same suite passes locally
with PowerShell 7.5.4.

The recipe now installs current Bash for macOS prebuilds and allows 30 seconds
per `tool-shell` test for hosted-runner shell startup. No scanner assertion was
removed or changed. Corrected run 47277048632 then passed all five platforms
and assembled the verified candidate.

## Confirmed CI blocker

The Linux native-host and installed-package jobs in
[the original preparation CI run](https://github.com/B-icy/Carthagent/actions/runs/45520429517)
failed while acquiring the owned runtime, with
`The exact Carthagent runtime release was not found.` The v1.1.4 release and
assets have not been staged. Ordinary lint, build and unit-test success does not
clear this final-artifact blocker. Keep this PR draft until the approved
artifact sequence and acceptance gates are complete.

## Remaining release gates

- [x] Run the five-platform owned-runtime prebuild for the reviewed v29 recipe
      and inspect the generated candidate manifest and provenance.
- [x] Promote the exact candidate manifest into
      `lib/opencode/runtime-release.json`; update `CTG_RUNTIME_PATCH_SHA256`
      and the runtime-pin regression tests in the same commit.
- [ ] Review this preparation PR and its checks.
- [ ] Follow the approved main/tag ancestry and draft-asset sequence in
      [the owned-runtime release procedure](opencode-owned-runtime.md).
- [ ] Run the full installed-package gate against the exact final artifacts,
      with the owned runtime required and no narrowed probes.
- [ ] Complete draft acceptance and obtain release-owner approval before
      publishing the GitHub release.
- [ ] Run the post-publication Release workflow, including its anonymous
      runtime acquisition gate, npm publication and update-manifest publication.
- [ ] Confirm release health succeeds after both publish jobs finish.
- [ ] Replace draft wording and update current-stable documentation only when
      publication has actually completed.

Local package/version checks and ordinary CI are not substitutes for these
final-artifact gates. No fresh interactive UI approval or paid model evaluation
is claimed by this documentation and version-only change.
