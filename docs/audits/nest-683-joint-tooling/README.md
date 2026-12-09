# Selecting Nx ESLint and Nx Vitest together on Nx 24.1.1

9 December 2026 · Plugins #683 / #646 · C06, C07, C08 and C16

A packed `@anarchitects/nest:application` candidate passed clean setup and configured reuse of both integrations for new full TypeScript ESM applications. The two public Nx plugins owned the lint and unit targets. Nest owned build, start and HTTP tests. The generator rejected overlapping lint and Vitest target names on both first generation and repeat.

## Candidate and environment

| Component              | Installed versions                                                              |
| ---------------------- | ------------------------------------------------------------------------------- |
| Host                   | macOS arm64, Node 24.22.3, Yarn 4.19.0 with the node-modules linker             |
| Workspace tooling      | Nx, Nx Devkit, Nx ESLint and Nx Vitest 24.1.1, ESLint 10.16.0, TypeScript 6.0.3 |
| Test tooling           | Vite 8.4.1, Vitest and V8 coverage 4.1.12                                       |
| Nest at workspace root | CLI and schematics 12.0.13, core 12.5.0                                         |
| Nest at generated app  | CLI 12.0.15, schematics 12.0.17, core 12.6.3                                    |

The local tarball retained manifest version 0.1.2 and had integrity `sha512-t8B98qU9nSQRaJoN+mPSlbkarvyqEvesd6PY2CDs2+gxTRUTveQkGHfjIFDyMXbj/WSgq9dX/bk7mQr4YgV0Iw==`. Install it as a file dependency to replay. Registry 0.1.2 predates this feature. Both workspaces used local caching with Nx Cloud, the daemon, plugin isolation and dependency install scripts disabled.

## Clean setup and prepared workspace

Start from the [single-tool proof](../nest-683-implementation/README.md) with an empty Nx plugin list, `workspaces: ["apps/*"]` and neither Nx tool plugin declared. Run the public generator:

```sh
yarn nx g @anarchitects/nest:application api --directory=apps/api --type=esm --packageManager=yarn --linter=eslint --unitTestRunner=vitest --no-interactive
yarn install --immutable
yarn nx show project api --json
```

- Before install-enabled generation, both preview and `--skipInstall` diagnosed the missing generator. Neither wrote an app, changed the root files or triggered the install-attempt sentinel.
- Normal generation fetched the matching tools and produced one registration for each. The ordinary targets executed `eslint .`, `vitest`, `nest build` and `nest start` from the app. Lint, inferred unit, direct Yarn unit, native HTTP tests and native build passed. Start returned HTTP 200 with the expected body, exited 130 on SIGINT and released its port.
- In the second workspace, preinstall `@nx/eslint@24.1.1` and `@nx/vitest@24.1.1`. Preview succeeded with an identical root snapshot. Real `--skipInstall` wrote both configurations and preserved the lockfile. The install sentinel stayed empty for both operations. An explicit install, immutable reinstall and the same lint, unit, HTTP and build tasks passed.
- Yarn reported peer dependency warnings. The install-enabled clean run also emitted Node’s warning about 11 exit listeners and completed successfully.

## Configured reuse and independent cache invalidation

1. Configure the prepared workspace’s existing registrations to cover `apps/**`, exclude `apps/excluded/**` and use workspace cwd. Name the ESLint target `quality`, the Vitest target `unit` and its CI target `unit-ci`. Set Vitest’s `testMode` to `run`.
2. Set application-generator defaults to `linter: "eslint"`, `unitTestRunner: "vitest"` and `vitestSharedConfig: "tools/shared.mjs"`. Have the ESLint flat config import `tools/lint-rule.mjs` as the severity for `no-debugger`. Have the Vitest shared config import `tools/value.mjs`, set its value as `test.env.PROOF_VALUE` and write its JSON report to `reports/<project>.json`.
3. Append the respective helper to the inherited inputs in `targetDefaults.quality` and `targetDefaults.unit`. Declare `{workspaceRoot}/reports/{projectName}.json` in the unit outputs. Generate `apps/svc` and `apps/other` using the public generator with both selectors omitted. The registrations, defaults and shared policy files remained byte-identical. Each app inferred both custom targets, preserved the native `test` script target and omitted scaffold Oxlint.
4. Add an app-local unit spec containing a `debugger` statement and an assertion that `process.env.PROOF_VALUE` equals `pass`. The unmodified Nx module-boundary rule rejected the relative import from the app’s Vitest config into `tools/shared.mjs`. For this fixture the consumer added `../../tools/shared.mjs` to its existing rule allowlist in an override scoped to `apps/*/vitest.config.ts`. The generator leaves this rule decision with the consumer.
5. Run `yarn nx run-many -t quality unit -p svc other --parallel=2`. Delete both JSON reports before each run. The two warm reports were byte-identical to their respective cold reports. Each contained only the corresponding app’s controller and policy spec.

| Only policy change before run                           | Both lint tasks          | Both unit tasks                 |
| ------------------------------------------------------- | ------------------------ | ------------------------------- |
| Initial run with severity `off` and test value `pass`   | Miss, pass               | Miss, pass                      |
| Repeat                                                  | Hit                      | Hit, reports restored           |
| Change lint severity to `error`                         | Miss, fail on `debugger` | Hit, reports restored           |
| Restore lint severity and change test value to `reject` | Hit                      | Miss, fail the policy assertion |
| Restore test value                                      | Hit                      | Hit, original reports restored  |

A repeat generation with the same selections preserved the lockfile and shared policy. Assigning ESLint any of `unit`, `unit-ci` or `unit-ci--src/app.controller.spec.ts` produced a diagnostic naming the conflicting target, both on a fresh destination and on repeat. Package regression coverage also verifies the caller’s Tree stays identical after these failures.

## Scope and remaining evidence

The ESLint-only path retains the accepted Nx 24.1.0 lane and adds 24.1.1. Joint selection targets Nx 24.1.1 and independent ESM apps. An ESLint-only CommonJS control on 24.1.1 passed lint and native build. Its default Jest script encountered the known local-binary issue under Yarn hoisting. The documented `NODE_OPTIONS=--experimental-vm-modules yarn nx exec --projects=classic -- yarn jest --runInBand` passed. [CommonJS consumer guidance](../../../packages/nest/README.md#commonjs-jest-with-yarn-hoisting)

Architecture preflight covered the 31 Meta ADRs at `fbd4177`, seven Plugins ADRs at `8e6fb78`, ownership, SDLC and the applicable Nest guides. The opt-in version extension has feature release intent. Package build, lint, typecheck and all 711 tests in 35 suites passed. Publication and installed-registry replay require separate release evidence. Official Nx imported-provider parity remains open under #660.
