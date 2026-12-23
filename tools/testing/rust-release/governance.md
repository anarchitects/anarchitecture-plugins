# Governance Core release continuity

See the [release route recommendation](../../../docs/architecture/nx-rust-release.md) for both workspaces.

[Plugins #763](https://github.com/anarchitects/anarchitecture-plugins/issues/763) compares Community's release scope with a Core-only workspace in a disposable copy of the same Git history. Community remains the [canonical source and sole publisher](https://github.com/anarchitects/anarchitecture-community/issues/842) pending owner cutover. A real destination needs independently verified history, parity and publication ownership.

## What the comparison showed

**Keep `packages/governance/core` and its reachable history during extraction.** Test the historical changelog as well as the version before accepting a different path. With the same reachable tags, Nx selected the right version after a root move but omitted the changes behind it.

Both Nx 24.1.0 and 24.1.1 produced these results. The source reference is Community’s [Nx 24.0.6 preparation](https://github.com/anarchitects/anarchitecture-community/blob/9285dc5d9a8e96aa9554b7a58e82225b6163e37b/.release/governance-809/versions.json), below the Rust plugin's supported peer range.

| Historical input and layout                                                                    | Nx result                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `9285dc5` in the source scope, Core-only at its original path and Core-only at `packages/core` | No npm or Cargo version, dependency or changelog changes in any layout. Core stayed at npm 0.4.5 and Cargo 0.0.1.                                                                             |
| `38ff785` in the source npm scope                                                              | Core 0.4.4 → 0.4.5 and six npm dependents. The seven manifest values matched the prepared commit.                                                                                             |
| `38ff785` with only Core released at the original path                                         | Only Core advanced to 0.4.5. Both this and the source replay reproduced the historical Core notes after omitting the date and GitHub release footer. Nx preview and disposable writes agreed. |
| `38ff785` with Core relocated to `packages/core`                                               | **Rejected.** Nx selected 0.4.5 but reported no code changes. The test stops this case before materialization.                                                                                |

The source replay changed the six Core requirements from `^0.4.4` to `^0.4.5`. The dbt adapter, extension and runtime advanced to 0.1.11, 0.1.12 and 0.1.9. The TypeScript adapter and extension reached 0.4.5 and 0.2.5. The CLI reached 0.6.4. Community's historical Python host update to 0.0.11 remains outside this npm replay.

The alternate layouts are uncommitted projections on the original history. A real destination lacking reachable source tags must stop. No isolated npm fix after 0.4.5 exists at this baseline. Community's initial Cargo preview requires absent history and its actions only verify a prepared version. The current Cargo no-op cannot establish a repeat bump. Keep the existing route until the owner can verify real transferred history and a subsequent change.

## Run locally

Run `yarn nx run @anarchitecture-plugins/source:test-rust-release-governance` from Plugins. This opt-in target reads external histories and installed toolchains, so Nx caching is disabled.

- Provide a clean, full [Community checkout at 9285dc5](https://github.com/anarchitects/anarchitecture-community/tree/9285dc5d9a8e96aa9554b7a58e82225b6163e37b) including the original tags and committed release evidence. `NX_RUST_COMMUNITY_REPO` defaults to `../anarchitecture-community`.
- Provide matching Nx, Devkit and JS installations at 24.1.0 in Plugins and 24.1.1 at `NX_2411_ROOT` (default `../anarchitecture-modeling`). Only the second installation's dependencies are used. The recorded run used Node 24.24.0, Git, Python 3.11+ and Rust/Cargo 1.100.1 with symlinks on macOS ARM64. Preload the Cargo registry index and cache for Community's lock.
- Optionally set `GOVERNANCE_DESTINATION` to an unqualified local checkout for a **negative** history check. Only Git metadata is read. If matching history becomes reachable, review the new baseline before replacing this check.

The [driver](governance.py) uses detached clones, a temporary home and offline Cargo. It checks the source, index and refs. The [Nx comparison](governance-preview.mjs) uses the public ReleaseClient with the source commit mapping, independent versions and zero-major adjustment. It limits discovery to the relevant manifests and explicit Cargo projects. It disables the pre-version build, Git writes, hosted releases and package manager lock updates. Temporary changelog files let Nx render release notes without creating GitHub Releases. No synthetic Git history is needed.

## Release evidence

Community’s [approved publication](https://github.com/anarchitects/anarchitecture-community/issues/809) and [consumer transition](https://github.com/anarchitects/anarchitecture-community/blob/9285dc5d9a8e96aa9554b7a58e82225b6163e37b/docs/governance/core-consumer-transition.md) remain the sources for signed provenance, clean installs and rollback. On 23 December 2026 the three registry downloads matched the retained archives. Both npm attestation subjects and Git revisions matched. This check reused the owner's signature verification.

| Public identity               | Channel   | Tag and source                                                                                                                                |
| ----------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| @anarchitects/governance-core | latest    | [governance-core@0.4.4](https://github.com/anarchitects/anarchitecture-community/releases/tag/governance-core%400.4.4) at `e73a7b4`           |
| @anarchitects/governance-core | next      | [governance-core@0.4.5](https://github.com/anarchitects/anarchitecture-community/releases/tag/governance-core%400.4.5) at `e7c81fe`           |
| anarchitects-governance-core  | crates.io | [governance-core-rust@0.0.1](https://github.com/anarchitects/anarchitecture-community/releases/tag/governance-core-rust%400.0.1) at `e7c81fe` |

The [retained receipt](https://github.com/anarchitects/anarchitecture-community/blob/9285dc5d9a8e96aa9554b7a58e82225b6163e37b/.release/governance-809/receipt.json) identifies the preparation source `38ff785`. The crate records that revision with a dirty flag from the recorded staging patch. Preserve those exact bytes. The replay checks every member digest in the 17-file crate and 93-file npm archive, including licenses, declarations, host code and one addon. Registry reads are separate from the offline replay.

## Ownership and recovery

Cargo resolves the semantic crate before the private `anarchitects-governance-core-napi` bridge. The npm project's `pack-native-candidate` owns the candidate directory and depends on the JS build and upstream Cargo builds. The portable loader retains JS fallback and host callbacks. The [packed consumer proof](../rust-governance/README.md) covers 43 cases, callback behavior, native macOS ARM64, Linux x64 JavaScript, and rollback to 0.4.4. The six Community consumers use the published package. The Nx host probe used an override. [#699](https://github.com/anarchitects/anarchitecture-plugins/issues/699) covers Node-API detection, build and staging. [#741](https://github.com/anarchitects/anarchitecture-plugins/issues/741) tracks broader dependency and cache restoration work. No WASM lane is required.

Stop on ambiguous history, stale or absent locks, competing publishers, incomplete artifacts or conflicting provenance. Both original upload receipts reported incomplete readback. Community later confirmed both versions. Preserve those receipts. Re-read missing observations, skip matching units, and leave persistent disagreement to the Community release owner. Never overwrite versions, move tags or infer a new upload from a timeout. The fixture models these decisions without contacting a publisher.
