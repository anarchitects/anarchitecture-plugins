# @anarchitects/nx-rust

Use Nx to select, order and run Cargo tasks in an existing workspace.
The plugin discovers workspace members and local dependencies and infers
six standard targets per crate. Cargo owns dependency resolution, compilation
and testing. You can opt into Node-API and browser WASM builds or
[map a Python distribution](#identify-a-python-distribution) to a PyO3 binding.
You keep control of binding APIs, packaging and releases.

The plugin has no generators or migrations.

**Using 0.0.3?** Follow the
[0.0.3 guide](https://github.com/anarchitects/anarchitecture-plugins/blob/nx-rust%400.0.3/packages/rust/README.md)
for Cargo and Node-API. For [browser WASM](#identify-a-browser-wasm-binding),
use a release that includes the feature or
[install a local archive](#choose-one-installation-method) of this build.

## Compatibility

Install `nx` and `@nx/devkit` in your workspace at the same stable version.
Keep other first-party Nx packages aligned. Check which plugin you have
before upgrading Nx.

| Plugin                                                                                                                                                                                                    | Accepted versions of both peers |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| [Published 0.0.1](https://www.npmjs.com/package/@anarchitects/nx-rust/v/0.0.1)                                                                                                                            | `24.1.0` or `24.1.1`            |
| [0.0.2](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.2), [0.0.3](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.3) and this build | `>=24.1.0 <25`                  |

The wider range applies only when the package's `peerDependencies` declare
it. If you have 0.0.1, keep Nx on one of its two supported versions until
you install a compatible plugin update. Moving to the wider range requires
no changes to `nx.json` or Cargo files. See the
[0.0.1 release notes](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.1)
and [versioned guide](https://github.com/anarchitects/anarchitecture-plugins/blob/nx-rust%400.0.1/packages/rust/README.md).

Leave `target` unset to use the active Rust host on each machine. Run
`rustc -vV` in the Cargo workspace to see its host triple. This build has
run Cargo tasks and loaded a staged addon on macOS ARM64, Linux x64
with glibc and Windows x64 with MSVC. macOS x64, Linux ARM64 with glibc,
Linux x64 with musl and Windows ARM64 with MSVC remain unverified.
Published 0.0.1 and 0.0.2 require macOS ARM64 for inferred execution.
Keep explicit targets for unsupported configurations. They take precedence
over inference.

The following combinations were tested on macOS ARM64 with Node.js
24.24.0 and Yarn's `node-modules` linker. The plugin does not require a
specific Yarn version.

| Nx and devkit | Yarn   |
| ------------- | ------ |
| 24.1.0        | 4.19.0 |
| 24.1.1        | 4.18.1 |

Both combinations passed browser binding discovery and task graph checks
with matching `@nx/js` and `@nx/vite`. The [browser example](#load-the-binding-in-a-browser)
ran on macOS 27.2.1 ARM64 with Safari 27.2, Nx, Devkit, `@nx/js` and
`@nx/vite` 24.1.0, Vite 8.1.6, TypeScript 6.0.3, Node.js 24.24.0,
Yarn 4.19.0 and npm 11.21.3. It used the Rust toolchain below with
`wasm32-unknown-unknown` and `wasm-bindgen` crate and CLI 0.2.130.
These are tested versions. Other browser and bundler combinations need
their own checks. Existing Cargo and Node-API projects need no web tools.

Have Rust and Cargo on `PATH`, a native linker and the SDK for your host.
For native builds, use a stable Rust 1.x toolchain with matching Cargo.
The minimum tested version is 1.100.1 (edition 2024, resolver 3). Newer
compatible 1.x releases work with the same configuration. Your crates and
dependencies may require a newer compiler. The plugin follows your active
toolchain and imposes no exact version check. Cacheable builds fingerprint
the actual compiler and Cargo versions, so changing tools causes a cache miss.
Install Clippy for lint and rustfmt for format.
Each Cargo workspace needs a current `Cargo.lock` and locally available
dependencies for **all** features and target conditions before registration.
For cross-compilation, use the [optional web build](#build-and-stage-a-browser-wasm-binding)
for `wasm32-unknown-unknown` or define an explicit target.

## Install and check a crate

Start at the root of an existing Nx workspace with `package.json`,
`yarn.lock` and `nx.json`. Use a trusted checkout. Nx can invoke Cargo
during project discovery, even for an unrelated task.

This example assumes a virtual Cargo workspace with a current `Cargo.lock`.
The root `Cargo.toml` lists `crates/modeling-core` as a member. Its
`Cargo.toml` names the package `modeling-core`, and `src/lib.rs` contains
the library. The crate has no existing Nx project name. Substitute your
own member path and name if they differ.

### Choose one installation method

If the latest [npm release](https://www.npmjs.com/package/@anarchitects/nx-rust)
supports your Nx version, install it from the Nx root.

```sh
yarn nx add @anarchitects/nx-rust
```

If you already have a compatible package archive, you can install it
instead. Save it as `nx-rust.tgz` one directory above the workspace and
keep it there for reinstalls.

```sh
yarn nx add @anarchitects/nx-rust@file:../nx-rust.tgz
```

Nx uses Yarn to add a development dependency, updating `package.json`,
`yarn.lock` and the installation. Yarn may need registry access even for
a local archive. If Yarn reports an unmet Nx peer, check both workspace
versions against the installed plugin's `peerDependencies` before proceeding.

### Register and verify

There is no `init` generator. Add the plugin **once**, first in the
`plugins` array in `nx.json`. Preserve the other entries and settings.
If it is already registered, reuse that entry. Discovery leaves your
project configuration and Cargo manifests in place.

```json
{
  "plugins": ["@anarchitects/nx-rust"]
}
```

```sh
yarn nx show projects
yarn nx show project rust-modeling-core --json
yarn nx run rust-modeling-core:cargo-check
```

Expect `rust-modeling-core` at `crates/modeling-core` with a
`cargo-check` target using `@anarchitects/nx-rust:cargo`. A successful
check exits zero without staging a binary. Inspect `metadata.cargo` for
the package name and version, workspace manifest, default membership,
local dependency manifests relative to the Nx root and external dependency
names and versions. A virtual workspace root contributes no project of its own.

## Limit discovery

The following examples are independent alternatives to the quick start.
Replace the string entry with this object to select one workspace, isolate
discovery from build flags and wrappers, and rename the project to
`core-native`. Use that name in subsequent commands.

```json
{
  "plugin": "@anarchitects/nx-rust",
  "include": ["Cargo.toml", "crates/**/Cargo.toml"],
  "exclude": ["crates/fixtures/**"],
  "options": {
    "workspaceManifests": ["Cargo.toml"],
    "isolateDiscovery": true,
    "members": {
      "crates/modeling-core/Cargo.toml": { "projectName": "core-native" }
    }
  }
}
```

- Nx applies `include` and `exclude` to candidate manifests. Exclusions
  win. Only matching members can contribute projects.
- Omit `workspaceManifests` to locate workspaces from matching manifests.
  Cargo determines full membership, including non-default members.
  Automatic discovery skips directories excluded by a discovered workspace.
  To select an independent workspace inside such a directory, list its
  root explicitly alongside the other workspace roots. Each selected root
  must match the registration filters and have its own current lockfile.
- Key `members` by manifest path relative to the Nx root. Set
  `enabled` to `false` to leave a member entirely to its existing owner.
  Explicit names take precedence. Otherwise `projectName` overrides the
  default `rust-` prefix followed by the Cargo package name. Conflicting names,
  duplicate selectors and stale mappings fail discovery.

### Isolate discovery from build flags and wrappers

If your build environment sets compiler flags or wrappers that fail during
`yarn nx show projects`, set `isolateDiscovery` to `true` in the plugin
options. This applies to every workspace in that registration. Only
`cargo locate-project` and `cargo metadata` omit `RUSTFLAGS`,
`CARGO_ENCODED_RUSTFLAGS`, `RUSTC_WRAPPER` and `RUSTC_WORKSPACE_WRAPPER`
from their environment. Cargo configuration and toolchain selection still
apply. Discovery remains frozen and offline.

Ordinary Cargo tasks still inherit these overrides and can fail if they are
invalid. Cached builds keep their existing restrictions. Omit the option
or set it to `false` to restore the default inheritance. Versions through
`0.0.4` reject this option. With those versions, run Nx from a clean shell.

## Run a task

Run `yarn nx run rust-modeling-core:cargo-test` to test one package. To inspect
the schedule without running Cargo tasks, use
`yarn nx run-many -p rust-modeling-core -t cargo-test --graph=tasks.json`.

| Action         | Default Nx target     | Cargo operation              | Prerequisite on each local dependency |
| -------------- | --------------------- | ---------------------------- | ------------------------------------- |
| `build`        | `cargo-build`         | Build with profile `dev`     | Dev build                             |
| `buildRelease` | `cargo-build-release` | Build with profile `release` | Release build                         |
| `check`        | `cargo-check`         | Check                        | None                                  |
| `test`         | `cargo-test`          | Test with profile `test`     | Dev build including dev dependencies  |
| `lint`         | `cargo-lint`          | Clippy                       | None                                  |
| `format`       | `cargo-format`        | `fmt --check`                | None                                  |

Builds skip dev-only dependencies. Tests include them. Cargo handles
compilation within each task. Format reports differences without writing
source files. Run native `cargo fmt` separately to apply formatting.

### Choose target names and options

This example renames dev builds, disables lint globally and enables it for
one member. Merge these settings into `nx.json` without replacing other
plugins or defaults.

```json
{
  "plugins": [
    {
      "plugin": "@anarchitects/nx-rust",
      "options": {
        "targetNames": { "build": "native-dev", "lint": false },
        "members": {
          "crates/modeling-core/Cargo.toml": {
            "targetNames": { "lint": "clippy" }
          }
        }
      }
    }
  ]
}
```

Member settings override plugin settings per action. Use distinct names or
`false` to opt out. Task prerequisites follow the producer's configured
name. If a producer opts out, provide an explicit build with the plugin-wide
name (or the default name when disabled globally). Otherwise enable the
producer or take ownership of the dependent target.

Nx applies `targetDefaults` to inferred targets. Invocation options override
those defaults for ordinary Cargo tasks. All ordinary actions except format accept
`features` (a list), `noDefaultFeatures` (a boolean) and `target` (the active
Rust host triple). Omit them for the package's default
features and native host. The plugin selects the actual Cargo package,
manifest and profile. Scope feature options to packages that support them.

For a single invocation, put executor options after `--` so Nx forwards
them for validation. For example, suppose a second member named
`modeling-metamodel` defines an optional dependency on `modeling-core`
under the alias `renamed`. Enable its feature and show the individual
Cargo test results with static output.

```sh
yarn nx run rust-modeling-metamodel:cargo-test --output-style=static -- --features=renamed --noDefaultFeatures=true
```

The `@anarchitects/nx-rust:cargo` executor uses the inferred project and
action. It runs from the Cargo workspace directory with the selected
member's manifest, even when the Nx project uses a different name. Builds,
checks, tests and Clippy use the discovered package name and version with
`--frozen`. Formatting uses the member name and `fmt --check`. The executor
passes arguments individually and keeps caller settings such as
`RUSTC_WRAPPER`. It sets Cargo offline, disables automatic rustup installation
and redirects Cargo's target and intermediate build directories to private
temporary storage. Use a project-owned target for custom profiles, other
hosts or triples, additional flags or custom artifacts.

Targets declared at the crate root in `project.json` or `package.json#nx.targets`
and included package scripts take precedence. The plugin skips those names
entirely, leaving their commands, options, inputs, outputs, ordering and cache
policy to Nx. Keep existing producers until you verify their replacement.

**Inferred tasks run uncached by default.** Ordinary builds verify compilation
and discard scratch. Check, test, lint and format always run fresh and declare
no outputs. Narrow any conflicting cache defaults to explicit targets.
Keep registry checks, mutations and tasks with uncontrolled inputs uncached.

## Reuse local build outputs

Keep one registration across operating systems. Omit `target` to follow the
active Rust host. For trusted local execution, set `NX_NO_CLOUD=true`,
`NX_DISABLE_REMOTE_CACHE=true` and `NX_DAEMON=false` in the environment.
The plugin selects reuse before Nx looks in the cache.

| Selection                                                           | macOS ARM64      | Linux x64 glibc and Windows x64 MSVC | Other recognized hosts |
| ------------------------------------------------------------------- | ---------------- | ------------------------------------ | ---------------------- |
| `cacheBuilds` and local-only `stageBuilds` with `localCache`        | Restore          | Restore                              | Build fresh            |
| `nodeApi.native.localStage`                                         | Restore the copy | Restore the copy                     | Copy fresh             |
| Reviewed registry compilation and WASM generation with `localCache` | Restore          | Build fresh                          | Build fresh            |

These settings describe the source build. In 0.0.6, enabling `localCache`
outside macOS ARM64 can fail. Upgrade before sharing these settings.
On a host without a qualified cache profile the plugin reports why it
runs fresh and keeps the selected outputs and task order. The same safety
checks apply. A failed review, missing tool, conflicting output, incompatible
target or damaged artifact stops the task. Fix the cause before retrying.

Use the native compiler and linker. On Linux the plugin fingerprints the
compiler driver, linker and glibc. On Windows it uses the active Visual
Studio toolset or finds the installed x64 C++ Build Tools with `vswhere`.
Install the Windows SDK with the x64 libraries. The plugin selects the MSVC
linker and records the toolset and SDK inputs. Host triples, architectures
and ABIs have separate cache entries. Keep remote caching and distributed
execution off for these profiles.

For a reproducible member, set `cacheBuilds` in its existing registration
to opt in to local dev and release build caching. An empty object selects
the default features and native host.

```json
{
  "plugin": "@anarchitects/nx-rust",
  "options": {
    "members": {
      "crates/modeling-core/Cargo.toml": {
        "projectName": "core-native",
        "cacheBuilds": {}
      }
    }
  }
}
```

Run `NX_NO_CLOUD=true yarn nx run core-native:cargo-build`. Inspect
`yarn nx show project core-native --json` for the exact `outputs`.
The example library produces
`crates/modeling-core/dist/nx-rust/aarch64-apple-darwin/dev/default/libmodeling_core.rlib`.
Release uses the separate `release` directory. Executables use their Cargo
target names with `.exe` on Windows. Only consume the listed files after a successful task.
Keep downstream edges and `dependsOn` explicit. Nx can restore those
files without restoring Cargo's temporary directories.

For a crate that defines an `extra` feature, you can fix the selection with
`"cacheBuilds": { "features": ["extra"], "noDefaultFeatures": true }`.
The optional `target` must match the installed Rust host. Non-default
feature selections get separate directories named by a digest. The
selection applies to both build profiles. Remove conflicting defaults,
configurations or CLI overrides. Use ordinary uncached builds for ad hoc
options. Project-owned targets still win.

### When to opt in

- Use a trusted local workspace with `NX_NO_CLOUD=true`. See the
  [host table](#reuse-local-build-outputs) for restoration by profile.
- Use only inferred workspace dependencies and unconditional binary or ordinary
  Rust library targets. A build script, procedural macro, external
  dependency or feature-gated binary in the dependency chain prevents
  caching. Examples, tests and benches are outside the build outputs.
- Keep every input within its owning Nx project. Each nested project owns
  its own files. Builds include dependency files, ignored files and shared
  workspace manifests, lock, toolchain files, Cargo config and `nx.json`.
  Reserve `dist` and `target` for outputs. Avoid links to other trees,
  undeclared inputs such as external `include_bytes!` files, and code that
  embeds temporary paths. Reserve the declared outputs for one producer.
- Cached builds use a fresh Cargo home and a limited environment.
  Cargo must be able to resolve the whole workspace without a registry.
  The key includes the checkout, plugin implementation, Cargo, compiler,
  sysroot, native tools, linker, SDK and deployment target. Use the
  workspace's `.cargo/config.toml` only for `net.offline`. Ancestor Cargo
  configuration, compiler wrappers, custom flags and build or profile
  overrides are incompatible with this mode.

If a prerequisite fails, remove `cacheBuilds` to restore ordinary Cargo
execution with the caller's environment. Keep explicit builds for custom
staging and consumers that require other artifacts.

## Stage selected artifacts

Use `stageBuilds` on a member when another task needs specific files.
For example, select the library and a runnable example in one dev build.
Use Cargo **target names** from `cargo metadata`, including underscores in
library names. Add a separate `release` entry for `cargo-build-release`.

```json
{
  "plugin": "@anarchitects/nx-rust",
  "options": {
    "members": {
      "crates/engine/Cargo.toml": {
        "stageBuilds": {
          "dev": {
            "outputPath": "crates/engine/dist/native/dev",
            "artifacts": [
              { "kind": "rlib", "name": "engine" },
              { "kind": "example", "name": "probe" }
            ]
          }
        }
      }
    }
  }
}
```

Run `yarn nx run rust-engine:cargo-build` for a package named `engine`.
The directory contains `libengine.rlib` and `probe` (`probe.exe` on Windows).
Choose `rlib` for a default Rust library or an explicit rlib, `cdylib` for
a native dynamic library, `bin` for a binary or `example` for an executable
example. Files keep their native names. Use `nodeApi.native` for a Node
addon. Keep distribution assembly in the consuming project and add an Nx
`dependsOn` edge to the producer.

Each profile owns a separate workspace-relative directory below workspace
or member `dist`. Keep it free of other files. The executor clears its prior
set before starting Cargo and publishes the complete selection together.
If you change the selection, move any obsolete files out first. Configure
`features`, `noDefaultFeatures` and the optional native `target` alongside
`artifacts`. Invocation overrides that change the selection are rejected.

These builds run fresh by default with frozen resolution. Provision dependencies
in advance, including those needed to resolve other workspace members.
Use either `stageBuilds` or `cacheBuilds` per member. Leave unconfigured
profiles unchanged and exclude staged targets from cache defaults. To roll
back, restore your explicit targets and defaults, remove `stageBuilds` and
clear the dedicated outputs before rebuilding.

### Restore selected builds from the local cache

For a trusted local workspace and Nx cache, add
`"localCache": {}` alongside `artifacts` in the desired profile. The other
profile keeps its own policy. Run the public target as usual with local
execution enabled.

```sh
NX_NO_CLOUD=true NX_DISABLE_REMOTE_CACHE=true NX_DAEMON=false yarn nx run rust-engine:cargo-build
```

Use this for `rlib`, `bin` and executable `example` targets whose resolved
dependencies are all local. Each crate needs a dedicated subdirectory
inside the Nx workspace. Unrelated members may use registry dependencies
if the provisioned Cargo home can resolve the workspace offline. Keep Cargo
home and ancestor configuration empty. The workspace Cargo config may set
`net.offline` and `build.incremental = false`.

The plugin checks the frozen resolution, manifests, lock, crate sources
(including ignored files), toolchain files, Cargo config, host, compiler,
linker, SDK, deployment target and artifact selection. Declare additional
inputs with `"localCache": { "sharedInputs": ["shared/schema.json"] }`.
Use literal workspace-relative files. Keep sources out of output and
dependency directories. Avoid links, undeclared file reads, embedded
scratch paths, custom compiler flags and wrappers.

For `cargo-build`, the fresh `cargo-build-check` task records the inputs.
Only `cargo-build-compile` can hit the cache. The public target checks the
live inputs and file digests again and publishes the selected files together.
Reserve the sibling directories ending in `-inputs` and `-compiled` for the
plugin. Depend on the public target and consume files only after it succeeds.
If the consumer also caches outputs, include the producer's output files
in its Nx inputs.

For crates.io dependencies, use the [reviewed registry option](#review-cratesio-dependencies)
below. Leave `localCache` off for unverified dependencies, arbitrary
dynamic libraries or inputs you cannot account for. Keep tests, distributed
execution and release packaging outside this cache.

### Review crates.io dependencies

On macOS ARM64, you can also cache a release build that uses reviewed
crates.io dependencies. This applies to a single `rlib` under
`stageBuilds.release` or to a [Node-API addon](#build-and-stage-a-node-api-addon)
under `nodeApi.native` with `"profile": "release"`. Use a separate review
for each. Other recognized hosts run the same checked build fresh.
If platform-specific dependencies change the selection, the review digest
must match the actual selection before compilation can proceed.

1. Provision the workspace with `cargo fetch --locked`. Use a trusted local
   workspace, registry and Nx cache. Add `"localCache": { "reviewedRegistry": "inspect" }`
   to the selected build. Include any extra `sharedInputs` inside `localCache`.
2. Run the input check. For the library example, use the release profile
   with just the library selected. Substitute the binding project and
   `node-build-check` for an addon. If you renamed the build, append `-check`
   to its configured name.

   ```sh
   export NX_NO_CLOUD=true NX_DISABLE_REMOTE_CACHE=true NX_DAEMON=false
   yarn nx run rust-engine:cargo-build-release-check --output-style=static
   ```

   Inspection intentionally stops with a diagnostic listing executable
   dependencies and a SHA-256 digest. Check each producer in dependency order.
   The check clears prior staged files for the selected profile.

3. Review the locked code, selected features, build scripts and procedural
   macros for undeclared inputs or side effects. For an addon, review the
   crate's own self-contained `build.rs` too. Only use this mode if all
   build-time reads are accounted for. A digest identifies a selection.
   It cannot establish that the code is safe or deterministic.
4. Replace `"inspect"` with the reviewed digest and run the public build.
   Compare a cold build with a clean restore and exercise the real consumer.
   Use the same environment variables on each run.

The digest covers the resolved registry versions, checksums, features and
executable targets, local Cargo manifests, selected build options and any
addon build script. Review changes before replacing a mismatched digest.
Ordinary Rust source edits invalidate the build cache independently.

Restoring a build preserves the bytes of its staged files. Independent
compilations can produce different Rust metadata inside an `.rlib`.
Keep using Cargo to resolve and compile dependencies for downstream crates.

The plugin checks archives against `Cargo.lock` before lookup, even on a hit.
It uses private Cargo homes for extraction and shares only the provisioned
index and archives. Keep the cache disabled for Git dependencies, alternate
registries, local procedural macros, other local build scripts, code that
embeds temporary paths, or code that reads the clock, network or uncontrolled
host state. To revert, remove `localCache` and run the public build again.

## Project ownership and moves

The plugin checks `project.json` and `package.json` at each member root.
The Nx names in `project.json` and `package.json#nx.name` must agree when
both are set. Without either, an existing package name identifies the
project. A parent npm project can contain separate crates at any depth.
Give every distinct project its own root and name. For example, a package
at `packages/example` can contain `rust`, `bindings/napi` and `bindings/wasm`
as three child projects. A Cargo manifest directly at the npm root extends
that existing project.

Use a stable `projectName` for a crate that may move or change Cargo names.
Update the member key, workspace membership, path dependencies and lockfile
when moving it. Retain the Nx name and keep release mappings, tags and
history under consumer control. The plugin reserves `metadata.nxRust` to
check the final Nx identity against the inferred root and name.

Nx exposes the merged project to the dependency hook. It cannot identify
every earlier claim on that root. An earlier unfiltered registration can
therefore trigger an ownership error even when it processes other file
types. Move this plugin first or narrow the earlier registration with
`include` or `exclude`. Keep competing inference providers on disjoint
roots, especially when they read different files at the same root. If
another plugin owns a crate, disable its Rust member or exclude its manifest.
An incoming dependency still needs an Nx project at the exact crate root.
If a later provider replaces an inferred command, rename the action, disable
it in `targetNames` or filter the other plugin. Nx exposes the final executor
and registered plugins, so diagnostics can list several possible owners.

## Reading the graph

Run `yarn nx graph` to inspect edges. For a known source change, check
the selection with the following command.

```sh
yarn nx show projects --affected --files=crates/modeling-core/src/lib.rs
```

The `createDependencies` hook joins Cargo's resolved package IDs to
canonical manifests and then to Nx projects. Aliases work even when a
JavaScript project shares the Cargo name. Registry and Git packages stay
external to the local project graph. Different resolved versions appear
separately in `metadata.cargo.externalDependencies`.

The graph includes normal, build and dev dependencies across all features
and target conditions. A change can affect extra projects when a feature
is off or the current host skips a dependency. Each local pair contributes
one implicit edge because workspace settings and locks can change resolution
without changing a member manifest. Check the task schedule separately.

Keep explicit distribution edges in `implicitDependencies` unless you use
[Python discovery](#identify-a-python-distribution),
[Node-API tasks](#schedule-binding-tasks) or
[WASM tasks](#schedule-browser-wasm-tasks) to supply them.
Keep project edges and task order separate. The following
layouts can all use the same Nx project name `core-native`.

| Layout | Crate root                      | Consumer-owned relationships                                                                                                                      |
| ------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Split  | `crates/modeling-core`          | A probe depends on the crate and its TypeScript wrapper. Its check waits for the build that stages the executable.                                |
| Nested | `packages/modeling-core/rust`   | The npm parent lists `core-napi` and `core-wasm` in `implicitDependencies`. Both sibling binding crates depend on the native crate through Cargo. |
| Hybrid | `native/foundation/shared/core` | Keep the nested bindings and npm owner. A separate Python distribution can list `core-native` directly and retain its own version.                |

In the nested case a native edit reaches both bindings, the npm project
and its downstream applications. An edit confined to one binding reaches
the npm project and applications while leaving the sibling build reusable
if its inputs are unchanged. Each file belongs to the deepest project
containing it. Declare shared inputs and producer targets explicitly on
consumer tasks. Use `dependsOn` to wait for each binding build before
assembly and for assembly before smoke tests. These are ordinary project
relationships. The plugin supplies no Node-API, WASM or Python packaging.

## Identify a Python distribution

Releases through 0.0.7 do not recognize `python`. Install a
[local archive](#choose-one-installation-method) of this build. Merge
the following member into the existing plugin registration in `nx.json`.
Leave ordinary Cargo and Python projects unconfigured.

```json
{
  "plugins": [
    {
      "plugin": "@anarchitects/nx-rust",
      "options": {
        "members": {
          "python/native/Cargo.toml": {
            "projectName": "private-py",
            "python": {
              "pyproject": "python/pyproject.toml",
              "semanticManifest": "core/Cargo.toml",
              "consumers": ["reader"]
            }
          }
        }
      }
    }
  ]
}
```

In this example the Nx project `wheel` owns `python/`. The project
`reader` uses that distribution. The private PyO3 crate depends on a
local runtime which in turn depends on the core library. The Python
project keeps its own name, version and import module.

```toml
[project]
name = "Sample_Lib"
version = "1.2.3"

[build-system]
requires = ["maturin>=1.9,<2"]
build-backend = "maturin"

[tool.maturin]
bindings = "pyo3"
module-name = "sample._native"
manifest-path = "native/Cargo.toml"
```

- Member paths and `python` options start at the Nx root. Maturin resolves
  `manifest-path` from the directory of `pyproject.toml`. Use
  `../bindings/py/Cargo.toml` for a sibling binding, updating the member
  key too. Omit `manifest-path` for a colocated `Cargo.toml`. In that case
  use the same Nx project for both roles and omit the extra binding name.
- The member needs `publish = false`, one `cdylib` and a direct normal
  PyO3 dependency. Cargo resolves aliases and inherited workspace settings.
  Omit `semanticManifest` for a single direct local normal dependency other
  than PyO3. To select a deeper crate, include every intermediate member
  in discovery and give the path to the intended crate.
- Register one Nx project at the distribution root, for example through
  `project.json` or a Python plugin. No npm manifest is required there.
  Keep the Python name unique across selected distributions, including
  case and punctuation variants. A dynamic version stays unresolved.
  Inspect `metadata.nxRust.python` on the binding to see the mapping.
- The distribution depends on the binding unless they share a project.
  Optional `consumers` names existing Nx projects that depend on the
  distribution. Omit it for edges already supplied by other tooling.
  If a cycle is reported, check the direction of your explicit edges.
  Run `yarn nx show projects --affected --files=python/pyproject.toml`
  to check that the distribution and reader are selected.

Discovery only reads metadata. It needs the [offline Cargo
prerequisites](#offline-requirements-and-troubleshooting) and runs no
Python interpreter or build backend. Keep your existing build, test and
packaging targets. To roll back, restore the explicit project edges and
remove `python` or set it to `false`. This leaves Python files, wheel
metadata and publication channels untouched.

## Schedule Python wheel tasks

If your Python project already builds a wheel, reuse that target. For
the example above, add this object as `python.tasks` on the binding.

```json
{
  "producerProject": "wheel",
  "producer": "build-wheel"
}
```

Keep the producer's working directory in the original Cargo workspace.
For example, a project using uv and the Maturin backend can define
`build-wheel` in `python/project.json` as follows. This project requires a
Rust check before packaging. Keep any prerequisites on the producer so
they also run when you invoke it directly.

```json
{
  "executor": "nx:run-commands",
  "options": {
    "cwd": "python",
    "command": "uv build --no-sources --wheel --out-dir dist"
  },
  "dependsOn": [{ "projects": ["private-py"], "target": "cargo-check" }],
  "outputs": ["{projectRoot}/dist"],
  "cache": false
}
```

| Key       | Default binding target | Waits for                                           |
| --------- | ---------------------- | --------------------------------------------------- |
| `build`   | `python-build`         | The selected wheel producer                         |
| `test`    | `python-test`          | The binding's host Cargo test target                |
| `prepare` | `python-prepare`       | The build, or the producer when `build` is disabled |

These uncached aliases write no files. The producer owns one declared
output directory. Keep other writers outside it. Omit `producerProject`
for a producer on the binding itself. With colocated projects, use
`wheel` in place of `private-py` in task dependencies. A Python Nx
plugin is optional. Keep your Python tests, dependencies and build
commands with their existing owners.

On the reader's existing wheel check, add
`{ "projects": ["private-py"], "target": "python-prepare" }` to
`dependsOn`. Have that check read the wheel from `python/dist`.
Use `{ "dependentTasksOutputFiles": "**/*.whl", "transitive": true }`
in its inputs to reach the producer through the aliases. Inspect
`yarn nx run reader:check-wheel --graph`. You should see the Rust check,
one wheel build, then preparation and your check. Never make the
producer depend on preparation. Nx rejects that cycle before execution.

Rename any alias with a literal target name or set it to `false`.
Explicit binding targets and included scripts take precedence. If the
binding already owns `python-build` with a declared wheel output, use
`"tasks": {}`. The plugin schedules the selected target without inspecting
wheel contents, staging files or managing its cache. Keep wheel tasks
uncached until you can verify restoration and invalidation for your
toolchain. To revert, restore direct dependencies on the original producer
and remove `tasks` or set it to `false`. Discovery stays enabled.

## Identify a browser WASM binding

Releases through 0.0.3 reject the `wasm` option. Install a
[local archive](#choose-one-installation-method) of this build and merge
the member into your existing plugin entry in `nx.json`. This example
enables discovery only. Keep your current build and staging commands.
You can [schedule your existing producer](#schedule-browser-wasm-tasks)
or [let the plugin build and stage the binding](#build-and-stage-a-browser-wasm-binding).

Suppose `packages/example` owns the npm package and its private browser
adapter depends on the Rust library in `packages/example/rust`.
All paths start at the Nx workspace root.

```json
{
  "plugins": [
    {
      "plugin": "@anarchitects/nx-rust",
      "options": {
        "members": {
          "packages/example/bindings/wasm/Cargo.toml": {
            "projectName": "example-browser",
            "wasm": {
              "packageJson": "packages/example/package.json",
              "semanticManifest": "packages/example/rust/Cargo.toml",
              "outputPath": "dist/example/browser"
            }
          }
        }
      }
    }
  ]
}
```

Run `yarn nx show project example-browser --json`. In `metadata.nxRust.wasm`,
`target` names the Cargo library. `semantic` identifies the local crate,
its Nx owner and its resolved import name, including any Cargo alias.
`distribution` identifies the npm package and its Nx project. The only
accepted `tool` and `rustTarget` values are the defaults `wasm-bindgen` and
`wasm32-unknown-unknown`. Discovery reads frozen Cargo metadata without
running the binding tool or requiring the WASM target to be installed.

- Use `publish = false`, one `cdylib` library and a direct normal dependency
  on `wasm-bindgen`. Cargo resolves inherited and renamed dependencies.
  Omit `semanticManifest` if there is just one other direct local normal
  dependency. Otherwise select its manifest explicitly.
- Point `packageJson` at the owning npm package. Nx must resolve its project
  at that directory and the binding at a separate root.
  Reserve a dedicated `outputPath` under workspace
  or binding `dist/`. Discovery records the directory without creating it.
  Your package controls its loader, initialization, declarations and exports.
- To move the adapter to `bridges/web`, update the member key and Cargo
  paths while keeping the Nx name and distribution mapping. An explicit
  Nx name must agree with `projectName`. Node-API and browser bindings can
  use separate crates or [share one member](#share-one-binding-member).
  WASI targets are outside this browser integration.
- Omit `wasm` or set it to `false` for ordinary Cargo discovery. Set the
  member's `enabled` to `false` to skip that member entirely.

## Schedule browser WASM tasks

The `wasm` mapping alone adds no tasks. To schedule a build you already
own, set `wasm.tasks` to the following object in the example above.

```json
{
  "producer": "compile-web"
}
```

In this example, the binding's existing `compile-web` target calls your
build script. It needs one output matching `wasm.outputPath`, with
`cache: false` until the complete browser artifacts can be restored safely.
Here is a target configuration for a workspace that already has
`tools/build-web.mjs` and a semantic project named `semantic`.

```json
{
  "command": "node tools/build-web.mjs",
  "dependsOn": [{ "projects": ["semantic"], "target": "cargo-build" }],
  "inputs": [
    "default",
    "^default",
    "{workspaceRoot}/tools/build-web.mjs",
    "{workspaceRoot}/glue/browser.d.ts"
  ],
  "outputs": ["{workspaceRoot}/dist/example/browser"],
  "cache": false
}
```

| Key       | Default target | Waits for                                                        |
| --------- | -------------- | ---------------------------------------------------------------- |
| `build`   | `wasm-build`   | The selected binding producer                                    |
| `test`    | `wasm-test`    | The member's Cargo test target on the host                       |
| `prepare` | `wasm-prepare` | The binding build, or the producer directly if build is disabled |

These uncached scheduling targets write no files. The producer owns the
binary, glue and declarations. The host Cargo tests do not exercise a
browser. Keep browser testing on the app.

Set `build`, `test` or `prepare` to a literal target name or `false`.
Use an existing target on the binding for `producer`. Explicit binding targets
and included package scripts take precedence. If the binding already owns
`wasm-build` with that output, use `"tasks": {}`. The ordinary Cargo build
discards its temporary output and cannot supply browser assets.

The plugin adds the npm project's dependency on the binding. Keep the
package's assembly and the app's build with their existing owners.
Add `{ "projects": ["example-browser"], "target": "wasm-prepare" }` to
assembly's `dependsOn`. Give assembly its own output outside the binding
stage. Include the loader, export map and declarations in assembly inputs.
Add `{ "dependentTasksOutputFiles": "**/*", "transitive": true }` to those
inputs to reach the producer through the scheduling targets.
Make the binding depend on shared glue projects and
the app depend on the package through imports or `implicitDependencies`.
Have the app build wait for assembly and include its browser assets as inputs.

Inspect `yarn nx run example-browser:wasm-prepare --graph` and your app's
build graph. To restore manual scheduling, restore explicit dependencies
and remove `tasks` or set it to `false`. This preserves discovery.

## Build and stage a browser WASM binding

To let the plugin run Cargo and `wasm-bindgen`, remove `producer` from
`wasm.tasks` and add `execution` directly to `wasm`. For example, this
`wasm` object selects an adapter with a Cargo feature named `browser`.

```json
{
  "packageJson": "packages/example/package.json",
  "semanticManifest": "packages/example/rust/Cargo.toml",
  "outputPath": "dist/example/browser",
  "execution": {
    "profile": "release",
    "features": ["browser"],
    "noDefaultFeatures": true
  }
}
```

Provision `wasm32-unknown-unknown` for the active Rust compiler and install
the `wasm-bindgen` CLI matching the direct crate version in `Cargo.lock`.
Use `PATH` or set `WASM_BINDGEN` to the executable path. Have the locked
dependencies available offline. The plugin never installs tools or targets.

Run `yarn nx run example-browser:wasm-test` for the host Cargo tests and
`yarn nx run example-browser:wasm-prepare` for the web build. Both use the
selected member manifest, Cargo workspace directory and configured features.
Use `"execution": {}` for the dev profile and Cargo's default features.
The build fixes these options at inference time. Choose `dev` or `release`.
Use `tasks` to rename the targets or disable test or preparation. Explicit
test and preparation targets take precedence. Give the inferred build its
own enabled name and leave `cacheBuilds` off for this member.

By default the build runs uncached. It uses frozen Cargo in isolated scratch space and selects
the adapter's reported library artifact. The CLI generates web output.
For a library named `example_web`, the dedicated stage contains
`example_web.js`, `example_web.d.ts`, `example_web_bg.wasm` and
`example_web_bg.wasm.d.ts`. Extra files such as snippets require an
explicit producer. The previous generated set is cleared before a rebuild.
The plugin checks the module, the glue's binary reference and the presence
of declaration exports before moving the complete set into place.
Unexpected files and links block replacement. Keep loaders, public types
and npm exports in your distribution and make assembly wait for preparation.

To return to the existing build, remove `execution` and restore your
explicit producer and its output declaration. Keep only one writer for
the stage at a time.

### Load the binding in a browser

Suppose your existing ES module package `@sample/example` exposes
`answer(41)` and the Rust implementation returns `42`. Keep the same
root import. Have your assembly target copy the four staged files into
`browser/` next to the package's `loader.js`. Include both in your archive.
In the root export, keep your types first, route the `browser` condition
to `./loader.js` and keep any `node` entry separate. The loader can be as
small as this one in `packages/example/loader.js`.

```js
import init, { answer } from './browser/example_web.js';

export async function initialize() {
  await init();
}
export { answer };
```

In the browser app, let one caller initialize the module before making
any synchronous calls. This example retries once on failure.

```js
const api = await import('@sample/example');
try {
  await api.initialize();
} catch {
  await api.initialize();
}
document.body.textContent = String(api.answer(41));
```

Build the app after assembly and serve the resulting site over HTTP.
Expect **42** and a successful request for the emitted WASM asset.
The generated glue resolves the binary relative to its own module URL.
The [tested Vite app](https://github.com/anarchitects/anarchitecture-plugins/blob/main/tools/testing/rust-wasm-browser.mjs)
uses `base: './'`, `build.target: 'esnext'` and `build.assetsInlineLimit: 0`.
It uses the dev profile with the same feature selection and a dedicated
`dist/staged/browser` stage. Visitors need no Rust installation.

If initialization still rejects, surface the error and keep the API
unavailable. Check the browser network panel for the URL, status,
`application/wasm` content type and bytes. Redeploy matching glue and
binary together before retrying. To roll back, restore the previous
package and lockfile, rebuild the app and redeploy its matching assets.
Remove the `wasm` mapping before downgrading the plugin to 0.0.3.

### Reuse generated WASM locally

For a trusted local workspace and cache, add
`"localCache": true` **inside** the preceding `wasm.execution` object.
macOS ARM64 can restore generation. Other recognized hosts run generation
fresh with the same prerequisites. From the workspace root, run

```sh
export NX_DAEMON=false NX_NO_CLOUD=true NX_DISABLE_REMOTE_CACHE=true
yarn nx run example-browser:wasm-prepare
```

Only `wasm-build-generate` can restore the generated binding. Its uncached
prerequisite `wasm-build-check` fingerprints the live inputs before lookup.
The public `wasm-build` checks the selection and file digests again before
staging the four web files. Renaming the build renames both internal targets.
Keep their dependencies intact. Give each binding its own `outputPath` and
reserve the sibling paths formed by appending `-inputs` and `-generated`.
Only package the public stage after success. Run one writer per binding.

The key covers the resolved Rust sources, manifests, Cargo lock and config,
target libraries, profile, features, compiler, SDK, deployment settings,
plugin code and matching CLI version and executable. Provision the frozen
crates.io index, archives and sources in a Cargo home without configuration.
Use dedicated local crate directories. Source scans include ignored files
and skip `target`, `dist`, `.git`, `.nx` and `node_modules` directories.

Use only reviewed, reproducible dependencies. Local build scripts, local
proc macros, links in source trees, Git dependencies, custom compiler flags
and Cargo settings beyond workspace offline mode are unsupported. Avoid
undeclared inputs such as files outside the crate trees, changing wrappers,
clocks and ambient environment variables. A digest cannot authenticate
an untrusted cache. Keep remote caching and distributed execution off.

Keep the loader, export map, package types and browser assets in their
owners' inputs. Include staged dependency outputs in assembly and assembly
outputs in the app build. The [browser fixture](https://github.com/anarchitects/anarchitecture-plugins/blob/main/tools/testing/rust-wasm-browser.mjs)
uses `dependentTasksOutputFiles` with `transitive: true` across scheduling
aliases. An app or loader edit can reuse generation. The semantic crate's
host build retains its own cache policy.

For a fresh run, pass `--skipNxCache`. If a prerequisite fails or the
workspace falls outside this profile, remove `localCache` to restore the
uncached producer. Once idle, remove only the two dedicated cache directories
if no longer needed. Cache bypass alone keeps the profile checks enabled.

## Identify a Node-API binding

Use this option with a plugin build that supports `nodeApi`. Versions
0.0.1 and 0.0.2 do not recognize it. By default it adds discovery metadata only.
Keep your existing addon build, staging, loader, exports and package tasks.

Suppose `packages/example` owns the npm package `@sample/example` and
its Nx project is `example-js`. Its private binding depends on the library
in `packages/example/rust`. Pick the member key for your layout.

| Layout | Binding key in `members`                    | npm manifest in `nodeApi.packageJson` |
| ------ | ------------------------------------------- | ------------------------------------- |
| Nested | `packages/example/bindings/napi/Cargo.toml` | `packages/example/package.json`       |
| Split  | `bindings/node/Cargo.toml`                  | `packages/example/package.json`       |

Merge the nested example below into the existing plugin entry in
`nx.json`. For the split layout, substitute the second key and keep
`projectName` and both `nodeApi` paths unchanged. All paths start at
the Nx workspace root.

```json
{
  "plugins": [
    {
      "plugin": "@anarchitects/nx-rust",
      "options": {
        "members": {
          "packages/example/bindings/napi/Cargo.toml": {
            "projectName": "example-node",
            "nodeApi": {
              "packageJson": "packages/example/package.json",
              "semanticManifest": "packages/example/rust/Cargo.toml"
            }
          }
        }
      }
    }
  ]
}
```

Run `yarn nx show project example-node --json`. In `metadata.nxRust.nodeApi`,
`target` names the Cargo library. `semantic` identifies the selected crate,
its Nx project and its resolved Rust import name (`dependencyName`).
For a renamed dependency, `alias` preserves the manifest spelling, such
as `my-engine` for the Rust import `my_engine`.
`distribution` identifies the npm package and its Nx project. The npm
package name remains the root import. Discovery never loads the addon.

- Use a private binding (`publish = false`) with a `cdylib` library and a
  direct normal dependency on the `napi` crate. Keep the npm project at its
  own root. Existing explicit Nx names must agree with the mapping.
- Omit `semanticManifest` when there is exactly one direct local normal
  dependency other than `napi`. If several qualify, choose one of the
  reported manifests. Build and development dependencies do not qualify.
- To move the binding to a separate directory, update the member key and
  Cargo workspace paths. Keep the project name and distribution mapping.
  Remove `nodeApi` or set it to `false` to return to ordinary Cargo discovery.

The reference manifests use Node-API 10 with `napi` 3.17.0, `napi-derive`
3.8.0 and `napi-build` 2.7.0 (MIT). These are reference versions, not
required pins. Discovery uses offline Cargo metadata on the hosts above.
It requires no NAPI-RS CLI or Nx JS plugin and makes no native binary
compatibility claim.

## Schedule binding tasks

Choose one producer for the addon. Use `tasks` below to schedule a build
you already own, or [use `native`](#build-and-stage-a-node-api-addon) to
have Cargo build and stage the binding through the plugin.

If the binding already has a target called `compile-addon` that writes
the files for packaging, set `nodeApi.tasks` to this object in the
registration above.

```json
{
  "producer": "compile-addon"
}
```

Declare the files on that target, for example with
`"outputs": ["{workspaceRoot}/dist/addon"]`. Keep its existing command,
inputs, cache policy and prerequisites, including any required semantic
builds. The plugin adds an edge from `example-js` to `example-node`. Cargo
dependencies already connect the binding to the semantic crate and any
shared Rust crates. Declare other shared glue and app dependencies through
your existing JS imports or Nx project dependencies.

| Key       | Default target | Waits for                                                          |
| --------- | -------------- | ------------------------------------------------------------------ |
| `build`   | `node-build`   | `producer`, defaulting to the member's Cargo build target          |
| `test`    | `node-test`    | The member's Cargo test target                                     |
| `prepare` | `node-prepare` | The binding build, or the producer directly if `build` is disabled |

These are uncached scheduling targets. They do not generate or stage files.
The ordinary inferred Cargo build discards its temporary files. Select a
producer with declared outputs or set `prepare` to `false`. If the binding
already owns `node-build` with declared outputs, use `"tasks": {}`.
Explicit tasks and included package scripts keep their entire configuration.
Set a key to another target name or `false` to rename or disable inference
for it. If two plugins claim a target, rename it or use disjoint plugin filters.

Keep assembly on the distribution. A hand-authored package needs no JS
plugin. Give it an Nx project in `packages/example/project.json` with
`name` set to `example-js`. The following `targets.assemble` fragment
assumes your workspace already has an `assemble.cjs` script that reads
`dist/addon` and writes `dist/package.json`. If you already have an
assembly target, merge just the dependency into it.

```json
{
  "command": "node assemble.cjs",
  "dependsOn": [{ "projects": ["example-node"], "target": "node-prepare" }],
  "outputs": ["{workspaceRoot}/dist/package.json"],
  "cache": false
}
```

Make the app depend on the distribution and order its smoke test after
`example-js:assemble`. Check the schedule with `yarn nx run example-js:assemble --graph`.
Keep loaders, exports and package identity in the distribution. To return
to manual scheduling, restore explicit project and task dependencies
before removing `tasks`.

## Build and stage a Node-API addon

Use this option with a plugin build that supports `nodeApi.native`.
The published 0.0.1 and 0.0.2 versions do not support it. The examples
below use Node.js 24.24.0 with Node-API 10. Building the addon requires
the Rust toolchain. Installing a package that ships the matching prebuilt
addon can work without a compiler.

Keep the binding's existing `build.rs` with `napi_build::setup()`, its
`#[napi]` exports, and its own TypeScript declarations. Cargo runs the
NAPI-RS build script and macros. No NAPI-RS CLI or new npm package is
required. Provision the locked dependencies before running Nx.

In the [binding registration](#identify-a-node-api-binding), set
`nodeApi.native` to the following object. This example assumes a
`selected` feature and a declaration owned by the distribution.

```json
{
  "outputPath": "dist/example",
  "addon": "example.node",
  "declarations": ["packages/example/types/index.d.ts"],
  "profile": "dev",
  "features": ["selected"],
  "noDefaultFeatures": true
}
```

Omit `features` and `noDefaultFeatures` for Cargo defaults. The profile
defaults to `dev` and also accepts `release`. The Node architecture must
match Rust. On Linux the Node and Rust libc families must also agree.
A glibc check does not establish musl support. Run the following from the Nx root.

```sh
yarn nx run example-node:node-test
yarn nx run example-node:node-prepare
```

- `node-test` runs Cargo tests with the test profile, selected features
  and triple. It never stages files.
- `node-build` builds the selected library. It matches one Cargo
  compiler artifact by package ID, manifest, library and `cdylib` type.
  It checks the native library format and CPU before staging the `.dylib`,
  `.so` or `.dll` as `dist/example/example.node` with `dist/example/index.d.ts`.
- `node-prepare` waits for that build. Keep the assembly dependency
  shown above. Change your script to read `dist/example` instead of
  `dist/addon` and consume the files only after success.

The native option enables these tasks without a separate producer.
Use `nodeApi.tasks` to rename them or disable test or preparation.
If a project already defines `node-build`, choose a different build name.
Remove `tasks.producer` and keep `cacheBuilds` off this binding. Native
builds run fresh by default and tests always run fresh. They use private
Cargo scratch directories and ignore the NAPI-RS CLI's declaration scratch
settings.

On macOS, the plugin links the selected library with `cargo rustc --lib`
and sets its Mach-O install name to `@rpath/<addon>` using your configured
filename. For the example above, `otool -D dist/example/example.node` shows
`@rpath/example.node`. This keeps the temporary build directory out of the
install name. Build scripts and debug information can still embed paths
elsewhere in the binary.

All paths start at the Nx root. Choose a **dedicated, disposable**
subdirectory of workspace or binding `dist`. Give sibling producers
disjoint directories. Use a single `.node` filename. Optional declarations
are source files outside `dist` with distinct basenames and extensions
`.d.ts`, `.d.mts` or `.d.cts`. Symlinks and overlapping outputs are rejected.

Close processes that still hold the old addon open before replacing it,
especially on Windows. Starting a build invalidates the previously staged set. The complete new
directory appears only after compilation and all copies succeed. If a
writer lock remains after an abrupt termination, confirm no writer is
active before clearing the reported temporary directory. For an absent or
ambiguous artifact, check the selected library, profile and Cargo diagnostics.
To roll back, remove `native` and restore your original producer and
assembly dependencies. Ordinary Cargo targets remain available.

### Restore a selected addon locally

For a release addon with [reviewed crates.io dependencies](#review-cratesio-dependencies),
use `native.localCache` to restore compilation. Only `node-build-compile` can
hit the cache. The public `node-build` verifies the result before `node-prepare`
continues. Reserve the `-inputs` and `-compiled` sibling directories. Choose
either `localCache` or `localStage` for a binding.

#### Replay an existing native build

Use this optional path when several local consumers need the same clean
build. It caches the copy of the addon and declarations. The original build
must remain available. Running Cargo again can change the bytes even without
source edits, for example when a build script embeds a temporary path.

Add the following property to the `native` object above. Replace the shared
file with an actual workspace-relative input or omit `sharedInputs` if
there are none. Use a second dedicated directory, disjoint from all other
outputs.

```json
{
  "localStage": {
    "outputPath": "dist/staged/example",
    "sharedInputs": ["shared.txt"]
  }
}
```

Use `localStage` only with a trusted local workspace and cache.
The [host table](#reuse-local-build-outputs) lists where the copy can be
restored. The producer still builds the addon fresh.
Provision a clean Cargo home with the frozen crates.io archives, index
and matching sources, without custom Cargo configuration. Keep each local
crate in a dedicated subdirectory. From the workspace root, run these as
**separate invocations**, in order.

```sh
export NX_DAEMON=false NX_NO_CLOUD=true NX_DISABLE_REMOTE_CACHE=true
yarn nx run example-node:node-build
yarn nx run example-node:node-stage
```

The uncached build selects the files in `dist/example` and records a local
SHA-256 digest in `.nx-rust.sha256`. Keep that directory intact. Repeat
`node-stage` to restore `dist/staged/example/example.node` and
`dist/staged/example/index.d.ts`. Depend on `node-stage` for consumption.
Its uncached `node-stage-check` prerequisite verifies the snapshot before
Nx can restore files. Only `node-stage-copy` is cacheable. The public task
checks the restored bytes on every run. Keep both prerequisites enabled.
Set `localStage.targetName` to rename all three targets. The original
`node-prepare` still schedules a new build. Starting a replacement build
clears the previous replay. Never rebuild and replay the same binding
concurrently.

Nx hashes the selected files and digest, including ignored build outputs.
The digest covers the selected profile, triple, features, staging map,
declarations, package manifest, shared files, Cargo manifests and lock,
resolved dependency sources (including build scripts and proc macros),
Node and Node-API versions, module ABI, host runtime, compiler, linker,
SDK, deployment settings and plugin code. Each replay checks the crate
archives against the lock. The build uses a restricted environment. Remove compiler
overrides before use. Local crate scans include ignored files and exclude
`target`, `dist`, `.git`, `.nx` and `node_modules` directories.

Read outputs only after success. On changed inputs, a missing snapshot or
a digest failure, check the dependency sources and rebuild. Use
`--skipNxCache` on `node-stage` for a fresh copy. To opt out, remove
`localStage`, clear the two dedicated output directories when idle and
return to `node-prepare`. Keep explicit uncached targets for dynamic or
undeclared inputs, Git dependencies and custom toolchains.
This profile excludes remote caches, distributed execution, registry
operations and release packaging. A local digest provides no proof of
origin for an untrusted build.

### Keep the Node import stable

Keep the public package name, exports and synchronous root import in the
npm project. Make assembly wait for the JS build, `node-prepare` (or
`node-stage` for local replay) and any separate browser build. Package
the selected addon with its declarations, loader and entry points. Never
include the local snapshot file. Keep each producer's output directory
separate from the assembly directory.

The following two loader policies were tested with TypeScript 6.0.3
and Yarn 4.19.0. Choose and implement the policy in your package.

- **Native only** — A loader compiled with `@nx/js:tsc` 24.1.0 on Nx
  24.1.0 exposes the same addon at the root and `/native`. Unsupported
  hosts, missing files and unloadable binaries fail with diagnostics.
  Separate browser assets can use a subpath such as `/wasm`.
- **JavaScript fallback** — A distribution built with Nx, `@nx/js` and
  `@nx/vite` 24.1.1 and Vite 8.0.9 selects native code on macOS ARM64
  and JavaScript on Linux x64. On the native host, disabling addons or
  supplying an unloadable binary selects JavaScript. A missing file
  raises `MODULE_NOT_FOUND` so a packaging error stays visible.

These are examples of package behavior. The plugin neither selects a
loader nor publishes npm packages or Cargo crates. Your release process
chooses the binaries for each platform, versions, tags and channels.
If a clean install fails, check the installed export map, addon path and
Node-API level, then match the binary to the consumer's OS, CPU and libc.

After an export map change, rebuild the snapshot because the package
manifest is a build input. Test the packed archive in a clean app without
build tools. To roll back the app, restore its source, dependency pins
and lockfile together, reinstall and start a fresh process.

## Share one binding member

When a private `cdylib` exposes the same operations to Node and the browser,
put both mappings on one entry in `options.members`. Versions through
`0.0.4` require separate members or an explicit producer for one platform.
The example below is the value for your binding's `Cargo.toml` key.

```json
{
  "projectName": "example-binding",
  "nodeApi": {
    "packageJson": "packages/example/package.json",
    "semanticManifest": "packages/example/rust/Cargo.toml",
    "native": {
      "profile": "release",
      "addon": "example.node",
      "outputPath": "dist/example/native"
    }
  },
  "wasm": {
    "packageJson": "packages/example/package.json",
    "semanticManifest": "packages/example/rust/Cargo.toml",
    "outputPath": "dist/example/browser",
    "execution": { "profile": "release" }
  }
}
```

Both mappings must resolve to the same npm package and local semantic
crate. Make that dependency available on both platforms. Put `napi` and
`napi-derive` under `[target.'cfg(not(target_arch = "wasm32"))'.dependencies]`
and `wasm-bindgen` under `[target.'cfg(target_arch = "wasm32")'.dependencies]`.
Use the corresponding Rust conditions on the exports. In `build.rs`, call
`napi_build::setup()` only when `CARGO_CFG_TARGET_ARCH` differs from
`wasm32`. Discovery checks the resolved dependencies for those two specific
conditions. It does not inspect Rust source or execute the build script.

Run `yarn nx show project example-binding --json` to see both records in
`metadata.nxRust`. Run `yarn nx run-many -p example-binding -t node-build wasm-build --parallel=2`
to produce both outputs. Use distinct task names and disjoint output
directories. Both builds are uncached by default. Keep WASM `localCache`
off for crates with a local build script. An edit to the shared source
affects one Nx project and can rebuild both products.

To keep an explicit native producer, omit `nodeApi.native` and
`nodeApi.tasks`. This retains Node-API metadata while WASM execution stays
independent. Remove either mapping or set it to `false` to return to a
single binding.

## Migrate and roll back

1. Save your Nx configuration, manifests and lockfiles. Record the current
   project names, graph, affected sets, task order and staging paths.
2. Install and register alongside explicit targets. Map existing identities
   before moving files. Compare the resolved projects and task graphs and
   run the native and downstream checks.
3. Remove a redundant Cargo edge or task only after verifying its inferred
   equivalent. Keep custom builds, distribution edges and release mappings.
   An ordinary inferred build discards its outputs, so it cannot replace a
   producer that stages files for another task.
4. To roll back, restore the explicit tasks, edges, defaults and project
   declarations at the current paths, then remove the registration. Recheck
   the graph and affected sets. Rerun builds, tests and downstream checks
   with `--skipNxCache`. Restore the previous Yarn manifest and lockfile
   and reinstall if you also want to remove the dependency.

Native use remains independent of Nx and Node. From the Cargo workspace
root you can run `cargo build --workspace --all-features --frozen` and
`cargo test --workspace --all-features --frozen` when those features are
compatible. Direct Cargo commands use your normal target directory.

## Offline requirements and troubleshooting

Install Cargo and rustc on `PATH` beforehand. Prepare the dependency cache
and lockfile for each workspace separately. From the affected workspace,
reproduce resolution with the same toolchain. If `isolateDiscovery` is enabled,
unset the four compiler overrides listed above for this command.

```sh
cargo metadata --frozen --format-version 1 --all-features --manifest-path Cargo.toml
```

Check the manifest and lockfile, including optional dependencies. If the
command fails, repair the native workspace or provision missing dependencies
before retrying Nx. For incomplete dependency IDs or unsupported conditions,
check the reported member and resolution with the verified Cargo version.
For a missing project, check registration filters and the dependency's exact
manifest location inside the Nx workspace. Discovery never runs a build,
installs a toolchain or refreshes a lock. Cargo can create bookkeeping
files in `CARGO_HOME`.

When a task fails, inspect the reported manifest, command and
Cargo diagnostics. For an identity mismatch, check the member name and
refresh the Nx graph. For a skipped task, resolve its failed prerequisite
first. A missing command, interruption or nonzero exit fails the run even
when `VERCEL` is set.

Use trusted checkouts and toolchain configurations. Offline mode governs
Cargo resolution. It cannot prevent arbitrary build scripts, wrappers or
tests from using the network or changing files. Discovery invokes Cargo
for matching manifests even when you request an unrelated Nx task. With
no matching manifests and no selectors, it contributes nothing.

## Public API and support

The CommonJS package root exposes `name`, `createNodes`, its
`createNodesV2` alias and `createDependencies`, with `RustPluginOptions`
and `RustMemberOptions` types. Nx loads the Cargo and staging executors
through `@anarchitects/nx-rust/executors.json`. Use inferred targets to supply
their project metadata. The `/package.json` subpath exposes the manifest
and `/fingerprint` supports Nx's local build cache input.

Security updates cover the latest release. Report problems in
[Plugins issues](https://github.com/anarchitects/anarchitecture-plugins/issues)
with the relevant versions, a minimal workspace and sanitized diagnostics.
Report vulnerabilities privately using the
[security policy](https://github.com/anarchitects/anarchitecture-plugins/blob/main/.github/SECURITY.md).

The package includes `LICENSE` and `NOTICE` alongside this README.
You can also read the [Apache-2.0 license](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/rust/LICENSE)
and [notices](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/rust/NOTICE) online.
