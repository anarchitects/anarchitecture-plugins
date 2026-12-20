# First-release contract for @anarchitects/nx-rust

On 19 December 2026, Johan selected an independent TypeScript plugin
and accepted maintenance within existing Plugins capacity.
This decision covers the scope and verification matrix for
[#712](https://github.com/anarchitects/anarchitecture-plugins/issues/712).
The interface below is the design for
[#695](https://github.com/anarchitects/anarchitecture-plugins/issues/695).
At design time no plugin version or platform had passed verification.
See the [preview readiness record](../audits/nx-rust-release-readiness/README.md)
for the tested archive, results and remaining decisions.

## What the plugin replaces

An existing Cargo workspace should be able to remove repeated Nx declarations
of member projects, local dependencies and conventional tasks individually.
Cargo remains responsible for resolution, compilation, tests and packaging.
Nx schedules work and restores verified results. Projects own their semantics,
bindings, distribution identities, loaders and release mappings. Native builds
and tests must continue to work without Node or Nx.

Plugins maintains discovery, inference, executors, regression fixtures,
dependency and security updates, support documentation and release preparation.
Keep one native host and two toolchain combinations in the initial comparison.
Review maintenance cost before adding platforms, versions or providers.
There is no new spending, staffing or delivery commitment.

### Verification matrix

| Purpose                                 | Nx and devkit | Node    | Yarn   |
| --------------------------------------- | ------------- | ------- | ------ |
| Plugins development and packed consumer | 24.1.0        | 24.24.0 | 4.19.0 |
| Modeling reference and packed consumer  | 24.1.1        | 24.24.0 | 4.18.1 |

Both use Rust and Cargo 1.100.1, edition 2024, resolver 3, macOS ARM64 and
native target `aarch64-apple-darwin`. Record the exact compiler, linker,
SDK, Clippy and rustfmt versions used. The first row uses the
[workspace dependencies](../../package.json) at revision `8733621` and the
selected verification runtime. The [Node pin](../../.nvmrc) is 24.21.0.
The [support matrix at that revision](https://github.com/anarchitects/anarchitecture-plugins/blob/873362133a2878372c5eb05394ddf1602ef4fbce/docs/support-matrix.md)
listed Nx 24.0.1 for existing plugins. Neither value adds a tested combination here.

The [measured reference](https://github.com/anarchitects/anarchitecture-modeling/blob/6d3294166e3fefaed08419f66da5c2b2f1c94aab/docs/proofs/nx-cargo-verification.md)
used explicit configuration on the second row. Verify the same plugin archive
in both rows with host-owned, aligned Nx peers. Keep existing TypeScript
consumers and their peer contracts intact. Do not downgrade Nx, bundle another
runtime or infer a supported version range from those observations. Other
hosts, cross-compilation, package managers and toolchains remain unverified.

## Registration and discovery

The public plugin entry is `@anarchitects/nx-rust` in the Nx plugin list.
Use public devkit APIs and a single batch `createNodes` implementation with
the `createNodesV2` compatibility alias. Use `createDependencies` for edges.
The [Nx plugin guide](https://nx.dev/docs/kb/add-language-support) describes
the hook roles. Check the actual exports on both pinned versions.

| Setting                                         | Default and effect                                                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nx registration filters `include` and `exclude` | Select candidate Cargo manifests relative to the Nx root. Exclusion wins. An omitted filter imposes no extra restriction.                                                 |
| `workspaceManifests`                            | Optional list of workspace-root manifest paths relative to the Nx root. Otherwise discover from selected manifests. Every listed root must resolve.                       |
| `members`                                       | Optional map keyed by member manifest path relative to the Nx root. Each entry can set `projectName`, `targetNames` or `enabled`. Omitted members participate by default. |
| `targetNames`                                   | Map each action below to a nonempty target name or `false` to suppress inference. Member settings override plugin settings per action.                                    |

Reject unknown options, conflicting selectors, stale member mappings and
actions mapped to the same target before execution. Resolve paths from the Nx root,
normalize symlinks for comparison and keep the original paths for diagnostics.
Never infer a project outside that root. An excluded or disabled member keeps
any explicit owner. Resolve incoming edges to that owner or report the gap.

Use [Cargo metadata](https://doc.rust-lang.org/cargo/commands/cargo-metadata.html)
in format 1 with frozen resolution and an explicit manifest. Discover each
workspace once per graph snapshot, respecting its own lock and configuration.
Invalidate the snapshot when resolution inputs change. Use all Cargo workspace
members subject to filters, including non-default members. A virtual root
supplies shared inputs and has no crate project. Support split, nested and
hybrid layouts without a directory-name convention.

Discovery must use an available local toolchain. Prevent implicit toolchain
installation, network access, builds and writes to the checkout or lockfile.
If there are no matches and no explicit roots, contribute nothing without
invoking Cargo. Report an explicitly selected root that is absent or excluded.
For a selected workspace, missing tools, missing or stale locks, unavailable
offline dependencies, malformed metadata and failed resolution are errors.
Report the manifest, cause and corrective action. Let the user provision
tools or refresh dependencies separately. Never return a successful empty
graph on failure.

## Project identity and ownership

1. Retain the explicit Nx identity for the same crate root. Otherwise use
   the configured `projectName`, then `rust-` followed by the Cargo package
   name. Reject contradictory explicit identities. When moving a crate,
   update its mapping key and keep its configured value. Preserve package
   names, release history and distribution mappings.
2. Register each nested crate separately. Assign each source file to the
   deepest project containing it. Exclude child sources from parent-only hashes and declare shared
   inputs explicitly. Preserve npm projects, tags, unrelated targets and
   explicit edges to distributions and downstream applications. Two distinct
   projects claiming one root or one name require disambiguation.
3. Join opaque Cargo package IDs to manifest paths and then to Nx identities.
   Resolve aliases and distinguish multiple external versions. Derive local
   edges from resolved dependencies, including build, dev, feature and
   target conditions. Use a conservative union across admitted selections
   for affected analysis. Include optional dependencies even when inactive
   in the default selection. Diagnose unresolved local paths and unsupported
   conditions. Avoid turning dev-only cycles into build prerequisites.
4. Preserve [Nx configuration precedence](https://nx.dev/docs/reference/project-configuration).
   Leave an explicit project-owned target intact, including its inputs,
   outputs, cache settings and ordering. Never supply a second command.
   Apply workspace target defaults to inferred tasks. For ambiguous ownership,
   report both providers, root, project, target and a rename, filter or opt-out.
   Verify collision detection with both plugin orders. Where public hooks
   cannot establish ownership, require explicit disjoint configuration before
   claiming coexistence. Do not depend on private Nx merge internals.

## Targets and execution

| Action         | Default target        | Behavior and prerequisites                                 |
| -------------- | --------------------- | ---------------------------------------------------------- |
| `build`        | `cargo-build`         | Dev build after dependency dev builds                      |
| `buildRelease` | `cargo-build-release` | Release build after dependency release builds              |
| `check`        | `cargo-check`         | Cargo check for the selected package                       |
| `test`         | `cargo-test`          | Cargo test in the test profile after dependency dev builds |
| `lint`         | `cargo-lint`          | Clippy for the selected package                            |
| `format`       | `cargo-format`        | Read-only rustfmt check for the selected package           |

Resolve prerequisites by action after renaming. If a required producer is
disabled, use an explicit equivalent or report the missing prerequisite.
Keep distribution and binding order project-owned.

Thin executors select the manifest and package from metadata. Build actions
fix the profile. Build, check, test and lint accept `features` as a list,
`noDefaultFeatures` as a boolean and `target` as the native triple. Defaults
use Cargo's default features and the native host. Format accepts none of
these overrides. Reject unsupported flags, profiles, targets and attempts to
redirect outputs or change package selection. Pass arguments individually,
preserve caller settings such as `RUSTC_WRAPPER` and propagate diagnostics,
interruptions and failures. Missing tools and skipped commands cannot count
as successful execution.

### Cache and output policy

Keep inferred tasks uncached until their inputs and replay behavior pass
verification. Prioritize staged builds and deterministic checks or tests.
Keep mutations, fresh external checks and uncontrolled environments uncached.
Never change cache policy on project-owned tasks.

- Hash owned sources, dependency inputs, manifests, locks, package identity,
  configuration, profile, features, arguments, toolchain, host, target, linker,
  SDK, relevant environment and binding inputs. Include checkout paths where
  artifacts embed them. Disable reuse if a wrapper or build script introduces
  untracked inputs.
- Allocate separate scratch directories per task invocation. Stage only
  declared final artifacts under a unique project, profile and target
  destination. Reject overlapping writes. Never restore shared Cargo scratch
  state. Different feature selections must not race for one destination.
- Require cold, warm and clean-restore comparisons with downstream execution.
  Prove parallel isolation locally. Verify remote cache and distributed task
  execution separately before claiming either.

## Reuse and verification

Use [Monodon 3.0.0](https://github.com/Cammisuli/monodon/releases/tag/rust-3.0.0)
as a behavioral reference. The [source assessment](https://github.com/anarchitects/anarchitecture-plugins/issues/695)
found gaps in ordinary target inference, offline discovery, package identity
and output isolation. The [archive probes](https://github.com/anarchitects/anarchitecture-plugins/issues/696#issuecomment-7667606517)
cover inherited versions and aliases in release actions only. Neither the
declared devkit range nor release frequency establishes incompatibility.

Implement independently. Avoid copying, vendoring or depending on Monodon
pending clarification of [licensing](https://github.com/Cammisuli/monodon/issues/81),
provenance, notices and third-party obligations. Reconsider adoption or a
thin extension when a released artifact meets this contract at lower ongoing
cost. Generic fixes can be discussed upstream independently.

| Reusable reference                                                                                            | Required result from the packed candidate                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Split roots](https://github.com/anarchitects/anarchitecture-plugins/issues/695#issuecomment-7660597475)      | Reproduce the two-member graph and affected sets. Keep the explicit metamodel build and staged probe intact. Verify profile order, six restored artifacts and a fresh Node check.                       |
| [Nested workspace](https://github.com/anarchitects/anarchitecture-plugins/issues/695#issuecomment-7773099919) | Preserve two semantic crates, four private adapters and two npm owners. Check semantic and adapter-only edits through downstream apps. Preserve independent sibling builds and explicit assembly order. |
| [Renamed Cargo packages](https://github.com/anarchitects/anarchitecture-modeling/issues/242)                  | Keep configured Nx names and dependency edges through aliases. Invalidate affected artifacts even at unchanged versions.                                                                                |
| [Dependency constraints](https://github.com/anarchitects/anarchitecture-modeling/issues/110)                  | Repeat allowed, forbidden and missing-edge cases with the inferred graph.                                                                                                                               |

Add hybrid and relocated layouts, independent distribution channels including
explicit Python edges, negative discovery and ownership cases, command failures
and cache isolation tests. Record exact source, archive digest, fixture pins,
tools, expected and actual outcomes and limits. Remove plugin registration,
restore explicit declarations and repeat graph, build, test and downstream
checks. Keep this fallback maintained.

The [initial release policy](../adr/adr-package-initial-release-and-nx-versioning.md)
applies to the plugin itself. Specialized bindings, scaffolding and Cargo
release automation remain separate. Candidate readiness, publication and
consumer adoption each require their own decision.
