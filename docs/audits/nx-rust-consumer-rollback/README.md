# Packed Cargo consumer comparison and rollback

[Issue #718](https://github.com/anarchitects/anarchitecture-plugins/issues/718) ·
[First-release contract](../../architecture/nx-rust-first-release.md) · 19 December 2026

This check compares disposable consumers using explicit Nx configuration,
the installed plugin and a return to explicit configuration. It uses
synthetic crates, TypeScript packages and assembly tasks. No Modeling
checkout, registry publication or consumer migration is involved.

## Reproduce

Use the repository's Yarn installation and an available native toolchain.
The test needs registry access for the host installs, local sockets for
isolated Nx workers and a loopback listener for detecting Cargo HTTP attempts.

```sh
yarn install --immutable
export NX_DAEMON=false NX_NO_CLOUD=true NX_ISOLATE_PLUGINS=false
yarn nx run-many -t build test typecheck lint -p nx-rust --parallel=2 --output-style=static --skipNxCache
yarn nx run nx-rust:test-package --output-style=static
yarn eslint tools/testing/rust-*.mjs
yarn dlx -q -p typescript@5.9.3 tsc --project tsconfig.ts5.json --pretty false --tsBuildInfoFile "$(mktemp -d)/ts5.tsbuildinfo"
shasum -a 256 tools/testing/rust-*.mjs | shasum -a 256
```

[The harness](../../../tools/testing/rust-package.mjs) packs once with npm,
checks the archive, and uses the same file dependency for two separate
Yarn installs with scripts disabled. Each subfixture reuses only its own
temporary host's installed modules. Nothing links to the source workspace.
The harness enables worker isolation inside both consumers and turns off
Yarn and Corepack network access after provisioning. It prints the archive
digest, tools, affected sets, cache results and native artifact digests
before removing the disposable trees. Compare restored bytes within each
checkout because native debug information can include paths.

## Candidate and environment

| Input                                            | Observed value                                                                                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source                                           | Plugins `3bc49eb70625126f98469a3ade8f8c0dd0ac15d5` plus [cache.ts](../../../packages/rust/src/utils/cache.ts) Git blob `bb26c03406a68acd3ed629478dc8961e9c173aa2` |
| Workspace yarn.lock SHA-256                      | `98c62859ce54fa828f2803a3fc679f0b69a53b97af82ba05d37fce252be7f2a8`                                                                                                |
| Combined harness checksum from the command above | `037b12c8c302225ea46b16a416adfa90817c21aac11a7bbe698790c2e6cad805`                                                                                                |
| Local archive                                    | `@anarchitects/nx-rust@0.0.0`, 48 entries, SHA-256 `01c16c96722380fe1f55bb22fb5b5ab2d95f62ea2e05cc318f9502b8d775ebd5`                                             |
| Host                                             | macOS 27.2.1 ARM64, Node 24.24.0, Corepack 0.37.0, npm 11.21.3, TypeScript 6.0.3                                                                                  |
| Rust                                             | Homebrew rustc 1.100.1 (`20ddd0171`), Cargo 1.100.1 (`3acc79c0c`), edition 2024, resolver 3, `aarch64-apple-darwin`                                               |
| Native tools                                     | Clippy 0.1.100, rustfmt 1.11.0, Apple clang 21.0.0 (clang-2100.5.3.3), ld 27200, macOS SDK 27.3                                                                   |

Use the same Nx, devkit and `@nx/js` patch within each host. Only the
24.1.1 consumer installs `@nx/conformance`, also at 24.1.1. The direct host
versions are pinned. A new registry resolution may change transitive inputs.
The original comparison used both lanes for each archive. For current
releases, follow the [Rust consumer checks](../../../CONTRIBUTING.md#rust-consumer-checks)
and record the digest of the archive actually tested.

## What the comparison measures

- [Split roots](https://github.com/anarchitects/anarchitecture-plugins/issues/695#issuecomment-7660597475)
  at Modeling `6d3294166e3fefaed08419f66da5c2b2f1c94aab`.
  [The five-project fixture](../../../tools/testing/rust-rollback.mjs)
  uses an optional aliased dependency enabled by default. The fixture keeps
  two explicit builds per profile and removes the duplicated Cargo edge and
  both explicit test targets. Nx discovers the TypeScript imports. The explicit
  metamodel dev command stays `sh tools/cargo/native.sh build modeling-metamodel dev`.
  The binding check typechecks the two TypeScript packages and runs the
  staged executable against the expected TypeScript value and npm identity.
- [Nested layout](https://github.com/anarchitects/anarchitecture-plugins/issues/695#issuecomment-7773099919)
  at `8cfe6ccb07684136543d6ce8e1a2948f92da9229` and
  [branded identities](https://github.com/anarchitects/anarchitecture-modeling/issues/242)
  at `fd3de60bfb3fff82df0f5001be733bbb65ef5db1`.
  [The eleven-project fixture](../../../tools/testing/rust-graph.mjs)
  preserves two npm owners at 0.1.0, two semantic crates at 0.0.1,
  four private adapters, an independent Python channel at 0.2.0, Studio
  and an unrelated sibling. Local synthetic sources stand in for the
  retired unprefixed crates. The same names and edges must survive moving
  core to `native/foundation/shared/core`. The app checks assembly markers
  and npm metadata. Node, WASM and Python packaging remain consumer work.
- [Execution controls](../../../tools/testing/rust-execution.mjs) run the six
  actions and compare native commands with inferred ones. [Cache controls](../../../tools/testing/rust-cache.mjs)
  exercise opt-in builds separately from the consumer's explicit staging.

## Results

The workspace build, typecheck, lint and all 56 tests passed without
Nx cache. The harness passed ESLint and the workspace also passed its TypeScript 5.9.3 compatibility check. A second pack after a fresh
build reproduced the archive digest. Both installs resolved `smol-toml`
1.9.0, `tslib` 2.9.1 and the host's own Nx and devkit. To compare the
registry selections without the temporary archive path, run
`grep '^  resolution: ".*@npm:' yarn.lock | LC_ALL=C sort | shasum -a 256`
in the corresponding disposable host.

| Nx, devkit and JS | Yarn   | Packed comparison | Registry resolution SHA-256                                        |
| ----------------- | ------ | ----------------- | ------------------------------------------------------------------ |
| 24.1.0            | 4.19.0 | Passed            | `6c2f4717709274d36f7c4bfeea75d2eb321bb6f38f84ddf7783aa02d38c3c89b` |
| 24.1.1            | 4.18.1 | Passed            | `51854440daec638543054ee3e907f64cf44351f501c2255fff6b7057155aa9f2` |

| Check                    | Expected and observed                                                                                                                                                                                                                                                                                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native use               | Frozen workspace build and tests with all features succeeded without Node or Nx on PATH. No target directory or source/lock changes appeared in the checkout.                                                                                                                                                                                              |
| Split selection          | A core edit selected both crates and the probe. An example edit selected metamodel and the probe. A TypeScript core edit selected both TypeScript packages and the probe. A root README edit selected nothing.                                                                                                                                             |
| Split schedule and cache | Seven tasks. Dev and release followed their matching dependency builds. Metamodel tests followed core dev. After removing outputs and scratch, all six artifact SHA-256 values matched the cold run in each mode. Explicit mode replayed six tasks. Inference replayed four builds and ran both tests fresh. The probe ran every time.                     |
| Split rollback           | Restored the original three JSON configs and unregistered the plugin. Source, lock, manifest, history and configuration hashes matched the baseline. All five resolved project definitions matched. With Nx cache bypassed, both profiles, tests and the TypeScript and executable checks passed.                                                          |
| Nested and hybrid        | A semantic core edit selected ten projects, excluding only the sibling. A core Node edit selected that adapter, both npm owners and Studio. A sibling edit selected only the sibling. The unchanged Node adapter hit cache after editing the other one.                                                                                                    |
| Relocation and rollback  | Both graphs kept the same eleven identities and edges. Native builds and the alias test passed. The app ran after both candidates and the fresh installation check with explicit tasks, inference, relocated inference and restored explicit tasks.                                                                                                        |
| Conformance on 24.1.1    | Metamodel to core passed with zero violations. The missing reverse edge stopped the graph check before rule evaluation. With the reverse edge present the rule exited 1 with one core violation.                                                                                                                                                           |
| Discovery and execution  | Missing tools, lock failures, malformed manifests, unavailable offline dependencies, invalid options and ownership conflicts failed as expected. No Cargo proxy connections. Formatting left source untouched. Compiler failure, interrupted execution and a failed prerequisite propagated without reporting skipped work as successful.                  |
| Opt-in build cache       | Eight staged files across two profiles survived clean replay and matched a fresh build. The trace showed overlapping builds. Dependency, alias, package, feature, toolchain-file, lock, config and environment changes invalidated the expected tasks. Conflicting output claims, symlinks, uncontrolled wrappers and unsupported overrides were rejected. |

The following additional local check passed in each installed host. It
calls only the archive's fingerprint entry and verifies rejection when
local-only execution is unspecified.

```sh
node -e 'const { fingerprint } = require("@anarchitects/nx-rust/fingerprint"); delete process.env.NX_NO_CLOUD; require("node:assert/strict").throws(() => fingerprint("Lg"), /NX_NO_CLOUD=true/)'
```

[Per-file observations](artifacts.json) record the six SHA-256 values in
the listed file order for each split run. All four clean replays matched
their own fresh builds. Fresh builds across configurations had different
digests. Rollback checks project identity, configuration and working outputs.
It does not require byte-identical recompilation.

## Findings and limits

The first archive check found an inferred declaration referencing
`nx/src/config/workspace-json-project-json.js`. An explicit return type
using `TargetConfiguration` from `@nx/devkit` removed the private import.
The archive scan checks JavaScript and declarations. The native-only test
needed `rustdoc` on its restricted path for doctests. Including `@nx/js`
revealed duplicate TypeScript edges from hand-written declarations. Both
hosts now discover those imports directly and retain explicit cross-language
edges.

The [Monodon 3.0.0 source comparison](https://github.com/anarchitects/anarchitecture-plugins/issues/695)
found generator-written ordinary targets, unrestricted discovery and shared
output defaults. Our comparison exercises inference, frozen discovery and
isolated outputs. [Existing archive probes](https://github.com/anarchitects/anarchitecture-plugins/issues/696#issuecomment-7667606517)
concerned version actions. This run made no new Monodon compatibility or
licensing assessment and used no Monodon code.

Local parallelism and replay cover one macOS host. Remote cache and Nx Cloud
distributed execution remain unverified. The repository has Cloud disabled
and its configured agents are Linux. Johan should recheck eligibility,
toolchain identity, cross-worker output ownership and clean restoration on
approved macOS ARM64 workers before enabling either. Other hosts, cross
compilation, publication and adoption remain outside these results.
