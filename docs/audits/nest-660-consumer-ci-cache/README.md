# Cache eligibility of existing backend CI targets

On 10 December 2026 a mixed Angular/Nest consumer ran `nx run-many -t lint test build` on Nx 24.0.7 with `@anarchitects/nest@0.1.2`. Nx Cloud had caching enabled for the run. All six tasks succeeded. The three frontend tasks were eligible and had remote hits. Cloud marked all three backend tasks ineligible. The backend had a separately named, cacheable native build that the CI command never selected.

| Backend target | Resolved owner and operation                                                                   | Nx Cloud result  | Unchanged local repeat          |
| -------------- | ---------------------------------------------------------------------------------------------- | ---------------- | ------------------------------- |
| `build`        | `nx:run-script` runs the package’s `nest build`                                                | Ineligible, miss | Executed again                  |
| `lint`         | `nx:run-script` runs a read-only, type-aware Oxlint check                                      | Ineligible, miss | Executed again                  |
| `test`         | `nx:run-script` runs Vitest once                                                               | Ineligible, miss | Executed again                  |
| `compile`      | Nest inference runs `nest build` with `cache: true`, `^compile` and an app-local `dist` output | Unscheduled      | Local hit restored all 18 files |
| `serve`        | Nest inference runs continuous `nest start` with `cache: false`                                | Unscheduled      | Outside replay                  |

## Evidence and replay

1. Inspect the executed command and individual tasks in Nx Cloud. Record the run’s `cacheEnabled` and each task’s `cacheable` and `cacheStatus`. A displayed miss alone leaves eligibility unknown.
2. Resolve `yarn nx show project <backend> --json` at the CI revision. Each CI-selected backend target had a package-script executor and omitted the `cache` property. The workspace registered the Nest build as `compile`, scoped Nx ESLint to the frontend and had no Nx Vitest registration for the backend.
3. In a disposable checkout of that revision, use its installed dependencies, Node 24.24.0 and Yarn 4.19.0. Disable Cloud and the Nx daemon. Run `yarn nx run-many -p <backend> -t build lint test --output-style=static` twice. Compare each invocation’s `.nx/cache/run.json`. All three hashes stayed identical across the two runs. All six executions reported `cache-miss` and exited zero.
4. Move the app’s `dist` out of the workspace. Run `yarn nx run <backend>:compile` and record the relative paths and SHA-256 digests of its 18 files. Move that directory out and rerun. Nx recorded a miss followed by a same-hash `local-cache-hit`. The restored path set and every digest matched. Remote restoration of this target remains unverified.

## Consequences for #646 and #660

