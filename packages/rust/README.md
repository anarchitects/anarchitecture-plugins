# @anarchitects/nx-rust

Discover Cargo workspace members as Nx projects in an existing checkout.
The plugin reads frozen Cargo metadata and records local dependency paths
in project metadata. Keep your explicit Nx dependency edges and targets
during this discovery-only preview.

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

Add the following entry to the existing `plugins` array in `nx.json`.
No generator or `nx add` setup step is needed.

```json
{
  "plugins": ["@anarchitects/nx-rust"]
}
```

Run `yarn nx show projects`. A package named `example` in
`crates/example/Cargo.toml` defaults to `rust-example`.
Run `yarn nx show project rust-example --json` to see its root and
`metadata.cargo`. This includes the package name, workspace manifest,
default membership and local dependency manifest paths relative to the
Nx root. A virtual workspace root contributes no project of its own.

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

## Offline requirements and troubleshooting

Install Cargo and rustc on `PATH` beforehand. Prepare the dependency cache
and lockfile for each workspace separately. From the affected workspace,
reproduce resolution with the same toolchain.

```sh
cargo metadata --frozen --format-version 1 --all-features --manifest-path Cargo.toml
```

Check the manifest and lockfile, including optional dependencies. If the
command fails, repair the native workspace or provision missing dependencies
before retrying Nx. The plugin never runs a build, installs a toolchain or
refreshes a lock. Cargo can create bookkeeping files in `CARGO_HOME`.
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
check builds only in temporary storage.

Report problems in [Plugins issues](https://github.com/anarchitects/anarchitecture-plugins/issues)
with the relevant versions, a minimal workspace and sanitized diagnostics.

Licensed under [Apache-2.0](./LICENSE). See [NOTICE](./NOTICE).
