# Native Nest adoption and output ownership

18 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [#646](https://github.com/anarchitects/anarchitecture-plugins/issues/646) · C01/C07/C08/C12/C15 · S04/S08–S12

**Select one build per output directory.** In this existing Nest monorepo, both the owner and its default member compiled the same API into the same directory. Nx allowed both tasks to run in parallel. Selecting the two named members and the independent app gave three distinct outputs. All three builds passed in parallel and all three local hits restored byte-identical runnable files.

[Resolved targets, source inputs, graph timings and generator checks](observations.json) · [42 task records](tasks.csv)

## Where the builds go

The owner at `apps/proof/owner` declares two applications in `nest-cli.json`. Both have explicit Nx names in their own `project.json`. The table shows `yarn nx run-many -t compile --graph=stdout` after adoption and scoping.

| Nx project     | Nest command        | Output directory relative to workspace | Executed marker |
| -------------- | ------------------- | -------------------------------------- | --------------- |
| `host`         | `nest build`        | `apps/proof/owner/dist/api`            | `api-one`       |
| `edge-service` | `nest build 'api'`  | `apps/proof/owner/dist/api`            | `api-one`       |
| `courier`      | `nest build 'jobs'` | `apps/proof/owner/dist/jobs`           | `jobs-one`      |
| `standalone`   | `nest build`        | `apps/proof/standalone/dist`           | `standalone`    |

All four were independent task roots with parallel execution enabled. The owner declared `{projectRoot}/dist/api` while the API member used a workspace-relative output. Comparing unexpanded strings would miss the collision. Both emitted the same `main.js` when run separately. No concurrent write failure was induced.

For this layout, inspect the task graph and run `yarn nx run-many -t compile -p edge-service courier standalone --parallel=3 --outputStyle=static`. The `parallel-prime` rows used an empty task cache. After moving both output trees away, `parallel-replay` returned three same-hash hits. Running each restored file with Node printed its original marker. The earlier `chosen-fresh` run bypassed caching and its repeat could use entries primed by serial builds.

## Adoption, conflicts and rollback

| Operation                                                                           | Persistent result                                                                                                                                                                 |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preview and apply `init` with identical build and start names                       | Both exited 1 with a distinct-name diagnostic. Zero changed files.                                                                                                                |
| Preview, apply and repeat default `init`                                            | Only the first apply changed `nx.json`. The owner retained its package build script. The jobs member retained its explicit project build command.                                 |
| Preview and apply `configuration --project=host`                                    | Both exited 1, named the existing `nest-cli.json` and preserved all files.                                                                                                        |
| Preview, apply and repeat `configuration --project=standalone`                      | The first apply created only the missing `nest-cli.json`. Preview and repeat wrote nothing.                                                                                       |
| Set `compile` and `serve` through `init`, then scope registration and repeat `init` | Custom names and scopes survived. The excluded project lost both inferred targets and remained an Nx project. A Nest config without project or package metadata produced no node. |
| Restore the original `nx.json` and remove only the newly added standalone config    | The original 22-file manifest and graph matched. Both pre-existing build commands ran with their original markers.                                                                |

The default owner target still described a Nest build in its metadata. Its resolved executor was `nx:run-script` and printed `owner-script`. The jobs override printed `member-override`. Neither declared caching or outputs. Both commands also worked with the custom inferred targets alongside them. **Default registration accepted the collisions silently.** Manual inspection remains necessary for S04. A successful registration alone does not establish native task ownership.

The three owner/member `serve` targets were continuous and uncached. Each ran the intended entry point and exited after printing a marker. This checks CLI selection only. Long-running readiness and HTTP behavior are outside this fixture.

## Identity and invalidation

- Removing only the jobs member's `project.json` removed its separate Nx project. Restoring it recovered the scoped graph.
- Changing the Nest key and directory from `jobs` to `queue` preserved Nx name `courier`. The inferred commands, TS config input and output moved to the new paths. Fresh and reused graph data agreed. Both a miss and a restore ran the unchanged source from `dist/queue/main.js`.
- Changing just the Nx name to `dispatch` removed `courier` from both graphs. Looking up the old name exited 1. The new name still built `queue`. Undoing both renames recovered the original scoped graph and three passing cache entries.
- Changing only the jobs marker selected `courier`, `edge-service` and `host` with `nx show projects --affected --files=apps/proof/owner/apps/jobs/src/main.ts --json`. All three hashes changed and missed. Only the jobs output changed bytes. The standalone build retained its passing hash and hit. The three broad input lists include the entire owner tree. Reverting the edit restored all three original hashes and files.

## Graph cost

Median elapsed milliseconds for six pairs per configuration, alternating which configuration ran first. Each pair began with a fresh `NX_WORKSPACE_DATA_DIRECTORY` and reused it for the second call. The control changed only `nx.json` to remove registration. All 24 invocations of `yarn nx graph --print` preserved fixture inputs and matched the corresponding graph digest.

| Five-project configuration | Fresh workspace data | Reused workspace data |
| -------------------------- | -------------------: | --------------------: |
| No Nest registration       |                519.5 |                 504.5 |
| Scoped Nest registration   |                  576 |                   565 |
| Difference of medians      |                 56.5 |                  60.5 |

These wall times include Yarn and Nx startup, parsing and output. The daemon was off and OS caches were uncontrolled. No timing budget, large-workspace, Windows, symlink or cross-machine result follows from this sample.

## Replay and provenance

1. Use the contents of `scopedFixture` in [observations.json](observations.json) in an empty workspace. For the initial state omit the standalone Nest config and start with an empty plugin list. Use two-space JSON with a final newline, preserving key order. Run `yarn install --mode=skip-build` with lifecycle scripts disabled, record the resolved lock digest and repeat with `yarn install --immutable --immutable-cache --mode=skip-build`. The lock digest identifies this run. Later public dependency resolution can differ.
2. Disable Cloud, the daemon, dotenv loading and plugin isolation. Use the recorded generator commands in order, applying the scoped registration from the fixture before `scoped-repeat`. Inspect each project with `yarn nx show project <name> --json`. Save `graph.nodes` and `graph.dependencies` from the graph command. Digest sorted, compact JSON with SHA-256. For file manifests use the same encoding over relative path to SHA-256 maps of fixture files and lock, excluding generated outputs, dependencies and tool caches.
3. Run each selected task with `yarn nx run <project>:<target> --outputStyle=static`. Save `.nx/cache/run.json`, output digests and marker logs before moving outputs outside the workspace. Compare hashes as strings within the same target. Repeat after changing `jobs-one` to `jobs-two`, then revert. For the rename, update the owner config, member directory, source root and TS output path together. Compare a reused graph with a fresh one before changing the Nx name separately.
4. Run the disjoint parallel selection above using a fresh `NX_CACHE_DIRECTORY`, empty the outputs and repeat. Restore the initial checkpoint and compare the manifest, graph and original commands.

The run used macOS 27.2.1 arm64, Node 24.24.0, Yarn 4.19.0 with node-modules, Nx and devkit 24.1.1, Nest CLI and schematics 12.0.13, and TypeScript 6.0.3. The fixture pinned minimatch 11.0.13 across the 11.0.5, 11.0.8 and 11.0.9 requests after advisory checks. Recursive npm audit passed on the resolved fixture. The marker programs exercise Nest CLI's TypeScript builder without loading a Nest runtime or consumer code.

Both npm archives matched registry SHA-512. [@anarchitects/nest 0.2.0](https://registry.npmjs.org/@anarchitects/nest/-/nest-0.2.0.tgz) identified release commit `61faf56938e756d07a45284137d10dd4088007f4`. Its installed plugin, native member helper and two generator implementations matched the archive. [@nx/nest 24.1.1](https://registry.npmjs.org/@nx/nest/-/nest-24.1.1.tgz) exposed generators and no equivalent public native inference entry point in its package exports or main module. That comparison is source-only.

**Decision.** Retain native adoption and preserve custom scripts. The [accepted ownership design](../../guides/nest-native-task-ownership.md) keeps both entry points callable and checks a selected task graph for overlapping writes. Continue the upstream discovery work and repeat the comparison when a released upstream implementation offers equivalent native discovery.

**19 December 2026 follow-up (S04/S10).** [PR #706](https://github.com/anarchitects/anarchitecture-plugins/pull/706) added the optional ownership check. The [packed comparison](../../guides/nest-native-task-ownership.md#packed-candidate) reused this fixture on Nx 23.3.3 and 24.1.1. It detected the shared API output even when a prerequisite introduced the owner. The 0.2.0 results above remain the published baseline.
