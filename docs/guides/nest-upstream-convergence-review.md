# Nest upstream convergence: dated evidence and execution handoff

First reviewed **30 November 2026** for [#646](https://github.com/anarchitects/anarchitecture-plugins/issues/646),
[#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) and
[#661](https://github.com/anarchitects/anarchitecture-plugins/issues/661).
Executor: Codex at Johan's request. Capability owner and technical reviewer: Johan.
The [existing ADR](../adr/adr-nest-nx-workspace-integration.md) was accepted by
Johan as target architecture and convergence direction on 30 November 2026
([approval record](https://github.com/anarchitects/anarchitecture-plugins/pull/662#issuecomment-7281028014));
the [capability guide](nest-nx-workspace-integration.md#upstream-convergence-amendment--30-november-2026)
contains dispositions, retirement gates R1–R6, execution focus and comparative proof.

## Nx 24.2.1 release comparison

**31 December 2026.** The [C01–C16 recommendations](nest-nx-workspace-integration.md#capability-recommendations-for-nx-2421)
retain four capabilities locally, reuse eight existing integrations and
identify four areas for upstream contribution. See the [proposed #646 priorities](nest-nx-workspace-integration.md#next-steps-for-646)
for the cache failures and generator limits that matter next.

**30 December 2026 · #660.** Keep the native Nest integration for discovery,
build and start. The official package accepts Nest 12 on the two newer Nx
versions below, but still generates an Nx Node app with Webpack. A consumer
upgrading Nx can evaluate that change independently of switching generators,
renaming targets or migrating an existing application.

The [three-way runtime comparison](../audits/nest-660-nx-24-2-1/README.md)
confirmed that both Nx routes can restore a runnable app locally. In the
generated Webpack project, an inherited TypeScript change left the task hash
unchanged. A cached HTTP 200 hid a fresh HTTP 500. Adding the shared config
to the inferred inputs fixed the discrepancy. The native plugin included
that file automatically. Compare task inputs alongside generator output
before adopting a different build owner.

### Did the mixed workspace upgrade change who builds the backend?

**31 December 2026.** [The same consumer before and after the upgrade](../audits/nest-660-consumer-ci-cache/README.md#mixed-workspace-after-the-nx-2421-upgrade)
kept `@anarchitects/nest` 0.1.2 and its custom target names. Both main
runs passed the script-owned backend build. Neither scheduled the
cacheable `compile`. The two graphs support a direct substitution while
preserving the other six tasks. On the new lock, the [local comparison](../audits/nest-660-consumer-ci-cache/README.md#build-equivalence-and-invalidation)
matched all 57 build files across both routes. A service edit forced
execution and changed only the corresponding JavaScript. The consumer
still owns CI routing. Remote replay remains unverified.

### What changes when the app selects another compiler or HTTP adapter?

**31 December 2026.** The [compiler and adapter comparison](../audits/nest-660-compilers-adapters/README.md)
verified all three explicit adapters with TSC in ESM and CommonJS. Keep
platform selection independent of the builder. Standalone SWC preserved
injection even with TypeScript decorator metadata disabled, but accepted
a type error until the build included `--type-check`. Nest CLI rejected
Webpack for ESM and warned about deprecation for CommonJS.

Retain the native build and start commands. Include optional compiler
dependencies in the cache comparison. Both SWC and Nest Webpack restored
successful builds after required tools disappeared. The [lockfile control](../audits/nest-660-compilers-adapters/README.md#when-a-cache-hit-hides-a-missing-tool)
made both failures visible without changing task ownership.

### Does Nx Rspack replace the native builder?

Keep the native builder for Nest members. In the [matched Rspack comparison](../audits/nest-660-rspack-members/README.md),
both integrations used Rspack 2.3.7. Registering `@nx/rspack/plugin` without
a scope also matched the Nest owner's config and changed its build command.
An explicit worker bundle could coexist with native targets after scoping
discovery and separating outputs. It needed its own module format, dependency
inputs and type-checking strategy. Treat this as a consumer choice.

### Can Nx own lint and tests without changing Nest defaults?

Yes, for the [mixed workspace's existing scripts](../audits/nest-660-consumer-ci-cache/README.md#unit-and-lint-checks).
Adding Nx cache metadata preserved the 54 unit tests and the read-only,
type-aware lint check. When configuration moved outside the app in a
separate control, both tasks replayed stale successes until their inputs
included the [shared settings](../audits/nest-660-consumer-ci-cache/README.md#shared-settings-can-hide-failures).

Nx scheduled the native scripts. In the [tooling comparison](../audits/nest-660-tooling/README.md),
distinct target names exposed what each inferred command actually checked.
Nx Oxlint needed type-aware arguments and explicit source and test paths.
A separate shared Prettier check needed the root policy as an input.
[Oxfmt](../audits/nest-660-tooling/README.md#oxfmt-versus-prettier) worked
through Nx's existing formatter support. Its default line width caused
the native Prettier script to undo a change in the HTTP test.
Vitest needed the app's coverage output, and Jest needed VM modules even
after it found the hoisted executable.

Retain the native defaults. Reuse the Nx integrations where selected and
verified. The published ESLint and Vitest selectors both rejected Nx 24.2.1
even with the corresponding plugins installed. Keep the direct integration
results separate from [generator compatibility](../audits/nest-660-tooling/README.md#what-can-a-consumer-select)
when deciding whether to widen those checks.

### Can an independent library be reused unchanged?

Check the package's public exports and preserve its builder. In the
[library comparison](../audits/nest-660-library-delivery/README.md),
both generators produced source entry points that failed direct Node
imports. Repeating the official generator also replaced a customized
index and duplicated a TypeScript solution reference. The Anarchitects
generator rejected the occupied destination without writing.

Retain the independent library guard and reuse Nx task ordering for
built libraries. All three builds restored after a transitive change
was reverted. Check a packed consumer separately to catch dependencies
that the workspace supplied implicitly.

### Which releases can be compared?

| Released package                       | Published contract                                                         | Use in the comparison                                                                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@nx/nest@24.0.7`                      | Both Nest common and core require `>=10.0.0 <12.0.0`                       | Exclude this combination from a Nest 12 runtime comparison. Preserve the earlier native consumer baseline.                                          |
| `@nx/nest@24.1.1`                      | Both peers allow `>=10.0.0 <13.0.0`                                        | Keep the [existing consumer results](nest-nx-workspace-integration.md#published-capability-assessment--9-december-2026) on their recorded versions. |
| `@nx/nest@24.2.1`                      | Same Nest range. Devkit, JS and Node dependencies move together to 24.2.1. | Tested the generated Node and Webpack app in a separate workspace with aligned Nx packages.                                                         |
| `@anarchitects/nest@0.1.2` and `0.2.0` | Nx and Devkit `>=23.2.0 <25`, Nest CLI `>=12.0.0 <13`                      | Keep 0.1.2 for the host-only upgrade control. Compare the published 0.2.0 separately from that control and from the repository candidate.           |

[PR #801](https://github.com/anarchitects/anarchitecture-plugins/pull/801)
upgraded the Plugins workspace to Nx 24.2.1. The
[packed library consumer](../../packages/nest-e2e/src/packed-library-consumer.ts)
still selects Nx 24.0.1 and the
[transitive declarations fixture](../../packages/nest-e2e/src/nest-scenarios/transitive-declarations.spec.ts)
selects 24.1.1. Count each result against its installed host.

### What changed in the published files?

The official 24.1.1 and 24.2.1 archives have the same 128 paths. Comparing
SHA-256 for each unpacked entry found five changes under `package/`.

| File                                                       | Effect to check                                                                                                                                                                                       |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                                             | The three updated Nx dependencies can change behavior even where generator files match.                                                                                                               |
| `dist/src/generators/library/lib/add-exports-to-barrel.js` | Explicit errors for an unreadable index or a missing export statement. Check the existing index and the failed generation's file changes.                                                             |
| `dist/src/generators/library/schema.d.ts`                  | The TypeScript declaration makes `prefix` optional. The JSON schema is unchanged. Check typed callers separately from CLI defaults.                                                                   |
| `dist/src/generators/utils/normalize-options.js`           | Path clearing uses `Object.assign`. Verify nested paths and custom directories in the generator replay.                                                                                               |
| `dist/src/migrations/update-24-1-0/upgrade-to-nest-12.js`  | A null file read falls back to empty text before trimming. This remains a framework upgrade, separate from [lifecycle conversion](https://github.com/anarchitects/anarchitecture-plugins/issues/558). |

All three official archives delegate to `@nx/node` in
`dist/src/generators/application/application.js` and select Webpack in
`lib/normalize-options.js` beside it. None exports a native discovery plugin.
Both Anarchitects archives expose `./plugin` and match `**/nest-cli.json`
through `createNodes` and its `createNodesV2` alias. Keep
[inference #35551](https://github.com/nrwl/nx/pull/35551) and
[bundler selection #36881](https://github.com/nrwl/nx/pull/36881) separate
from the published comparison. Both proposals were open on the review date.

For delivery, the Nx Node target factory matched byte for byte. The Nx JS
prune and copy executors and the Nx Yarn parser changed. In 24.2.1,
`pruneLockfileExecutor` still generates the pruned output before rewriting
workspace specifiers. The Yarn parser still consults the app's package
manager when formatting root dependency ranges. The
[24.2.1 delivery check](../audits/nest-660-library-delivery/README.md#what-the-copied-artifact-contains)
reproduced [nrwl/nx#38297](https://github.com/nrwl/nx/issues/38297)
even with the app package manager declared and dependency versions aligned.
The copied tree also contained source and test files excluded from the
tarball. Defer this delivery route. After an upstream fix, repeat the
[original-output checks](#standalone-results-and-next-check) before adoption.

### Archive identities

Each download matched npm's SHA-512 integrity value. These are SHA-256
digests of the compressed archives. The [24.1.1 toolchain and native 0.2.0
digests](#published-packages) matched the earlier review.

| Archive                                                                                    | SHA-256                                                            |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| [@nx/nest 24.0.7](https://registry.npmjs.org/@nx/nest/-/nest-24.0.7.tgz)                   | `26b9e1ad08132cfc05c08545373bc1417a87ae3fa605e20be316f7d190301466` |
| [@anarchitects/nest 0.1.2](https://registry.npmjs.org/@anarchitects/nest/-/nest-0.1.2.tgz) | `d8ea4552d8adf6dfee0f1bc2029516a294af8c38b398ca72e9bf1aabe6edfbcc` |
| [nx 24.2.1](https://registry.npmjs.org/nx/-/nx-24.2.1.tgz)                                 | `ab1a6f590c71a445752e7ad38309d742bc0366356e80dd0b2b895fff1385f1a4` |
| [@nx/js 24.2.1](https://registry.npmjs.org/@nx/js/-/js-24.2.1.tgz)                         | `7a61c7cd4fe07da93c6dbee611db4d0256857c91000eadad98ae911f7df395ad` |
| [@nx/node 24.2.1](https://registry.npmjs.org/@nx/node/-/node-24.2.1.tgz)                   | `9ddce80a19baeebe280ffd08992efb9252e999a039724d373c39b17740cb5bd7` |
| [@nx/nest 24.2.1](https://registry.npmjs.org/@nx/nest/-/nest-24.2.1.tgz)                   | `169ac7afbf25e5558da4d9b33538eecb8c20ce3d78e0844818c3db65c29457d8` |

Source references for [Nx 24.0.7](https://github.com/nrwl/nx/tree/856146713132766cc569a32cb1907b54ec23637a/packages/nest),
[24.1.1](https://github.com/nrwl/nx/tree/057e26cc1bd3e22287fc2fbc067e7717077411d8/packages/nest)
and [24.2.1](https://github.com/nrwl/nx/tree/a855985648df5b67c2f98c919544371f5bc354e3/packages/nest)
use the release tag commits. The Anarchitects npm commit IDs matched the
[0.1.2](https://github.com/anarchitects/anarchitecture-plugins/tree/829014a18212998a643f9098e2425d57b79c8794/packages/nest)
and [0.2.0](https://github.com/anarchitects/anarchitecture-plugins/tree/61faf56938e756d07a45284137d10dd4088007f4/packages/nest)
tags. All eleven manifests declare MIT. This inspection covered published
files and metadata only. The separate [installed comparison](../audits/nest-660-nx-24-2-1/README.md)
records dependency checks and runtime limits for the three independent apps.

## Standalone delivery review — 19 December 2026

**C10/C11/C13 decision.** Reuse Nx JS packaging for the tested registry-only
apps. Both builds passed [standalone delivery](../audits/nest-660-standalone-delivery/README.md)
when the app declared Yarn 4.19.0 alongside the workspace root. With the root
declaration alone, both builds produced locks that Yarn rejected. Keep library
publication with the library owner. Copied libraries still need a released fix
for [Nx #38297](https://github.com/nrwl/nx/issues/38297).

### Published packages

On 19 December the npm `latest` tags for Nx core, Nx JS and both Nest plugins
resolved to the versions below. The official Nest package pins `@nx/node` to
24.1.1. All five downloads matched their registry SHA-512 integrity values.
The archive inspection below preceded the separate installed comparison.

| Archive                                                                                    | SHA-256                                                            |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| [nx 24.1.1](https://registry.npmjs.org/nx/-/nx-24.1.1.tgz)                                 | `7167f90e881990a4cf0ffe898e29937d43b1f0e0b69af0d2455f35a89aab2a40` |
| [@nx/js 24.1.1](https://registry.npmjs.org/@nx/js/-/js-24.1.1.tgz)                         | `dafcb8adab3121cc40e9cb6a1f47dd36a7cdf5cfd7e2fc3efdd216628502449a` |
| [@nx/node 24.1.1](https://registry.npmjs.org/@nx/node/-/node-24.1.1.tgz)                   | `3ecf5756dc382d6bb4ec839a803db3202ed66711de200c3d9aa73bf90a4c995e` |
| [@nx/nest 24.1.1](https://registry.npmjs.org/@nx/nest/-/nest-24.1.1.tgz)                   | `63bd9c33cfb55d7b82a3e8070ae9f4a4d40f3b6d15b3e128a461fc481404e1af` |
| [@anarchitects/nest 0.2.0](https://registry.npmjs.org/@anarchitects/nest/-/nest-0.2.0.tgz) | `1144e1ea76710223919de2ea4b7335bfba1802c671b1b10f914e36c64dca50d4` |

Both Nest archives match the [native adoption comparison](../audits/nest-660-native-adoption/README.md#replay-and-provenance).
The official package still exports generators without a public native discovery
plugin. The Anarchitects release exports `./plugin`. Its application schema lacks
`typescriptProject` and `oxlintSharedConfig`, and the release has no
`check-ownership` executor. The [merged changes](nest-nx-workspace-integration.md#proofs-that-could-change-ownership)
have separate packed evidence.

### Who configures delivery

The official Nest application generator selects Webpack and delegates to
`@nx/node`. Its `addProject` calls `getPruneTargets` in
`dist/src/generators/application/lib/create-targets.js`. For Yarn this gives
the app two cacheable tasks after the build. `prune-lockfile` declares the
manifest and lock as outputs. `copy-workspace-modules` declares the
`workspace_modules` directory. The aggregate `prune` target waits for both.

The native 0.2.0 plugin infers build and start. A consumer choosing this
delivery recipe supplies the packaging targets and maintains their build
target names and output declarations. Both Nx JS executors use an explicit
output path if it exists. Otherwise they try the build's first declared
output before its output options. Pruning reads the selected project's own
`package.json`. Check the resolved project, manifest and actual output
directory together, especially for a custom build name or native member.
The [ownership check](nest-native-task-ownership.md#packed-candidate) covers
build collisions. It cannot certify the deployment directory or its contents.

### What the Yarn failure establishes

In the [reported reproduction](https://github.com/nrwl/nx/issues/38297), Yarn
4.19.0 accepted an immutable install with only the registry dependency. Adding
one dependency-free workspace library produced a different result. Both Nx
tasks succeeded, but the app manifest requested `file:./workspace_modules/@proof/greetings`
while the root lock entry still requested `npm:workspace:*`. The lock also lacked
a locator for the copied directory. Yarn rejected the install with `YN0028`.
Regenerating the lock allowed a subsequent clean install and import. That
diagnostic changed the artifact, so delivery with the original lock remains open.

Two independent properties need checking under the [delivery contract](../adr/adr-nest-nx-workspace-integration.md#5-define-build-and-delivery-boundaries).

1. **Manifest and lock agreement.** In `@nx/js`, `pruneLockfileExecutor` calls
   `generatePrunedDeployOutput` before `rewriteWorkspaceModuleSpecifiers` writes
   local file references into the manifest. In `nx`, `generateRootWorkspacePackage`
   in `dist/src/plugins/js/lock-file/yarn-parser.js` checks the **app's**
   `packageManager` to decide whether to prefix values with `npm:` for Yarn 4.
   Moving the rewrite earlier alone would still leave
   the prefix and copied-directory locator to resolve. These implementation
   details explain the failure and remain internal to Nx.
2. **Files shipped.** In the `@nx/js` copy executor, `processModule` recursively
   copies the library project root, filtering paths containing `node_modules`.
   It does not apply the package's `files` list. A library with a restricted
   publication could therefore ship source, tests or configuration in a copied
   deployment. The minimal reproduction did not measure that risk. The
   [clean packed library checks](nest-published-library-compatibility.md#clean-packed-consumers-and-sampled-versions)
   cover the published package layout only.

### Standalone results and next check

The [registry-only comparison](../audits/nest-660-standalone-delivery/README.md)
isolated a second way to get `YN0028`. Neither generator put `packageManager`
in the app manifest. Declaring it there before packaging supplied the six
missing registry prefixes in each lock. The emitted artifacts then installed
immutably, served the injected asset and recovered after separate missing-file
checks. Replaying all three cacheable tasks restored every file. This result
does not supply the missing copied-directory locator in #38297.

After a released fix, repeat the registry control on matched `nx` and `@nx/js`
versions with the app declaration, then add one built ESM library. Compare
the copied inventory with the library's pack list and the deployment owner's
allowed files. Include source and test markers that must stay out. Check the
local file descriptor and locator, immutable install as shipped, public import
and HTTP response. Removing the library entry point must break the import.
Preserve the last working artifact for rollback.

Record install and file inventory results separately. An unexpected file can
be identified even if the install fails. A passing install alone says nothing
about which files the deployment contains.

## Post-663 evidence refresh — 30 November 2026

This additive record follows the original review below. It updates the execution
handoff without rewriting earlier artifact identities, consumer audits or
acceptance. The [proof-plan refinement](nest-nx-workspace-integration.md#nx-241-follow-up-after-pr-663)
is proposed for Johan's capability-owner/technical review. No new runtime suite,
artifact download or independent upstream reproduction was performed during this
documentation follow-up. Existing source/artifact findings retain their scope.

### Merged workspace evidence

[PR #663](https://github.com/anarchitects/anarchitecture-plugins/pull/663) merged
as `deacf5d896dac5e0feb9d6b50c8c6abb246e0ce8`. Its final tested branch head was
`e12d8e70e5f53e7d54a686d6e7d33f5af0a730c1`:

| Workspace fact                      | Exact value / limit                                                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Root Nx / companion Nx integrations | 24.1.0                                                                                                                                                             |
| Root ESLint / typescript-eslint     | 10.9.1 / 8.74.0                                                                                                                                                    |
| Root Nest CLI / schematics          | 12.0.15 / 12.0.17, exact stable declarations                                                                                                                       |
| Root TypeScript / Yarn              | 6.0.3 / 4.19.0                                                                                                                                                     |
| Nest package-owned controls         | CLI 12.0.0 development pin; schematics 12.0.13 dependency; unchanged                                                                                               |
| Independent consumer lanes          | Existing exact Nx 23.2.0 / 24.0.1 and Nest pins remain; the HTTP harness verifies the executed manager against its consumer manifest, inheriting the root Yarn pin |

GitHub reports all three workflows successful at that branch head:
[Main CI](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/46447000305),
[Nx compatibility](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/46447001606)
and [TypeORM PostgreSQL compatibility](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/46447001020).
These are checked workflow conclusions for the identified commit, not a new
assertion that every consumer executes Nx 24.1 or that official Nx and Anarchitects
have equivalent native behavior. #660's expanded comparative proof remains open.

Earlier local #663 checks passed immutable installation, Nest build/typecheck/lint
and 678/679 tests; the affected packed suite subsequently passed 23/23 with a
writable SWC cache after a sandbox cache-permission failure. The CI fix separately
passed representative Node 22/24/26 installed-consumer scenarios and E2E
lint/typecheck before push. Those local observations retain their own commands
and limits; the workflow links above supply the subsequent complete CI outcome.
Root Prettier/SWC peer warnings and other dependency findings were not cleared.
Neither #663 nor this document publishes a new Nest plugin version.

### Released Nx changes to assess

The [stable 24.1.0 release](https://github.com/nrwl/nx/releases/tag/24.1.0)
records Nest 12 support (#36937), ESLint 10 defaults/migration (#37774), and
ESLint/Vitest workspace-root execution and conversion (#37754/#37770). It also
records dependent-output hashing fixes (#38009/#38044), hashing package-script
bodies with explicit inputs (#37704), and continuous-task failure/readiness fixes
(including #37756/#37591). These release/source signals identify bounded proof
targets in C04/C06–C08/C10/C11/C16. They are not evidence that native Nest tasks
automatically obtain every bundler-specific fix or that all configurations migrate.

The tagged Nest application still calls Nx Node and
[selects Webpack](https://github.com/nrwl/nx/blob/24.1.0/packages/nest/src/generators/application/lib/normalize-options.ts).
The original inspected artifact has no native Nest inference export. The released
Nest-major migration is a separate prerequisite candidate for applicable older
hosts, not #558's native compilation/start/packaging conversion. #558's existing
Nest-12-only migration boundary and independent library ownership remain binding.

### Updated upstream handoff, not released parity

[Nx PR #35551](https://github.com/nrwl/nx/pull/35551) was re-read at head
[`0113cc2b6e79e84aa6153e651ade9038863606ff`](https://github.com/vrxj81/nx/commit/0113cc2b6e79e84aa6153e651ade9038863606ff),
open and unmerged. Its current description reports:

- Native discovery/build/continuous-start inference with inherited-config cache
  tracking, including package configs; untrackable outside-workspace configs
  disable build caching.
- Johnny Huirilef's Vitest conversion cherry-picked with authorship preserved;
  24 original scenarios/35 assertions retained, plus five cache regressions.
- Package build/test/lint/oxlint, prepush and typechecks passed; 171 unit tests
  passed with one existing skipped test; real native/cache probes and 14 selected
  E2E scenarios plus the library import-path scenario passed in its Linux sandbox.

These are **contributor-reported results**, not independently reproduced or
upstream-approved results from this follow-up. The earlier head, fork ancestry,
review/check observations and unexecuted plan below remain a dated record.
#661's next action is to inspect the new exact-head diff, original assertion
preservation, cache proofs, remaining library-generator rationale and current
maintainer feedback/checks, rather than assuming those earlier tasks are still
unstarted. Preserve attribution and admitted scope. Public branch mutation,
merge and release are outside this documentation assignment. After publication,
#660 must assess the released artifact against R1–R6 before replacement.

### Issue and authority reconciliation

The follow-up is recorded in existing #646/#660/#661/#652/#558. It adds no
delivery issue, project field, parent/blocker relationship, scheduling commitment
or completion claim. Original inventories and Project #23 receipts below remain
dated evidence, not a fresh project reconciliation. Manual RVB reassessment under
Meta #72 remains usable independently of Blueprint #105 automation. This update
does not activate automation or amend ecosystem policy. Native First, adapter
selection/defaults, required tooling, public API/library ownership and independent
consumer acceptance retain the already-reviewed constraints.

## Original reconciliation: evidence classification and reproducibility

This review downloaded the two exact npm tarballs without installation or
lifecycle execution, verified their SHA-512 against registry metadata, inspected
published manifests/JavaScript/collections and source tags, read live GitHub
issues/PRs/reviews/ancestry, and inspected the current checkout and resolved Nx
project configuration. No new generated-consumer or runtime test pass is claimed.
The proof plan remains pending. Existing accepted release/consumer records retain
their own dates, artifacts, environments and limits.

| Source                                            | Immutable identity / observed state                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Plugins review baseline                           | `b028de2a0566c8483becc2401f681f41544b8e98`, clean main before this documentation branch                                                                                                                                                                                                                                        |
| Meta review baseline                              | `4e20a089d79fe475cf76c3b7bb4f472a3d0054c9`, local checkout matched live main; recursive tree not truncated                                                                                                                                                                                                                     |
| `@nx/nest@24.1.0`                                 | [npm manifest](https://registry.npmjs.org/@nx%2fnest/24.1.0), [tag](https://github.com/nrwl/nx/tree/24.1.0/packages/nest), commit `c37241c5f68bda6c89d0198472742fbd2d37aa29`; registry has no gitHead                                                                                                                          |
| `@anarchitects/nest@0.1.2`                        | [npm manifest](https://registry.npmjs.org/@anarchitects%2fnest/0.1.2), [release](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-nest%400.1.2), published 21 November; annotated tag `badd9784d6dadc24723218a069e0831e4ffa0d6b` resolves to registry gitHead `829014a18212998a643f9098e2425d57b79c8794` |
| Nx current upstream reference for fork comparison | master `e9f9182de907955e46366e3841533bc169df8637`; a moving branch must be re-fetched before execution                                                                                                                                                                                                                         |

Verified tarball integrity (not a supply-chain or whole-tree security certificate):

| Artifact           | SHA-512 integrity                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| Nx 24.1.0          | `sha512-LM8481s80HSTKuxItCxrZyCVvo7K6D+6Jjjz0M9ygZEKW5neizRmnLmQ+p3S0QiaD5AQpilDy+osY+twG39+/Q==` |
| Anarchitects 0.1.2 | `sha512-pd6YwRUpT3Qw6LbKfHWV5OjVTscRdqcw//XdfznVrJETzS7x1YGrglXcfoqxJh1QlVYxOsTwK1PvIhOg7HFrsQ==` |

To repeat the read-only review, fetch the exact-version registry manifests and
their `dist.tarball` URLs, compare SHA-512 bytes with `dist.integrity`, enumerate
archive entries, and inspect the package manifest, generator/migration collections
and referenced executable files. Resolve annotated Git tags to commits; compare
the corresponding source, rather than assuming a tag string proves published
contents. Record any discrepancy. Do not execute an unreviewed artifact merely
to inspect it. Runtime comparison later uses separately authorized clean fixtures.

## Released capability and tooling baseline

### Official Nx 24.1.0

The released [application generator](https://github.com/nrwl/nx/blob/24.1.0/packages/nest/src/generators/application/application.ts)
calls `@nx/node`'s application generator, creates Nx Nest-owned files and updates
TypeScript configuration. Its published `toNodeApplicationGeneratorOptions`
hardcodes `bundler: 'webpack'`; it forwards linter, formatter and unit-test choices.
It is not native Nest CLI application scaffolding/build/start ownership. The
archive contains no exported native `@nx/nest/plugin` inference implementation.

This is nonetheless useful released functionality: Nx tooling composition,
library generators and a Nest 11→12 migration exist. Version utilities select
fresh Nest `^12.0.0` and retain declared older-major paths; optional common/core
peers are `>=10.0.0 <13.0.0`. Neither the peer range nor those paths independently
certifies the Anarchitects native lifecycle or the complete dependency graph.

The published migration is registered at `24.1.0-beta.0` in the **stable 24.1.0
artifact**. It upgrades Nest 11 packages and related TypeScript/Jest settings;
it is not #558's legacy build/start/packaging-to-native migration. For Nest 12,
the generator defaults to Vitest and rejects declared Vite below 8 because of
decorator metadata. Its Jest path requires Node >=24.9, selects Jest ^30.5.0 and
configures VM modules. These source-level guards are material improvements to
assess in #660, not proof of every DI/module/custom-workspace combination.

### Anarchitects 0.1.2 and current workspace

The published package directly pins schematics **12.0.13**, Angular Devkit
**22.2.6** and minimatch **11.0.9**. Nx/devkit peers remain `>=23.2.0 <25.0.0`,
CLI `>=12.0.0 <13.0.0`; the direct TypeScript dependency is
`>=6.0.0 <7.0.0`. Node engines are
`^22.22.3 || ^24.15.0 || >=26.0.0`. These declarations are distinct from sampled
consumer evidence and do not automatically certify Nx 24.1 or future Node majors.

Published mechanisms include official-schematic generation, explicit
Node/Express/Fastify application/member overlays, native owner/member discovery,
build/start inference, staged adoption, library ownership preservation and
configuration-chain inputs. There is no public `migrate-to-native` generator,
general shared-tooling policy planner or package migration collection. The new
#646 scenarios remain pending, even where mechanisms or narrower evidence exist.

The workspace at the review SHA declares Nx **24.0.1**, TypeScript **6.0.3** and
Yarn **4.17.0**. Read-only local resolution found the same Nx/TS versions but root
CLI **12.0.0-alpha.5** and schematics **12.0.0-alpha.7**, consistent with root
prerelease declarations. They are **excluded from stable released-schematic
evidence**. Package-owned stable pins, frozen clean-consumer fixtures and root
resolution are separate facts. The Nest package diff from its 0.1.2 source tag to
the review baseline changes only development Vite 8.0.0→8.1.6; it contains no
post-0.1.2 Nest runtime implementation improvement to transplant.

### Supported samples versus current registry candidates

| Evidence lane                                             | Exact relevant versions / limits                                                                                                                                                                                                                          |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prior clean publishable-library evidence                  | Node 22.22.3/Nx 23.2.0; Node 24.21.0 or 26.0.0/Nx 24.0.1; TS 6.0.3, CLI 12.0.0, runtime 12.1.2, Yarn 4.17.0. See [library guide](nest-published-library-compatibility.md).                                                                                |
| Prior HTTP matrix                                         | Runtime/adapters 12.5.0, CLI/schematics 12.0.13, TS 6.0.3; sampled Node 22/24/26 and Nx 23.2/24.0.1, Yarn 4.17.0 plus npm lane. Node 22 CJS Jest explicitly excluded; runtime/build/HTTP/lint remain covered. See [matrix](nest-http-consumer-matrix.md). |
| Prior published 0.1.2 consumer acceptance                 | Node 24.22.3, Nx 24.0.1, CLI 12.0.13, runtime 12.5.1, TS 6.0.3, Yarn 4.18.1/node-modules, macOS arm64; scoped security fix and consumer checks below.                                                                                                     |
| Registry latest, 30 November; **not adopted/tested here** | Nx/@nx/eslint 24.1.0; Nest core 12.6.3; CLI 12.0.15; schematics 12.0.17; TS 7.0.2. CLI depends on TS ~6.0.2; schematics peers TS ^6.0.0; Nx peers TS ^5.8.0 or ^6.0.0. TS 7 is not a compatible baseline merely because it is latest.                     |
| New comparison lane                                       | Proposed in #660's guide; independent Nx 24.1 installed-consumer proof remains pending. Latest framework rebaselining and an expanded OS/manager matrix require their own evidence.                                                                       |

Registry evidence: exact [CLI 12.0.15](https://registry.npmjs.org/@nestjs%2fcli/12.0.15),
[schematics 12.0.17](https://registry.npmjs.org/@nestjs%2fschematics/12.0.17),
[core 12.6.3](https://registry.npmjs.org/@nestjs%2fcore/12.6.3),
[Nx 24.1.0](https://registry.npmjs.org/nx/24.1.0),
[Nx ESLint 24.1.0](https://registry.npmjs.org/@nx%2feslint/24.1.0) and
[TS 7.0.2](https://registry.npmjs.org/typescript/7.0.2).
Nx ESLint's declared ESLint `^9 || ^10` support warrants comparison; #652's
initial ESLint 9 candidate does not silently become an ESLint 10 acceptance.
Latest stable framework lifecycle policy requires prompt verified evaluation,
not an untested install, changed HTTP default or withdrawal of library contracts.

## Scoped security reconciliation — #653

[#654](https://github.com/anarchitects/anarchitecture-plugins/pull/654) merged at
`3cb09a50c0691b06bbfc99260dfacc0ede1ac613`; published 0.1.2 replaces the direct
minimatch 9.0.5 pin with 11.0.9. This review independently verified the released
manifest/integrity. [Johan's prior installed-consumer record](https://github.com/anarchitects/anarchitecture-plugins/issues/653#issuecomment-7064168781)
confirms plugin-local 11.0.9 resolution, removal of its 9.0.5 path, executable
byte parity with 0.1.1 and the recorded registration/install/inference/build/test/
lint/HTTP/guard checks. It is existing accepted evidence, not a new test run.

[#653](https://github.com/anarchitects/anarchitecture-plugins/issues/653) was
updated with that scoped outcome and closed as completed during this reconciliation.
Its original report and acceptance comment remain. It was not in Project #23;
no historical project item was invented. Other Nx/TypeORM/transitive/consumer
findings and required-tooling gates keep their own disposition. No whole-tree
clearance, new exploit assessment, exception renewal or consumer entry approval
follows from this closure.

## Bounded upstream execution plan — #661

### Current upstream state

| Work item                                            | Reviewed state and consequence                                                                                                                                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Nx #35503](https://github.com/nrwl/nx/issues/35503) | Open native-integration request; maintainer discussion supports discovery/build/start MVP. Wider native generation/docs/migration remain separate contribution work.                                                                                    |
| [Nx #35551](https://github.com/nrwl/nx/pull/35551)   | Open, non-draft, unmerged; head `87edc62192b239aaf4b6f9ff070049b02d7363f6`. Five commits/five files. All nine returned review threads resolved; latest formal maintainer review remains CHANGES_REQUESTED (15 July). Thread resolution is not approval. |
| [Fork #2](https://github.com/vrxj81/nx/pull/2)       | Open, non-draft, unmerged; head `e387f3c4936c55ea120655bfd1cfd968d3ba0b75`, target old #35551 head. Its large displayed history includes an upstream merge; not 4,026 intended plugin files.                                                            |
| [Nx #36913](https://github.com/nrwl/nx/issues/36913) | Open report of hardcoded Webpack and DI/bundler concerns on Nx 23.2. It is not independent evidence that every symptom reproduces on 24.1.0. Released hardcoded selection was confirmed separately.                                                     |
| [Nx #36881](https://github.com/nrwl/nx/pull/36881)   | Open, non-draft, unmerged; head `ee7fefc41a035f19f7deac7828f9a42e98f5ebe7`. Current proposal is Webpack/Rolldown; Rspack was removed after #37400. Neither this nor bundled compilation supplies native CLI lifecycle parity.                           |

At #35551's reviewed head, the checks API returned two successful Socket checks;
the combined status endpoint returned no statuses. This is **not a green Nx
build/test/lint result**. Earlier bot/flaky-run comments do not establish current
readiness. Do not rerun CI or push an empty commit during this assignment.

### Fork ancestry, effective diff and attribution

Fork tip `e387f3…` has one parent, merge `f37931e129f85173a01ade9dc7ffde4ad9ebcc1f`.
That merge's parents are public PR head `87edc6…` and upstream
`5400fd2ab555fa93cc354a91cc4df7f9d88ef83e`. The fork PR against its old base
reports 474 commits/4,026 files. The [current-upstream comparison](https://github.com/nrwl/nx/compare/e9f9182de907955e46366e3841533bc169df8637...johnnyhuirilef:e387f3c4936c55ea120655bfd1cfd968d3ba0b75)
instead has merge base `5400fd2…`, seven branch commits ahead and 235 upstream
commits behind, with five effective changed paths:

- `packages/nest/package.json`: native plugin export metadata.
- `packages/nest/plugin.ts`: public entry point.
- `packages/nest/src/plugins/plugin.ts`: native inference.
- `packages/nest/src/plugins/plugin.spec.ts`: inference tests.
- `packages/nest/src/generators/library/lib/update-tsconfig.ts`: a generator
  change replacing resolved project-root lookup with `options.projectRoot` plus
  formatting. This deserves explicit justification/removal from the bounded PR
  if no longer required; do not carry it merely because it is already in history.

This is GitHub's **merge-base** diff against the fetched current master, not
proof of a conflict-free rebase or a two-tip patch ready to apply. Execution must
recompute the diff after synchronization and test the actual resulting tree.

Johnny Huirilef authored the resolved-tsconfig output correction already present
in public head `87edc6…`, and the fork's Vitest conversion `e387f3…`. Preserve
those authored commits where practical, or retain explicit co-authorship and
links in any reviewed squash/rework, alongside Johan's original contribution.
Do not present these fixes as newly invented Anarchitects work.

The Vitest tip changes only the inference spec (19 added/12 removed lines):
`vi.mock` replaces ESM namespace spies for child-process and selected devkit
functions, `vi.mocked` replaces Jest spy setup, and cleanup uses `vi.clearAllMocks`.
Its stated purpose is porting the existing 24 tests after upstream migrated the
package to Vitest. Review hoisting/import order and mock isolation: clearing calls
does not itself restore implementations. No test run was performed here.

### Material correctness candidates within the admitted scope

These are source-derived risks requiring reproduction, not newly confirmed bugs
or permission to expand the public PR. Both implementations already resolve
inherited `outDir`; the prior upstream fix must receive credit.

| Candidate                                           | Released Anarchitects mechanism / upstream observation                                                                                                                                                                                            | Required bounded proof and decision                                                                                                                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Config inheritance and inference-cache invalidation | Anarchitects records parsed workspace config-chain files and avoids a persistent inferred-target cache. Upstream uses PluginCache with project-root/options/lock hashing; nonstandard inherited configs outside the project need explicit review. | Mutate external ancestor `outDir` and compiler config on warm graph; compare inferred metadata before/after. Preserve upstream's requested graph-cache architecture, fixing its dependency inputs rather than removing caching without agreement. |
| Task-cache config dependencies                      | Anarchitects adds tracked config files; package-provided configs cause conservative external-dependency hashing. Upstream includes default/production inputs, CLI and root TS solution input.                                                     | Mutate non-root/package/shared config independently from project source and verify actual build miss/restoration. Avoid assuming arbitrary package config changes are covered by a root-input helper.                                             |
| Output selection and diagnostics                    | Both select explicit tsConfigPath, tsc builder config and native fallbacks. Anarchitects uses parsed diagnostics/config reads; upstream catches read failure and falls back to dist.                                                              | Missing/malformed/extended config, inherited relative/absolute outDir, default config fallback and builder cases. Decide when diagnosis is safer than incorrect cache metadata. Do not claim arbitrary SWC/Rspack output parity.                  |
| Output normalization and command contracts          | Both have root-relative normalization; Anarchitects additionally validates distinct build/start names. Neither source inspection proves all out-of-workspace/symlink safety.                                                                      | Exact project-root/workspace-root/external output cases, platform paths, custom names, continuous start and task collisions. Include only correctness essential to admitted discovery/build/start; defer larger collision migration.              |

The evidence supports comparing and contributing small fixes, not transplanting
the whole plugin. Its member topology, schemas, generation worker, HTTP overlays,
library setup and consumer policy planner are outside #35551's admitted scope.

### Ordered bounded execution, after separate authorization

1. Refresh full architecture preflight, upstream contribution instructions,
   master/head refs, review threads and required checks. Confirm discovery/native
   build/start scope with Johan and upstream maintainers. No dependency on #660
   completion or Blueprint entry is required.
2. In an isolated worktree, reconstruct/synchronize the intended five-path change
   against current upstream. Review fork #2's effective patch, preserve authorship,
   and remove unrelated generator drift unless essential and accepted. Choose a
   normal merge/rebase strategy with the branch owner; do not presume force-push
   authorization from this planning task.
3. Adapt the Vitest conversion to current test conventions. Prove the original
   discovery/output assertions still execute; add focused reproductions only for
   admitted configuration/cache/output correctness issues, then minimal fixes.
4. Run package-manager-prefixed Nx Nest build/test/lint and required upstream
   checks. Exercise fresh CLI-owned fixtures: discovery/exclusions, target names,
   native build/start/watch forwarding, tsconfig inheritance, task and graph-cache
   mutations, restoration and failure diagnostics. Record exact commands/results
   and unresolved upstream blockers. A successful unit suite alone is insufficient.
5. Prepare a review-ready bounded diff and response to each maintainer comment,
   with attribution and reproduction evidence. Public branch update, PR review
   request, merge and release each require their applicable separate authority.
   After publication, feed the exact artifact into #660 and R1–R6; merging #35551
   alone retires nothing locally.

Separate follow-up PR candidates, each contingent on demand and maintainer agreement:
native generator/adoption and safe setup (C02/C09/C12); native members and project
identity (C01/C07); shared tooling/TS/test/library composition (C03–C06/C10);
production artifact mapping (C11); safe single-app lifecycle migration (C13,
coordinated with #558); public docs/compatibility and broader composition
(C14–C16). Reuse #36881 where its bundler work applies instead of duplicating it.
Explicit HTTP generation belongs with native Nest/schematics where feasible and
needs a separate bounded integration proposal. No follow-up is submitted here.

## Actual Project #23 and native relationship reconciliation

The live [Nest v12 Native project](https://github.com/orgs/anarchitects/projects/23/views/1)
was inspected before mutation. Its schema has Status **Todo / In progress / Done**,
Priority **P0 / P1 / P2**, numeric **Roadmap order**, and existing dates/iterations.
It has no Readiness or Phase field. No schema, date, iteration or assignee change
was made. Readiness is recorded in issue bodies and a dated project README overlay;
the prior README was retained verbatim underneath as historical evidence.

| Issue | Native parent after reconciliation            | Project status                           | Priority    | Roadmap order |
| ----- | --------------------------------------------- | ---------------------------------------- | ----------- | ------------- |
| #646  | None; lifecycle/convergence coordination epic | In progress (documentation/coordination) | P1          | 4             |
| #660  | #646, added                                   | Todo; comparative runtime proof pending  | P1          | 4.1           |
| #661  | #646, added                                   | Todo; bounded execution pending          | P1          | 4.1           |
| #652  | #646, preserved                               | Todo; design gates pending               | P1          | 4.2           |
| #558  | None, preserved; children #559–#568 preserved | Existing Todo                            | Existing P0 | Existing 6    |

All four coordination issues are registered. Equal 4.1 ordering reflects parallel
work; these display orders are not execution-priority numbers or completion
dependencies. #558's ten children retain their existing fields and safety chain:
#559 → #560 → #564 → #561 → #562 → (#563, #565) → #566 → #567 → #568.
No native blocking relationship was added or removed. Closed historical epics,
including #585/#607 and their accepted evidence, were preserved. #635/#636 remain
demand-driven and unscheduled; neither was added or made a blocker. No Blueprint
dependency on the upstream contribution was created.

Read-back verification found **72 items**, with all original **68 memberships and
field values preserved**; the schema matched the before snapshot and the old
README remained verbatim. Requested parent links and four field sets matched the
table. All **15 inspected blocked-by lists** (#558–#568, #646, #652, #660, #661)
matched their pre-change values. No public upstream issue/PR/branch was modified.

## Architecture preflight and decision reconciliation

All **31 Meta ADR files** and **seven Plugins ADR files** were enumerated from
the complete repository trees and read, including duplicate numbering, proposals,
historical records and the short landscape record. No additional Plugins ADR
location was found. The inventory below identifies every reviewed record; it is
not a selective-review claim. Meta ADR-0027's selective procedure remains subject
to activation gates; the full manual preflight was used here.

Also reviewed: AGENTS, CONTRIBUTING, CODEOWNERS, Meta ownership/SDLC and architecture
principles, the proposed Nest engineering guide, local Angular applicability
guidance, Nest package README, native Node/three-adapter generation contracts,
HTTP consumer and publishable-library guides, security release evidence and
native-default decision, plus the authoritative issues and accepted consumer
requirements referenced by #646/#660/#652/#558. Angular-specific runtime policy
does not introduce Angular application dependencies into Nest tooling.

Relevant reconciliations and conflicts:

- Native First and latest stable framework lifecycle preserve Nest ownership
  and verified prompt rebaselining; they do not authorize automatic upgrades or
  a competing Nx-owned compiler path merely because it is official.
- Meta HTTP independence/native preference and the accepted local default
  alignment require native omission and explicit alternatives. Historical
  pending/unsupported wording is not current implementation status.
- Meta 0012 owns canonical Contracts despite older local “to decide” wording;
  published libraries retain their independent exports/build/release owners.
- Meta 0013's accepted zero-major amendment governs older local release prose;
  Meta 0024's accepted public documentation policy governs despite the local
  documentation ADR remaining Proposed. No version is reserved by this work.
- #652's removal of freshly generated Oxlint is non-additive and still needs a
  bounded accepted local refinement. The HTTP overlay is not lint authorization.
- Required tooling and upstream-only remediation remain consumer constraints;
  proposal acceptance cannot silently replace the required plugin or bypass
  failing tools. Consumer entry is decided on its own current evidence.
- Meta ADR-0014's RVB amendment still says Proposed/PWG pending in reviewed files,
  but [#72](https://github.com/anarchitects/anarchitecture-meta/issues/72) records
  [PWG acceptance](https://github.com/anarchitects/anarchitecture-meta/pull/73#pullrequestreview-6112307233)
  of `a5b87bd2055e9d4de875c3fa400581ada8351726`, merged as reviewed Meta main
  `4e20a089…`. Cite that acceptance and request Meta-owned status reconciliation;
  do not treat stale text as a new policy veto or as automation approval.
  Blueprint #105 still requires local entry/automation acceptance. Manual
  assessment remains operable without either automation or a new upstream blocker.

No accepted ecosystem-policy amendment is proposed here. Johan reviews capability
and technical choices; an actual future policy change goes to PWG and affected
consumer owners under Meta ADR-0016. Documentation merging cannot satisfy the
runtime, migration, release or adoption gates. The existing proposal's outstanding
decisions and the matrix's R1–R6 remain explicit implementation-entry conditions.

### Complete ADR inventory

The inventory records status at the original preflight baseline. The workspace
integration ADR was subsequently accepted by Johan as recorded above; this
acceptance-only amendment changes no reviewed architecture scope or other ADR.
Meta main and the Plugins base still match the complete preflight revisions.

<!-- Reviewed inventory follows; statuses are evaluated with the exceptions above. -->

| Meta ADR path at reviewed commit                                                                                                                                                                                                                                           | Status / scope note                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| [0001-cooperative-governance-enrichment.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0001-cooperative-governance-enrichment.md)                                                                               | Proposed                                                         |
| [0001-two-core-implementation-styles.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0001-two-core-implementation-styles.md)                                                                                     | Accepted                                                         |
| [0002-modulith-first-ecosystem-position.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0002-modulith-first-ecosystem-position.md)                                                                               | Accepted                                                         |
| [0003-cross-repo-ai-enablement-model.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0003-cross-repo-ai-enablement-model.md)                                                                                     | Accepted                                                         |
| [0004-meta-owns-landscape-contracts.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0004-meta-owns-landscape-contracts.md)                                                                                       | Accepted                                                         |
| [0005-governance-hierarchy-and-policy-inheritance.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0005-governance-hierarchy-and-policy-inheritance.md)                                                           | Proposed                                                         |
| [0006-archi-as-reference-implementation-for-enterprise-architecture-governance.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0006-archi-as-reference-implementation-for-enterprise-architecture-governance.md) | Proposed                                                         |
| [0007-governance-workspace-layering-model.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0007-governance-workspace-layering-model.md)                                                                           | Proposed                                                         |
| [0008-http-platform-independence.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0008-http-platform-independence.md)                                                                                             | Accepted                                                         |
| [0008-modern-angular-22-signal-forms.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0008-modern-angular-22-signal-forms.md)                                                                                     | Accepted                                                         |
| [0009-native-node-candidate-default.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0009-native-node-candidate-default.md)                                                                                       | Accepted                                                         |
| [0010-nest-first-runtime-and-dependency-policy.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0010-nest-first-runtime-and-dependency-policy.md)                                                                 | Accepted                                                         |
| [0011-nest12-authn-authz-contracts-and-compatibility.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0011-nest12-authn-authz-contracts-and-compatibility.md)                                                     | Accepted                                                         |
| [0012-canonical-public-api-contract-ownership.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0012-canonical-public-api-contract-ownership.md)                                                                   | Accepted                                                         |
| [0013-package-initial-release-and-nx-versioning.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0013-package-initial-release-and-nx-versioning.md)                                                               | Accepted                                                         |
| [0014-renovate-and-dependabot-dependency-management.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0014-renovate-and-dependabot-dependency-management.md)                                                       | Accepted; RVB acceptance/status discrepancy documented above     |
| [0015-nx-task-caching-and-distributed-execution.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0015-nx-task-caching-and-distributed-execution.md)                                                               | Accepted                                                         |
| [0016-sdlc-ownership-and-architecture-authority.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0016-sdlc-ownership-and-architecture-authority.md)                                                               | Accepted                                                         |
| [0017-release-cadence-and-owner-authority.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0017-release-cadence-and-owner-authority.md)                                                                           | Accepted                                                         |
| [0018-upstream-first-exceptions-and-cutover.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0018-upstream-first-exceptions-and-cutover.md)                                                                       | Accepted                                                         |
| [0019-repository-projects-and-organization-overview.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0019-repository-projects-and-organization-overview.md)                                                       | Accepted                                                         |
| [0020-application-infrastructure-boundary-and-migration.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0020-application-infrastructure-boundary-and-migration.md)                                               | Accepted                                                         |
| [0021-consumer-applications-and-public-upstream-reuse.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0021-consumer-applications-and-public-upstream-reuse.md)                                                   | Accepted                                                         |
| [0022-core-framework-lifecycle-90-day-maintenance.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0022-core-framework-lifecycle-90-day-maintenance.md)                                                           | Accepted                                                         |
| [0023-independent-modeling-foundation.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0023-independent-modeling-foundation.md)                                                                                   | Accepted                                                         |
| [0024-public-package-documentation.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0024-public-package-documentation.md)                                                                                         | Accepted                                                         |
| [0025-modeling-workbench-and-blueprint-boundaries.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0025-modeling-workbench-and-blueprint-boundaries.md)                                                           | Accepted                                                         |
| [0026-product-grouped-application-host-layout.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0026-product-grouped-application-host-layout.md)                                                                   | Accepted                                                         |
| [0027-ai-skill-discovery-composition-distribution.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0027-ai-skill-discovery-composition-distribution.md)                                                           | Accepted; selective activation gates remain separate             |
| [0028-release-and-publication-lifecycle.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/0028-release-and-publication-lifecycle.md)                                                                               | Accepted architecture; implementation/release authority separate |
| [ADR-0001.md](https://github.com/anarchitects/anarchitecture-meta/blob/4e20a089d79fe475cf76c3b7bb4f472a3d0054c9/adr/ADR-0001.md)                                                                                                                                           | Accepted                                                         |

| Plugins ADR path at reviewed baseline                                                                               | Status              |
| ------------------------------------------------------------------------------------------------------------------- | ------------------- |
| [adr-nest-generation-strategy.md](../adr/adr-nest-generation-strategy.md)                                           | Historical proposal |
| [adr-nest-http-platform-scaffolding.md](../adr/adr-nest-http-platform-scaffolding.md)                               | Accepted            |
| [adr-nest-nx-workspace-integration.md](../adr/adr-nest-nx-workspace-integration.md)                                 | Proposed            |
| [adr-nest12-first-party-defaults-and-compatibility.md](../adr/adr-nest12-first-party-defaults-and-compatibility.md) | Accepted            |
| [adr-package-initial-release-and-nx-versioning.md](../adr/adr-package-initial-release-and-nx-versioning.md)         | Accepted            |
| [adr-public-package-documentation.md](../adr/adr-public-package-documentation.md)                                   | Proposed            |
| [modern-angular-22-signal-forms.md](../adr/modern-angular-22-signal-forms.md)                                       | Accepted            |
