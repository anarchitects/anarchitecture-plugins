# Modeling release replay

See the [release route recommendation](../../../docs/architecture/nx-rust-release.md) and [Governance Core comparison](governance.md).

[Plugins #762](https://github.com/anarchitects/anarchitecture-plugins/issues/762) tests how far Nx Release can take the existing [Modeling release route](https://github.com/anarchitects/anarchitecture-modeling/tree/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a/tools/release). **Keep that route in place.** Nx selected independent histories and reproduced the reviewed edits. Automatic release attribution for a private binding fix remains unproved.

## Run locally

From the Plugins root, run `yarn nx run @anarchitecture-plugins/source:test-rust-release`. This uncached target requires external inputs.

- Use a clean, full [Modeling checkout at 95d83d2](https://github.com/anarchitects/anarchitecture-modeling/tree/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a) with its tags. Set `MODELING_ROOT` if it is outside `../anarchitecture-modeling`.
- Use the installed dependencies of both workspaces. The 23 December 2026 run used aligned Nx, Devkit and JS 24.1.0 in Plugins and 24.1.1 in Modeling, Yarn 4.19.0 and 4.18.1 respectively, Node 24.24.0, Rust and Cargo 1.100.1, Git and Python 3.11+ with symlink support on macOS ARM64. Have the Cargo index and crates for both locks available offline. These versions describe the fixture.
- Point `MODELING_183` at the retained Modeling #183 evidence directory (default `$MODELING_ROOT/tmp/183`). It needs `baseline` and `producer` with the original npm candidates and platform receipts, `base-cargo/registry`, `cargo` with its registry and receipt, and `candidate.json`, `darwin-arm64.json`, `ledger.json`, `native.json` and `rollback.json`. Missing inputs stop the replay. Rebuilt archives cannot substitute for the originals.

[proof.py](proof.py) creates detached temporary clones and a temporary home, copies only the Cargo registry index and cache, and checks the source checkout and refs on exit. [preview.mjs](preview.mjs) uses the public `nx/release` client with Git operations, hosted releases and package manager lock updates disabled. It uses Modeling's Cargo actions and the normal JS version actions. The proof has no publication step.

## Results on both Nx versions

For each of `modeling-core` and `modeling-metamodel`, the npm project owns `@anarchitects/<project>`, tag `<project>@<version>` and its own `CHANGELOG.md`. The semantic Nx project adds `-rust`. Its historical unprefixed crate and branded `anarchitects-` crate each reached 0.0.1. The tagged manifests distinguish them. Branded tags add the same prefix to the Rust project name and use `CHANGELOG.anarchitects.md`. The old Rust `CHANGELOG.md` remains intact.

| Modeling input                                                                                     | Nx result                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before and after the original move, `0310950` and `cd50e6b`                                        | Both npm projects 0.0.4 → 0.0.5 in both previews. The two crates still resolve inherited 0.0.0. Metamodel's local core dependency resolves to the same crate after moving into workspace dependencies.                                                                                                                                                        |
| `65e549a` followed by feature `c3dc079`                                                            | npm went from unchanged to both 0.1.0 → 0.1.1. Only `modeling-metamodel-rust` advanced 0.0.1 → 0.0.2 in the Cargo preview. The feature also touched `docs/consumer/api.md`, independently confirmed as an input of both npm assemblies.                                                                                                                       |
| `48507ea` Cargo preparation                                                                        | Both branded crates 0.0.1 → 0.0.2. Metamodel's core requirement changed from `=0.0.1` to `=0.0.2`, retaining `../../modeling-core/rust`. Both manifests, both branded changelogs, `Cargo.lock` and `tools/conformance/rust/Cargo.lock` matched `e6c59d4` byte for byte.                                                                                       |
| `e6c59d4` npm preparation                                                                          | Both npm packages 0.1.0 → 0.1.1, retaining `workspace:*` in source. Both manifests and both changelogs matched `fd3add9` after normalizing only the new entry date. [Published metamodel](https://github.com/anarchitects/anarchitecture-modeling/blob/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a/docs/proofs/published-252/README.md) pins core 0.1.1 exactly. |
| `95d83d2` and the same tree with `packages/modeling-metamodel/rust` moved to `semantic` in scratch | No bumps or changelog edits. Both crates stayed at 0.0.2 and both npm packages at 0.1.1. The tag lookup used the explicit former root. This tests an uncommitted move.                                                                                                                                                                                        |

The two preparations reproduced the full version and changelog previews without staging changes. The proof checks the renamed `modeling-core` workspace and conformance keys, rejects missing, stale or malformed locks and unrelated edits, and restricts edits to the known public path and exact pin. Its guard rejects other ranges and dev, build or target tables instead of rewriting them. General TOML editing, independent overrides of inherited versions and JS lock regeneration remain outside this result.

## Private outputs and recovery

For each metamodel binding, passing only its `src/lib.rs` to Nx affected selected only `modeling-metamodel:binding-candidate`. Cargo resolves the semantic dependency before each private adapter. Nx routes the Node build through `build` and the WASM build through `wasm-build`. Each has a single writer under `dist/node-bindings/<project>` or `dist/wasm-bindings/<project>`. The [JS assembly](https://github.com/anarchitects/anarchitecture-modeling/blob/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a/tools/binding-candidates/assemble.mjs) alone owns `dist/binding-candidates/<project>`. Neither adapter receives a release.

The [eight archive hashes](https://github.com/anarchitects/anarchitecture-modeling/blob/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a/docs/proofs/capability-first-migration.md#pre-move-artifact-inventory) and [payload and receipt ledger](https://github.com/anarchitects/anarchitecture-modeling/blob/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a/docs/proofs/post-move-candidate-ledger.json) identify the original producers `1b9f73e` and `4f1de84`. File paths, types and modes matched across the move. No links appeared.

- The npm archives contained 56 core and 135 metamodel files. Changes were confined to source references in the README and manifest, notices, the three native modules (macOS ARM64 and Linux x64 glibc and musl) and `wasm/backend_bg.wasm`.
- The Cargo archives contained 13 and 49 files. Both READMEs changed, plus metamodel's original manifest and lock. Normalized manifests matched.

These are retained 0.0.4 npm and 0.0.0 Cargo **test archives**. Never upload them. The replay verifies reference payloads without rebuilding native binaries or extending plugin support to WASM.

Modeling's [offline recovery](https://github.com/anarchitects/anarchitecture-modeling/blob/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a/tools/release/rehearse-binding-recovery.py) simulated lost acknowledgements after each core upload, checked identity, provenance and dependency order, and rejected conflicts. A completed retry wrote zero units.

Separate read-only checks before and after the replay matched all four active registry entries. Both npm version lists, integrity values and dist-tags stayed unchanged (`latest` 0.1.1). Both branded Cargo version lists, checksums and yank flags stayed unchanged (0.0.2). Historical unbranded identities were checked against Git tags and manifests only.

## Limits

The available history contains neither an isolated metamodel binding fix since npm 0.1.1 nor an isolated semantic core fix since Cargo 0.0.2. Task selection alone cannot establish that Nx would select only metamodel 0.1.2 or propagate a core 0.0.3 pin. Retain the explicit project and historical root mappings. Revisit those cases with suitable real history before generalizing the adapter.
