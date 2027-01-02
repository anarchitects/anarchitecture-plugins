# Contributing

Thanks for contributing to this workspace.

This repository is an Nx plugin monorepo. Contributions should preserve a native Nx developer experience, stable plugin APIs, and backward compatibility for existing workspaces.

## Prerequisites

- Node.js (LTS recommended)
- Yarn (workspace uses Yarn)

## Local Setup

1. Install dependencies:

```bash
yarn install
```

2. Verify the workspace is healthy:

```bash
yarn nx graph
```

## Development Workflow

1. Create a branch from `main`.
2. Make focused changes (avoid unrelated refactors in the same PR).
3. Run affected checks early and often.
4. Update docs and tests with code changes.
5. Open a PR with a clear description, rationale, and migration notes if relevant.

## Running Tasks

Always run tasks through Nx and prefix with the package manager:

```bash
yarn nx build <project>
yarn nx test <project>
yarn nx lint <project>
```

For broader validation:

```bash
yarn nx run-many -t build,test,lint -p <project1>,<project2>
```

Use `nx affected` when working across multiple projects:

```bash
yarn nx affected -t build,test,lint
```

## Nx Plugin Guidelines

### 1. Prefer Inference (Project Crystal)

- Use the current `CreateNodes` type and `createNodes` inference export when targets can be derived from conventions; retain a `createNodesV2` runtime alias where compatibility requires it. Avoid the deprecated `CreateNodesV2` type.
- Avoid generating explicit target config when inference can express behavior.
- Keep inferred behavior deterministic and documented.

### 2. Keep Executors Thin

- Executors should adapt options to command invocation.
- Forward stdio and return `{ success: boolean }`.
- Fail with actionable error messages.
- Avoid hidden global state and non-deterministic behavior.

### 3. Keep Generators Idempotent

- Safe to rerun without destructive side effects.
- Merge existing configuration rather than replacing it.
- Write only minimal required config.

### 4. Preserve Compatibility

Follow the [portability and compatibility ADR](docs/adr/adr-plugin-portability-and-compatibility.md)
when choosing supported platforms and versions. Check the
[support matrix](docs/support-matrix.md) for current coverage.

- Keep stable executor names and option names when possible.
- If behavior changes, provide migration support and documentation.
- Phase in inference before removing explicit target generation.

### 5. Keep the Nest Core Portable

For `@anarchitects/nest`, first read its
[consumer and contribution guide](packages/nest/README.md).
Nest owns framework behavior, Nx owns orchestration, and test/lint integrations
own their targets. Keep Anarchitects-specific policies in separate optional
tooling. The Nest package and its E2E fixtures are MIT-licensed exceptions to the
repository's Apache-2.0 license, supporting an eventual upstream contribution.

For HTTP-platform generation work, read the
[native Node generation audit](docs/guides/nest-native-node-generation-audit.md)
and the [three-adapter generation contract](docs/guides/nest-three-adapter-generation-contract.md).
They separate current schematic behavior from implementation contracts and the
consumer evidence required before support or default activation.
The [installed HTTP consumer matrix](docs/guides/nest-http-consumer-matrix.md)
records exact versions, security assertions and optional-feature restrictions.
Use the [three-adapter release readiness record](docs/releases/nest-three-adapter-generation.md)
for milestone-1 traceability, regression gates and the separate publication handoff.
The [native Node default review](docs/releases/nest-node-default-decision.md)
records the accepted principle of following Nest's native default, external
evidence gates and migration constraints; it does not change current behavior.

## Testing Expectations

For plugin changes, include tests relevant to the change:

- Unit tests:
  - option parsing and validation
  - command composition
  - inference matching and target generation
- Integration tests:
  - generator output in realistic fixtures/workspaces
  - executor behavior against representative projects
- Regression tests:
  - lock in fixed bug behavior

## Documentation Expectations

Update docs for user-facing changes:

- Plugin README usage and examples
- Inference conventions and precedence rules
- Troubleshooting guidance
- Migration notes for behavior changes

## Pull Request Checklist

Before requesting review:

