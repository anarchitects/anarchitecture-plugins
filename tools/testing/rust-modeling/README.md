# Modeling Foundation packed consumer

Compare the same application with explicit Cargo targets and the packed
Rust plugin. The test runs both a nested binding and a separate crate,
then restores the original targets and the pinned TypeScript application.
It uses disposable workspaces and never publishes packages.

## Run locally

Check the [executor requirements](../../../packages/rust/README.md#compatibility).
From the repository root, provision the Cargo dependencies and the npm
archives used for offline rollback. The test verifies both Modeling archive
integrity pins before installing the application.

```sh
cargo fetch --locked --manifest-path tools/testing/rust-native/Cargo.toml
npm cache add https://registry.npmjs.org/@anarchitects/modeling-core/-/modeling-core-0.0.4.tgz
npm cache add https://registry.npmjs.org/@anarchitects/modeling-metamodel/-/modeling-metamodel-0.0.4.tgz
npm cache add tslib@2.9.1
yarn nx run nx-rust:test-modeling
```

## Verified scope

The plugin comparison ran on macOS ARM64 with Nx, devkit and JS 24.1.0,
Yarn 4.19.0, TypeScript 6.0.3, Node 24.24.0 (Node-API 10), npm 11.21.3
and Rust/Cargo 1.100.1.
It checks the published 0.0.4 archive pins, then uses local fixtures
with the 0.1.1 npm and branded 0.0.2 Cargo identities. The fixtures
exercise selected calls and browser asset ownership only. The earlier
[0.1.0 cutover](https://github.com/anarchitects/anarchitecture-plugins/issues/699#issuecomment-7773102079)
and [branded 0.0.1 crates](https://github.com/anarchitects/anarchitecture-plugins/issues/699#issuecomment-7838296903)
have separate Modeling results for macOS ARM64 and Linux x64 glibc and
musl. This plugin check adds no Linux or browser runtime coverage.
