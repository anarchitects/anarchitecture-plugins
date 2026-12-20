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
The [Rust candidate](docs/releases/nx-rust-0.0.1.md) remains on hold. The
[first upload proposal](docs/adr/adr-npm-archive-handoff.md) needs separate
acceptance, a supported provenance path and a reviewed activation change.

- Protect main and the package tag patterns. Allow only the approved App to
  create release tags. Prevent changes and deletions. Verify that the App can
  perform the atomic main and tag push under the actual repository rules.
- Keep environment `shared-bot-release` restricted to branch `main` only,
  reviewer `vrxj81` (5003361), self-review allowed, administrator bypass
  disabled. Keep `ANARCHITECTS_BOT_APP_ID` and `ANARCHITECTS_BOT_PRIVATE_KEY`
  there only. Check the [coordinated cutover](https://github.com/anarchitects/anarchitecture-community/issues/722)
  before revoking old keys or changing organization allocations. The App is
  shared. Retain the protected recovery copy and stop on failed cutover.
- Preconfigure `npm-publish` without administrator bypass and with only the
  approved release tag patterns. An absent, unrestricted or branch-accessible
  environment stops the existing-package path. Bind the package's
  [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) to
  `anarchitects/anarchitecture-plugins`, `publish.yml` and this environment.
  Confirm the actual OIDC and provenance behavior on the next authorized release.
  No npm secret is required. Review this configuration when changing the
  controller, App scope, approved tag patterns or package ownership.
- Confirm the run budget and evidence retention for the supported package line.
  Keep the approved record, archive, run links, owner decision, attempt summaries
  and receipts with the release evidence throughout support and recovery.
  Archive expiring run evidence before deletion. Keep sensitive data private.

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

Preparation runs without release credentials. It runs Nx versioning, builds,
lint, typechecks, tests, package checks where configured and npm packing.
Release and Publish disable Nx Cloud. Main CI continues to honor
`NX_CLOUD_ENABLED=false`. A separate runner reconstructs the proposed
Git tree from the approved base and versioned manifests and checks the
archive contents. Review the **candidate** artifact, the linked checks,
the actual packaged README, consumer guidance, licenses, notices and target
channel before approval. Validate package-specific compatibility and
consumer checks independently where required.

Format 1 of `record.json` identifies the run, controller source, proposed
tree, request, projects, versions, tags, notes, mode, registry, channel,
checks and archive digests. Review every dependent release. Approve only
the exact digest shown by the inspection job and the protected release job.
The approval covers creation of the release commit, annotated tags, GitHub
Releases and subsequent OIDC publication of the indicated archives on public
npm under `latest`. A new candidate, changed intent or stale revision requires
a new dispatch and approval. Release rejects reruns.

The protected job checks the same record again, applies only the approved
tree and atomically pushes main and the tags. The App creates a GitHub Release
for each tag, with Nx notes, the record and that project's tarball.
Each published event starts **Publish**. The commit records the digest and
originating run. Preserve this App handoff and event trigger for multi-package
releases. The default workflow token cannot replace the App here.

### First npm upload

Initial preparation currently ends with **manual-hold** before any release
write. Download the candidate for review only. The intended procedure once
explicitly approved keeps the release commit, tag, notes and GitHub Release
automated. Only the initial npm upload is manual.

1. Establish scope ownership and public access. Verify the supported signed
   npm provenance bundle against the source, trusted workflow, tag, package,
   version and approved SHA-512. Resolve any exception and obtain explicit
   authorization for that exact upload. Stop if evidence is missing.
2. Johan independently checks the downloaded archive's SHA-256 against the
   approved record. Use an authenticated npm CLI with interactive 2FA in
   a clean directory, the original tarball, verified provenance file,
   public access and `latest`. Do not rebuild, stage, publish a placeholder,
   exchange a temporary workflow token or put a one-time code in a command.
3. Run **Publish** on `main` with that exact tag for verification only.
   Configure trusted publishing once the package exists. Future releases use
   Nx with OIDC. A failed lookup or missing trust never selects manual upload.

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
target requires this check, so it runs in CI and during release preparation before
publication.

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