- [ ] Changes are scoped and focused.
- [ ] `yarn nx build <project>` passes.
- [ ] `yarn nx test <project>` passes.
- [ ] `yarn nx lint <project>` passes.
- [ ] Tests were added/updated for new behavior.
- [ ] Docs were updated for user-facing changes.
- [ ] Migration/compatibility implications are documented.

## Commit Messages

Use [Conventional Commits](docs/adr/adr-package-initial-release-and-nx-versioning.md).
For package work, use the exact project name from `yarn nx show projects`.
Use an unscoped commit for repository-wide work. Keep changes to released
and unreleased packages separate.

Before the first release, use non-breaking `init` commits such as
`init(nx-rust): verify the packed installation`. Only an explicit first
release selects `0.0.1`. After publication, stop using `init` for that project.

[Nx Release](nx.json) versions projects independently. For a released
`0.x` package, features and fixes bump the patch and breaking changes bump
the minor. Moving to `1.0.0` needs a separate owner decision. From `1.x`
onward, features bump the minor and breaking changes bump the major.

| Type                                                                                | Bump without a breaking change    |
| ----------------------------------------------------------------------------------- | --------------------------------- |
| `feat`                                                                              | Minor, adjusted to patch on `0.x` |
| `fix`, `perf`, `refactor`, `revert`                                                 | Patch                             |
| `build`, `chore`, `ci`, `docs`, `e2e`, `examples`, `init`, `style`, `test`, `types` | None                              |

Examples for released projects and repository-wide work

- `feat(nx-js): infer a new target`
- `fix(nx-typeorm): preserve existing configuration`
- `docs: update workspace prerequisites`

## Release publication and recovery

### Before enabling the workflows

Johan owns release approval. A merged PR or successful run grants no publication authority.
Configure these controls on onboarding and review them when the relevant
repository, publisher, ownership or trust settings change.

- Protect main and the package tag patterns. Allow only the approved App to
  create release tags. Prevent changes and deletions. Verify that the App can
  perform the atomic main and tag push under the actual repository rules.
