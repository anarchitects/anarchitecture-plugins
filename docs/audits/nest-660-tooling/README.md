# Nest lint, formatting and tests on Nx 24.2.1

30 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [Versions, resolved targets and results](observations.json)

**Keep type-aware Oxlint, app-local Prettier and the Nest-selected test runner
as defaults.** Nx can schedule the package scripts. Give an alternative a
distinct target name while comparing it. In both generated apps, registering
the Nx Oxlint and test plugins under their default names left `lint` and
`test` owned by `nx:run-script`, with no explicit cache setting.

| Choice             | Result on the generated app                                                                     | Decision                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Nx Oxlint          | The inferred target passed with two unhandled promises.                                         | Pass `--type-aware` and scope the target to the native file set.                        |
| Nx ESLint          | A consumer flat config caught both promises. The generator rejected this Nx version.            | Offer explicit selection only on verified versions.                                     |
| Shared Prettier    | A root policy change initially selected no affected project.                                    | Give a shared check its own input and keep the native write command separate.           |
| Workspace Oxfmt    | Nx's single-quote setup rewrote the HTTP test. Setting the width to 80 removed the difference.  | Reuse Nx's formatter support when explicitly selected. Choose one writer for each file. |
| Nx Vitest (ESM)    | A cache hit left all 12 deleted report files missing.                                           | Align the declared output with the app's report directory.                              |
| Nx Jest (CommonJS) | The script could not find hoisted Jest. Inferred Jest found it but could not load Nest testing. | Verify binary resolution and VM module support independently.                           |

## What can a consumer select?

Generate `api` in two empty Yarn workspaces with
`yarn nx g @anarchitects/nest:application api --directory=apps/proof/api --type=esm --packageManager=yarn --skipInstall --no-interactive`.
Use `--type=cjs` for the second app. Preview with `--dry-run` first. Both
previews and repeat runs left the app, manifests, Nx configuration and
lockfile unchanged. After a service edit, both repeats stopped at the
conflicting file and preserved the edit.

The published `@anarchitects/nest@0.2.0` peer range includes Nx 24.2.1.
Its **application generator** applies narrower checks to two explicit options.
On an empty ESM destination, `--linter=eslint` required Nx 24.1.0 or 24.1.1
and flat config. `--unitTestRunner=vitest` required Nx and `@nx/vitest`
24.1.1. Both rejected before writing. Dry runs with the matching 24.2.1
plugins installed returned the same diagnostics.

Setting both choices in `nx.json` under
`generators["@anarchitects/nest:application"]` reached the Vitest check first.
Overriding only the runner with `native` reached the ESLint check. Passing
`--linter=native --unitTestRunner=native` generated the ESM app with its own
Vitest config. The CommonJS app used unmodified generator defaults.
The [shared Oxlint option](../nest-660-shared-oxlint/README.md) is absent
from the published schema. The following comparisons use direct consumer
configuration without changing the generator or bypassing its checks.

## Do the same failures reach Nx?

Inspect `yarn nx show project api --json` after each registration. Keep
`@anarchitects/nest/plugin` and use separate names for the comparison.
The lint and formatting probes used the ESM app.

### Type-aware lint

Add a TypeScript file containing `Promise.resolve(42);` to each of `src/`
and `test/`. Run the app's `oxlint --type-aware src/ test/` directly and via
`yarn nx run api:lint`. Both reported two errors.

- Register `@nx/oxlint` with `targetName: "ox"`. The inferred `api:ox` passed
  on a cold run. Forwarding `--type-aware` caught both errors. The project
  root also included three config files outside the native command's scope.
  Setting `options.args` to `["--type-aware"]` and `lintFilePatterns` to
  `["apps/proof/api/src", "apps/proof/api/test"]` matched all six original
  files. Compare the sets with `oxlint --debug=files`.
- With the probes present, turning off `typescript/no-floating-promises`
  allowed a pass and a local hit. Restoring the error rule in
  `.oxlintrc.json` selected `api` as affected and failed on both probes.
  Removing them restored a pass and a hit. Review shared type inputs before
  extending the result beyond this app. The inferred external dependency
  list names only `oxlint`.
