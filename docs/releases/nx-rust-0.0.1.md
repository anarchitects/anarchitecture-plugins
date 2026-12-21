# Rust plugin 0.0.1 candidate

[First publication #731](https://github.com/anarchitects/anarchitecture-plugins/issues/731) ·
[Consumer guide](../../packages/rust/README.md) · 21 December 2026

**Release and upload on hold.** The source manifest stays at `0.0.0` until Nx
versions the package. No release, tag, publication or consumer migration
has been approved. The [preview decision](../audits/nx-rust-release-readiness/README.md)
covers preparation only.

## Candidate identity

This section records the original local preview. For the archive used by
the signing rehearsal, see [Rehearsal archive](#rehearsal-archive).

The original preview used [source base 9b99159](https://github.com/anarchitects/anarchitecture-plugins/commit/9b9915927a4b892dcc458053e57ace1d657e518e)
with the following local changes. Git blob IDs identify the tested inputs
before a release commit exists.

| Input                                            | Git blob                                   |
| ------------------------------------------------ | ------------------------------------------ |
| `nx.json`                                        | `8a34ddcc99d1c24766201433f961b38783171bf3` |
| `packages/rust/README.md`                        | `97b0420beb9604033d96a7ca1726cfdf2f3d0af9` |
| `packages/rust/package.json` before versioning   | `4256890592216081a86455ff6d9a01ce7e91aef2` |
| `packages/rust/package.json` after Nx versioning | `a65a19d7300fad545a7123368ef9b57dc35e83f6` |
| `tools/testing/rust-package.mjs`                 | `4054f516e0b2f5ad4fd14330038011cca598de5f` |
| `tools/testing/publish-workflow.test.cjs`        | `62f9fff5d9d48b819ed0aefca9b101d6c6ac6289` |

- Archive `anarchitects-nx-rust-0.0.1.tgz`, 30,223 bytes, SHA-256
  `4d05e54971d272737301266257731c5e6fa377e9d468785ea88a50f235ff7ec6`.
- Workspace `yarn.lock` SHA-256
  `98c62859ce54fa828f2803a3fc679f0b69a53b97af82ba05d37fce252be7f2a8`.
- Combined Rust harness SHA-256
  `58a2ffec0a80ce0ad7cf4fb2057ba1e8ca3e96e9c0f5b30d8071e8cb1f111232`.

Comparing the 48 extracted files against the accepted preview showed two
changes. The manifest now carries `0.0.1` and requests public npm access.
The README separates the exact npm install from a version-independent
local archive. All 14 CommonJS modules, their declarations and declaration
maps, executor collection, Cargo schema, Apache-2.0 LICENSE and NOTICE were
byte-identical. No plugin runtime changes or migrations are required.

## Dependency decision

Keep `nx` and `@nx/devkit` as aligned, host-owned peers on the two verified
patches. This preserves the [first-release contract](../architecture/nx-rust-first-release.md#verification-matrix).
The [Nx listing guide](https://nx.dev/docs/kb/publish-plugin#list-your-nx-plugin)
requests a direct devkit dependency and no direct or peer dependency on Nx.
[Registry follow-up #730](https://github.com/anarchitects/anarchitecture-plugins/issues/730)
needs clarification from Nx or a separate packaging change with fresh
consumer checks before submission. No listing or wider support is claimed.

## Version and release checks

The [initial release policy](../adr/adr-package-initial-release-and-nx-versioning.md)
requires an explicit first version. Nx 24.1.0 selected only `nx-rust`,
proposed the annotated tag `nx-rust@0.0.1` and rendered a project GitHub
changelog covering the seven `init(nx-rust)` changes from #721 through #727.
The workspace pre-version command built seven projects. Only the Rust
manifest changed during isolated versioning. The lockfile remained identical.
No Git changes were staged and no local changelog file was configured.
Repeat the preview against the final source to include later commits.

Without an explicit specifier Nx proposed no version change for the same
history. The [commit type table](../../CONTRIBUTING.md#commit-messages)
documents the zero-major adjustment. The workspace now gives `perf` and `revert`
patch bumps where Nx defaulted to none. In disposable Git fixtures using
these mappings, Nx left `init` at `0.0.0` and ignored documentation, build,
types and examples changes. On `0.2.0`, features, fixes, performance changes,
refactors and reverts produced `0.2.1`. Both `!` and a `BREAKING CHANGE`
footer produced `0.3.0`. On `1.0.0`, a feature produced `1.1.0` and a fix
produced `1.0.1`.

## Local verification

Two separate checkouts produced byte-identical archives. Uncached build,
lint, typecheck, 56 unit tests, harness lint, TypeScript 5.9.3 compatibility
and 23 offline release workflow tests passed. The workflow fixture checks
the exact first-release arguments, tag parsing and rejection of the
`0.0.0` manifest for the `0.0.1` tag. It uses a simulated registry.

The host was macOS 27.2.1 ARM64 with Node 24.24.0, Corepack 0.37.0,
npm 11.21.3, TypeScript 6.0.3 and Yarn's node-modules linker.
Native checks used Rust and Cargo 1.100.1, edition 2024, resolver 3,
`aarch64-apple-darwin`, Clippy 0.1.100, rustfmt 1.11.0, Apple clang 21.0.0,
ld 27200 and SDK 27.3.

| Nx, devkit and JS | Yarn   | Packed checks | Registry resolution SHA-256                                        |
| ----------------- | ------ | ------------- | ------------------------------------------------------------------ |
| 24.1.0            | 4.19.0 | Passed        | `6c2f4717709274d36f7c4bfeea75d2eb321bb6f38f84ddf7783aa02d38c3c89b` |
| 24.1.1            | 4.18.1 | Passed        | `51854440daec638543054ee3e907f64cf44351f501c2255fff6b7057155aa9f2` |

Both hosts installed the same archive with `yarn nx add`, resolved their
own Nx and devkit, loaded the plugin through CommonJS and ESM and resolved
the executor, schema and fingerprint. The Cargo files and `nx.json` stayed
unchanged until manual registration. All four configuration examples ran.
The resolution fingerprints matched the preview.

The [consumer and rollback comparison](../audits/nx-rust-consumer-rollback/README.md)
passed again. All six staged files matched after clean replay in each
split configuration. The nested and relocated layouts preserved affected
sets, sibling reuse and assembly order. Explicit rollback passed fresh
downstream checks. Both hosts passed native Cargo parity, failure and
interruption cases, parallel cache isolation and restoration. Only 24.1.1
ran the conformance checks. No Cargo proxy connections were observed.
Remote cache, distributed execution and installation from npm remain
unverified.

## Rehearsal archive

[Run 50677409026](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/50677409026)
stopped at inspection before signing. The original preview used Homebrew
Node with zlib `1.2.12`. Its 48 files and the entire uncompressed tar stream
matched the hosted artifact, but the gzip bytes differed. The run logged
Node and npm versions without recording zlib.

Two independent checkouts of [5c7a6f7](https://github.com/anarchitects/anarchitecture-plugins/commit/5c7a6f7def955f72c24a86141852d10c6b5fed99)
reproduced the hosted archive byte for byte with the official Node.js
24.24.0 macOS ARM64 build, zlib `1.4-02826db` and npm 11.21.3. Nx changed
only the Rust manifest in each checkout. The rehearsal checks the following
digests of the **compressed** `anarchitects-nx-rust-0.0.1.tgz` (30,300 bytes).

- Inspection SHA-256
  `f24144fc721b65384139292c6669a7d9dce6148b825db1e980891600990574df`.
- Signer SHA-512
  `a42c95325752647ceaa3545fef5bafe9c55f6aeed8faba841ede5634720fc5269cb446fc4f3d98c412171f084c83ae92b0ad145cd4f269ef586d0a4f84d44934`.

Stop on a mismatch. Investigate the runtime and archive contents, then
repeat the build in two clean checkouts. Review both pins together against
the same bytes before changing either. Never accept a second digest or
use a decompressed comparison to authorize signing. Keep the failed run
and local reproductions for comparison only.

## Reproduce locally

Use the [official Node.js distribution](https://nodejs.org/dist/v24.24.0/)
for `darwin-arm64`. Verify the download against the distribution checksums,
extract it into a temporary directory and put its `bin` directory first on
`PATH`. Enable Yarn in that directory with the bundled `corepack enable yarn`.
The runtime check below applies to Rust archive packaging only. It leaves the
consumer requirements unchanged.

Start in a disposable checkout of the reviewed source with full Git
history, tags and the repository origin. Disable pushes and keep release
credentials out of this checkout. The full dry run looks up the public
GitHub Release even with publishing skipped. Inspect its proposed project,
tag and notes before continuing. The separate `release version` command
writes the candidate manifest in this checkout.

```sh
export NX_DAEMON=false NX_NO_CLOUD=true NX_ISOLATE_PLUGINS=false
node tools/release/rust-proof.cjs runtime
yarn install --immutable
yarn nx release version --projects=nx-rust --first-release --dry-run
yarn nx release 0.0.1 --projects=nx-rust --first-release --skip-publish --dry-run --verbose
yarn nx release version 0.0.1 --projects=nx-rust --first-release --git-commit=false --git-tag=false --git-push=false --stage-changes=false
git diff --stat
git diff --exit-code -- yarn.lock
yarn nx run-many -t build test typecheck lint -p nx-rust --parallel=2 --output-style=static --skipNxCache
yarn nx run @anarchitecture-plugins/source:test-release-workflows --skipNxCache
yarn nx run nx-rust:test-package --output-style=static --skipNxCache
yarn eslint tools/testing/rust-*.mjs tools/testing/publish-workflow.test.cjs
yarn dlx -q -p typescript@5.9.3 tsc --project tsconfig.ts5.json --pretty false --tsBuildInfoFile "$(mktemp -d)/ts5.tsbuildinfo"
shasum -a 256 tools/testing/rust-*.mjs | shasum -a 256
npm pack ./packages/rust --ignore-scripts
shasum -a 256 anarchitects-nx-rust-0.0.1.tgz
shasum -a 512 anarchitects-nx-rust-0.0.1.tgz
```

The [packed harness](../../tools/testing/rust-package.mjs) needs public
dependency downloads, loopback and local worker sockets. It renames the
archive to `nx-rust.tgz` for the guide. It isolates the consumers' local
cache settings from the outer cache bypass so replay can be measured.
Rollback still forces fresh execution.

## Hosted provenance rehearsal

The [rehearsal workflow at the reviewed revision](https://github.com/anarchitects/anarchitecture-plugins/blob/1347e31d13a640495d4f162c97c1f3228cae4cb3/.github/workflows/rust-provenance.yml)
has been retired. Its bundle is ineligible for publication.

[Run 50688441971](https://github.com/anarchitects/anarchitecture-plugins/actions/runs/50688441971/attempts/1)
passed preparation, inspection, signing and supplied-file verification.
Reuse that result for the signing mechanism. The release needs its own
archive and signature from the final reviewed source. Registry acceptance
can only be checked after upload.

## Production handoff

Follow the [first-upload runbook](../../CONTRIBUTING.md#first-npm-upload)
and [expiry conditions](../adr/adr-npm-archive-handoff.md). Reuse accepted
implementation, consumer, rollback and reproducibility evidence while
inputs remain unchanged. Before dispatch confirm the protected revision,
App grant, environments, tag rules, npm scope and independent absence of
[trusted publisher](https://docs.npmjs.com/trusted-publishers/) grants
to `release.yml` for direct publication or staging. Check absence of a Rust
tag, GitHub Release and npm package. Stop on any uncertainty.

[Release](../../.github/workflows/release.yml) prepares and checks the
versioned archive on the reviewed main revision. A separate runner
reconstructs the proposed tree and checks the compressed digest. Only
the isolated signer can request OIDC in this workflow. The [verifier](../../tools/release/rust-proof.cjs)
requires the exact hosted dispatch, attempt 1, workflow and source SHA,
artifact ID, record digest, tree, single package and SHA-512 subject.
It verifies the signature and npm 11.21.3 supplied-file handoff before
protected approval. Recheck that API and Sigstore 4.1.1 on upgrades.

## Verify the original release

After the authorized GitHub writes, Johan uses a separate clean checkout
of the reviewed controller with full origin history and tags, the pinned
Node/npm runtime and read access through GitHub CLI. No dependency install
or build is needed. Set `DIGEST` to the independently approved record
SHA-256 and `RELEASE_DIR` to a new directory outside the checkout.

```sh
node tools/release/publish.cjs verify-rust
```

This read-only check downloads `record.json`, the original tarball and
`rust.sigstore.json`. It checks the App release, protected approval,
annotated tag, sole parent, released tree, hashes and signed provenance.
Compare the receipt and files with the approved candidate. A `verified`
result means the package already exists. A `manual-hold` result grants
no authority to upload. Reconcile any earlier or uncertain attempt first.
Only after separate exact authorization may Johan use the original files
in the clean download directory with interactive npm 2FA.

```sh
npm publish ./anarchitects-nx-rust-0.0.1.tgz --ignore-scripts --access public --tag latest --registry=https://registry.npmjs.org/ --provenance-file=./rust.sigstore.json
```

## After publication

Run [verification only](../../CONTRIBUTING.md#verification-and-recovery)
to compare public bytes, integrity, visibility, version, `latest` and
the published bundle with the verified GitHub assets. Preserve the
receipts and configure package-specific trust for `publish.yml` in
`npm-publish` for subsequent releases. Repeat the packaged guide from
npm on both supported Nx/Yarn pairs, check discovery and run an inferred
Cargo task. Hand off to [#730](https://github.com/anarchitects/anarchitecture-plugins/issues/730)
and [Modeling #103](https://github.com/anarchitects/anarchitecture-modeling/issues/103)
only after verification. Adoption remains separate.
