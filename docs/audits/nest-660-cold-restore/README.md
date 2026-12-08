# First build-cache restoration on Nx 24.1.0 and 24.1.1

**TypeScript’s incremental build file caused the first native restore to miss in the sampled workspace.** Nest wrote `apps/api/tsconfig.build.tsbuildinfo` next to the build config. Its appearance changed the Nx task hash. Nx 24.1.1 reproduced the behavior of 24.1.0 with both released Anarchitects 0.1.2 and merged Plugins main. Official Nx Webpack restored its bundle on the first attempt on both patches. [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [Earlier open finding](../nest-646-2026-12-08/README.md#build-restoration)

## Observed results

Six independent generated consumers ran on macOS 27.2.1 arm64, Node 24.22.3, Yarn 4.19.0 with node-modules linking, TypeScript 6.0.3, Nest CLI and generator schematics 12.0.13 in the native lanes, and Nest runtime 12.5.0. The official integration matched the Nx/devkit patch. The Plugins main consumer installed the previously verified local tarball. Its manifest also reads 0.1.2 and its integrity distinguishes it from the registry release. All six final installs passed with immutable locks. [Manifests, tarball integrity, resolved targets, task hashes, per-file hashes and HTTP responses](observations.json) · [Main candidate provenance](../nest-652-implementation/README.md)

| Consumer and selected target                                     | First repeat after deleting dist, 24.1.0 | First repeat after deleting dist, 24.1.1 | Next repeat after deleting dist |
| ---------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------- | ------------------------------- |
| Released official `@nx/nest`, ordinary `api:build` → Webpack     | Hit, 2 files restored                    | Hit, 2 files restored                    | Hit on both                     |
| Released `@anarchitects/nest@0.1.2`, `api:compile` → native Nest | Miss, 12 files rebuilt                   | Miss, 12 files rebuilt                   | Hit on both                     |
| Plugins main `5465734`, ordinary `api:build` → native Nest       | Miss, 12 files rebuilt                   | Miss, 12 files rebuilt                   | Hit on both                     |

All six initial builds began with empty Nx cache and workspace data, absent output and absent incremental metadata. Every repeat produced the same bytes as its own prime. Direct execution of the emitted entry point returned HTTP 200 after each build or restoration. The official fixture returned the generated JSON greeting at `/api`. Native fixtures returned `Hello World!` at `/`. Released 0.1.2 exposed ordinary build as an uncached package script, so its cache comparison used the documented distinct inferred target. Main exposed native inference under ordinary build. The change in target ownership delivered by #669 made the cache available there and the cold miss remained reproducible.

In all four native consumers, the incremental file was the only observed workspace-file change outside `dist` after the cold build, excluding tool state. With both cache entries populated, deleting `dist` **and** the incremental file restored the original cold hash. Reinstating the exact bytes of that file before the next build restored the second hash. Both cases hit cache. For example, on main with Nx 24.1.1 the respective hashes were `7048000399589434375` and `6657709800856083800`. Compare hashes within a lane. Nx 24.1.1 explicitly includes the Nx version in task hashes. [Nx 24.1.1 release, 3 December 2026](https://github.com/nrwl/nx/releases/tag/24.1.1)

### Controls for a #646 fix

| Disposable consumer configuration                                                              | Result on both Nx patches                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move the compiler’s `tsBuildInfoFile` to `./dist/compiler.tsbuildinfo`                         | On both Anarchitects versions, the first repeat hit and restored all 13 files, including incremental state.                                                                                   |
| Keep the native compiler config. Add the exact incremental file as a second Nx output on main. | Deleting only `dist` still missed. Deleting both declared outputs restored both from the original cold hash.                                                                                  |
| Keep both outputs and extend inferred inputs with an exclusion for that exact file on main.    | Deleting only `dist` hit immediately. Deleting both outputs also hit and restored identical incremental state. A subsequent source-only edit missed, emitted the new marker, and served HTTP. |

**Recommend the third approach for the next #646 implementation assessment.** It preserved native compiler configuration and gave Nx ownership of the compiler artifact. The fixture changed only project target metadata:

```json
{
  "targets": {
    "build": {
      "inputs": ["...", "!{projectRoot}/tsconfig.build.tsbuildinfo"],
      "outputs": [
        "{projectRoot}/dist",
        "{projectRoot}/tsconfig.build.tsbuildinfo"
      ]
    }
  }
}
```

A production inference change needs to resolve the actual compiler metadata location for the selected build config. Verify inherited/explicit paths, incremental compilation disabled, metadata already inside an output, and ownership of paths outside the app before generalizing the result. The sample supports an exact exclusion for compiler-generated state. A workspace-wide ignore would affect other projects.

### Released upstream comparison

The official 24.1.1 lane still ran `webpack-cli build`. Its resolved fork-ts-checker-webpack-plugin was 9.2.0 (9.1.0 on the control patch). Repeating the earlier shared-parent negative control on **each** patch produced the same result. After a successful prime, changing only the shared parent to contain an unknown compiler option gave an ordinary cached success with the same hash. A cache-bypassed build failed with TS5023. This is a separate correctness gap from the extra native build. Retain the native lifecycle for this lane and use #646 for the incremental-state fix. The open upstream contribution remains on the independent #661 track. [Prior comparison](../nest-660-2026-12-05/README.md)

## Reproduction

1. Use the root and generated app pins in the observations. Start from an empty Nx plugin list, the [earlier comparison’s Yarn settings and ignore list](../nest-660-2026-12-05/README.md), and its respective released lock. Use the documented generator commands for `apps/api` and omit the linter selector on the native apps. Keep the emitted main app’s `nx.includedScripts` when pinning dependencies. For 0.1.2, record ordinary build first, then set the Nest registration’s `buildTargetName` to `compile` and `startTargetName` to `launch`. For main, install the candidate as `file:./candidate.tgz`.
2. The earlier `official.yarn.lock` and `aa.yarn.lock` reproduce the two released 24.1.0 lock hashes. For a released 24.1.1 lane apply its [lock delta](locks/) to the corresponding 24.1.0 lock. For main, apply the main delta to the released Anarchitects lock **at the selected Nx version**. With the base copied to `yarn.lock`, use `patch yarn.lock < path/to/delta.patch`. Verify the SHA-256 in the observations and run `yarn install --immutable`.
3. With `NX_DAEMON=false`, `NX_NO_CLOUD=true`, `NX_ISOLATE_PLUGINS=false` and `CI=true`, capture `yarn nx show project api --json`. In each disposable consumer start with no `.nx`, `apps/api/dist` or `apps/api/tsconfig.build.tsbuildinfo`. Run `yarn nx run api:build --output-style=static` (or `api:compile` on released Anarchitects). Save the task hash and cache status from `.nx/cache/run.json` immediately. Hash every emitted file by relative path. Delete only the declared output directory and repeat twice. Run `node dist/main.js` from the app on a free loopback port and check the response after each run.
4. For native consumers toggle the outside incremental file as described above, retaining the cache. For each configuration control, start with empty cache, output and incremental state again. For the input exclusion control, add a source marker only after proving both deletion cases. For the official inherited-config control, extend `../../shared/base.json` from `tsconfig.app.json`, with the shared parent extending `../tsconfig.base.json`. Prime once, add `compilerOptions.proof660InvalidOption=true` to that parent alone, then run ordinary and `--skipNxCache` builds.
5. The observations distinguish the public release, the packed main candidate and the official implementation. Scope is independent apps with the sampled ESM native scaffold, local cache and a single Node/Yarn/OS lane. Remote cache, library/member topology, other Nx versions, shared ESLint admission on 24.1.1 and package publication require separate evidence.

Architecture review covered Meta ADRs at `fbd4177` and Plugins ADRs at `5465734`. Native Nest owns scaffolding and compilation. Nx owns task hashing and restoration. The consumer owns workspace configuration. Johan owns technical and capability acceptance. The assessment found no policy conflict.
