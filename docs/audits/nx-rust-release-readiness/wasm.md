# Browser WASM release readiness

[Plugins #774](https://github.com/anarchitects/anarchitecture-plugins/issues/774) ·
27 December 2026 · [Tested combinations](../../support-matrix.md#browser-wasm-in-the-source-build)

The optional browser integration is ready for release review on the tested
Vite and Safari combination. Existing Cargo and Node-API users need no
migration. Both Nx peers still accept `>=24.1.0 <25`. The plugin adds no
web dependencies to the host. Releases through 0.0.3 reject the new
`wasm` option. Keep explicit tasks available during evaluation and
[restore them before downgrading](../../../packages/rust/README.md#build-and-stage-a-browser-wasm-binding).

## Release preview

Nx 24.1.0 selected only `nx-rust` and no dependents for
[the changes since 0.0.3 through #788](https://github.com/anarchitects/anarchitecture-plugins/compare/nx-rust%400.0.3...ee18de4dd9269a84d5e9681b213e1ba24bb3a8c2).
In a disposable checkout, `releaseVersion` and `releaseChangelog` ran in
dry-run mode with no specifier. The [workspace policy](../../../nx.json)
adjusted the feature bump to **0.0.4** while the major is zero.
The notes list discovery, scheduling, execution, caching and the two
browser comparisons. The working tree and tags stayed unchanged.

After integration, the [protected process](../../../CONTRIBUTING.md#prepare-and-approve)
selects the actual version from merged history. Select `nx-rust` alone,
leave the version empty and first release off. The changes since 0.0.3
select the [full consumer check](../../../tools/release/checks.cjs).
Review the resulting notes, exact archive and digest before authorizing
release and trusted npm publication under `latest`. Verify the published
bytes, provenance, guide and installation afterward. This assessment
created no version, tag, release or registry entry.

## Packed verification

The development build used `ee18de4dd9269a84d5e9681b213e1ba24bb3a8c2`
with [the package guide](../../../packages/rust/README.md) at Git blob
`f94be1a8f469025a887ac6d5ee3e886966726d3e`. Its manifest still reads
`0.0.3`. Identify this local archive by SHA-256
`cbe8764823c8aad7473de96661fc068bc71039c8085727e148bb4709265f05ab`.
The registry's 0.0.3 archive has different bytes and no WASM support.

`yarn nx run-many -p nx-rust -t build lint test typecheck` passed with
175 tests and a local typecheck cache hit. One `npm pack --ignore-scripts`
from `packages/rust` supplied all four targets below via `RELEASE_ARCHIVES`.
The [consumer harness](../../../tools/testing/rust-package.mjs) checked
the digest, manifest, README, license, notices, executor definitions and
schemas in the 82-file archive.

To reproduce, follow the [consumer setup](../../../CONTRIBUTING.md#rust-consumer-checks)
and run `yarn nx run nx-rust:<target>` for each target below. The numbers
refer to the 17 [parent criteria](https://github.com/anarchitects/anarchitecture-plugins/issues/700)
in reading order.

| Target                                                            | Criteria           | Result                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [test-package](../../../tools/testing/rust-graph.mjs)             | 1, 2, 7, 8, 10, 12 | Both Nx/Yarn combinations passed installation, registration, Cargo checks, alias resolution and [affected and task graph checks](../../../tools/testing/rust-wasm-tasks.mjs) through JS typecheck, assembly and Vite.                                    |
| [test-wasm](../../../tools/testing/rust-wasm.mjs)                 | 3, 13, 14          | Host tests and uncached dev and release builds passed. Missing or incompatible tools and incomplete output blocked assembly. Restoring the explicit producer recovered the working set.                                                                  |
| [test-wasm-browser](../../../tools/testing/rust-wasm-browser.mjs) | 5, 9, 11           | Safari retried a 503 and returned 42 in both layouts. A binding edit gave 43 without recompiling the addon. A shared Rust edit gave 44 and rebuilt both bindings. Node loaded the sibling addon from the same package.                                   |
| [test-wasm-cache](../../../tools/testing/rust-wasm-cache.mjs)     | 4, 9, 11, 14, 17   | Parallel builds used disjoint scratch directories. All 34 files matched after clean restoration, including exports, types, loader, glue and app assets. Safari fetched the restored module and returned 42. The native stage reused a retained snapshot. |

Frozen discovery preserved nested and split project identities without
building bindings or contacting Cargo registries. [Unit tests](../../../packages/rust/src/plugins/plugin.spec.ts)
cover explicit overrides, disabled tasks, conflicting producers and
overlapping outputs. The browser check ran the exact loader and app
snippets in the installed guide. The served binary hashes matched the
outputs staged by Cargo and the matching wasm-bindgen CLI.

## Evidence limits and ownership

The cache check rebuilt changed binding exports and exercised loader,
type and app edits independently. It compared keys for semantic sources,
manifests, lockfile, Cargo config, features, profile, deployment target
and compiler identity. The Rust target is fixed. Other tools or targets
need explicit tasks. Generation defaults to uncached. Only the nested,
trusted local cache was tested. Split-root restoration, shared caches,
distributed execution and other browser or bundler combinations remain
unverified. The semantic host build keeps its independent cache policy.

The plugin sources have not changed since #787. Reuse its native build and
staging checks and the pinned #788 comparison of npm 0.1.1 and Cargo 0.0.2.
Those runs used earlier development archives. The #788
[main](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/52109960904),
[Nx compatibility](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/52109960860)
and [native consumer](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/52109960879)
PR checks cover the unchanged implementation.

For criteria 5, 13, 16 and 17, the [Modeling comparison](../../support-matrix.md#modeling-browser-comparison)
kept both npm root imports, loaders and public types. A clean consumer
without Rust used neither Node addons nor a TypeScript fallback in the
browser. The plugin build, restored explicit build and reinstalled published
pair all passed readiness, concurrent initialization, 503 and invalid-byte
recovery and synchronous calls. Unsupported WASI selection failed.
The historical full conformance suite remains separate.

For criteria 6 and 15, retain the [independent implementation](../../architecture/nx-rust-first-release.md#reuse-and-verification)
and [local release mappings](../../architecture/nx-rust-release.md).
No upstream change, Governance cutover or downstream adoption is required.

Only `@anarchitects/nx-rust` is a publication unit here. Each downstream
owner keeps its Cargo and npm projects, identities, tag histories,
lockfiles, exact dependency pins and channels separate. Private binding
projects only feed their npm owner's assembly. Exclude them from versioning,
tags and uploads. A binding-only change must reach the owning package's
release notes without advancing an unchanged public crate. Check that
attribution in the owning workspace before release. On partial failure,
reconcile each registry independently and restore consumers from prior
verified archives and locks without moving tags.
