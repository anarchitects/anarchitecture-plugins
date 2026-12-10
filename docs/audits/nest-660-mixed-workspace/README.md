# Mixed Angular, Nest and TypeORM consumer proof

10 December 2026 · [Plugins #660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · S02 and S14

**The published Nest generator preserved the Angular neighbor.** All five resolved Angular target definitions and all 20 snapshotted frontend and workspace files matched before and after generation in both fixture variants. Angular production build, unit tests and lint passed before generation and again with the task cache bypassed afterward. The generated Nest app passed native compile, inferred Vitest unit and native HTTP tests. An inferred TypeORM target listed a pending migration on PostgreSQL 16.10. [Recorded targets, hashes, task results and controls](observations.json)

Two consumer choices mattered. The workspace owner had to include the new destination in the existing Nx ESLint registration. With module boundaries enforced, app-local Vitest config worked. Selecting a shared config outside the project produced a relative import that failed lint. The same conflict was observed in the [two-app tooling proof](../nest-683-joint-tooling/README.md).

## Scope

The disposable workspace modeled Blueprint's required Angular, Nest and TypeORM integrations. It used the existing Angular frontend, TS base and flat ESLint config at Blueprint revision `c04b4b78ade36d7454144944523ee257101590a2`. The app ran under its Angular build and unit-test executors. The registered Nest inference names were `compile` and `serve`. The fixture owner's initial ESLint selection included only the frontend, and its Nx Vitest registration selected the backend with the target name `unit`. [Blueprint tooling decision](https://github.com/anarchitects/anarchitecture-blueprint/blob/c04b4b78ade36d7454144944523ee257101590a2/docs/adr/0012-nx-tooling-and-upstream-blockers.md)

| Component            | Executed version or setting                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Host                 | macOS arm64, Node 24.22.3, Yarn 4.19.0, node-modules linker, local Nx cache                                            |
| Plugins              | Published `@anarchitects/nest@0.2.0`, `@anarchitects/nx-typeorm@0.6.6`; Nx, Nx Angular, Nx ESLint and Nx Vitest 24.1.1 |
| Frontend and tooling | Angular core/build 22.2.6, angular-eslint 22.8.0, ESLint 10.16.0, TypeScript 6.0.3, Vitest 4.1.12                      |
| Nest                 | Root CLI/schematics 12.0.13 and core 12.5.0; generated app CLI 12.0.15, schematics 12.0.17 and core 12.6.3             |
| Persistence          | TypeORM 1.1.3, ts-node 10.9.2, sql.js 1.13.0; separate PostgreSQL 16.10 database via pg 8.23.1                         |

Blueprint's recorded Nx 24.0.7 and ESLint 9 declarations differ from the tested integration lane. The fixture used the published Nest generator's admitted Nx 24.1.1 and ESLint 10 versions. Consumer adoption on Blueprint's own dependency graph remains an owner decision.

## Generate beside an existing app

1. Start with the Angular frontend at `apps/blueprint/frontend` and Yarn workspaces `apps/blueprint/*`. Register `@anarchitects/nest/plugin`, `@anarchitects/nx-typeorm`, `@nx/eslint/plugin` and `@nx/vitest` as described above. Supply a workspace flat ESLint policy, an app-local Angular config that imports it, and `tools/lint-rule.mjs` as an explicit additional input in `targetDefaults.lint.inputs` alongside `"..."`. Run an immutable install against the prepared lock.
2. Run the generator command below. With only the Angular root in the ESLint include list, it rejected the Nest destination. The frontend and workspace policy, root manifest and lock remained byte-identical, and no backend directory was created. Explicitly add `apps/blueprint/api/**/*` to that registration. Snapshot the frontend files, `nx.json`, TS base, root ESLint config and both helper files. Capture `yarn nx show project blueprint-frontend --json` and execute its build, test and lint targets.
3. Run generation again and verify `yarn install --immutable`. Compare the five complete Angular target definitions (`build`, `test`, `lint`, `serve`, `serve-static`) and the file snapshots. Execute the Angular build, test and lint with `--skipNxCache`, then execute `api:compile`, `api:unit` and `api:test:e2e`.

```sh
yarn nx g @anarchitects/nest:application api --directory=apps/blueprint/api \
  --type=esm --packageManager=yarn --linter=eslint --unitTestRunner=vitest --no-interactive
```

In a separate workspace repeat with `--vitestSharedConfig=tools/shared.mjs`, exporting `{ test: { watch: false } }`. Unit and HTTP tests passed. Running both lint targets left frontend lint green and failed API lint with `@nx/enforce-module-boundaries` on the generated relative import. The passing variant omitted the shared Vitest option and kept the same boundary rule.

## Change one shared rule

In the root flat config, apply `no-restricted-imports` to TypeScript sources with options `[severity, '@angular/core', '@nestjs/common']`. Import `severity` from the declared shared helper. Both apps already import one of these packages. Prime both lint targets, `blueprint-frontend:test` and `api:unit`; repeat using the same inputs, change only the helper, then restore its original contents.

| Helper                  | Frontend lint                 | API lint                   | Angular and Nest unit targets |
| ----------------------- | ----------------------------- | -------------------------- | ----------------------------- |
| Unchanged repeat, `off` | Cache hit                     | Cache hit                  | Both hit                      |
| Change to `error`       | Miss, fails on Angular import | Miss, fails on Nest import | Both hit, same hashes         |
| Restore `off`           | Original passing hit          | Original passing hit       | Both hit                      |

## Exercise the inferred database target

The generated API initially had no `db:migrate:show` target. Declare the database dependencies in the app workspace and place an ESM datasource at `apps/blueprint/api/tools/typeorm/datasource.migrations.js`. The in-memory control used this datasource.

```js
import { DataSource } from 'typeorm';

class MixedProbe1700000000000 {
  async up() {}
  async down() {}
}

export default new DataSource({
  type: 'sqljs',
  migrations: [MixedProbe1700000000000],
});
```

Inspect `yarn nx show project api --json`. The inferred executor was `@anarchitects/nx-typeorm:migration-show`, with the app project root and the relative datasource path. The frontend had no such target, and the app had no explicit target entry. Run the inferred target with the task cache bypassed.

```sh
yarn nx run api:db:migrate:show --skipNxCache
```

It exited 0 and printed `[ ] MixedProbe1700000000000`. Rename the class and its reference to `BrokenName`; TypeORM reached migration validation and exited 1 because the class name lacked a timestamp. Restoring the original name restored the pending listing. Repeat with a disposable PostgreSQL database, using `type: 'postgres'`, the loopback host/port, database name and fixture credentials in the datasource. The same three results held. Removing the datasource removed the inferred target, and restoring it restored discovery. The proof executed migration listing only. Deployment and migration apply/revert require their own evidence.

## Capability decision

Reuse the published integrations for this mixed independent-app shape (C02/C04/C06/C16). The checks support shared lint policy with explicit destination scope, app-local unit config under strict module boundaries, and plugin-owned database inference. C03 formatter behavior and C05 project-reference synchronization remain open. S02/S14 coverage is bounded to the targets, versions, rules and database operation above. No real consumer adoption or native owner/member cutover was assessed.
