# Vitest working directories, shared configuration and reports on Nx 24.1.1

9 December 2026 · Plugins #660 / #646 · C06, C07, C08 and C16 · Partial S07–S10 and S14 evidence

**Both native package scripts and official Nx Vitest inference ran the generated Nest unit tests.** Two consumer choices determined whether results stayed correct. A cached task needed its shared Vitest policy declared as an input. An app using the native scaffold's relative test root needed that root anchored to the app config before opting into workspace-root execution. Separate report filenames alone did not prevent a task from running its sibling's tests.

## What ran

| Installed consumer                                  | Ordinary test target                                                                                            | Generated baseline per app                                            |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Official `@nx/nest@24.1.1`, Vitest selected         | `@nx/vitest` inferred `vitest` with app cwd. Generated config set `watch: false`.                               | Two passing cases exercising the Nest service and injected controller |
| Registry `@anarchitects/nest@0.1.2`                 | `nx:run-script` ran the native `vitest run` package script. The generated target had no explicit cache setting. | One passing case exercising the injected controller                   |
| Packed merged Anarchitects implementation from #679 | Same native script, selected by the generated allowlist                                                         | Same passing controller case                                          |

Each workspace contained `apps/api` and `apps/peer`. After the baseline, each app imported one workspace policy from its local Vitest config. An additional spec checked a value supplied by that policy and asserted that the loaded configuration belonged to its own app. It recorded the configuration process's cwd and the Vitest worker's cwd in the report. The test target declared an individual JSON report output for each app. Every run started with both reports absent.

## Cached results under parallel execution

All three consumers produced the following results with the two app tasks eligible to run concurrently. Caching was explicitly enabled for the comparison, including the native script targets.

| Change or control                                               | Nx result                                          | Evidence from the two reports                                                                |
| --------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Prime both targets, delete reports, repeat                      | Two local hits on repeat                           | Each app recovered its own report, byte-identical to its initial report                      |
| Change only the undeclared policy from accept to reject         | Two local hits, exit 0                             | Both restored the old passing assertions                                                     |
| Repeat with `--skipNxCache`                                     | Both executed, exit 1                              | Each recorded exactly one failed policy assertion                                            |
| Declare the shared policy as an input, prime, then reject again | Two misses on the edit, exit 1                     | Both reported the intended failure. Restoring the valid policy restored both passing reports |
| Break only the API spec                                         | API miss and failure, peer hit and success, exit 1 | The peer's passing report remained isolated from the API failure                             |

At the default cwd, each config and worker observed its own app directory. Under the official plugin's `cwd: "workspaceRoot"` option, both observed the workspace root and each still ran only its own suites. The official generated config anchored its root to `import.meta.dirname`.

## Opt-in Nx inference on native apps

In the merged consumer, a second install added `@nx/vitest@24.1.1` and registered it with `testTargetName: "unit-proof"` and `testMode: "run"`. The ordinary API `test` target retained its resolved script configuration throughout. These controls bypassed the cache.

| Custom target execution                                                                         | What Vitest collected                                                                                                           | Result      |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Project cwd with native `test.root: './'`                                                       | Each app's controller and policy spec                                                                                           | Both passed |
| Workspace cwd, same config, inferred `vitest run --root apps/<app>`                             | **Each task collected all four specs across both apps.** Each report contained a sibling assertion under the wrong app's config | Both failed |
| Same workspace cwd and command, change only `test.root` to `import.meta.dirname` in each config | Each task again collected exactly its own two specs. Config and worker still observed the workspace root                        | Both passed |

**Recommendation for #646.** Keep the native package-script path and reuse released `@nx/vitest` when a consumer selects Nx inference. Project cwd worked with the generated native config. For a consumer opting into workspace cwd, verify suite membership with two real projects and an app-anchored test root. Declare shared config helpers as inputs and project-specific reports as outputs when enabling cache. This evidence supports consumer configuration without a new Nest executor or a generator default change.

## Replay

1. Use the independent root manifests, Yarn settings, comparison locks and #679 tarball identified in the [preceding proofs](../nest-660-package-scripts/README.md#consumer-configuration-and-replay). For the official workspace, start with an empty Nx plugin list, install matching `@nx/vitest@24.1.1`, Vite 8.4.1 and Vitest 4.1.12, then generate both apps with `yarn nx g @nx/nest:application apps/<name> --linter=none --unitTestRunner=vitest --e2eTestRunner=none --skipFormat --no-interactive`. Use the admitted app dependency pins. For each native workspace, reuse the generated app and create its sibling by copying that fixture, updating its package name, project name and source root. Preserve the native test scripts, configs and original unit tests.
2. Apply the corresponding patch in `locks/` to that lane's prior lock using `patch yarn.lock < <patch-file>`. Use `yarn install --immutable`. For the optional merged comparison, apply the additional patch to its two-app lock after declaring the exact Nx Vitest dependency. All four reconstructed locks matched the recorded SHA-256. All four immutable installs succeeded. Yarn reported peer warnings on the official and optional installs.
3. Run `yarn nx show project <name> --json` and `yarn nx run-many -t test -p api peer --parallel=2 --output-style=static --skipNxCache` for the unchanged baseline. Use CI mode, disabled daemon, disabled cloud and disabled plugin isolation. The installed versions were Node 24.22.3, Yarn 4.19.0, Nx 24.1.1, Nest 12.5.0, Nest CLI and schematics 12.0.13, TypeScript 6.0.3, Vite 8.4.1 and Vitest 4.1.12 on macOS arm64.
4. Use the helper and spec recorded in the [observations](observations.json). Import `settings` from `../../tools/vitest-policy.mjs` and spread `settings(import.meta.dirname)` into each local config's `test` object. Remove the official config's default-only reporter so the added JSON reporter is active. Substitute the sibling name in the peer spec. Keep the generated test discovery patterns and transform configuration.
5. On each ordinary target set `cache: true`, preserve existing outputs and append its exact report, e.g. `{workspaceRoot}/reports/api.json`. Run the cache table in order, deleting reports before every invocation. Use the same parallel command, omitting `--skipNxCache` except for the fresh control. For the declared-input runs preserve the inferred inputs (or use `default` and `^default` for the package scripts) and append `{workspaceRoot}/tools/vitest-policy.mjs`. Inspect the assertions and suite paths in both reports and the per-task hash and cache status in `.nx/cache/run.json`.
6. For the official workspace-root control set `cwd: "workspaceRoot"` in the existing Nx Vitest plugin registration and bypass cache. For the native composition controls use the distinct `unit-proof` name with project cwd first, switch to workspace cwd, then anchor the generated relative test root. Check both the Nx exit and which suites each report actually lists.

The observations cover 37 two-project invocations (74 test tasks). Coverage metrics, per-spec CI targets, CommonJS/Jest and imported-library HTTP behavior remain outside this sample. The next proposed #660 slice is a Nest app importing a library with a constructor-injected provider, exercised through unit and HTTP tests, with a missing-provider negative control (C06, S05/S07). Registry replay of #679 remains due when a published artifact contains it. #652 retains the accepted ESLint decision.

Architecture preflight covered all 31 Meta ADRs at `fbd4177`, all seven Plugins ADRs at `9a15536`, ownership, SDLC and the Nest engineering guides. The proof follows the accepted Native First, consumer tooling and Nx task-cache policies. Johan owns technical and capability acceptance.
