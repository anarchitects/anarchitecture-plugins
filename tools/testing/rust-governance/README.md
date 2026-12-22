# Governance Core packed consumer

Run `yarn nx run nx-rust:test-governance` to compare Community's explicit
Cargo targets with the installed Rust plugin in a disposable workspace.
The test reads [Community at 9285dc5](https://github.com/anarchitects/anarchitecture-community/tree/9285dc5d9a8e96aa9554b7a58e82225b6163e37b)
from a local Git repository. The [Community freeze](https://github.com/anarchitects/anarchitecture-community/issues/842)
still applies. No Foundation baseline has replaced this revision. The
conformance suite, callback tests, loader and dbt bridge remain upstream.

## Run locally

Use a checkout containing the pinned commit. The default location is
`../anarchitecture-community`. Set `NX_RUST_COMMUNITY_REPO` for another
location. The test extracts committed files only. Provision the Cargo
cache from a clean checkout of that revision and preload the Linux image
before running from the Plugins root.

```sh
export NX_RUST_COMMUNITY_REPO=../anarchitecture-community
cargo fetch --locked --manifest-path "$NX_RUST_COMMUNITY_REPO/Cargo.toml"
docker pull --platform=linux/amd64 node:24.24.0-bookworm-slim
yarn nx run nx-rust:test-governance
```

Community's explicit runner requires macOS ARM64, the Apple SDK, Python
3.11 or newer and Rust/Cargo 1.100.1. The loader selects native code on
Node 24.24.0 with Node-API 10 and synchronous ESM support. Docker must
support Linux x64 execution. The Linux probe runs offline without a host
mount and uses the same package as the native probe.

The original workspace uses Nx 24.0.6, below the plugin's peer range.
Both sides of this comparison use Nx, devkit, JS and Vite plugin 24.1.1,
Yarn 4.19.0, TypeScript 6.0.3, Vite 8.0.9 and npm 11.21.3. These versions
describe the fixture. The [plugin compatibility guide](../../../packages/rust/README.md#compatibility)
covers other hosts.

## What the comparison checks

- Preserve the explicit release library producer and its staged `.rlib`.
  Replace just the nested binding's `cargo-build` with the uncached
  Node-API build. Both use the locked external crates, the binding's
  `build.rs`, release mode and no default features. Compare project edges,
  affected projects and task order through Vite, packing and installation.
- Community's development packer produces a platform-specific package.
  Apply the retained 0.4.5 manifest and README, use the portable loader
  from source and emit declarations from the original TypeScript project.
  Compare the file list and all non-binary files with the verified 0.4.5
  archive. Check the installed addon against the fresh build.
- Install offline with scripts disabled and only Node on the executable
  path. Check typed imports, synchronous calls, all 43 conformance cases
  and callbacks. Trace native calls on the qualified host. Linux x64 uses
  JavaScript even when the binary is absent. On the qualified host,
  disabled or unloadable addons select JavaScript, while a missing binary
  propagates `MODULE_NOT_FOUND`.
- Restore the application's earlier manifest and lockfile with `npm ci`
  and exercise 0.4.4 again. A failed Rust compile must leave no stale
  addon or new portable package. Restoring the explicit targets must
  recover both original files from the local cache with matching hashes.

The archives are local test inputs. This check publishes nothing and
requires no Linux native build.
