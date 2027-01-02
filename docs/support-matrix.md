# Plugin Support Matrix

This matrix describes the next release built from this branch. The
[root manifest](../package.json) pins the workspace Nx version. Packed consumer
checks use separate host versions.

| Plugin                                | Nx / `@nx/devkit`              | TypeScript    | TypeORM |
| ------------------------------------- | ------------------------------ | ------------- | ------- |
| `@anarchitects/nx-governance`         | `>=19.2.0 <25`                 | 5.9.x and 6.x | n/a     |
| `@anarchitects/nx-typeorm`            | `>=19.2.0 <25`                 | 5.9.x and 6.x | 1.x     |
| `@anarchitects/governance-adapter-nx` | `>=19 <25`                     | 5.9.x and 6.x | n/a     |
| `@anarchitects/nx-js`                 | `>=21.6.4 <25` (also `@nx/js`) | 5.9.x and 6.x | n/a     |
| `@anarchitects/nest`                  | `>=23.2.0 <25`                 | `>=6.0.0 <7`  | n/a     |
| `@anarchitects/nx-rust`               | `>=24.1.0 <25`                 | 6.0.3 tested  | n/a     |

`@anarchitects/governance-extension-nx` has no direct Nx peer; its packed consumer
coverage follows the adapter. Neutral governance packages do not acquire an Nx
peer dependency.

## Governance Foundation

The host, adapter and extension use `@anarchitects/governance-core@^0.4.7`.
The lockfile selects 0.4.7. Existing Nx peer ranges and project configuration
stay unchanged. The packed matrix reads a real Nx project graph, checks
that each installed package resolves the same Core, and verifies that a
missing scan remains unverified through Core's public architecture API.

