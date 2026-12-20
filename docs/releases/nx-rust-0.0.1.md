# Rust plugin 0.0.1 candidate

[First publication #731](https://github.com/anarchitects/anarchitecture-plugins/issues/731) ·
[Consumer guide](../../packages/rust/README.md) · 20 December 2026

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
The runtime check below applies to rehearsal packaging only. It leaves the
consumer requirements unchanged.

Start in a disposable checkout of the reviewed source with full Git
history, tags and the repository origin. Disable pushes and keep release
credentials out of this checkout. The full dry run looks up the public
GitHub Release even with publishing skipped. Inspect its proposed project,
tag and notes before continuing. The separate `release version` command
writes the candidate manifest in this checkout.

```sh
export NX_DAEMON=false NX_NO_CLOUD=true NX_ISOLATE_PLUGINS=false
node tools/testing/rust-proof.cjs runtime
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

The [Rust provenance workflow](../../.github/workflows/rust-provenance.yml)
tests whether npm can verify a signed file for a fresh build of the
[rehearsal archive](#rehearsal-archive). **Release and upload stay on hold.**
Never use this rehearsal bundle for publication.

Before any run, review the merged workflow and its pinned actions on protected
`main`. Confirm that `rust-provenance.yml` has no [npm trusted publisher
binding](https://docs.npmjs.com/trusted-publishers/). Obtain explicit approval
for the exact revision, hosted execution, OIDC signing and permanent
[public transparency log](https://docs.sigstore.dev/logging/overview/) entry.
Stop if the source, trust or approval changes. Only Johan may select **Rust
provenance rehearsal** on `main` and supply the reviewed full commit SHA as
`revision`. Only attempt 1 is eligible.

1. The macOS ARM64 job logs and checks the packaging runtime before installing
   dependencies. It runs the existing Nx preparation, package checks and
   consumer matrix. A clean Linux job retrieves the artifact by ID, checks
   public history and current main, reconstructs the versioned tree and
   verifies the manifest and archive against the held record. Any difference
   from the reviewed archive requires investigation.
2. Only the signing job can request OIDC. It runs without a checkout, package
   installation or artifact download. It checks the inspected SHA-512 against
   the fixed Rust subject and signs the actual dispatch identity, source,
   record digest, versioned tree and artifact link with npm's bundled Sigstore.
3. A fresh job retrieves both artifacts by ID. The [verifier](../../tools/testing/rust-proof.cjs)
   repeats inspection and checks the certificate, invocation and complete
   signed statement. It also runs npm 11.21.3's
   [supplied provenance file](https://docs.npmjs.com/cli/v11/commands/npm-publish/#provenance-file)
   verifier. Recheck that internal API and Sigstore 4.1.1 before any toolchain
   change. Only a separate, authorized upload can establish registry acceptance.
4. Preserve both artifacts, their IDs, the job summaries and run link with the
   review record before the seven-day artifact retention ends. On failure,
   check for an existing public log entry and preserve partial evidence.
   Do not retry automatically.

The [production verifier](../../tools/release/verify.cjs) requires
`publish.yml`, a release event and the final tag and commit. It rejects this
manual rehearsal. A separately reviewed activation must bind the actual signed
build to the approved release record and run, verify the release commit's
parent and tree against the source and versioned tree, and verify that the
protected annotated tag resolves to that commit. Require the exact same
archive through GitHub Release and registry verification. Keep the existing
production identity checks for routine releases.

## Outstanding release gates

1. On 20 December, public npm lookup returned 404 and no matching GitHub
   release or Git tag was found. Recheck all three before dispatch.
   Confirm that the organization controls the package name and permits
   public access. Verify a supported first-publication method and the
   [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/)
   for `anarchitects/anarchitecture-plugins`, `publish.yml` and the intended
   environment and action. Package-level configuration for a new name is
   unverified. Do not publish a placeholder. Check that release validation
   rejects unknown commit types, invalid Nx scopes, breaking `init` commits
   and conflicting first versions against current registry and tag history.
   The mappings and local tests alone do not enforce these rules.
2. Hold dispatch for this candidate. [#733](https://github.com/anarchitects/anarchitecture-plugins/issues/733)
   separates preparation from App and OIDC jobs. Validate those controls
   and the [first-upload proposal](../adr/adr-npm-archive-handoff.md)
   before activation. Initial preparation ends at a manual hold. Once
   authorized and enabled, only the first npm upload is manual. Johan must
   verify the exact archive and signed provenance before interactive npm
   authentication and 2FA. Use the [verification-only dispatch](../../CONTRIBUTING.md#verification-and-recovery)
   after upload. Establish package trust for later Nx releases.
3. Repeat verification on the final main revision. Record Johan's explicit
   approval for the exact revision, package, version, tag, channel and
   publication intent before dispatch. Retain the approval, candidate,
   run links and results for recovery. On partial failure, preserve history,
   compare the tag and registry artifact with that record and stop on
   mismatch. Recover only the missing authorized operation.
4. After publication verify public visibility, dist-tag, registry integrity,
   provenance source and workflow, and the downloaded archive against the
   approved candidate. Repeat the guide from npm without a local archive on
   both hosts. Record project discovery and an inferred Cargo run before
   handing off to #730 and [Modeling #103](https://github.com/anarchitects/anarchitecture-modeling/issues/103).
   Adoption remains a separate decision. Keep explicit configuration available.
