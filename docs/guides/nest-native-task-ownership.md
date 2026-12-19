# Native Nest target collisions and build outputs

**Design accepted 18 December 2026 · Executor refinement 19 December 2026** · [#646](https://github.com/anarchitects/anarchitecture-plugins/issues/646) · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · C01/C07/C08/C12 · S04/S08–S12

Keep the owner and every named member independently callable. **For a given build, select one writer per output tree.** A read-only Nx executor explains which command Nx selected and whether the requested tasks can overwrite each other's files. An optional generator configures the target once. Both entry points are available in the [local candidate](../../packages/nest/README.md#check-native-task-and-output-ownership) and absent from published 0.2.0.

## Manual selection on 0.2.0

Inspect the effective project targets and the task graph for the exact selection, including prerequisites. If the owner builds the default member, select that member when building all named members. Keep the owner available for callers that request it directly. Verify both routes have the intended semantics before changing a workflow.

The [0.2.0 adoption audit](../audits/nest-660-native-adoption/README.md#where-the-builds-go) shows why the two questions need separate answers.

| Question                         | Observed on Nx 24.1.1                                                                                                                                      | Recommended response                                                                                                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who owns the command?            | With default names, the package script won for `host:build` and an explicit command won for `courier:build`. Neither supplied the inferred cache contract. | Preserve both commands. If native builds are also required, check distinct names across the whole registration scope.                                                                          |
| Who writes the API output?       | With distinct names, `host:compile` and `edge-service:compile` both wrote `apps/proof/owner/dist/api`.                                                     | Choose one. Both tasks are valid on their own. Changing the target name leaves the physical overlap intact.                                                                                    |
| Which parallel selection worked? | `edge-service:compile`, `courier:compile` and `standalone:compile` had separate directories.                                                               | All three ran and restored [identical runnable outputs](../audits/nest-660-native-adoption/tasks.csv). Recheck the plan when project names, membership, configurations or dependencies change. |

## Configure once, check on demand

Choose one existing Nx project to host the target. Its name determines how to invoke the check. The inventory covers the entire workspace, including Nest owners and members outside that project's dependency tree. No project named `workspace` is required.

| Component                                                          | Responsibility                                                                                                                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup generator `@anarchitects/nest:check-ownership-configuration` | Add one explicit target to the project selected by `--project`. Default to `check-ownership` and allow a distinct `--targetName`.                             |
| Executor `@anarchitects/nest:check-ownership`                      | Read the resolved workspace and optional plan, invoke the analysis, print diagnostics and return success or failure to Nx. Run fresh on every invocation.     |
| Shared analysis utility                                            | Compare expected and effective commands, resolve output paths and return ordered findings. Keep CLI handling, logging and file writes outside the comparison. |

### Setup contract

Require an explicit project name. In the audited fixture, `--project=host` creates the target `host:check-ownership`. A consumer can also declare the executor directly. In either case the resolved target must have `cache: false`, no outputs, no prerequisites and no continuous execution. Leave the graph file path out of persistent configuration. The target reads a fresh local file when requested and must run on the machine that has it.

Use the project's existing configuration source. Preserve its other targets, scripts, metadata and workspace defaults. Before writing, check the selected name against inferred targets, package scripts, explicit targets and applicable target defaults. Repeating an equivalent setup writes nothing. Reject an unknown host, ambiguous configuration, competing owner or incompatible inherited behavior before mutation. Suggest an alternative name when appropriate. Preview must show only the intended change. Setup runs no checks or installs and adds no targets to other projects. Neither `init` nor automatic inference enables this feature.

### Run the check

For an advisory inventory, run `yarn nx run host:check-ownership` after setup. To gate a build in CI, use three separate steps.

1. Export the exact build selection using the [Nx CLI](https://nx.dev/docs/reference/nx-commands) with `--graph=stdout`. Save the JSON in a fresh local file outside task inputs.
2. Run the ownership target with `--taskGraph=<path>`. Resolve relative paths from the workspace root. Stop on failure.
3. Run the original build without the graph export flag. Keep the selection, configuration and checkout unchanged between export and execution.

| Input                    | Result                                                                                                                                             | Exit behavior                                                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current workspace only   | Inventory of effective lifecycle targets, overrides, possible shared outputs and unresolved configurations. No scheduling verdict.                 | Findings are advisory. Failure to read or resolve the workspace fails the check.                                                                                       |
| Workspace and task graph | Check the selected tasks and their complete dependency closure, including configuration and overrides. Keep unrelated inventory findings advisory. | Succeed only when the selected native operations resolve as intended and their output ownership is established. Conflicts or incomplete evidence fail this check only. |

Use the public [ExecutorContext](https://nx.dev/docs/reference/devkit/ExecutorContext) project graph for the workspace snapshot. Its optional `taskGraph` describes the invocation running the check. An independent check cannot infer a subsequent build selection from it. Only an explicit graph file requests plan validation. An empty, unreadable or invalid path fails that request without falling back to an advisory inventory.

Keep the check separate from the build. Adding it as a blanket prerequisite could schedule an advisory run without the intended plan. The executor schedules no other tasks, writes no project files and never edits the plan. The [inference plugin](../../packages/nest/src/plugins/plugin.ts) continues contributing targets before Nx finishes merging them. Avoid private Nx imports, recursive Nx invocations, a custom runner or a second implementation of affected selection.

Require a fresh export from the same checkout, tool versions, configuration and arguments as the planned run. Check the export shape, project identities, relevant target definitions, task references and expanded outputs against the current workspace. Reject malformed, unsupported or inconsistent plans. If no in-scope Nest lifecycle task was selected, report that gap and fail the plan check. The caller remains responsible for confirming that all intended projects were selected.

Treat the export as data and omit raw command arguments and environment values from diagnostics. Regenerate the plan after any change. An offline check cannot lock the workspace or prevent a separate invocation from writing concurrently.

## Resolve target ownership

1. Follow [registration scopes](../../packages/nest/src/utils/plugin-registration.ts) on each owner's Nest config, including ordered exclusions, custom names and multiple registrations. Follow [native membership](../../packages/nest/src/utils/native-member-projects.ts) by root and Nest key. Preserve the resolved Nx identity. A member needs its own project metadata for separate inference. A nested Nest config owns its own targets. Libraries have no inferred start.
2. Compare the expected operation with the merged target. Inspect the executor or package script, working directory, selected member, configuration, prerequisites, cache inputs, outputs and continuous flag. A retained Nest description or a matching target name cannot establish ownership. Adding an input alone need not replace a command.
3. Distinguish an existing override from invalid registration. Identify a script or explicit target by its declaration when verifiable. If provenance is ambiguous, report the effective executor and the uncertainty. A selected override cannot satisfy a requested native operation merely because its script text resembles a Nest command. Preserve the override and point to a verified alternative if one exists.

Report the project and target, native owner and member, expected operation, effective owner, changed guarantees and one corrective action. Group duplicate findings and sort by task ID and path. In the audited default registration, identify the package script at `host:build` and the explicit project command at `courier:build` separately. After switching to `compile`, those original commands no longer occupy the native target names.

## Resolve output ownership

- Inspect every distinct task ID in the plan, including prerequisites that Nx adds back after project filtering. Use Nx's expanded workspace-relative outputs. Compare native writes with [effective compiler settings](../../packages/nest/src/utils/read-build-outputs.ts), including inherited paths and known cleanup directories. Account for incremental state, assets and declared outputs of other selected tasks. Both execution and cache restoration can write files.
- Compare normalized paths on segment boundaries. Equal paths and a directory containing another task's output conflict. Sibling directories with a common string prefix are separate. Deduplicate repeated declarations within one task. Report both task IDs and the shared path once per conflict, even if the tasks are ordered or their last file digests matched.
- The first supported case is a native TypeScript build with verifiable literal paths inside the workspace. Report incomplete evidence for ambiguous aliases, symlinks, case rules, escaping paths, unresolved patterns, opaque writers or a mismatch between compiler and cache paths. Missing output declarations alone do not prove a task is read-only. Include compilation by start or watch when considering concurrent writers. Keep continuous tasks uncached and leave mixed build/watch plans for manual review.
- For a confirmed default-member overlap, suggest selecting the named member when covering all members. Keep an explicitly requested owner when it is the only writer. If both are required by the dependency graph, or custom steps differ, require a consumer decision on distinct physical outputs or prerequisites. Never drop a task automatically. Recheck the complete graph after the selection changes.

Serial execution can still replace an earlier artifact. Disabling caching, hiding a declared output or removing a dependency can conceal the problem. Keep the broad owner inputs until narrower invalidation is proven independently.

## Compatibility and acceptance

Existing `init`, `configuration`, generation, inference and direct commands keep their names, defaults, errors and exit behavior. No registration rewrite, script filtering, source relocation or migration applies to existing projects. The [fresh independent app rule](../adr/adr-nest-nx-workspace-integration.md#target-ownership-for-newly-generated-independent-applications) stays limited to its accepted scope. To roll back, remove the optional workflow step and the single target added during setup, preserving later consumer edits. Any automatic enforcement or change to published precedence needs separate compatibility and migration review.

Before shipping, replay the [recorded fixture](../audits/nest-660-native-adoption/observations.json) through the public generator and executor in the packed plugin.

1. **Setup.** Verify preview, first apply, repeat, custom names and rollback. Only the first apply changes the selected project. Verify zero writes on collisions and incompatible defaults. Compare the resolved target with a direct declaration and confirm no build runs during the check.
2. **Inventory.** Require the two default override findings and a successful advisory exit. Run twice with identical inputs and verify two executions, deterministic diagnostics and no project file changes. Workspace resolution failure must return failure.
3. **Plan.** Require failure with exactly one overlapping pair in the four-task plan and success for the three-task plan. Each API route alone must pass. Reintroducing the owner through a prerequisite must surface the pair again. Replace a passing export with a conflicting one at the same path and verify a fresh failure. Check zero project and plan changes on both outcomes.
4. **Incomplete evidence.** Cover missing, malformed, unsupported and detectably stale exports, absent Nest tasks and unknown writers. Test nested outputs, disjoint siblings, missing metadata, exclusions, renames and inherited configs. An invalid plan must never produce an advisory success.

Compare the candidate with 0.2.0 for unchanged existing project and task definitions, ordinary commands, startup markers, cache invalidation, empty-directory restoration and rollback. Verify the supported Nx versions separately and document graph format limits. The existing audit covers the baseline only. This design leaves the [accepted integration contract](../adr/adr-nest-nx-workspace-integration.md#4-make-graphs-and-task-behavior-trustworthy) and the separate upstream contribution intact.

## Packed candidate

On 19 December 2026 the [packed regression](../../packages/nest/src/package.spec.ts) used the recorded `scopedFixture` and the workspace's linked dependencies. Separate clean consumers used Node 24.24.0 on macOS arm64, Yarn 4.19.0 with node-modules, Nest CLI and schematics 12.0.13 and TypeScript 6.0.3. Each consumer ran the published 0.2.0 baseline and the locally packed candidate with the same dependencies.

| Check                                                                          | Nx and devkit 23.3.3                                          | Nx and devkit 24.1.1     |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------- | ------------------------ |
| Project graph, task definitions and task plans before setup and after rollback | Matched baseline                                              | Matched baseline         |
| Inventory with default registrations                                           | Script at `host:build` and explicit target at `courier:build` | Same two overrides       |
| Named members plus standalone, owner alone, API member alone                   | All passed                                                    | All passed               |
| All four builds, then the API member with an implicit dependency on the owner  | One overlap in each plan                                      | One overlap in each plan |
| Direct declaration on `edge-service` checking `host:compile`                   | Passed                                                        | Passed                   |

Both consumers retained the original script and explicit command markers. The owner and API member each started `api-one`, and the jobs member started `jobs-one`. With an empty local cache, the three disjoint builds missed. After moving the output directories away, all three hit and restored byte-identical runnable files. Editing only the jobs marker invalidated both member builds while the standalone app hit. Reverting the edit restored all three original hashes.

For replay, follow the [adoption audit](../audits/nest-660-native-adoption/README.md#replay-and-provenance) with the scoped registration. Install the published baseline first. Build the candidate with `yarn nx run nx-nest:build`, pack `packages/nest` with `npm pack --ignore-scripts` and replace only the installed plugin in the disposable consumer. Use the [setup and plan commands](../../packages/nest/README.md#check-native-task-and-output-ownership). The 23.3.3 consumer additionally resolved minimatch 10.2.5 to 11.0.13, semver 7.8.5 to 7.8.6 and undici 7.29.0 to 7.30.1 following registry audit findings. The exact peer floor 23.2.0 was excluded from execution after its audit. Neither the published peer range nor repository dependencies changed.

The check consumes the JSON emitted by `--graph=stdout`, including `graph.nodes`, project dependencies, `tasks.tasks`, roots and both dependency maps. It accepts task ID strings and edges with an ID. The supported dependency forms are direct target names, direct project targets and dependency targets available on each dependency project. Flattened dependencies through projects missing a target, complex selectors, task overrides, opaque commands and continuous tasks require manual review. An unchanged export cannot prove that the caller selected every intended project. There is no distributed execution or concurrent invocation guarantee.
