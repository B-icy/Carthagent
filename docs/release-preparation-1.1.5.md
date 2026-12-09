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
`b3775c7d7621480ed7a48beee086e7ecb03187dbfaf0a26b5845c6aa300e8f90`. It carries upstream OpenCode fixes staged in v30 through v33 plus
the v34-v38 prebuild repairs. The five-platform prebuild
[run 48405959859](https://github.com/B-icy/Carthagent/actions/runs/48405959859)
succeeded at source `4e736f91fb4ccecb24d76d95dcdfca7db58ac493` and produced
`ctg-runtime-candidate-1.1.5` with matching provenance. The candidate file set,
archive checksums, build records, executable digests, source revision, lockfile
digest and patch digest were independently verified.

The checked-in asset manifest is now a byte-for-byte copy of that candidate
manifest, whose SHA-256 is
`2df64948b29b92d3a50deec75f44474cd6777657fc32e5ac478004e7f4b9f7f6`.
`CTG_RUNTIME_PATCH_SHA256` and the runtime-pin regression tests are promoted in
the same change. The release assets themselves still have not been uploaded or
published.

Do not bypass the manifest version check, reuse 1.1.4 asset URLs, weaken the
resolver, or point the new package at an old release to make CI pass.

## Prebuild repair iterations

Run 48362599839 (v33) exposed Windows service-contender cleanup, hosted
PowerShell cold-start, scroll restore, bordered-dialog sizing, shell-status
wrapping, diff-help clipping and redesigned-picker test failures. Run
48370443754 (v34) passed Linux x64/ARM64 but exposed Windows server/client
path-style confusion in the folder picker. Run 48375516650 (v35) passed Linux
x64/ARM64 and macOS ARM before cancellation but exposed rooted-path handling in
Windows-server folder-browser unit tests. Run 48381498287 (v36)
improved Windows from 24 failures to 8 before cancellation; those 8 were
fixture path-style inconsistencies rather than additional product failures. The
v37 repair keeps the v36 server-location-owned path semantics and makes the
fixtures consistent with their simulated server namespaces. Run
48385331709 (v37) then exposed exactly two Windows new-session timeouts caused
by the remaining host-working-directory/server-namespace mismatch; v38 maps
that bootstrap path into the fake server namespace. No runtime assertion was
removed to make these builds pass.

## Expected CI blocker

The Linux native-host and installed-package jobs can fail while acquiring the
owned runtime because the v1.1.5 release and assets have not been staged.
Ordinary lint, build and unit-test success does not clear this final-artifact
blocker. Keep this preparation change unmerged until the approved artifact
sequence and acceptance gates are complete.

## Remaining release gates

- [x] Run the five-platform owned-runtime prebuild for the reviewed v38 recipe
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