- Register `@nx/eslint/plugin` with `targetName: "es"`. An app-local
  `eslint.config.mjs` used the typescript-eslint parser, project service,
  the app as TypeScript root and `@typescript-eslint/no-floating-promises`
  at error severity for source and test TypeScript. `eslint .` reported
  both errors and recovered after removal. Its file list also included
  the config itself. This checks one typed rule, leaving full rule parity open.

### Formatting

Prettier's native lookup passed on all six TypeScript files even with an
opposing root policy. Explicit `--config .prettierrc` from the workspace
root selected double quotes and reported six mismatches. Neither command
wrote files.

For the shared control, add a cacheable `format-check` that runs
`prettier --check "apps/proof/api/src/**/*.ts" "apps/proof/api/test/**/*.ts" --config .prettierrc`
from the workspace root. Include `default`, `{workspaceRoot}/.prettierrc`
and the Prettier external dependency as inputs.
`yarn nx show projects --affected --files=.prettierrc --json` changed
from `[]` to `["api"]`. Matching the local policy passed twice with a
second-run hit. Switching the root back to double quotes failed. Restoring
the matching policy replayed the pass. The app retained its own config
and `format` script throughout.

### Oxfmt versus Prettier

**Reuse Nx's formatter support for workspaces that select Oxfmt.** Keep
Prettier as the Nest default. The released Nest generator's boolean
`--format` controls generation-time formatting. It offers no Oxfmt selector.

In a copy of the ESM workspace, add Oxfmt 0.72.0 at the root alongside
Prettier 3.7.4. This is the release selected by `@nx/js@24.2.1`'s
`^0.72.0` range. Keep the app's `.prettierrc` and package script intact.
Run `yarn nx format:check --files=<paths>` with the six comma-separated
paths under `src/` and `test/`. Compare with the direct formatter checks
on the same paths. All checks left the files unchanged.

| Root configuration                                            | Nx selection                                                                      | Files flagged out of six |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------- | -----------------------: |
| Prettier set to double quotes                                 | Prettier honored the nearer app config. Explicit root `--config` flagged all six. |                        0 |
| Both tools declared, neither configured at root               | Oxfmt defaults                                                                    |                        6 |
| Both configured, Oxfmt set to double quotes                   | Nx warned and chose Oxfmt. App Prettier still passed.                             |                        6 |
| Only `.oxfmtrc.json` with `singleQuote: true`, as in Nx setup | Oxfmt at its default width of 100                                                 |                        1 |
| Same Oxfmt config with `printWidth: 80`                       | Oxfmt at Prettier's width                                                         |                        0 |

At width 100, Oxfmt collapsed the chained HTTP request in
`test/app.e2e-spec.ts` onto one line. A second Nx write made no changes,
but `yarn workspace api format` restored the original four lines. An
89-character array declaration reproduced the difference. With single
quotes and width 80, both writers preserved the original six files and
agreed on the wrapped array. An app-local Oxfmt config could also override
an opposing root Oxfmt policy. Check a representative sample of existing
files before adopting these settings.

**Write scope matters.** With either formatter, `nx format:write --files=…`
changed the selected HTTP test and two deliberately unformatted root files,
`nx.json` and `tsconfig.base.json`. Direct `oxfmt --write` and
`prettier --write` changed only the selected test. Root Oxfmt and Nx
respected a root `.prettierignore` entry for an extra source file. The
app's Prettier script rewrote that file when run from the app directory.

**Cache only the check.** For a separate `api:oxfmt-check` target, run
`oxfmt --check "apps/proof/api/src/**/*.ts" "apps/proof/api/test/**/*.ts"`
from the root. The [recorded inputs](observations.json) include the root
policy, ignore files, EditorConfig and the Oxfmt dependency. Changing
`.oxfmtrc.json` selected `api` as affected only after declaring the input.
After a local hit, removing the width setting failed on the HTTP test.
Restoring it replayed the pass. Ignoring a misformatted file passed twice,
then removing the ignore rule exposed it again. The earlier
[Prettier comparison](../nest-660-format-policy/README.md) covers a
different Nx version. Neither exercise establishes editor behavior.