- **Build (C07/C08).** First prove the consumer can route its backend build to the existing inferred `compile` while keeping the frontend build in CI. Check the original package command for extra hooks or prerequisites before changing routing. The fresh-app target ownership introduced in 0.2.0 preserves existing projects and custom names. A package upgrade alone leaves this adoption decision open. [Target ownership contract](../../guides/nest-nx-workspace-integration.md#semver-assessment-for-generated-build-and-start-targets)
- **Unit test and lint (C04/C06/C08).** Compare opt-in `@nx/vitest` inference with the current unit selection and config. Preserve the consumer’s Oxlint policy and assess released `@nx/oxlint` or an explicitly configured read-only task against the same files, rules and type-aware diagnostics. Shared ESLint remains available to consumers choosing it under #652. A package-script hash alone cannot account for every imported rule or helper. [Package-script negative control](../nest-660-package-scripts/README.md) · [Joint tooling proof](../nest-683-joint-tooling/README.md)
- **Acceptance (S08/S09).** For each proposed CI target, record the resolved owner, inputs, outputs and effective command. Demonstrate a warm hit, restoration of declared outputs from an empty output directory, and invalidation on a relevant source, transitive dependency or shared config edit. Introduce a failing test or lint violation, observe failure and verify recovery. Then repeat on two equivalent clean CI agents and capture task eligibility, stable hashes and a remote hit. Check the frontend tasks still run. Keep cache declarations scoped to the verified operations. Continuous servers, write-mode formatters and live database operations retain their existing semantics.

The published-plugin observation and local restore establish a consumer routing gap. The next decision belongs to the consumer owner for CI routing and to the capability owner for any additional plugin behavior. Existing roadmap dispositions and accepted tooling choices still apply.

## Backend build routing · 18 December 2026

Johan validated the routing audit on 18 December 2026. The [local build comparison](#local-build-comparison) below followed that review. The consumer's CI routing decision, remote replay and invalidation checks remain open.

For the [first open check after #693](https://github.com/anarchitects/anarchitecture-plugins/issues/660#issuecomment-7600127680), **invoke the backend compile target directly**. A missing target must fail CI. Keep workspace-wide lint and test, and exclude only the backend from the usual build selection.

The 15 December main-branch CI log confirmed **seven successful tasks** across three projects. All three frontend tasks reported remote hits. CI ran the three backend scripts and a third project's build. The inferred backend compile was absent. The local graph reproduced those seven task IDs.

| Selection inspected with Nx 24.0.7                                          |     Tasks | Result                                                                                                                              |
| --------------------------------------------------------------------------- | --------: | ----------------------------------------------------------------------------------------------------------------------------------- |
| Current workspace lint, test and build                                      |         7 | Backend package build has caching disabled.                                                                                         |
| Add compile globally                                                        |         8 | Both backend builds can write the same directory. Neither depends on the other.                                                     |
| Replace build globally with compile                                         |         5 | Drops the frontend production build and the additional build.                                                                       |
| Select only the frontend and backend, with compile on the backend           |         6 | Drops the additional build.                                                                                                         |
| Exclude the backend, then group its lint, test and compile under `run-many` |     4 + 3 | Selects all seven today. With a missing compile target the backend group still succeeds at graph selection with just lint and test. |
| Workspace lint and test, other builds, direct backend compile               | 4 + 2 + 1 | Preserves the six other task definitions, dependencies and input plans. Direct selection rejects a missing target.                  |

Both backend routes resolve to `nest build` in the same project directory. The package has no prebuild or postbuild hook. Yarn and the workspace binary link resolve to the same Nest CLI 12.0.13 entry point. The inferred `nx:run-commands` task enables caching, declares only the app's `dist` directory and requests `^compile`. That dependency contributes no prerequisite in this graph. Keep all three invocations required. Recheck for duplicate builds if another project starts depending on the backend build.

### Reproduce the selection

Use the consumer's Nx project name in place of `<backend>`. The comparison used Node 24.24.0, Yarn 4.19.0 and `@anarchitects/nest@0.1.2`, with Cloud and the daemon disabled and separate workspace data for each graph. The graph commands inspect scheduling without executing tasks.

1. Capture the baseline with `yarn nx run-many -t lint test build --graph=stdout`.
2. Capture `yarn nx run-many -t lint test --graph=stdout`, `yarn nx run-many -t build --exclude=<backend> --graph=stdout` and `yarn nx run <backend>:compile --graph=stdout`. Check for duplicate task IDs before combining the results. Compare `tasks.tasks`, `tasks.dependencies`, `tasks.continuousDependencies` and `taskPlans` by ID. The only substitution was backend build → compile. The frontend retained its production configuration.
3. Use a deliberately absent target name in the graph query. `yarn nx run-many -p <backend> -t lint test compile-missing --graph=stdout` returned exit 0 with two tasks. `yarn nx run <backend>:compile-missing --graph=stdout` returned exit 1 and identified the missing target.

### Affected selection and cache inputs

Compare `yarn nx show target inputs <backend>:build --json` with the same query for `compile`. All 28 files in the script's input list appeared in the inferred target's 29 files. The extra file was the CI workflow. Both plans listed the same 374 npm entries. Only the script had the additional `AllExternalDependencies` marker. Compare hashes across repeats of the **same** target.

Inspect `yarn nx affected -t lint test build compile --explain=stdout` with a committed `--base` and `--head` pair or one path via `--files`. Both build names are included here to compare selection. The observations below concern scheduling only.

| Change examined                                                    | Affected tasks                                                                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Workflow-only Git diff                                             | Backend compile, the three frontend tasks and the additional build. None of the three backend scripts. |
| Eight-file backend Git diff, or backend entry point alone          | Backend build, compile, lint and test.                                                                 |
| Backend unit spec, Vitest config or Oxlint config, each separately | Same four backend tasks. The broad project input includes files outside production compilation.        |
| Frontend entry point alone                                         | Only the three frontend tasks.                                                                         |
| Root TypeScript base config                                        | All eight tasks in the comparison.                                                                     |

Neither the emitted entry point nor the Git-ignored incremental file selected `compile` when checked individually. Both were absent from the resolved inputs. This differs from the [cold-restore fixture](../nest-660-cold-restore/README.md) where incremental metadata entered the hash.

### Local build comparison

On 18 December 2026, the package `build` and inferred `compile` produced **the same 18 files, byte for byte**. Both ran `nest build` from the backend project root and exited zero. Six TypeScript source modules each emitted JavaScript, a declaration and a source map, totaling 9,477 bytes. Both executions also wrote identical incremental state outside `dist`.

| Backend run             | Nx cache result | Files matching the first build in `dist` | `tsconfig.build.tsbuildinfo` |
| ----------------------- | --------------- | ---------------------------------------- | ---------------------------- |
| Package `build`         | Bypassed        | 18 expected files                        | 220,185 bytes                |
| Inferred `compile`      | Bypassed        | 18 of 18                                 | Identical                    |
| Inferred `compile`      | Local miss      | 18 of 18                                 | Identical                    |
| Same `compile` repeated | Local hit       | 18 of 18                                 | Absent                       |

The local hit restored every declared output. Version 0.1.2 declares only `dist` for this project. A clean agent that replays the task therefore starts its next compilation without the incremental file. Consumers that require compiler state must verify its output declaration and restoration separately.

To reproduce on the consumer's pinned revision, use the toolchain above on macOS arm64 with Nest CLI 12.0.13, Nest 12.5.1 and TypeScript 6.0.3.

1. Export a clean source tree. Reconstruct the locked dependencies from the local Yarn cache with `yarn install --immutable --immutable-cache --mode=skip-build`. This run reported peer warnings. Verify the lockfile, resolved CLI and target definitions before running tasks.
2. Disable Cloud, the daemon and dotenv loading. Start **each** run with unchanged inputs and both `dist` and the incremental file absent. Use separate empty Nx cache and workspace data directories for `yarn nx run <backend>:build --skipNxCache --output-style=static` and `yarn nx run <backend>:compile --skipNxCache --output-style=static`.
3. After each run, save the Nx run record and move both outputs outside the workspace. From each saved `dist`, compare sorted relative paths and SHA-256 digests for every file. Compare the incremental file separately.
4. Run `yarn nx run <backend>:compile --output-style=static` twice, sharing a fresh local cache and workspace data directory between those runs. Move both outputs out again before the repeat. Verify the same task hash, a miss followed by a local hit, and compare the restored files against the original package build.

The graph comparison on this installation again selected seven unique tasks. Only the backend build changed. The other six tasks were inspected in the graph and were not executed in this check. Application startup and production packaging were outside scope.

### Remaining evidence for S08/S09

1. **Remote replay.** Freeze the workflow before priming. Use an authorized writer for the first clean run and a second clean agent with read access to that entry. Two read-only PR runs cannot seed a fresh result. Verify the source revision, Cloud eligibility, equal compile hashes, a remote hit and the restored file digests. Preserve the consumer's cache access policy.
2. **Invalidation.** Change only a backend source that affects emitted JavaScript. Require a new hash, actual execution and changed output. Confirm the other six tasks remain scheduled throughout.

Backend lint and test still resolve to uncached scripts. The [independent comparison](../nest-660-check-targets/README.md) covers local build invalidation, Vitest failure and recovery, and [type-aware Oxlint on Nx 24.1.1](../nest-660-check-targets/README.md#local-oxlint-results). In that fixture the script needed the shared rule file as a cache input. Repeat the failure controls on the consumer's actual pins before enabling caching. Keep C07 and C08 at **CONTRIBUTE UPSTREAM** and retain the current native build metadata for this consumer.