- Keep environment `shared-bot-release` restricted to branch `main` only,
  reviewer `vrxj81` (5003361), self-review allowed, administrator bypass
  disabled. Keep `ANARCHITECTS_BOT_PRIVATE_KEY` there only. Check
  `ANARCHITECTS_BOT_APP_ID` against the approved App. Its identifier
  may also be visible at organization level. Check the [coordinated cutover](https://github.com/anarchitects/anarchitecture-community/issues/722)
  before revoking old keys or changing organization allocations. The App is
  shared. Retain the protected recovery copy and stop on failed cutover.
- Preconfigure `npm-publish` without administrator bypass and with only the
  approved release tag patterns. An absent, unrestricted or branch-accessible
  environment stops the existing-package path. Once the package exists, bind its
  [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) to
  `anarchitects/anarchitecture-plugins`, `publish.yml` and this environment.
  Enable direct publishing. Leave dist-tag management off. npm includes
  staging permission with new bindings, but this workflow never stages.
  Complete the first authorized OIDC publication within the
  [48-hour validation window](https://github.blog/changelog/2026-10-02-unvalidated-npm-trusted-publishing-configurations-now-expire/).
  An expired binding needs reconfiguration before publication.
  No npm secret is required. Review this configuration when changing the
  controller, App scope, approved tag patterns or package ownership.
- Confirm the run budget and evidence retention for the supported package line.
  Keep the record, original tarball and applicable signed bundle as GitHub
  Release assets. Before Actions artifacts expire, Johan retains copies,
  run links, approvals, attempt summaries, partial outcomes and receipts in
  the owner-only Plugins release archive outside the checkout. Exclude
  credentials. Retain the Rust evidence throughout support and recovery
  and at least twelve months from publication, longer if required.

### Prepare and approve

Run **Release (Manual)** on the approved `main` revision. Select exact Nx project
names separated by commas. An empty selection considers existing packages.
Leave the specifier empty for those releases. Nx derives independent versions,
dependent releases and project notes. Initial preparation requires one new
project, exactly `0.0.1` and `first_release=true`. No prerelease, staging
version or arbitrary override is allowed. Split mixed lifecycle changes.
PR CI validates the squash title against the Nx graph. Preparation checks
the actual commits and compares Git tags, GitHub Releases and public npm
history. Stop on contradictory or unavailable evidence.

Preparation has no release credentials. Main CI records its base and tested
merge in the run title. Preparation matches the successful run, job and steps
to the same parents and integrated Git tree. It reuses workflow checks and
the affected projects' lint, typecheck and unit results for version-only
manifest edits. A changed dependency or missing evidence runs the uncovered
checks locally. A failed required check must be resolved. Review the CI run
and consumer coverage in the existing candidate record.

Nx builds the versioned projects and required dependencies once. Preparation
packs each project once with scripts disabled. Package checks consume those
same bytes. Release and Publish disable Nx Cloud. Deterministic preparation
tasks can reuse local Nx results. Live history, archive smoke checks, publication
and registry verification run fresh.

A separate runner reconstructs the tree and checks the archive contents.
When Nx bumps an exact dependency on another releasing workspace, preparation
checks the Yarn workspace descriptor and the dependent's pin against the base
lockfile. Inspection and protected approval independently reconstruct those
edits from the release manifests. Any other lockfile change stops the release.
Resolve unrelated dependency changes through a separate PR before preparing again.
Review the **candidate** artifact, linked results, packaged README, licenses,
notices and channel. Verify the quick start and changed executable examples
against the archive in an independent consumer. Reuse matching compatibility
results, including their toolchain and resolution evidence, for unchanged
behavior. Run only the checks whose inputs changed or whose coverage is missing.

Format 1 of `record.json` identifies the run, controller source, proposed
tree, request, projects, versions, tags, notes, mode, registry, channel,
checks and archive digests. Review every dependent release. Approve only
the exact digest shown by the inspection job and the protected release job.
For routine releases, approval covers the release commit, annotated tags,
GitHub Releases and OIDC publication of the indicated archives on public
npm under `latest`. A new candidate, changed intent or stale revision requires
a new dispatch and approval. Release rejects reruns.

The protected job checks the same record again, applies only the approved
tree and atomically pushes main and the tags. The App creates a GitHub Release
for each tag, with Nx notes, the record and that project's tarball.
Each published event starts **Publish**. The commit records the digest and
originating run. Preserve this App handoff and event trigger for multi-package
releases. The default workflow token cannot replace the App here.

### Rust consumer checks

Use the [Rust plugin support matrix](docs/support-matrix.md#rust-plugin)
for tested toolchains and the [executor requirements](packages/rust/README.md#compatibility)
to choose a host for native tasks.

- Routine releases install the retained archive in a clean workspace.
  The smoke check covers peer resolution, exports, the packaged guide, manual
  registration, discovery, dependency metadata and inferred Cargo tasks.
- Changed peers or installation checks exercise the Nx and package manager
  combinations in the matrix. Update the fixtures when qualifying another
  combination.
- Runtime, build, dependency resolution, toolchain or deeper fixture changes
  run the full suite including execution, layouts, cache isolation and rollback.
  For development, `yarn nx run nx-rust:test-package` defaults to this suite.
  The [staged build checks](tools/testing/rust-cache.mjs) compare cold,
  warm and clean restores on macOS ARM64, execute the restored probes and
  exercise input changes, corruption and compiler failure.
  Set `RUST_PACKAGE_CHECK=smoke` or `peers` for focused checks. The optional
  `governance` check exercises Nx 24.1.1 with Yarn 4.19.0 and explicit targets.

For WASM execution changes, provision the `wasm32-unknown-unknown` standard
library and the `wasm-bindgen` CLI matching the fixture lockfile. Use
`PATH` or set `WASM_BINDGEN` to the executable. Provision the crates with
`cargo fetch --locked --manifest-path tools/testing/rust-wasm/Cargo.toml`.
Also provision the Node-API crates for the shared binding fixture with
`cargo fetch --locked --manifest-path tools/testing/rust-native/Cargo.toml`.
Run `yarn nx run nx-rust:test-wasm` to check the packed plugin, host tests,
generated web files, failure handling and independent and concurrent
Node-API and WASM builds from one crate. Cargo runs offline in the test.

For the [browser composition check](docs/support-matrix.md#browser-wasm-in-the-source-build),
use the same crates. With the WASM-capable compiler on
`PATH` and an interactive Safari session available, run
`yarn nx run nx-rust:test-wasm-browser`. It opens one local page per layout.
The test bypasses the disposable consumer's cache to measure actual task
order and HTTP requests. It uses loopback ports and closes the servers
after verification. It requires no browser automation settings.

Run `yarn nx run nx-rust:test-wasm-cache` on macOS ARM64 with the same
prerequisites. It compares a fresh nested build with a local cache fill,
deletes the outputs and opens the restored Vite build in Safari. The
disposable workspace also checks parallel builds, invalidation, damaged
files and failed builds. Leave its inner Nx cache controls intact.

For the [Modeling comparison](tools/testing/rust-wasm-modeling.mjs), use
the same browser and compiler setup. Set `MODELING_REPO` to an absolute
path to a local clone of
[Modeling](https://github.com/anarchitects/anarchitecture-modeling) containing
commit `adb3749d2f6a024869f641574bf1b4a4a1a89535`. The test reads that
commit with `git archive` and leaves the checkout untouched.

Prepare the inputs in a new directory. The test verifies both tarballs
against the [published hashes](https://github.com/anarchitects/anarchitecture-modeling/blob/95d83d26d8b492f246beb1044d8bd7c1cbc6e07a/docs/proofs/published-252/README.md)
before unpacking them.

```sh
export MODELING_ARCHIVES="$(mktemp -d)"
git -C "$MODELING_REPO" archive adb3749d2f6a024869f641574bf1b4a4a1a89535 |
  tar -xf - -C "$MODELING_ARCHIVES"
cargo fetch --locked --manifest-path "$MODELING_ARCHIVES/Cargo.toml"
npm cache add tslib@2.9.1
for name in modeling-core modeling-metamodel; do
  curl -fsS "https://registry.npmjs.org/@anarchitects/$name/-/$name-0.1.1.tgz" \
    -o "$MODELING_ARCHIVES/$name.tgz"
done
yarn nx run nx-rust:test-wasm-modeling
```

The test builds and packs two local variants, then restores the saved npm
pair and lock. Each run opens a fresh loopback page in Safari. The first
two metamodel requests deliberately return HTTP 503 and invalid WASM.
The third must succeed without reloading the page. Local variants reuse
the published names and versions for comparison only. Never publish them.

For Node-API development, provision the locked crates with
`cargo fetch --locked --manifest-path tools/testing/rust-native/Cargo.toml`.
Run `yarn nx run nx-rust:test-portability` on each host being qualified.
The [native consumer workflow](.github/workflows/rust-portability.yml)
uses Nx affected selection plus changes to shared test and toolchain inputs.
It tests a packed consumer on each priority host outside the Linux agent
pool with Rust and Cargo 1.100.1 and the minimum declared Nx peer version.
One additional Linux run uses stable Rust 1.x and the latest stable version
shared by Nx and Devkit in the package's peer range. The fixture logs the
resolved versions and installs both Nx packages at that exact version.
The same registration tests clean Cargo and addon copy restores, changed
inputs, tamper rejection and an opt-out build on each host. Reviewed
registry builds must run twice from scratch on Linux and Windows.

Locally, the same target uses your active Rust toolchain. Set
`RUST_PORTABILITY_NX=latest` to check the upper end of the range, or use
the exact in-range version from a run to reproduce its host. With rustup,
select the corresponding installed compiler with `RUSTUP_TOOLCHAIN`.
The default is `RUST_PORTABILITY_NX=minimum`. Changing a test version does
not change the release toolchain or the consumer's package manager.

These host checks need a real compiler and fresh native load. Keep
them uncached and reassess distribution when matching agents are available.

Run `yarn nx run nx-rust:test-node-api` for native builds and local cache
checks. The [registry comparison](tools/testing/rust-registry.mjs) uses
the same provisioned native dependencies and damages only disposable
copies. It checks release compilation, clean restoration and the loaded addon.
For changes to package assembly, loading or rollback, see the
[native-only fixture](tools/testing/rust-modeling/README.md) and the
[JavaScript fallback fixture](tools/testing/rust-governance/README.md).

### First npm upload

New package candidates stop at inspection in `manual-hold`. The
[original Rust handoff](docs/releases/nx-rust-0.0.1.md#verify-the-original-release)
is complete. Its signer and manual upload cannot be reused. All subsequent
releases use Nx and the tag-only OIDC publisher. The adapter passes the
approved archive to npm because Nx 24.1.0 publishes a directory and may
otherwise change an existing dist-tag. Reassess that gap on upgrades.

### Verification and recovery

The published event and verification dispatch share a per-tag concurrency
group. Verification reads the release assets, resolves the full tag ref,
checks the approved commit and tree, then fetches the public package,
`latest`, registry integrity, downloadable bytes and signed provenance.
Check the attempt summary for the original digest, source, tag, release,
archive and signing run. Verify the distributed documentation and repeat
the relevant consumer checks from npm. Record the results and any partial
failure before marking publication complete.

- Before an atomic push, correct the cause and prepare again. If the push
  succeeded and a GitHub Release is missing, keep the same main commit
  and tags. Dispatch **Release (Manual)** with the original inputs and
  `resume` set to the original run ID. Review and approve the remaining work.
  Recovery requires the original candidate artifact. Matching releases are
  left untouched. A conflicting draft, asset or advanced main stops recovery.
- After an upload or uncertain outcome, run **Publish** on `main` with the
  exact existing `tag`. This dispatch can only verify. A matching version
  alone is insufficient. A verified match leaves all dist-tags unchanged.
  Registry metadata, the tarball and attestations can appear at different
  times. Retain the upload acknowledgement and repeat only the missing
  reads within the recovery window. Stop on conflicting evidence. A timeout
  leaves the outcome unresolved. There is no manual upload fallback.
- For a confirmed missing subsequent upload, obtain recovery authorization
  and rerun **all jobs of the original published event** so the original
  tag identity is preserved. The workflow rechecks approval and registry
  state before publishing. The protected runner uses isolated Nx tooling
  and the [archive adapter](tools/release/npm-archive.cjs) described in the
  [decision proposal](docs/adr/adr-npm-archive-handoff.md).
- Stop on unavailable or changed inputs, expired evidence, mismatched
  provenance, missing publisher trust or legacy releases without an approved
  record. Preserve history and request a scoped recovery decision. Never
  recreate a tag, move `latest` or publish an alternative archive as a retry.

Run the offline checks with `yarn nx run @anarchitecture-plugins/source:test-release-workflows`.
They exercise release policy, candidate reconstruction, credential separation,
archive selection, signed statement matching and recovery with local fixtures.
Live checks run fresh. The tests do not establish App permissions, event
delivery, publisher configuration or a successful registry upload.

For `nx-typeorm`, keep the package's `LICENSE` and `NOTICE` in sync with the
repository copies. Run `yarn nx run nx-typeorm:test-package` to build and pack
the plugin and verify the files in the resulting archive. The TypeORM test
target depends on this check. Release preparation supplies the retained
archive even when Nx schedules the check as a prerequisite.

Run `yarn nx run nx-typeorm:test-inferred-consumer` for fresh packed Nest ESM
and CJS consumers on Nx 24. It installs exact direct dependency versions with
Yarn, bootstraps TypeORM, creates migrations through the public generator, and
runs inferred migration status before and after compilation against a closed
local port. Set `PG_COMPAT_DATABASE_URL` to a disposable loopback PostgreSQL
database to also verify pending/applied migration names, exact ledger rows,
aliases, repeated runs and revert with isolated schemas. It covers native host
builds, the separate generated migration build, coexistence of source/compiled
copies and compiled execution with the source runtime datasource and migration files removed.
This target is uncached because it
installs registry dependencies and checks live database state. The PostgreSQL
compatibility workflow runs it on its disposable database service.

See GitHub's [release and push event documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
and [workflow triggering rules](https://docs.github.com/en/actions/how-tos/writing-workflows/choosing-when-your-workflow-runs/triggering-a-workflow).

## Need Help?

- Check `AGENTS.md` for workspace-specific Nx guidance.
- Check `.github/copilot-instructions.md` for plugin implementation standards.
