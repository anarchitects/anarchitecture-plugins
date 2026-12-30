# Nest members and Nx Rspack on Nx 24.2.1

30 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [Task hashes, outputs and HTTP observations](observations.json)

**Keep Nest CLI in charge of native member builds.** Nx can discover, schedule
and restore those builds while developers keep using `nest build` and
`nest start`. Offer Nx Rspack as an explicit choice. Both paths used Rspack
2.3.7, yet their task ownership, runtime configuration and cache inputs differed.

| Route                                      | What ran                                                             | Decision for this fixture                                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Native CLI control                         | `nest build worker` from the owner                                   | Retain as the framework baseline. The hoisted installation needed an externals adjustment to run.         |
| `@anarchitects/nest@0.2.0`                 | `api-worker:build` ran `nest build 'worker'` from the same directory | Retain native discovery and generation. Reuse Nx for orchestration, affected selection and local caching. |
| Converted `@nx/nest` app                   | `rspack build` via `@nx/rspack/plugin`, served by `@nx/js:node`      | Viable for the tested independent Node app with a separate type check.                                    |
| Same native worker with an extra Nx target | `api-worker:bundle` ran `rspack build` in the member directory       | Explicit alternative. Scope discovery, isolate outputs, select the module format and cover shared inputs. |

## What should Nx own?

The native owner lives at `apps/proof/api`. Nest calls its projects `api`,
`worker` and `shared`. Inspect the resolved tasks with
`yarn nx run-many -t build bundle --graph=stdout` before selecting writers.

| Target                       | Output relative to the owner |
| ---------------------------- | ---------------------------- |
| `api:build`                  | `dist/apps/api`              |
| `api-api:build`              | `dist/apps/api`              |
| `api-worker:build`           | `dist/apps/worker`           |
| `api-shared:build`           | `dist/libs/shared`           |
| Optional `api-worker:bundle` | `dist/alt/worker`            |

The owner and its default member still share an output, as in the
[earlier adoption check](../nest-660-native-adoption/README.md). Both appeared
as independent task roots. Select one. After deleting both app directories,
`yarn nx run-many -t build -p api-api api-worker --parallel=2` restored two
byte-identical sets of bundles, source maps and text assets. Both apps served
the expected responses. No overlapping writers were run together.

### A named target alone does not isolate a bundler

