# @anarchitects/nx-rust

Discover Cargo workspace members, local dependencies and six tasks per
crate without generating project files. Nx selects affected projects and
schedules tasks. Cargo resolves the workspace offline and runs native work.
Keep binding and packaging tasks in the consumer workspace.

## Try a local archive

This package is unreleased. Build and pack it from the Plugins repository
with dependencies installed.

```sh
yarn nx run nx-rust:build
npm pack ./packages/rust --ignore-scripts
```

In a disposable consumer with matching `nx` and `@nx/devkit` peers, install
the archive as a development dependency. Replace the sample path with the
absolute path to the archive.

```sh
yarn add -D @anarchitects/nx-rust@file:/path/to/anarchitects-nx-rust-0.0.0.tgz
```

Place the following entry first in the existing `plugins` array in `nx.json`.
No generator or `nx add` setup step is needed.

```json
{
  "plugins": ["@anarchitects/nx-rust"]
}
```

Run `yarn nx show projects`. A package named `example` in
`crates/example/Cargo.toml` defaults to `rust-example`.
Run `yarn nx show project rust-example --json` to see its root and
`metadata.cargo`. This includes the package name and version, workspace
manifest, default membership, local dependency manifests relative to the Nx
root and external dependencies by name and version. A virtual workspace
root contributes no project of its own.

## Limit discovery

For a root workspace with an existing `crates/example` member, replace
the string entry with the following object to select that workspace and
give the member an Nx name.

```json
{
  "plugin": "@anarchitects/nx-rust",
  "include": ["Cargo.toml", "crates/**/Cargo.toml"],
  "exclude": ["crates/fixtures/**"],
  "options": {
    "workspaceManifests": ["Cargo.toml"],
    "members": {
      "crates/example/Cargo.toml": { "projectName": "example-native" }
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
  Existing explicit project names take precedence. Give unnamed members
  a `projectName` or accept the `rust-` prefix. Conflicting names,
  duplicate selectors and stale mappings fail discovery.

## Run a task

Run `yarn nx run rust-example:cargo-test` to test one package. To inspect
the schedule without running Cargo tasks, use
`yarn nx run-many -p rust-example -t cargo-test --graph=tasks.json`.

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
one member. Replace the manifest path and feature with values from your workspace.

```json
{
  "plugins": [
    {
      "plugin": "@anarchitects/nx-rust",
      "options": {
        "targetNames": { "build": "native-dev", "lint": false },
        "members": {
          "crates/example/Cargo.toml": { "targetNames": { "lint": "clippy" } }
        }
      }
    }
  ],
  "targetDefaults": {
    "cargo-test": {
      "options": { "features": ["extra"], "noDefaultFeatures": true }
    }
  }
}
```

Member settings override plugin settings per action. Use distinct names or
`false` to opt out. Task prerequisites follow the producer's configured
name. If a producer opts out, provide an explicit build with the plugin-wide
name (or the default name when disabled globally). Otherwise enable the
producer or take ownership of the dependent target.

Nx applies workspace target defaults. All actions except format accept
`features` (a list), `noDefaultFeatures` (a boolean) and `target` (only
`aarch64-apple-darwin` in this preview). Omit them for the package's default
features and native host. The plugin selects the actual Cargo package,
manifest and profile. Scope feature options to packages that support them.

For a single invocation, put executor options after `--` so Nx forwards
them for validation. For example, if the crate defines both features, run

```sh
yarn nx run rust-example:cargo-test -- --features=first,second --noDefaultFeatures=true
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
policy to Nx. Keep explicit builds that stage binaries for downstream tasks.

**Inferred tasks run uncached by default.** Builds verify compilation and
discard scratch. Check, test, lint and format always run fresh and declare
no outputs. Narrow any conflicting cache defaults to explicit targets.
Keep registry checks, mutations and tasks with uncontrolled inputs uncached.

## Reuse local build outputs

For a reproducible member, set `cacheBuilds` in its existing registration
to opt in to local dev and release build caching. An empty object selects
the default features and native host.

```json
{
  "plugin": "@anarchitects/nx-rust",
  "options": {
    "members": {
      "crates/example/Cargo.toml": {
        "projectName": "example-native",
        "cacheBuilds": {}
      }
    }
  }
}
```

