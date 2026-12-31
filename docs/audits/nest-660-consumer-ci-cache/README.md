# Cache eligibility of existing backend CI targets

## Mixed workspace after the Nx 24.2.1 upgrade

**31 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660).**
The upgrade preserved the seven CI tasks. The backend still runs its package
scripts for build, lint and test. Its cacheable Nest target, `compile`, remains
outside CI. The [local comparison on the upgraded lock](#local-replay-on-nx-2421)
verified all 57 build files and exposed stale hits when shared test and
lint settings were omitted from the inputs. The consumer still owns CI
routing. Remote replay remains unverified.

### What changed

We compared the parent and merge revisions of the same mixed Angular/Nest
workspace. Nx and its first-party packages moved from 24.0.7 to 24.2.1,
Angular from 22.2.6 to 22.3.4 and ESLint from 9.39.5 to 10.17.0. This
isolates the host upgrade from a Nest plugin upgrade. Several host packages
changed together, so the comparison cannot attribute a result to Nx alone.

Both revisions used Node 24.24.0, Yarn 4.19.0, TypeScript 6.0.3,
`@anarchitects/nest` 0.1.2, Nest CLI 12.0.13, Nest core 12.5.1 and
`@anarchitects/nx-typeorm` 0.6.6. The migration removed the obsolete
legacy ESLint config exclusion from production inputs and added Yarn ESLint
peer declarations for Angular tooling. The app sources, backend scripts,
plugin registrations and CI workflow stayed unchanged.

| Evidence       | Before and after                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main CI        | Seven successes across three projects, including the frontend production build and a separate project's build. Both runs reported zero task cache hits and unavailable remote storage.       |
| Backend        | Identical resolved project configuration. The task graph sets `cache: false` for script-owned `build`, type-aware Oxlint and Vitest. The continuous `serve` remains uncached.                |
| Inferred build | `nest build` runs in the backend root with caching enabled. Only the app's `dist` is declared. No prerequisite satisfies `^compile` in this graph.                                           |
| Frontend       | Production build, output and unit target stayed the same. Inferred lint now represents both flat configs as filesets with `always: true`. The same two files appear in the resolved inputs.  |
| Composition    | Seven workspace projects, eight unchanged project edges and no prerequisites among the seven scheduled tasks. All 18 TypeORM target names and executors survived. No database operation ran. |

### What the graph can establish

We reconstructed both locked installations offline with immutable Yarn
caches and install scripts disabled. Both reported peer warnings. The
merged checkout and its clean export agreed on the backend, task graphs
and input plans. We repeated the [selection comparison](#reproduce-the-selection)
on both versions with the daemon and remote cache off. The execution results
above come from existing main CI runs.

- **One build writer.** Workspace lint and test, builds excluding the
  backend, and direct backend `compile` selected four, two and one tasks
  respectively. On each revision, the six unaffected task definitions,
  dependencies and input plans matched the original selection. A missing
  direct target failed selection. Grouping it with lint and test silently
  selected just those two. Adding `compile` globally selected eight tasks
  with two writers for the same output. Replacing `build` globally selected
  five and lost both other builds.
- **Inputs.** Each backend script listed 49 files. The inferred build listed
  the same 49 plus the CI workflow. Both versions reported
  `AllExternalDependencies` for the scripts. The newer plan omitted the
  separately listed npm entries for those scripts. The inferred build listed
  376 npm entries before and 377 after. Counts alone cannot establish equal
  task hashes or missing dependencies.
- **Affected selection.** With both build names included for inspection,
  the upgrade diff selected all eight tasks. The same individual path
  checks agreed across versions. A backend source, Vitest config or Oxlint
  config selected the four backend tasks. A frontend source selected the
  three frontend tasks. The root TypeScript base selected all eight. Neither
  the emitted entry point nor the ignored incremental file selected a task.

## Local replay on Nx 24.2.1

**31 December 2026 · C04/C06/C07/C08.** The inferred `compile` can replace
the package build for the tested output set. Keep a single build writer.
The existing Vitest and Oxlint scripts can also use Nx caching if their
inputs cover the configuration they actually read. No new executor was
needed for these checks.

We used a clean, disposable export of the merged revision on macOS arm64.
The offline, immutable Yarn install used the original lock and skipped
install scripts. It reproduced the ten known peer warnings. We disabled
Cloud, the daemon and dotenv loading. We compared each task's hash, cache
status and exit code in the Nx run record with its actual output. The
CI workflow, dependencies and consumer checkout stayed unchanged.

### Build equivalence and invalidation

We ran one target at a time, moving both `dist` and the adjacent
`tsconfig.build.tsbuildinfo` out of the workspace after every run. We compared
relative paths and SHA-256 digests for every file. The [18 December
comparison](#local-build-comparison) had 18 files. This revision emitted
19 JavaScript files, 19 declarations and 19 source maps.

| Backend operation                                  | Result in `dist`                                                                                              | Incremental state          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Fresh package `build` and fresh inferred `compile` | Identical 57 files                                                                                            | Identical                  |
| Cold `compile`, then local hit                     | Both matched all 57 originals                                                                                 | Only the cold run wrote it |
| Change one service response, then repeat           | New hash and a miss. Only the service JavaScript changed. The hit restored all 57 files including the change. | Only the miss wrote it     |
| Revert that edit                                   | Original hash and a hit. All 57 originals restored.                                                           | Absent                     |

Use the [split selection](#reproduce-the-selection) to compare the graph
while the edit is present. The six other task definitions, edges and input
plans stayed identical. We inspected those tasks without executing them.
Plugin 0.1.2 declares only `dist` here. A consumer that needs incremental
state must verify that output separately. The [independent 0.2.0 result](../nest-660-compilers-adapters/README.md)
applies to different apps.

### Unit and lint checks

We first ran the original uncached scripts. In the export, we then added
only target metadata for `test` and `lint` in the app's `project.json`.
Each used `cache: true`, `inputs: ["default", "^default"]` and `outputs: []`.
Nx retained `nx:run-script`, the workspace package and both commands.
These checks produce a pass or fail result. They do not generate coverage
or report files.

| Script                                    | Selection before and after                                                      | Failure control on both routes                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `vitest run` (4.1.12)                     | Same 54 named tests in five files. No end-to-end suite.                         | Changing one expectation failed one test and passed 53.                                               |
| `oxlint --type-aware src/ test/` (1.94.0) | Same 24 source files and one test file. All 112 resolved rule settings matched. | An unhandled promise in source and then in the test file independently failed `no-floating-promises`. |

Compare `vitest list --json` by file and test name. Compare Oxlint's
`--debug=files` and `--print-config` with the original arguments. Both
cacheable checks missed on first use and hit on repeat. Each failure
changed the hash, executed and exited 1. Reverting the edits recovered
the original successful local hits. The checks left source files unchanged.

### Shared settings can hide failures

The original settings were app-local. In a separate control we imported
the Vitest globals switch from a workspace file and extended a workspace
Oxlint policy. We kept a fixed explicit `any` example in the lint input.
After warming the targets, we changed only one shared setting at a time.

| Shared edit                                | File omitted from inputs    | Fresh run and file explicitly tracked                      |
| ------------------------------------------ | --------------------------- | ---------------------------------------------------------- |
| Disable Vitest globals                     | Same hash and stale success | Two files failed to load because `describe` was undefined. |
| Change `no-explicit-any` from off to error | Same hash and stale success | Oxlint rejected the existing example.                      |

Append each external file to the corresponding target's inputs using
its `{workspaceRoot}/` path. Verify the file appears in the output of
`yarn nx show target inputs <backend>:<target> --json`. In both cases the edit then changed
the hash and failed on a miss. Restoring the policy recovered the passing
hit. The Vitest result also held with an explicit `.mjs` import, which
avoided Vite's warning about an extensionless TypeScript config import.

For a fresh diagnostic, give `NX_CACHE_DIRECTORY` and
`NX_WORKSPACE_DATA_DIRECTORY` separate temporary paths from the normal
run. When we reused the normal paths for a failing `--skipNxCache` run with
an omitted input, the next successful hit after rollback printed the
failure text. Separate directories restored the expected passing output.
The stale hits on the changed policies reproduced in both arrangements.

### Decision and remaining work

Retain the native commands and reuse Nx scheduling. After rollback, the
original source, lock, seven-task graph and input plans matched the baseline.
Changing consumer CI still requires its owner's decision. Both hosted runs
reported unavailable remote storage. Task-level Cloud records were
inaccessible. Keep [clean-agent replay](#remaining-evidence-for-s08s09)
open for all three targets.

## Original eligibility comparison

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

Johan validated the routing audit on 18 December 2026. The [local build comparison](#local-build-comparison) below followed that review. The [31 December follow-up](#build-equivalence-and-invalidation) verified local source invalidation on the upgraded workspace. The consumer's CI routing decision and remote replay remain open.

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

The [local replay](#local-replay-on-nx-2421) covers source invalidation,
unit and lint failures, shared settings and recovery on the upgraded lock.
The [independent comparison](../nest-660-check-targets/README.md) remains
separate evidence for Nx 24.1.1. Keep C07 and C08 at **CONTRIBUTE UPSTREAM**.

Once the consumer approves routing and remote storage is available, freeze
the workflow before priming. Use an authorized writer for the first clean
run and a second clean agent with read access to the entry. Two read-only
PR runs cannot seed a fresh result. For each target, verify the revision,
eligibility, equal hashes and remote hit. Check the restored build file
digests and confirm the other six tasks remain scheduled. Preserve the
consumer's cache access policy.
