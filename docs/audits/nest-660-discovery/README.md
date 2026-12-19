# Nest discovery and graph cost

19 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · S12 · C01, C08, C15

**Keep native discovery for owner/member workspaces.** The published
`@anarchitects/nest` 0.2.0 preserved names, roots, explicit build commands and
project dependencies on Nx 24.1.1. Registration added less than 90 ms to the
median paired graph load at both sizes. Repeat these controls on a released
upstream implementation before replacing the adapter.

**Check the targets before relying on the graph.** With a member root of
`../standalone`, the plugin rejected the path. Yet `yarn nx graph --print`
exited 0 and returned all 25 project names. Nx reported a partial graph on
stderr. The owner's explicit `build` survived and its inferred `compile`
disappeared. In the same fixture, `yarn nx show project host --json` exited 1
with the offending file and path. After repair it exited 0 and returned the
original project definition. For automated checks, require successful project
inspection and verify the expected targets, commands and working directories.

## What registration cost

Each cell is in milliseconds. The last column takes the median of the six
within-pair differences. The [observations](observations.json) include every
sample, the installed versions and the graph digests.

| Projects | Nx workspace data | Without plugin | With plugin | Paired increase |
| -------: | ----------------- | -------------: | ----------: | --------------: |
|        5 | Fresh             |          564.5 |       640.5 |              76 |
|        5 | Reused            |          547.5 |       628.5 |              83 |
|       25 | Fresh             |            574 |         656 |              82 |
|       25 | Reused            |          550.5 |       638.5 |            88.5 |

Both 25-project medians stayed below the 250 ms investigation threshold set
for this run, roughly four times the earlier [five-project result](../nest-660-native-adoption/README.md).
The elapsed times include Yarn and Nx startup. Each invocation started a new
process. Reuse applies only to Nx data on disk. This small, single-machine
sample establishes no service guarantee, scaling curve or Windows result.

## Discovery controls

- **Registration.** All 48 timed graphs matched their respective project and
  dependency digests. Both configurations preserved the owner package script
  and member overrides. Only registration supplied `compile` and `serve`.
  The excluded project remained visible to Nx without either target.
- **Task dependencies.** At 25 projects, `yarn nx graph --print --view=tasks --targets=compile,serve`
  returned 48 tasks with ten compile prerequisites. The task digest matched
  on fresh data, reuse and rollback. This inspected scheduling only. The
  [shared output risk](../../guides/nest-native-task-ownership.md#manual-selection-on-020)
  still applies when selecting an owner and its default member together.
- **Scope.** Adding a root project and Nest config left the root outside
  inference until the include list also named `nest-cli.json`. Both targets
  then used `.` as their working directory. Malformed configs outside the
  include, under the exclusion and beside no manifest produced no errors.
  Removing the exclusion exposed the parse error and a partial graph.
- **Manifests.** Removing the jobs member's `project.json` dropped only that
  project. Beside an independent Nest config, a `project.json` symlink to a
  local fixture file gave Nx a project with no targets. A regular file with
  identical contents restored both targets. Use a regular sibling manifest
  where standalone discovery is required.
- **Paths and rollback.** Parent traversal with either slash style and an
  absolute member path inside the fixture each triggered the workspace-relative
  path diagnostic and a partial graph. Restoring each input recovered the
  registered graph using the same data directory. Removing registration
  recovered the control graph.
- **Side effects.** Workspace input hashes held across all graph reads.
  Calling the published `createNodes` handler directly with the 13 in-scope
  configs in both orders produced the same 24 inferred projects. Node denied
  file writes and child processes in this probe. Nx fell back to loading its
  native binding in place. Native add-ons were enabled, so this check covers
  Node permission checks and observed input changes only.

## Reproduce the comparison

1. Use macOS 27.2.1 arm64, Node 24.24.0 and Yarn 4.19.0 with the node-modules
   linker. Install the root manifest in [observations.json](observations.json)
   before adding project files. Disable scripts, repeat the install with an
   immutable lock and cache, and check the recorded lock digest. The recursive
   audit passed for this resolution.
2. Use the recorded root configs and copy the `apps/` entries from
   [`scopedFixture`](../nest-660-native-adoption/observations.json). Keep the
   `apps/proof/**/nest-cli.json` include and `apps/proof/excluded/**` exclusion.
   The control has an empty `plugins` array. Leave dependencies installed.
3. For 25 projects, copy `owner` and `standalone` under each of
   `apps/proof/set-1` through `set-5`. Replace each copied owner's package
   manifest with an application `project.json` named `host-N`. Append the same
   numeric suffix to each copied Nx name, update source roots and preserve
   Nest keys. Use `implicitDependencies` so each new standalone depends on
   its courier, which depends on its edge service.
4. Disable Cloud, the daemon, dotenv loading and plugin isolation. For each
   size run six pairs, starting with the control and alternating order.
   For each configuration in a pair, time `yarn nx graph --print` with new
   `NX_WORKSPACE_DATA_DIRECTORY` and `NX_CACHE_DIRECTORY` paths, then repeat
   with those same paths. Check stderr and compare fixture bytes including
   the lock, excluding dependencies and tool caches.
5. Hash compact JSON with SHA-256 after recursively sorting object keys.
   For the project graph use `{nodes, edges}` with all project nodes and
   flattened dependencies targeting workspace projects, sorted by their
   serialized JSON. For the task graph use the full top-level `tasks` value.