The [Nx Rspack plugin](https://nx.dev/docs/technologies/build-tools/rspack/introduction)
recognizes `rspack.config.cjs`. That is also the name of the native owner's
hoisting helper. Appending an unrestricted `@nx/rspack/plugin` registration
after the Nest and Vitest plugins changed the owner's resolved `build` from
`nest build` to `rspack build` with an empty outputs list. We stopped at
graph inspection for that configuration.

For coexistence, limit the Nx Rspack registration's `include` to
`apps/proof/api/apps/worker/rspack.config.cjs`, set `buildTargetName` to
`bundle` and `serveTargetName` to `bundle-serve`, and give the bundle its
own output. The owner and worker retained their native commands. Use
`api-worker:start` for Nest. The inferred `rspack serve` command starts
a different type of server and was excluded from the Nest startup proof.

## Same worker, different runtime and cache behavior

Both apps injected a service exported through `@app/shared`. The worker
returned its own marker and the library marker over HTTP. An unrelated
route returned 404. Each check removed the previous target output first.

- **Native builds.** With `**/dist/` ignored at the workspace root, both
  app builds restored locally after deletion. Before the ignore rule, one
  API replay missed despite identical bytes. A worker-only edit selected
  all four projects and also missed on the API, whose output stayed identical.
  The resolved inputs covered the owner tree. The graph showed no explicit
  member-to-library edges in this layout. A shared edit rebuilt both apps
  correctly. This is safe but coarse invalidation.
- **Explicit Nx bundle.** The worker used the same TypeScript source, assets
  and library. With `NxAppRspackPlugin` targeting Node, the default `main.js`
  failed because CommonJS exports ran inside an ESM package. A `main.cjs`
  filename worked as a diagnostic. Switching only the output to module mode
  still left CommonJS externals alongside top-level await.
- **ESM alternative.** A consumer-owned Rspack config, discovered by the
  scoped Nx plugin, served the same worker as ESM. It used module output,
  module externals for hoisted dependencies, the worker TS config, a
  `.js` to `.ts` resolution alias, built-in SWC with decorator metadata and
  explicit asset copying. It restored identical files after deletion and
  reflected a shared edit. The consumer owns these settings and separate
  type checking. This path did not use `NxAppRspackPlugin`.

The CommonJS diagnostic exposed a **stale library response**. Editing only
the shared service left the worker bundle's task hash at
`11750447610379848181`. A local hit served `worker-three/shared-two`.
A forced build served `worker-three/shared-three`.

Extend the worker's `bundle.inputs` with `"..."` first to retain inferred
inputs. In this layout the additional entries were
`{workspaceRoot}/apps/proof/api/libs/shared/**/*`,
`{workspaceRoot}/apps/proof/api/tsconfig.json` and
`{workspaceRoot}/shared/base.json`. The edit then missed and returned the
same response as a forced build. Those two fresh bundles differed in bytes,
including module ordering. Only the deleted-output replay matched the primed
bytes. These paths are fixture-specific.

## Independent Nx Node conversion

Start with the [independent Webpack app](../nest-660-nx-24-2-1/README.md).
With `@nx/rspack@24.2.1` installed, the `configuration` generator preview
with `--framework=nest --target=node` rejected this existing project.
`yarn nx g @nx/rspack:convert-webpack --project=@proof/api --no-interactive`
replaced its Webpack config with a Rspack config. The workspace still
needed `@nx/rspack/plugin` registration to expose `build`. The converted
app restored its assets, bundle and map, served `GET /api` and rebuilt on
a service edit. Restoring the original manifests, lock and config and
reinstalling immutably reproduced the earlier Webpack bundle and map hashes.

| Probe                                             | Native Nest Rspack                                                      | Converted Nx Node app                                                                                                                                           |
| ------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wrong return type                                 | Both native build commands failed with TS2322                           | Build passed. `@proof/api:typecheck` failed with TS2322.                                                                                                        |
| Unknown option in `shared/base.json`              | CLI failed with TS5023. The native plugin rejected graph creation.      | Even a fresh bundle passed. The separate type check hit a stale success while a forced check failed with TS5023.                                                |
| Change inherited `emitDecoratorMetadata` to false | The rebuilt worker still injected the service                           | A fresh bundle still served the expected response                                                                                                               |
| Watch a service edit                              | Direct Nest and inferred `start --watch` both served the updated marker | `@nx/js:node` served the updated marker with the daemon running and `**/dist/` ignored. The daemon-off and unignored controls did not reload within 35 seconds. |

Both installed Rspack integrations enable decorator metadata in their SWC
transforms. The converted config retained a `compiler: 'tsc'` label. Its
production bundle did not enforce types in this TypeScript solution.
Run the separate type check. Extend **its** inferred inputs with
`{workspaceRoot}/shared/base.json` to make the invalid config fail on an
ordinary run. Changing the build inputs alone cannot do that. Recovery
returned exit 0. One unextended cache replay printed old TS5023 text.

## Reproduction and limits

Use the [matched standalone setup](../nest-660-nx-24-2-1/README.md#reproduction-and-limits)
and the versions in [observations.json](observations.json). This was a
local macOS arm64 run with Node 24.24.0, Yarn 4.19.0, Nx 24.2.1 where
present, Nest 12.5.0, CLI and schematics 12.0.13 and TypeScript 6.0.3.

1. Preview and generate `worker` and `shared` using the recorded commands.
   The CLI and plugin converted the original application into the default
   member. Repeat previews rejected both duplicate names without file changes.
   Before adding probes, type-aware Oxlint, three unit tests and two e2e
   tests passed in both owners. The plugin also registered `vitest:test`.
2. Use separate installs with scripts disabled. The offline CLI and Nx
   conversion callbacks stopped after writing files. Complete dependency
   installation separately. The CLI needed the Webpack peer for its checker.
   Both native fixtures used the earlier `minimatch@^9.0.9` resolution to
   11.0.28. Final immutable installs passed. Recursive audits reported
   deprecations only. Nx fixtures retained peer warnings, including missing
   Less and React refresh declarations in the converted workspace.
3. Probe loopback after starting the emitted files. The plain Nest bundles
   compiled but failed to load the hoisted Express driver. Reusing the
   plugin-generated externals helper and its Nest builder config in the
   CLI fixture corrected startup. Webpack was a checker peer in this test.
   Both routes continued to use Rspack.
4. Add the shared service and text assets, move the metadata setting to
   the shared parent and compare local cache hits with fresh execution.
   Use isolated workspaces and keep the daemon off except for watch controls.
   Artifact IDs refer to the first matching output in each lane. SHA-256
   covers the sorted JSON map of output-relative paths to file SHA-256
   values with two-space indentation, LF and no final newline.

These observations support first-class Nx integration with Nest-native
defaults. They cover one generated ESM layout. Remote cache, other hosts,
production packaging, explicit adapter variants and existing consumer
cutovers remain outside this result. The [replacement gates](../../guides/nest-nx-workspace-integration.md#replacement-and-retirement-gates)
still apply.