The optional [native Governance check](../packages/governance/README.md#native-checks-on-nx-241-and-later)
uses matched stable `nx`, `@nx/devkit`, `@nx/js`, `@nx/conformance` and
`@nx/owners` versions `>=24.1.0 <25`. The portable host still supports
`>=19.2.0 <25`. The [installed example](../packages/governance-e2e/fixtures/native-conformance.mjs)
exercises a TypeScript-to-Python dependency, CODEOWNERS sync, enforced and
advisory findings, and recovery. Run it through
`yarn nx run @anarchitecture-plugins/source:nx-compatibility --versions=24.1.0,24.2.1`.

Core 0.4.7 selects its bundled Node-API addon on macOS ARM64 with Node
24.24.0, Node-API 10 and synchronous ESM loading. Other Node configurations
use bundled WebAssembly. Both use the same Rust operations. Keep WebAssembly
enabled for the portable path. No platform-specific Nx options are needed.
On macOS ARM64 with Node 24.24.0, the addon and a separate Core process
with `--no-addons` produced identical reports for a missing-evidence check.
Linux and Windows verification for the upgrade remains with native CI.

## Nest

The current Nest development line requires stable Nest CLI `>=12.0.0 <13` and
Node.js `^22.22.3 || ^24.15.0 || >=26.0.0`. See its
[compatibility contract](../packages/nest/README.md#compatibility).
The Nest plugin tests locally with `@nx/vitest` 24.2.1. Consumers selecting
Nx Vitest use their own matching Nx version within the range below.
The [packed HTTP matrix](guides/nest-http-consumer-matrix.md) checks fresh
explicit apps on Nest 12.7.3 and existing owners on several Nest 12 versions.
The plugin pins the schematics and matching Angular Devkit because it transforms
the generated files. Recheck these templates and the packed scenarios when
updating those dependencies. These pins do not narrow the host peers.

The historical Nest **0.0.1** contract remains documented in its
[release notes](releases/nest-0.0.1.md); these changes do not retroactively change
published package manifests.

Two optional Nest application generator integrations have narrower Nx ranges.
Use stable versions and match each selected Nx plugin to the workspace Nx version.

| New full TypeScript app                                                                             | Nx range       | Tooling                                                        |
| --------------------------------------------------------------------------------------------------- | -------------- | -------------------------------------------------------------- |
| [ESLint](../packages/nest/README.md#select-workspace-eslint-for-a-new-app) (ESM or CommonJS)        | `>=24.1.0 <25` | `@nx/eslint`, ESLint 10 flat config                            |
| [Vitest](../packages/nest/README.md#select-nx-vitest-for-a-new-esm-app) (ESM, alone or with ESLint) | `>=24.1.1 <25` | `@nx/vitest`, Vite 8, matching Vitest and V8 coverage versions |

Packed checks on Nx 24.2.1 used macOS ARM64, Node 24.24.0 and Yarn 4.19.0
with `node_modules`. They covered clean setup, workspace policy reuse and local
coverage restoration. Later stable Nx 24 minors are allowed by the version
checks but were not exercised in this packed run. Other platforms and package
managers remain unverified for this combination. Native scaffolding remains
the default.

## Upgrading from older Nx installations

Governance, TypeORM, the Nx adapter and JS
declare host-owned `nx` / `@nx/devkit` as peers. JS also peers on `@nx/js`.
Declare matching versions in the consumer workspace. This prevents silently
installing a newer devkit underneath an older Nx host.

Governance and TypeORM previously advertised
Nx 19.0, but use `createNodesFromFiles` / `createNodesV2`, introduced in Nx 19.2.
Their minimum remains 19.2.0. Upgrade older hosts first. The standalone
Governance adapter still supports Nx 19.0 and 19.1.

The [portability and compatibility ADR](adr/adr-plugin-portability-and-compatibility.md)
sets coverage goals for all plugins. Use the ranges and tested
combinations in this matrix when choosing a plugin version.

## Native plugin workflows

The [packed consumer](../tools/testing/nx-compatibility.mjs) installs the
plugins in a temporary directory with spaces. Run
`yarn nx run @anarchitecture-plugins/source:nx-compatibility --versions=24.0.1`
to exercise all four families with one configuration. The version selects
the fixture. Consumer ranges are listed above.

| Capability | What the check exercises                                                                                                                                                    |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JS         | Generate a secondary entry point, inspect its export and load built output from TypeScript, Vite and Rollup.                                                                |
| Nest       | Generate a project, inspect build and serve targets, compile ESM and CommonJS apps with TypeORM and load their data sources.                                                |
| TypeORM    | Discover database targets and run the version executor. Separate tests check argument boundaries, failed launches, exit status, signals and packed scaffold previews.       |
| Governance | Repeat initialization, inspect inferred targets, run repository health and read the graph through the adapter. Yarn contributor tests capture reports in files with spaces. |

The packed checks passed locally on macOS ARM64 with Node 24.24.0,
Nx 24.0.1 and npm. The previous Linux version matrix used ordinary
checkout paths. Check the [native jobs](https://github.com/anarchitects/anarchitecture-plugins/actions/workflows/nx-compatibility.yml)
for spaced checkouts on Linux x64, macOS ARM64 and Windows x64. Treat
each new host and capability as unverified until its native job passes.

The [compatibility workflow](../.github/workflows/nx-compatibility.yml)
keeps the Linux Nx version sample and adds one macOS and one Windows job
for affected plugins and shared tooling. These jobs run fresh on the
selected host without sharing a remote cache. The Plugins maintainers
can expand coverage when a native runner and a reproducible case are
available. Use a verified runner for combinations without native evidence.

The PostgreSQL service checks and release automation use their own Linux
runners. They do not establish native database or publication support
on developer machines. The JS and TypeORM contributor suites that use
shell commands are separate from installed plugin execution. The native
checks do not qualify every shell, package manager or toolchain combination.

## Rust plugin

If you use [`@anarchitects/nx-rust` 0.0.1](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.1),
its [published manifest](https://registry.npmjs.org/@anarchitects/nx-rust/0.0.1)
accepts only Nx and devkit 24.1.0 or 24.1.1. Use the same version of both
packages in your workspace so the plugin shares your Nx installation.

[0.0.2](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.2),
[0.0.3](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.3)
and the [source build](../packages/rust/README.md#compatibility) accept
stable versions of both peers from 24.1.0 up to but excluding Nx 25.
The host workspace supplies both. Moving to the wider range preserves
existing registration and Cargo configuration.

These tested combinations cover the minimum and latest stable Nx 24
versions available on 21 December 2026. The plugin has no Yarn version
requirement.

| Nx and `@nx/devkit` | Yarn (node-modules) | Node.js | TypeScript in consumer |
| ------------------- | ------------------- | ------- | ---------------------- |
| 24.1.0              | 4.19.0              | 24.24.0 | 6.0.3                  |
| 24.1.1              | 4.18.1              | 24.24.0 | 6.0.3                  |

Both use macOS ARM64, native `aarch64-apple-darwin`, Rust and Cargo
1.100.1, edition 2024 and resolver 3. Only local execution and local
cache restoration were checked. TypeScript 6.0.3 was present in these
workspaces. The plugin does not require a TypeScript peer.

### Python discovery in the source build

[Python distribution mapping](../packages/rust/README.md#identify-a-python-distribution)
uses frozen Cargo metadata and static Maturin configuration. The Nx peer
range and Cargo discovery prerequisites above apply. Discovery runs
without a Python interpreter, Maturin executable or Python Nx plugin.
Python tests, wheel builds, cache restoration and publication remain with
the explicit workflow.

The [reference distribution](https://pypi.org/project/anarchitecture-dbt-governance/0.0.11/)
declares Python `>=3.9,<4`. Its private binding uses PyO3 0.29.3 with
`abi3-py39` and Maturin 1.17.1. The published `cp39-abi3` wheels cover
macOS, Windows and glibc 2.28+ Linux on x64 and ARM64. These are upstream
artifacts. Discovery does not enforce those exact versions or certify
interpreter, ABI or wheel compatibility.
[PyO3](https://github.com/PyO3/pyo3) and
[Maturin](https://github.com/PyO3/maturin) each offer MIT or Apache-2.0
licensing. Neither is bundled with the plugin.

On macOS ARM64 with Node 24.24.0 and Rust/Cargo 1.101.0, the packed graph
test verified affected selection for nested, split and colocated bindings
with a local PyO3 stand-in on Nx and Devkit 24.1.0, 24.1.1 and 24.2.1.
The 24.2.1 check also used the reference source archive with its real
PyO3 dependency in a disposable Nx workspace. It verified the intermediate
runtime edge, Python-only changes and opt-out without building a wheel.

The [native discovery checks](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/53329759003)
also passed on Linux x64 and Windows x64.

### Python wheel scheduling in the source build

[Optional scheduling](../packages/rust/README.md#schedule-python-wheel-tasks)
uses an existing wheel target on the binding or its Python distribution.
The binding's test alias runs Cargo tests. The Python project retains its
test runner and packaging tools.

On macOS ARM64 with Node 24.24.0 and Rust/Cargo 1.101.0, the packed checks
verified task order on Nx and Devkit 24.1.0, 24.1.1 and 24.2.1. Nested,
split and colocated layouts used one explicit uv producer, a Rust
prerequisite and a downstream reader. The split fixture used marker files
to verify that the producer ran once even when requested twice.

On 24.2.1 a separate graph check preserved an existing
`@nxlv/python:run-commands` target (23.6.0) and a pytest command. These
checks did not execute Python, uv or Maturin. Native wheel creation,
installation, ABI validation and cache restoration remain unverified.

Keep explicit task dependencies as the fallback. The Plugins maintainers
track Linux and Windows scheduling through the native portability checks.

### Browser WASM in the source build

The [WASM assessment](audits/nx-rust-release-readiness/wasm.md) covers
one optional browser integration. The peer range above still applies.
Existing Cargo and Node-API projects can upgrade without changing targets
or installing a browser toolchain.

[Opt-in discovery](../packages/rust/README.md#identify-a-browser-wasm-binding)
uses the existing offline Cargo requirements. Both Nx and Yarn combinations
above passed packed discovery with nested and split adapters alongside
Node-API. Releases through 0.0.3 lack this option.

[Optional scheduling](../packages/rust/README.md#schedule-browser-wasm-tasks)
uses an existing uncached producer. The packed graph checks pair each Nx
version above with matching `@nx/js` and `@nx/vite` plugins and Vite 8.1.6.
They check affected projects and task order through package assembly and
the app build without compiling WASM or launching a browser.

[Opt-in execution](../packages/rust/README.md#build-and-stage-a-browser-wasm-binding)
passed packed host tests and uncached dev and release builds on macOS
27.2.1 ARM64 with Nx and Devkit 24.1.0, Node 24.24.0, Yarn 4.19.0
(node-modules), Rust and Cargo 1.100.1 (edition 2024, resolver 3),
`wasm32-unknown-unknown` and `wasm-bindgen` crate and CLI 0.2.130.
Node loaded the staged module through the generated web glue. The CLI
version must match the binding's resolved crate version.

The [packed browser check](../tools/testing/rust-wasm-browser.mjs) passed
on the same host and toolchain with npm 11.21.3, Safari 27.2, `@nx/js` and `@nx/vite`
24.1.0, Vite 8.1.6 and TypeScript 6.0.3. It installed one npm archive
containing the web binding, declarations, project-owned loader and a
Node-API addon. Vite resolved the browser entry and emitted the binary
as a separate asset. Safari fetched the expected bytes over loopback HTTP
for both nested and split binding layouts. In each layout the
[packaged loader and app examples](../packages/rust/README.md#load-the-binding-in-a-browser)
recovered from one HTTP 503 and displayed `42` after the second fetch.

A WASM-only edit rebuilt the package and app without recompiling the
addon. A shared Rust edit rebuilt both bindings. These runs used fresh
consumer builds.

The [local cache check](../tools/testing/rust-wasm-cache.mjs) used the same
toolchain and nested layout. Parallel native and WASM builds used separate
scratch directories. After deleting the staged and assembled outputs,
Nx restored generation, native staging, assembly and the app locally.
The file paths and SHA-256 digests matched the uncached build, including
the npm archive, installed package, loader, exports, declarations, glue,
binary and Vite assets. Safari fetched the restored module from a fresh
loopback URL with HTTP caching disabled. The original native build was
retained for its separate staging check.

[WASM caching](../packages/rust/README.md#reuse-generated-wasm-locally)
is opt-in. The split layout has fresh browser coverage only. Other hosts,
browsers, bundlers, remote caches and distributed execution remain outside
this cache qualification.

[Monodon 3.0.0](https://github.com/Cammisuli/monodon/blob/50a2b5d63ea348fb4df5816964b37b30bb668d3e/packages/rust/src/generators/add-wasm/generator.ts)
changes the crate and configures a bundler-oriented `wasm-pack` build.
[Modeling’s explicit build](https://github.com/anarchitects/anarchitecture-modeling/blob/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a/bindings/wasm/build.mjs)
uses locked Cargo and the `wasm-bindgen` CLI with web output. We selected
that route to preserve the package's loader and declarations. Discovery
keeps [the original independent implementation](architecture/nx-rust-first-release.md#reuse-and-verification)
and requires neither `wasm-pack` nor a bundler.

The host supplies these tools. Rust, Cargo and wasm-bindgen use MIT or
Apache-2.0. Nx, Devkit, Vite, `@nx/vite` and Node.js use MIT. TypeScript
uses Apache-2.0 and Yarn uses BSD-2-Clause. Safari is proprietary.
The plugin redistributes none of them.

### Modeling browser comparison

The [packed-plugin test](../tools/testing/rust-wasm-modeling.mjs) used
[Modeling’s 0.1.1 release source](https://github.com/anarchitects/anarchitecture-modeling/commit/adb3749d2f6a024869f641574bf1b4a4a1a89535)
and [verified npm pair](https://github.com/anarchitects/anarchitecture-modeling/blob/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a/docs/proofs/published-252/README.md).
It preserved the root imports `@anarchitects/modeling-core` and
`@anarchitects/modeling-metamodel`. Both packages use npm version 0.1.1,
private WASM bindings at 0.0.0 and semantic crates at 0.0.2. Cargo aliases
`modeling-core` and `modeling-metamodel` select the corresponding
`anarchitects-` crates. Metamodel pins core exactly on each registry.

The test used Nx and Devkit 24.1.0, Yarn 4.19.0, Rust and Cargo 1.100.1,
`wasm32-unknown-unknown` and wasm-bindgen 0.2.130 on macOS 27.2.1 ARM64.
The plugin rejected `wasm32-wasip1`. The comparison package adapted the
generated filenames to the owner's `backend.mjs` and `backend_bg.wasm`.
It retained the published loader, export map, declarations and Node addons.

With only Node 24.24.0 on the consumer's executable path, npm 11.21.3
installed the archives offline. Vite 8.1.6 selected the WASM roots and
excluded native addons and TypeScript implementations. Safari 27.2 rendered
`001 catalog` for the local plugin build, the restored explicit build and
the published pair reinstalled from the saved lock.

Each page rejected calls before readiness and shared concurrent initialization.
Metamodel recovered from HTTP 503 and invalid WASM on the third fetch.
The public core initialized independently with one fetch. Both roots then
served synchronous calls. This matches the
[original recovery sequence](https://github.com/anarchitects/anarchitecture-modeling/blob/8cfe6ccb07684136543d6ce8e1a2948f92da9229/docs/proofs/published-209/recovery.md#apple-silicon-replay).
The full 112-observation suite and legacy 0.0.4 reader replay remain
separate historical evidence. The comparison covers local packages only.

### Native execution in the source build

The native compatibility checks cover stable Rust and Cargo `>=1.100.1 <2`
and the aligned Nx peer range above. The lower bound is the oldest tested
toolchain. The plugin leaves toolchain selection to the workspace.
The [native workflow](../.github/workflows/rust-portability.yml) runs the
minimum pair on each priority host. A second Linux run samples current
stable Rust and the newest stable version available for both Nx packages
within their declared range. Each run records the exact versions it uses.
The checks exercise selected library and example staging alongside native
addon loading. They do not qualify every combination for caching.

The original packed consumer used Nx and devkit 24.1.0, Node.js 24.24.0
(Node-API 10), Rust and Cargo 1.100.1, NAPI-RS 3.17.0, napi-derive
3.8.0 and napi-build 2.7.0. These are test versions. The host peer
range above still applies. Published 0.0.1 and 0.0.2 retain their
original macOS ARM64 execution limit.

| Rust host                   | Cargo tasks and addon loading              | Local cache eligibility in this source tree                         |
| --------------------------- | ------------------------------------------ | ------------------------------------------------------------------- |
| `aarch64-apple-darwin`      | Verified on macOS 15 ARM64                 | Local Cargo builds, reviewed registry builds, addon copies and WASM |
| `x86_64-unknown-linux-gnu`  | Verified on Ubuntu 24.04 x64 (glibc)       | Local Cargo builds and addon copies                                 |
| `x86_64-pc-windows-msvc`    | Verified on Windows Server 2025 x64 (MSVC) | Local Cargo builds and addon copies                                 |
| `x86_64-apple-darwin`       | Unverified                                 | Fresh execution only                                                |
| `aarch64-unknown-linux-gnu` | Unverified                                 | Fresh execution only                                                |
| `x86_64-unknown-linux-musl` | Unverified                                 | Fresh execution only                                                |
| `aarch64-pc-windows-msvc`   | Unverified                                 | Fresh execution only                                                |

The [packed portability check](../tools/testing/rust-portability.mjs) uses
one registration across the three priority hosts. It deletes outputs,
compares restored bytes, runs an executable and loads an addon. It checks
changes to source, shared files, the lockfile, features and toolchain
configuration. Check the [native workflow results](https://github.com/anarchitects/anarchitecture-plugins/actions/workflows/rust-portability.yml)
for the revision and host you use. Version 0.0.6 only qualified restoration
on macOS ARM64.

Outside macOS ARM64, reviewed registry compilation and WASM generation
remain fresh because their full replay checks have only run there.
The nx-rust maintainers can enable further profiles after native restoration,
invalidation and downstream execution pass on the relevant host. Use the
same configuration for fresh execution. Unknown targets, cross-compilation
and remote or distributed reuse remain unsupported by these profiles.

The [original three hosted checks](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/51109593722)
each build a native library and executable, run Cargo check,
Clippy, rustfmt and tests, stage a release addon and load it with
no compiler on the search path. They check failure cleanup and locally
restored file digests where caching is enabled. Each package still owns
its distributed binaries, loader and JavaScript fallback. This check
does not extend any consumer's supported platform list.

The [staged build cache](../packages/rust/README.md#restore-selected-builds-from-the-local-cache)
is a separate opt-in for trusted local execution. The macOS ARM64
[packed check](../tools/testing/rust-cache.mjs) restores a library,
an executable example and a binary from a workspace with a path dependency.
It compares file digests and runs a fresh consumer after deleting the outputs.
The [registry fixture](../tools/testing/rust-registry.mjs) also exercises
an explicitly reviewed crates.io selection for a release library and a
Node-API addon. It checks private extraction, archive integrity, changes to
build scripts and downstream loading. Other dynamic libraries, unreviewed
scripts and unsupported dependency sources still require fresh execution.

### Node-API package integration

These are tested combinations for the [opt-in binding](../packages/rust/README.md#identify-a-node-api-binding).
Both use the Node-API, NAPI-RS and Rust versions above with TypeScript
6.0.3 and Yarn 4.19.0. The Nx version in each row also applies to
`@nx/devkit` and the listed first-party plugins.

| Consumer                                                          | Nx and JS tooling                               | Installed package behavior                                                                                                                            |
| ----------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Native only](../tools/testing/rust-modeling/README.md)           | 24.1.0 with `@nx/js:tsc`                        | macOS ARM64 loads the addon through the root and `/native`. Unsupported hosts, missing files and unloadable binaries produce errors.                  |
| [JavaScript fallback](../tools/testing/rust-governance/README.md) | 24.1.1 with `@nx/js`, `@nx/vite` and Vite 8.0.9 | macOS ARM64 loads the addon. Disabled or unloadable addons select JavaScript. A missing file fails. Linux x64 uses JavaScript even without the addon. |

Both distributions own assembly, imports, declarations and rollback.
The first exercises nested and split bindings. The second keeps the
existing Rust library producer and replaces only the nested addon build.
The [hand-authored option](../packages/rust/README.md#schedule-binding-tasks)
also works without JS inference. Its scheduling check uses a stand-in
producer. The native tests above use real Cargo builds.

See the [Node-API verification results](audits/nx-rust-release-readiness/node-api.md)
for archive identities, task order, limitations and the release preview.

## TypeScript 5 policy

TypeScript 5 remains supported for the current plugin release line while it
is supported by the TypeScript ecosystem. TypeScript 6 is supported now.
The current Nest runtime is an exception: its native schematic dependency
requires TypeScript 6, so it is excluded from the TypeScript 5 compatibility lane.
TypeScript 5 support will be deprecated in a future plugin release after the
relevant TypeScript 5 support window ends; that change will be documented in
the release notes and reflected here.

The repository may use different compiler versions for individual package
build and spec projects when required by their toolchain. That does not
change the published support policy above.

TypeScript 6 is the repository default for local development and the primary
CI build, test, and typecheck lane. CI also runs a dedicated TypeScript 5.9
compatibility typecheck using `tsconfig.ts5.json`; this compatibility lane is
temporary and will be removed when TypeScript 5 support is deprecated.

## Nx policy

The `<25` upper bound is intentional. Nx 25 support requires a new compatibility
pass. Keep `nx` and first-party `@nx/*` packages aligned in consumer workspaces.

The repeatable matrix covers Nx 19.0.0 (adapter/extension only), 19.2.0, 20.0.0, 21.6.4, 22.0.0, 23.2.0,
24.0.1 and 24.1.0 on Node 24. It installs only the plugins supporting each host, runs init
twice, builds project graphs, executes governance and TypeORM tasks, reads the
live graph through the adapter, and builds generated JS entries. Nx 23/24 also
exercise Nest generation and real inferred Vite/Rollup builds. This is sampled
host compatibility, not a claim that every Nx patch, Node version or external
bundler combination is exhaustively tested.

Run `yarn nx run @anarchitecture-plugins/source:nx-compatibility`, optionally
with `--versions=23.2.0,24.0.1`. See the
[Nx 24 audit and migration notes](migration/nx-24-compatibility.md).

For NestJS applications, generated TypeORM integration supports
`@nestjs/typeorm` 11.0.1 and 12.0.1. NestJS TypeORM 11 may report a peer warning
with stable TypeORM 1.x because its published peer range only names the 1.x
development line; the integration is nevertheless covered by the plugin's
compatibility tests.
