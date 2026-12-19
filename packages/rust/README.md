# @anarchitects/nx-rust

Discover Cargo workspace members and their local dependencies in the Nx
project graph. Cargo resolves the workspace offline. Nx uses the resulting
edges to select affected projects. Keep explicit targets and cross-language
dependencies in the consumer workspace.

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
- The plugin validates `targetNames` at plugin and member level for the
  [planned actions](https://github.com/anarchitects/anarchitecture-plugins/blob/main/docs/architecture/nx-rust-first-release.md#targets-and-execution).
  No targets are inferred yet.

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
without changing a member manifest. This preview adds no task prerequisites.

Keep edges from npm or Python distributions to their input projects in
the distribution's `implicitDependencies`. For example, an npm project can
list both private bindings. Changing one binding then selects its distribution
and downstream applications. The plugin assigns no binding or release roles.
When upgrading from discovery alone, compare the inferred graph with your
explicit edges before removing any redundant Cargo links. Restore those
links before removing the plugin.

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
manifest location inside the Nx workspace. The plugin never runs a build,
installs a toolchain or refreshes a lock. Cargo can create bookkeeping
files in `CARGO_HOME`.
Use trusted checkouts and toolchain configurations. To stop discovery,
remove the plugin registration. Native Cargo needs no Node or Nx installation.

## Verification and support

The local check targets macOS ARM64, Rust and Cargo 1.100.1, edition 2024,
resolver 3 and Node 24.24.0. Host combinations are Nx and devkit 24.1.0
with Yarn 4.19.0, and Nx and devkit 24.1.1 with Yarn 4.18.1.
Other combinations are unverified.

Run `yarn nx run nx-rust:test` for unit tests. Run
`yarn nx run nx-rust:test-package` with Corepack, npm and the native tools
available to verify one archive on both hosts. Yarn can access the registry
to provision the temporary hosts before discovery. The separate native
check builds only in temporary storage. The packed test checks split,
nested and relocated workspaces, the branded Cargo rename and exact
affected sets. On Nx 24.1.1 it also compares Cargo edges with Nx before
running consumer-only `@nx/conformance` checks for both dependency directions.

Report problems in [Plugins issues](https://github.com/anarchitects/anarchitecture-plugins/issues)
with the relevant versions, a minimal workspace and sanitized diagnostics.

Licensed under [Apache-2.0](./LICENSE). See [NOTICE](./NOTICE).