Run `NX_NO_CLOUD=true yarn nx run example-native:cargo-build`. Inspect
`yarn nx show project example-native --json` for the exact `outputs`.
For a binary named `example`, the dev task stages
`crates/example/dist/nx-rust/aarch64-apple-darwin/dev/default/example`.
Release uses the separate `release` directory. Libraries stage their
`.rlib` files. Only consume the listed files after a successful task.
Keep downstream edges and `dependsOn` explicit. Nx can restore those
files without restoring Cargo's temporary directories.

To fix a feature selection, use e.g.
`"cacheBuilds": { "features": ["extra"], "noDefaultFeatures": true }`.
The optional `target` accepts only `aarch64-apple-darwin`. Non-default
feature selections get separate directories named by a digest. The
selection applies to both build profiles. Remove conflicting defaults,
configurations or CLI overrides. Use ordinary uncached builds for ad hoc
options. Project-owned targets still win.

### When to opt in

- Use the verified macOS ARM64 toolchain with local caching only.
  Keep Nx Cloud off. Remote cache, distributed execution and other
  target triples are unverified.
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
  The key includes the checkout, plugin implementation, Cargo, compiler,
  sysroot, native tools, linker, SDK and deployment target. Use the
  workspace's `.cargo/config.toml` only for `net.offline`. Ancestor Cargo
  configuration, compiler wrappers, custom flags and build or profile
  overrides are incompatible with this mode.

If a prerequisite fails, remove `cacheBuilds` to restore ordinary Cargo
execution with the caller's environment. Keep explicit builds for custom
staging and consumers that require other artifacts.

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
yarn nx show projects --affected --files=crates/example/src/lib.rs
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

Keep edges from npm or Python distributions to their input projects in
the distribution's `implicitDependencies`. For example, an npm project can
list both private bindings. Changing one binding then selects its distribution
and downstream applications. The plugin assigns no binding or release roles.
When upgrading from discovery alone, compare the inferred graph with your
explicit edges before removing any redundant Cargo links. Restore those
links and any tasks you removed before unregistering the plugin.

## Offline requirements and troubleshooting

Install Cargo and rustc on `PATH` beforehand. Prepare the dependency cache
and lockfile for each workspace separately. From the affected workspace,
reproduce resolution with the same toolchain.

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
Inferred tasks require macOS ARM64. Install Clippy for lint and rustfmt
for format. When a task fails, inspect the reported manifest, command and
Cargo diagnostics. For an identity mismatch, check the member name and
refresh the Nx graph. For a skipped task, resolve its failed prerequisite
first. A missing command, interruption or nonzero exit fails the run even
when `VERCEL` is set.
Use trusted checkouts and toolchain configurations. To stop discovery,
remove the plugin registration. Native Cargo needs no Node or Nx installation.

## Verification and support

The local check targets macOS ARM64, Rust and Cargo 1.100.1, edition 2024,
resolver 3 and Node 24.24.0. Host combinations are Nx and devkit 24.1.0
with Yarn 4.19.0, and Nx and devkit 24.1.1 with Yarn 4.18.1.
Other toolchain combinations are unverified.

Run `yarn nx run nx-rust:test` for unit tests. Run
`yarn nx run nx-rust:test-package` with Corepack, npm and the native tools
including Clippy and rustfmt available to verify one archive on both hosts.
Yarn can access the registry
to provision the temporary hosts before discovery. The separate native
check builds only in temporary storage. The packed test checks split,
nested and relocated workspaces, the branded Cargo rename and exact
affected sets. It runs the six actions, checks task order, executes an
explicitly staged probe from Node and verifies reuse of an unchanged
project-owned sibling task. For opted-in builds it checks parallel dev and
release tasks, input changes, clean local restoration, fresh rebuild digests
and downstream execution. On Nx 24.1.1 it also compares Cargo edges with Nx before
running consumer-only `@nx/conformance` checks for both dependency directions.

Report problems in [Plugins issues](https://github.com/anarchitects/anarchitecture-plugins/issues)
with the relevant versions, a minimal workspace and sanitized diagnostics.

Licensed under [Apache-2.0](./LICENSE). See [NOTICE](./NOTICE).
