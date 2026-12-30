# Nest application runtime on Nx 24.2.1

30 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [observations and digests](observations.json)

**Retain native Nest compilation and startup. Reuse Nx for orchestration and
local caching.** All three generated apps built and served requests through
an injected service. Only the generated Nx Webpack target reused a previous
success after a shared TypeScript setting broke injection. One additional
input corrected that result in this fixture.

## What ran

| Independent consumer       | Build and launch                                                                          | HTTP response                          | After deleting outputs                       |
| -------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------- |
| Nest CLI, no Nx            | App scripts `yarn build` and `yarn start`                                                 | `GET /` → `Hello World!`               | Recompiled the same 13 files                 |
| `@anarchitects/nest@0.2.0` | `yarn nx run api:build` and `api:start` invoked `nest build` and `nest start` in the app  | Same as CLI                            | Local hit restored all 13 files              |
| `@nx/nest@24.2.1`          | `yarn nx run @proof/api:build` used Webpack CLI and `@proof/api:serve` used `@nx/js:node` | `GET /api` → `{"message":"Hello API"}` | Local hit restored the bundle and source map |

Both Nest CLI builds used TSC and ESM. Their twelve files under `dist`
matched byte for byte across workspaces. Only the sibling
`tsconfig.build.tsbuildinfo` differed. The official generator selected the
Nx Node Webpack path, distinct from the Nest CLI Webpack builder.

The launch commands and the restored `node dist/main.js` each returned HTTP
200 on their own route and 404 for an unknown route. Changing only the
service response to `proof660 changed` produced a miss in each Nx workspace.
The changed response survived deletion and a second local restore. The CLI
control recompiled on each run.

## Inherited TypeScript configuration

Create `shared/base.json` outside the app. In the CLI and native plugin
fixtures, move `removeComments: true` there and extend it from the app's
`tsconfig.json`. In the official fixture, have `tsconfig.app.json` extend the
shared file and have that file extend `../tsconfig.base.json`. Keep the
Webpack output path fixed. Prime a valid build before each experiment.
Remove outputs including incremental state between builds. Compare ordinary
Nx execution with `--skipNxCache` on the same changed inputs.

| Change confined to the parent                                                                                             | CLI control                                                                                                  | Native plugin                                               | Generated Nx Webpack target                                               |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------- |
| Add unknown option `proof660InvalidOption: true`                                                                          | `nest build` exited 0. Direct `yarn tsc --project tsconfig.build.json --showConfig` rejected it with TS5023. | Both invocations rejected the option during graph creation. | Local hit exited 0. Forced build failed with TS5023.                      |
| Move `emitDecoratorMetadata` from the app config to the parent, prime with `true`, then change only that value to `false` | Rebuilt and returned 500                                                                                     | Miss and forced build agreed on output and HTTP 500         | Local hit returned 200. Forced build changed the bundle and returned 500. |

The second case uses a valid compiler option. The controllers still started
but their service was undefined on request. The official task hash stayed
`4401632229835198486` across both values. The native plugin's resolved inputs
included `{workspaceRoot}/shared/base.json` and its task hash changed.
This isolates the [earlier false hit](../nest-660-2026-12-05/README.md) from
the CLI's handling of an unknown option.

**Verified correction for this Webpack app.** In the app's `project.json`,
extend `targets.build.inputs` with `["...", "{workspaceRoot}/shared/base.json"]`.
The spread preserved all five inferred entries. Copying those entries and
appending the file gave the same result. Prefer the spread so future inferred
inputs remain in effect. Use the actual inherited paths in each project.

With the extension, the ordinary build rejected the invalid option. Disabling
metadata caused a miss and the same output and HTTP 500 as a forced build.
Restoring the valid parent gave a hit and HTTP 200. In the original Webpack
case, the first recovery hit replayed TS5023 text despite exit 0 and runnable
output. Fresh recovery confirmed the valid artifact. Check status, bytes and
behavior together. The correction covers this local parent only.

## Existing apps and generated defaults

- **New app.** Sixteen of the seventeen CLI files matched the native plugin
  scaffold byte for byte. The plugin added `project.json` and selected
  package scripts through `nx.includedScripts`, leaving build and start to
  inference. Both native apps passed type-aware Oxlint, one Vitest unit test
  and one e2e test. The plugin used Nx script targets for all three.
- **Existing app.** With the CLI manifest and no `project.json`, `build` and
  `start` remained `nx:run-script` with and without plugin registration.
  Setting `buildTargetName` to `compile` and `startTargetName` to `serve`
  preserved both scripts. The inferred compile restored the changed app,
  and serve returned 200. Route CI to one build owner. Inspect
  `yarn nx show project api --json` before assuming which target ran.
- **Relocated output.** In the generated native app with those aliases,
  move `outDir` into the shared parent and change it from
  `../apps/proof/api/dist` to `../apps/proof/api/build-alt`. The plugin
  updated its declared directory, retained the sibling incremental file,
  missed on the change and restored all 13 files on replay.
  `node build-alt/main.js` and the launch commands served the edited response.
- **Repeat preview.** After local edits, the CLI reported a config conflict
  and the native plugin protected the modified script selection. The official
  preview proposed updates including the edited service and bootstrap.
  No repeat generation was applied. A successful preview alone gives no
  assurance that regeneration preserves edits.

## Reproduction and limits

Use three separate private Yarn workspaces with `apps/proof/*`, node-modules
linking, install scripts disabled and a 4,320-minute package age threshold.
Use the [19 December root dependencies and tooling](../nest-660-standalone-delivery/observations.json)
with Nx packages aligned to 24.2.1. Omit Nx and the plugin from the CLI
control. Start the two Nx roots with an empty plugin list. Follow each
`generator` command and `resolutions` in [observations.json](observations.json).
Preview with `--dry-run` first. The official generator wrote the app before
its install callback hit the deliberate offline restriction (YN0080).
Align generated dependencies with the root versions before installation.
Keep the generated Webpack dev server dependency in the official workspace.

The run used macOS 27.2.1 arm64, Node 24.24.0, Yarn 4.19.0, TypeScript 6.0.3,
Nest CLI and schematics 12.0.13, Nest common, core, testing and Express
adapter 12.5.0. These are comparison versions. They impose no consumer pins.

- Registry integrity matched for the 16 recorded archives. Dependency review
  led to updated minimatch and domutils resolutions and removal of the unused
  `@nestjs/mau` dependency and deploy script from both native fixtures.
  Remove deploy from the plugin's script selection too. These adjustments
  limit the results to the tested installations.
- All three final locks passed immutable installation. Recursive Yarn audits
  reported no security advisories on those trees at execution time. The
  official workspace retained three deprecations and ten unsatisfied peer
  declarations across seven Nx packages. Nx, TypeScript and ESLint resolved
  locally. The official scaffold excluded lint, unit and e2e generation.
- Bind the generated listener to `127.0.0.1` with a free port. Disable the
  daemon and remote cache. Stop each server after probing it. Output IDs in
  the record refer to the first matching manifest in that workspace.
  Each digest covers a sorted JSON object mapping app-relative paths to file
  SHA-256 values, with two-space indentation, LF and no final newline.
  Lock digests identify the installations without freezing future resolutions.

**Defer replacement.** Native members, library and standalone delivery,
Rspack and other builders, alternate adapters, watch behavior, explicit Nx
tooling parity, mixed workspaces and remote replay remain separate checks
on this host version. Apply the [replacement gates](../../guides/nest-nx-workspace-integration.md#replacement-and-retirement-gates)
before changing ownership or defaults.
