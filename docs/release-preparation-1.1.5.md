# Release preparation: Carthagent 1.1.5

This is preparation only. No tag, GitHub release, asset upload, npm publication
or control-plane update is authorized or performed by this change.

## Scope

Includes the changes since 1.1.4 through
[#383](https://github.com/B-icy/Carthagent/pull/383): daily Voyages sign-in
counting across `ctg` and every official rewards plugin, the passive Devin
rewards plugin, OpenCode Cloud credential discovery, terminal UI fixes,
security hardening, and staged native runtime upstream patches v30 through v33
plus the v34-v38 prebuild repairs.
See [draft release notes](release-notes-1.1.5.md).

The root package and both root lockfile versions become 1.1.5. Private plugin
package versions remain independent. The runtime manifest's `releaseVersion`
also becomes 1.1.5 because the resolver requires it to match the installed
package.

## Dependency audit

The fresh audit reports 23 moderate, 1 high and 0 critical advisories. The
remaining high finding is upstream `tar` reached through `pacote`/`node-gyp`;
tar 8 is not compatible with their stream-based tar 7 usage, so there is no
safe local override yet. The moderate findings are mostly transitive
glob/minimatch/seroval advisories and have not been suppressed. This is an
audit snapshot, not a claim of a vulnerability-free release.

## Runtime identity

The build recipe and prebuild workflow select combined patch v38, SHA-256
`b3775c7d7621480ed7a48beee086e7ecb03187dbfaf0a26b5845c6aa300e8f90`. It carries
upstream OpenCode fixes staged in v30 through v33 plus the v34-v38 prebuild
repairs. The checked-in asset manifest
still contains the verified 1.1.4 artifact digests until the exact 1.1.5
five-platform candidate is built and independently verified.

Do not bypass the manifest version check, reuse 1.1.4 asset URLs, weaken the
resolver, or point the new package at an old release to make CI pass.

## Expected CI blocker

The Linux native-host and installed-package jobs can fail while acquiring the
owned runtime because the v1.1.5 release and assets have not been staged.
Ordinary lint, build and unit-test success does not clear this final-artifact
blocker. Keep this preparation change unmerged until the approved artifact
sequence and acceptance gates are complete.

## Remaining release gates

- [ ] Run the five-platform owned-runtime prebuild for the reviewed v38 recipe
      and inspect the generated candidate manifest and provenance.
- [ ] Promote the exact candidate manifest into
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
