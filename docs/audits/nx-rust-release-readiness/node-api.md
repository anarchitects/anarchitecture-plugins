# Node-API release readiness

[Plugins #749](https://github.com/anarchitects/anarchitecture-plugins/issues/749) ·
22 December 2026 · [Tested combinations](../../support-matrix.md#rust-plugin)

## Release preview

Nx Release selected only `nx-rust`, with no dependents, from
[`nx-rust@0.0.2` through the #758 merge](https://github.com/anarchitects/anarchitecture-plugins/compare/nx-rust%400.0.2...0ef6228b54907a5165c690deebd73f40570b8772).
The Nx 24.1.0 dry run of `releaseVersion` and `releaseChangelog` proposed **0.0.3**.
The [workspace configuration](../../../nx.json) adjusts compatible features
to a patch while the major is zero. No specifier was supplied. The project
notes cover discovery (#750), scheduling (#751), native staging (#752),
local restoration (#753), portability (#758) and the two consumer tests
(#756 and #757).

For release, use the [existing protected process](../../../CONTRIBUTING.md#prepare-and-approve)
on merged main. Select `nx-rust`, leave the version empty and keep first
release off. Review the resulting version, notes, archive and digest before
authorizing the GitHub Release and trusted npm publication under `latest`.
Verify the published guide and installation afterward. This preview made
no release, tag or registry changes.

The only publication unit here is `@anarchitects/nx-rust`. Each downstream
project owns its staged binaries, npm assembly, crate packaging, public
identities, version relationships, registries, channels and recovery.
[Plugins #696](https://github.com/anarchitects/anarchitecture-plugins/issues/696)
covers release integration for those distributions. These local comparisons
establish no production publishing route for bindings or crates.

## Packed plugin

The development archive uses source `0ef6228b54907a5165c690deebd73f40570b8772`
with [the package guide](../../../packages/rust/README.md) at Git blob
`32f4b9dd3a6cb1ba29b8b3f46f5f12d3772a58e9`. Its manifest still reads
`0.0.2`. Distinguish this local build from the published package and any
future versioned candidate by its SHA-256
`afa512cfc78a7a92e753c4b391420f749d3586b6025669c53c2d6c3c135e6083`.

On macOS ARM64, `yarn nx run-many -p nx-rust -t build lint test typecheck`
passed with 131 tests. One `npm pack --ignore-scripts` from `packages/rust`
supplied the same 73-file archive to the local consumers. The Nx test
targets received its path and SHA-256 through `RELEASE_ARCHIVES`.
The packaged README, license, notices, executor definitions and schemas
matched the sources. The checks used Node.js 24.24.0, npm 11.21.3,
TypeScript 6.0.3, Rust/Cargo 1.100.1, edition 2024 and resolver 3.

- `RUST_PACKAGE_CHECK=smoke yarn nx run nx-rust:test-package` installed the
  archive via `nx add` on Nx 24.1.1 and Yarn 4.18.1. Manual registration,
  Cargo discovery, check, test, affected selection and local library output
  passed. The host retained a single resolution of each Nx peer with no
  new peer warnings.
- The [packed guide checks](../../../tools/testing/rust-graph.mjs) ran
  separately on Nx 24.1.0 and Yarn 4.19.0 for both member paths. To
  reproduce them as part of the full suite, run `yarn nx run nx-rust:test-package`.
  The semantic build preceded the explicit addon producer, preparation,
  assembly and app smoke test. The nested layout used JS typecheck
  inference. The split layout used hand-authored assembly. Editing the
  binding left the sibling producer reusable.
- `yarn nx run nx-rust:test-node-api` exercised the guide's native options,
  concurrent dev and release builds, declaration selection, byte-checked
  local restoration, invalidation and failure cleanup.

## Installed distributions

Both checks installed local npm archives offline with scripts disabled
and only Node on the executable path. The SHA-256 values below identify
individual addon builds. Rebuilding can change their bytes.

**Native only.** `yarn nx run nx-rust:test-modeling` used a fixture based on the
[Modeling reference](https://github.com/anarchitects/anarchitecture-modeling/tree/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a)
to [exercise selected calls](../../../tools/testing/rust-modeling/README.md)
with npm 0.1.1 and branded Cargo 0.0.2 identities. Each semantic build
preceded its addon build. Assembly waited for verified staging, TypeScript
compilation and the separate browser asset, then the app ran. Clean
restoration matched the selected binaries after edits. The synchronous
root and `/native` worked with matching types. The loader rejected a
missing addon, an unloadable file and a simulated unsupported host.
Restoring explicit targets and reinstalling the pinned 0.0.4 pair
recovered the earlier app. This check covers macOS ARM64, with no
browser runtime or other native host claim.

| Layout | Restored addon                         | SHA-256                                                            |
| ------ | -------------------------------------- | ------------------------------------------------------------------ |
| nested | `modeling-core.darwin-arm64.node`      | `6912c7b49bd261b6b3191449ce36646c123a9fcb072190b4699625f90f382ddd` |
| nested | `modeling-metamodel.darwin-arm64.node` | `22ddeb0519a1d8001cb4b47eb96ff44a8704f559e94a2b9d85d2dd7628561ee3` |
| split  | `modeling-core.darwin-arm64.node`      | `6c1de9ae7121da77d4205a5d994c23d88edb200b0532f9a2814d6d9794460c30` |
| split  | `modeling-metamodel.darwin-arm64.node` | `dc5013567223b96f2281b34bcb7aa562216c008ee3d1a9b75c2556dcfd5badd2` |

**JavaScript fallback.** `yarn nx run nx-rust:test-governance` used
[Community Core](https://github.com/anarchitects/anarchitecture-community/tree/9285dc5d9a8e96aa9554b7a58e82225b6163e37b)
and the [portable 0.4.5 contract](../../../tools/testing/rust-governance/README.md).
The explicit library build preceded the inferred release addon build.
Packing consumed the addon and Vite build before assembly and app checks.
The installed `governance-core.node` matched the staged macOS ARM64 addon,
SHA-256 `43365f6e484e5c6df92cc43a2d061a9b4911c70a39c8b1f507621124d0334ba7`.
The 43 cases and callbacks passed on native macOS and with JavaScript
fallback, including Linux x64 in a container. A missing addon on the
qualified native host failed. A deliberate compile failure left no stale
addon or package. Explicit outputs restored from cache and the app
rolled back to 0.4.4.

## Reused platform checks

[Native CI for #758](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/51109593722)
tested the same Git tree as the merge before the guide edit. Each job
packed its own plugin, ran Cargo tasks and loaded a release addon without
a compiler on the search path. These results cover the unchanged runtime.
The [support matrix](../../support-matrix.md#native-execution-in-the-source-build)
lists unverified hosts and cache limits.

| Host                                                                                                                 | Plugin archive SHA-256                                             | Addon SHA-256                                                      |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| [macOS ARM64](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/51109593722/job/157826780294)      | `512267aca8d91d2e261742ab5bdd5fd0ff73c39f6492e88c846951364e422523` | `54b6d1a94687b9bd1cd987033f6f333436a7ba258e48f2b5d80347104ccfeea3` |
| [Linux x64 glibc](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/51109593722/job/157826780288)  | `512267aca8d91d2e261742ab5bdd5fd0ff73c39f6492e88c846951364e422523` | `9efcf4afa9b231a37f282a54d80d233ace890c256e25bcc805481ee5d76fd41e` |
| [Windows x64 MSVC](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/51109593722/job/157826780137) | `eb4747178b82f3f83aedeb1782a44ffeeddb8cfe146b28b0cce62434ec21f089` | `f7f00e94c1e1bc40b673b05a42a4aff54b790388a94e5589be3cef043185f434` |
