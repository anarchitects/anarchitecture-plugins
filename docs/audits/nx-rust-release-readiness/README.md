# Rust plugin preview readiness

[Issue #719](https://github.com/anarchitects/anarchitecture-plugins/issues/719) ·
[First-release contract](../../architecture/nx-rust-first-release.md) ·
[Consumer guide](../../../packages/rust/README.md) · 19 December 2026

**Technical result** — The local preview passed on both combinations below.
It is ready for release preparation within those limits.

**Owner decision** — On 19 December 2026, Johan accepted the archive identified
below for release preparation on the two verified local macOS ARM64 combinations.
Johan maintains the plugin, regression fixtures, support documentation,
dependencies and security fixes within existing Plugins capacity.

**Distribution and adoption** — No publication, tag, release automation or
[Modeling cutover](https://github.com/anarchitects/anarchitecture-modeling/issues/103)
is authorized. Keep the explicit configuration available.

## Candidate

- `@anarchitects/nx-rust@0.0.0`, local `anarchitects-nx-rust-0.0.0.tgz`,
  SHA-256 `2e3e489ef2bbf9db78a43c4694c4cc3c60007ee9ca9c816ab5234436a9cedbb2`.
- [Source base](https://github.com/anarchitects/anarchitecture-plugins/commit/ef2e6e0179ca0c1ca5f8a74a9d4c9f6806e70412)
  `ef2e6e0179ca0c1ca5f8a74a9d4c9f6806e70412` plus
  `packages/rust/README.md` Git blob `21d3edc4ca0d722e023abdf989073647f44e8093`.
  Extracting this archive and the [#718 archive](../nx-rust-consumer-rollback/README.md)
  showed that only the README changed. All other 47 files matched byte for byte.
- [Installation harness](../../../tools/testing/rust-package.mjs) Git blob
  `d71aec1a291e4cafcb2172fd1ae5317b0c93a4e8`. Combined harness SHA-256
  `e282a7672a332fd69242117cb863f4f652278e4fb616c8dc8102f0f58756a66a`.
  Workspace `yarn.lock` SHA-256
  `98c62859ce54fa828f2803a3fc679f0b69a53b97af82ba05d37fce252be7f2a8`.

The 48 files comprise 14 CommonJS modules with declarations and declaration
maps, the manifest, README, LICENSE, NOTICE, executor collection and Cargo
schema. No TypeScript sources, tests, build state or private Nx imports
were found. LICENSE and NOTICE match the repository (Apache-2.0, Optimalist BV
and Anarchitects contributors). Both hosts resolved external dependencies
`smol-toml` 1.9.0 (BSD-3-Clause) and `tslib` 2.9.1 (0BSD). The independent
implementation includes no Monodon code.

In both installs, Node loaded the root via require and import. It exposes
`name`, `createNodes`, its alias `createNodesV2` and `createDependencies`.
The declarations expose `RustMemberOptions` and `RustPluginOptions`.
`./package.json` and `./executors.json` resolved, including the implementation
and schema for `@anarchitects/nx-rust:cargo`. The `./fingerprint` runtime
input rejected use without `NX_NO_CLOUD=true`. No generators are included.

## Reproduce

From the checkout containing these changes, use macOS 27.2.1 ARM64,
Node 24.24.0, Corepack 0.37.0, npm 11.21.3 and TypeScript 6.0.3. The native
checks used Rust 1.100.1 (`20ddd0171`), Cargo 1.100.1 (`3acc79c0c`),
edition 2024, resolver 3, `aarch64-apple-darwin`, Clippy 0.1.100, rustfmt
1.11.0, Apple clang 21.0.0 (clang-2100.5.3.3), ld 27200 and macOS SDK 27.3.

```sh
yarn install --immutable
export NX_DAEMON=false NX_NO_CLOUD=true NX_ISOLATE_PLUGINS=false
yarn nx run-many -t build test typecheck lint -p nx-rust --parallel=2 --output-style=static --skipNxCache
yarn nx run nx-rust:test-package --output-style=static
yarn eslint tools/testing/rust-*.mjs
yarn dlx -q -p typescript@5.9.3 tsc --project tsconfig.ts5.json --pretty false --tsBuildInfoFile "$(mktemp -d)/ts5.tsbuildinfo"
shasum -a 256 tools/testing/rust-*.mjs | shasum -a 256
shasum -a 256 yarn.lock
git hash-object packages/rust/README.md tools/testing/rust-package.mjs
```

The test packs once, provisions two clean hosts with registry access,
runs isolated Nx workers and monitors Cargo HTTP attempts on loopback.
It disables Yarn and Corepack network access after installation and removes
the temporary trees on exit. To keep a copy for the guide, run the following
after the build and compare its digest with the test output. Place the
matching archive one directory above the disposable consumer.

```sh
npm pack ./packages/rust --ignore-scripts
shasum -a 256 anarchitects-nx-rust-0.0.0.tgz
```

## Results

Build, lint, typecheck and all 56 unit tests passed with Nx cache bypassed.
The harness passed ESLint and the workspace passed the TypeScript 5.9.3
compatibility check. A separate pack after rebuilding reproduced the tested
archive byte for byte.

| Nx, devkit and JS | Yarn   | Packed checks | Registry resolution SHA-256                                        |
| ----------------- | ------ | ------------- | ------------------------------------------------------------------ |
| 24.1.0            | 4.19.0 | Passed        | `6c2f4717709274d36f7c4bfeea75d2eb321bb6f38f84ddf7783aa02d38c3c89b` |
| 24.1.1            | 4.18.1 | Passed        | `51854440daec638543054ee3e907f64cf44351f501c2255fff6b7057155aa9f2` |

Both hosts used Yarn's node-modules linker and TypeScript 6.0.3. Only
24.1.1 included `@nx/conformance`. The harness hashes sorted npm resolution
lines from each host's Yarn lockfile. Transitive versions may change on a
fresh install. Compare these fingerprints before attributing differences
to the plugin.

- **Installation and examples.** Each host started with an existing locked
  Cargo workspace and no plugin. The guide's `yarn nx add` command installed
  the archive as a dev dependency and left `nx.json` and Cargo files untouched.
  Manual registration exposed the expected project and executor. The four
  packaged JSON examples exercised registration, filters, naming, overrides
  and opt-in staging. Check, test, task graph, affected selection and the
  declared library path matched the guide. The first run hid the individual
  Rust test under Nx's summary. With `--output-style=static` in the repacked
  example, both hosts reported `local_dependency` passing.
- **Graph and rollback.** Repeated the [#718 fixture comparisons](../nx-rust-consumer-rollback/README.md#what-the-comparison-measures)
  on this archive. The five-project split fixture kept explicit staging and
  profile order. All six files matched after each clean replay. Restoring
  explicit configuration and bypassing cache passed the downstream checks.
  The eleven-project nested and relocated layouts kept identities, affected
  sets, binding edges and assembly order through rollback. On 24.1.1 the
  allowed, missing and forbidden dependency cases behaved as expected.
- **Execution and recovery.** Native frozen builds and tests passed without
  Node or Nx. All six actions ran. Offline resolution failures, invalid
  ownership, compiler errors, interrupts and failed prerequisites were
  detected. No Cargo proxy connections were observed. Local parallel builds,
  invalidation and clean restoration of eight opt-in artifacts passed.
  Both disposable installs were removed.

## Remaining decisions

On 19 December 2026 the public npm lookup for `@anarchitects/nx-rust`
returned 404 and the local checkout had no `nx-rust@*` tags. The tested
installation uses the local archive. Registry installation remains unverified.

- Keep [explicit targets and rollback](../../../packages/rust/README.md#migrate-and-roll-back)
  available. These synthetic checks cover orchestration. Consumers own
  binding implementations, packaging, distribution edges and adoption.
- Other platforms and combinations, cross-compilation, remote caching and
  distributed execution remain unverified. Cloud is disabled and the configured
  agents run Linux. Johan should revisit capacity, toolchain identity, output
  isolation, failure handling and clean replay on approved macOS ARM64 workers
  before enabling remote reuse or distribution.
- Before any [first distribution](../../adr/adr-package-initial-release-and-nx-versioning.md),
  obtain release authorization, recheck registry and tag history, review
  allowed commit types and the missing explicit
  `release.version.adjustSemverBumpsForZeroMajorVersion` setting. Verify the
  version and changelog in a dry run. The first official package, tag and
  metadata must agree on `0.0.1`. Rebuild, repeat the checks on the final
  archive and record its digest and provenance. Verify the published contents,
  install path and documentation after an authorized release.