### Unit tests, HTTP and coverage

Use `unit` for the inferred target. Each task ran from `apps/proof/api`
with no prerequisite tasks or workspace project dependencies. Each runner
executed one controller test. The separate `test:e2e` script executed one
HTTP test. Changing the unit expectation failed both `api:unit` and
`api:test`. An HTTP expectation change failed `api:test:e2e`. All recovered
after restoring the files. A unit spec edit selected `api` as affected in
each workspace.

**ESM.** Register `@nx/vitest` with `testTargetName: "unit"` and
`testMode: "run"`. The inferred command and the package script both ran
`vitest run`. The app wrote `apps/proof/api/coverage`, while Nx declared
`{workspaceRoot}/coverage/{projectRoot}`. Setting the project target's
`outputs` to `["{projectRoot}/coverage"]` fixed restoration.

**CommonJS.** The generated test, coverage and HTTP commands referenced
`./node_modules/jest/bin/jest.js`. Yarn hoisted Jest to the workspace root.
For a diagnostic control, replace that path in those three scripts with an
app-local CommonJS launcher that calls `require('jest/bin/jest')`. Retain
`node --experimental-vm-modules` and use `--runInBand`. All three passed
directly and through Nx.

Separately, `@nx/jest/plugin` with `targetName: "unit"` ran `jest` and failed
loading the ES module `@nestjs/testing` before executing a test. Providing
`NODE_OPTIONS=--experimental-vm-modules` on this target allowed the suite to
run. Preserve the inferred `TS_NODE_COMPILER_OPTIONS` when overriding the
environment. Both the isolated flag check and the merged environment passed.

For each coverage run, start without a report, run `yarn nx run api:unit --coverage`
(also `--runInBand` for Jest), move the report outside the workspace and
repeat. Compare the restored files byte for byte with the cold tree.
The cold `coverage-final.json` matched the corresponding script's report.
In the [results](observations.json), `native-unit` and `unit` record the
initial script and inferred target. For CommonJS, `direct-test` and
`script-test` use the resolved launcher. The `ready` and `inferredOutput`
checks include the VM flag. The `preservedEnvironment` check also retains
the TypeScript options.

| Configuration                                              | Cold files | Restored on a local hit | Identical tree |
| ---------------------------------------------------------- | ---------: | ----------------------: | -------------- |
| Vitest inferred output                                     |         12 |                       0 | No             |
| Vitest app output                                          |         12 |                      12 | Yes            |
| Jest inferred output with VM modules and inherited options |         15 |                      15 | Yes            |

## Scope and next changes

These are disposable macOS arm64 consumers using the [matched runtime](../nest-660-nx-24-2-1/README.md),
Yarn's node-modules linker, `apps/proof/*` workspaces and local Nx caching.
The comparison used Nx 24.2.1 throughout. The recorded versions isolate
the experiment. They impose no additional peer requirements.

After generation, omit the unused deployment tool, its script and its
included-script entry. Align Nest and TypeScript with the runtime control.
Reuse its minimatch substitutions. For CommonJS, supply Webpack 5.110.3
for the loader peer and resolve glob ranges `^10.4.1` and `^13.0.6` to
14.0.6 and minimatch ranges `^9.0.4` and `^10.2.2` to 11.0.28 for the
audit. These overrides are specific to the fixtures. Immutable installs
and recursive audits passed with lifecycle scripts disabled. Yarn reported
transitive peer warnings within the Nx tooling packages.

Retain the native defaults. Before widening either generator selector,
verify the generated configuration on supported hosts, including the
negative cases above. Keep the Jest launcher and the Vitest report path
as separate regression cases. No migration, mixed-workspace, remote-cache
or cross-platform result follows from these checks.
