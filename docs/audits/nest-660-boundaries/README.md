# Which Nest dependency violations does Nx catch?

19 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [S10 dependency boundaries](../../guides/nest-nx-workspace-integration.md#scenario-acceptance-matrix) · C04/C10/C16

**Keep ESLint for file and external import rules.** Add Nx Conformance when
the workspace also needs to enforce boundaries on local dependencies declared
in configuration. Both checks caught the same forbidden library import in
production, test and tooling files on Nx 24.1.1.

**Translate the option name and test a forbidden import.** With the import
and graph unchanged, Conformance accepted both spellings in `--printConfig`.
With ESLint's `onlyDependOnLibsWithTags` it exited 0 and reported no violations.
Changing just that key to `onlyDependOnProjectsWithTags` made it exit 1 and
identify the restricted project and source file. The ESLint target failed on
the same line both times.

## Results

The app `api` could depend on `@proof/allowed` and could not depend on
`@proof/restricted`. Its ESLint policy also banned direct imports of `rxjs`.
The allowed static edge stayed present throughout. The graph column shows
only the additional edge from the app to the restricted local project.

| Change from the allowed baseline                                                     | Graph    | ESLint exit | Conformance exit | Reported location                |
| ------------------------------------------------------------------------------------ | -------- | ----------- | ---------------- | -------------------------------- |
| None                                                                                 | Absent   | 0           | 0                | None                             |
| Import restricted library in production                                              | Static   | 1           | 1                | `src/boundary.ts`                |
| Import it in tests                                                                   | Static   | 1           | 1                | `test/boundary.ts`               |
| Import it in tooling                                                                 | Static   | 1           | 1                | `tools/boundary.ts`              |
| Add only `implicitDependencies`                                                      | Implicit | 0           | 1                | `project.json`                   |
| Add only a workspace dependency                                                      | Static   | 0           | 1                | `package.json`                   |
| Import the banned external package                                                   | Absent   | 1           | 0                | `src/boundary.ts`                |
| Import the restricted library in production and copy the ESLint key into Conformance | Static   | 1           | 0                | `src/boundary.ts` in ESLint only |

The inferred lint target checked the same 11 TypeScript files every time.
Each lint failure reported one `@nx/enforce-module-boundaries` error on line
one. Each Conformance failure named the restricted library and the file that
introduced the edge. The rule ran with status `enforced`.

All seven changes were reversed individually. Both checks passed after each
reversal and after the separate option-name replay. Each graph export, lint
run and Conformance check preserved the content hashes of all 41 workspace
files in its starting state, including the lockfile. The unrelated control
project kept its definition and had no dependencies. [Versions, archive digests,
effective rules, file coverage and results](observations.json)

## Replay the comparison

Use a disposable Yarn 4.19.0 workspace with node-modules linking, Node 24.24.0
and the root manifest in the observations. The run used macOS 27.2.1 arm64,
published `@anarchitects/nest` 0.2.0, matching Nx tools 24.1.1, Nest 12.5.0,
CLI and schematics 12.0.13, TypeScript 6.0.3, ESLint 10.17.0 and
typescript-eslint 8.75.0. All 13 recorded archives matched npm SHA-512.

1. Register `@nx/eslint/plugin` with `targetName` set to `lint` and `cwd` to
   `workspaceRoot`. In the root `eslint.config.mjs`, match `**/*.ts`, use the
   typescript-eslint parser, register `@nx/eslint-plugin` as `@nx` and assign
   the recorded `lintRule` to `@nx/enforce-module-boundaries`. Copy the
   recorded `conformance` section into `nx.json`. Setting `outputPath` to
   `false` suppresses the default results file. Keep an independent
   `@proof/control` package in `libs/control` with one TypeScript file.
2. Install the pinned tools with package scripts disabled. Preview each
   generator with `--dry-run` before applying it. The previews preserved the
   workspace contents. A second init made no changes. Repeating application
   generation rejected the occupied destination without changing files.

   ```sh
   yarn nx g @anarchitects/nest:init --no-interactive
   yarn nx g @anarchitects/nest:application api --directory=apps/proof/api --type=esm --packageManager=yarn --linter=eslint --skipInstall --no-interactive
   yarn nx g @anarchitects/nest:library @proof/allowed --directory=libs/allowed --skipInstall --no-interactive
   yarn nx g @anarchitects/nest:library @proof/restricted --directory=libs/restricted --skipInstall --no-interactive
   ```

3. Tag the app and libraries `scope:api`, `scope:allowed` and
   `scope:restricted` respectively in their project files. Declare
   `@proof/allowed` as `workspace:*` in the app. Pin generated dependencies
   to the root versions. For this lint-only fixture the app kept CLI,
   schematics, testing, TypeScript, Node types and Prettier as dev dependencies.
   Add `import '@proof/allowed';` to a new `boundary.ts` in each of `src`,
   `test` and `tools` under the app. Install, repeat with `--immutable` and
   audit the resolved tree.
4. Disable the Nx daemon and Cloud. Inspect `yarn nx show project api --json`,
   `yarn nx run api:lint --graph=stdout`, `yarn nx conformance:check --printConfig`
   and `yarn eslint --print-config` with each probe path. Run the following
   commands independently so a failing lint task cannot skip Conformance.
   Set `GRAPH_FILE` to a fresh absolute JSON path outside the workspace.

   ```sh
   yarn nx graph --file="$GRAPH_FILE"
   yarn nx run api:lint --skipNxCache --outputStyle=static --format=json
   yarn nx conformance:check
   ```

5. For each import case, replace just one allowed import with the indicated
   package. For the configuration cases leave all imports alone. Add
   `["@proof/restricted"]` to the app's `implicitDependencies` or declare
   `"@proof/restricted": "workspace:*"` in its dependencies. Inspect that
   manifest edit before reinstalling. Restore the original bytes and rerun
   all three commands after every case. To isolate the spelling error, keep
   the prohibited production import in place while correcting the Conformance
   key and compare both graphs and diagnostics.

## Limits

The initial recursive Yarn audit flagged esbuild and minimatch. The fixture
used esbuild 0.28.1 and resolved minimatch 11.0.5, 11.0.8 and 11.0.9 to
11.0.13 before running the tools. The final recursive audit returned no
findings. Yarn warned about Nx peers in the three rule and lint packages.
Each resolved Nx and Devkit 24.1.1 from its installed location.

The negative import probes intentionally introduced no matching manifest
edge. They isolate file analysis without claiming valid runtime dependency
installation. The manifest-only case tested graph discovery. Hash comparisons
excluded dependency trees and internal Nx, Yarn and Git state. This local run
covered neither caching nor concurrent tasks, application execution, native
members or migration of a consumer's exceptions. The workspace retains
ownership of tags and exceptions. No new required tool or plugin default follows.
