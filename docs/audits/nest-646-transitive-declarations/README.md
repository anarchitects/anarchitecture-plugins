# Which dependency declarations should native Nest builds hash?

For independent native TypeScript app builds, use the public Nx input `dependentTasksOutputFiles` with the glob `**/*.{d.ts,d.mts,d.cts}` and `transitive: true`. A temporary packed plugin with that inferred input caught all three direct declaration changes on Nx 24.1.1. It also caught a change two packages away that direct-only hashing missed. All ten consumers reused the app build when the producer reran and emitted identical bytes. [Preceding direct-output finding](../nest-660-dependency-outputs/README.md) · [Task hashes, output digests, graph edges and effective consumer targets](observations.json)

| Case                                                                              | Ordinary app build after the declaration changed | Cache-bypassed build on the same bytes |
| --------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------- |
| Merged plugin, direct `.d.ts` or `.d.mts`                                         | Replayed success in both cases                   | Failed TS2322 in both                  |
| Packed candidate, direct `.d.ts`, `.d.mts` or `.d.cts`                            | Reran and failed TS2322 in all three             | Failed TS2322 in all three             |
| App → message → leaf, declaration glob limited to direct tasks                    | Replayed success                                 | Failed TS2322                          |
| Same chain, candidate with transitive input                                       | Reran and failed TS2322                          | Failed TS2322                          |
| Same chain, project or workspace extends the renamed candidate target's inputs    | Reran and failed TS2322 in both cases            | Failed TS2322 in both                  |
| Same chain, project replaces the candidate inputs and omits the declaration input | Replayed success                                 | Failed TS2322                          |

In the chain, the app imported only `@proof/message`. Its unchanged public declaration re-exported `message` from `@proof/leaf`. The library tasks ran in dependency order, and only the leaf's `dist/index.d.mts` changed bytes. The app still required a string. With direct-only hashing its hash stayed `11730288972956390081`. With transitive hashing it changed from `6510458309425167190` to `4871910188654852710`. Restoring the string declaration restored the original successful app hash. The running app always served the same string after a successful build because the runtime JavaScript stayed fixed.

## Consumer precedence

For both extension cases the consumer renamed the inferred target to `compile`, kept the libraries' `build` targets and set `dependsOn: ["^build"]` on the app. A project-level `inputs` list beginning with `"..."` retained the inferred declaration input. The same extension in `nx.json` under `targetDefaults.compile.inputs` also retained it. Each added `{workspaceRoot}/quality/build-policy.txt`. A separate edit to that file alone caused a cache miss in each case.

A complete project-level replacement took precedence. The consumer's policy-file edit still caused a miss, while the omitted declaration input allowed a stale success. Document how to extend the inferred list and how to retain the declaration input when supplying a complete list. The [observations](observations.json) include the written project and workspace configuration alongside each resolved target.

## Replay

1. Reuse the merged native ESM consumer, lock and independent library from [the Nx 24.1.1 proof](../nest-660-dependency-invalidation/README.md), plus its [output-only producer hook](../nest-660-dependency-outputs/observations.json). The baseline is the local tarball from #675. Prepare the experimental package from Plugins `b2a9e3a` by inserting the following object immediately after the dependency named input in `createNestBuildTarget`. Compile and pack in a clean tree. Comparing the unpacked baseline and candidate showed a single changed member, `dist/utils/build-target.js`. Both manifests report 0.1.2. The recorded SHA-512 digests distinguish the two local artifacts.

   ```json
   {
     "dependentTasksOutputFiles": "**/*.{d.ts,d.mts,d.cts}",
     "transitive": true
   }
   ```

2. For each direct case, compile the library from `src/index.ts`, `index.mts` or `index.cts`. Use the corresponding package `types` and `main` paths under `dist`. Set `type` to `module` for the first two formats and `commonjs` for the third. Point the producer hook at the corresponding declaration. The library's source returns `library-v1`; its build alone declares the `PROOF_MESSAGE_TYPE` environment input.
3. For the chain, use `.mts` for both libraries. Move the producer hook to `libs/leaf` and use `export { message } from '@proof/leaf';` as the middle library's entire source. Give that library a cacheable `tsc -p tsconfig.json` build with `dependsOn: ["^build"]`, default inputs and a `dist` output. Link the leaf using `yarn workspace @proof/message add '@proof/leaf@workspace:*'`. The direct-only control extends the baseline app inputs with the same glob and omits `transitive`. All workspaces passed immutable installation before graph inspection and execution.
4. Start with empty caches and outputs. Prime and repeat the app target with `PROOF_MESSAGE_TYPE=text`, then use `equivalent` for identical output bytes and `incompatible` for a number declaration. Repeat `incompatible` with `--skipNxCache` and return to `text`. For the override cases, edit only the extra policy file after recovery. Record `.nx/cache/run.json`, hash each library output, and start the compiled app to check HTTP on successful runs. The workspace file inventory was checked for stability during each declaration sequence, excluding installs, caches, emitted output and TypeScript build metadata.

## Implementation entry

Under #646, add the tested input alongside the existing inferred inputs for the verified native TypeScript app scope. Preserve explicit consumer overrides and the existing dependency schedule. Cover the three declaration extensions, a transitive re-export and consumer precedence in regression tests. This proof assumes each library declares its output and participates in the task graph. Native monorepo members, alternative builders, remote caching and published-package acceptance remain separate.

The 63 invocations used local Nx cache on macOS 27.2.1 arm64, Node 24.22.3, Yarn 4.19.0, TypeScript 6.0.3 and Nest CLI 12.0.13. Only the disposable fixtures installed the experimental package. The review covered all Meta and Plugins ADRs at `fbd4177` and `b2a9e3a`, ownership, SDLC and the applicable Nest guides. This supplies bounded C07/C08, S08/S09 evidence for #646 and #660. Johan owns technical and capability acceptance.

## Implementation verification

The scoped implementation tarball had integrity `sha512-g0Rp+DSoq4DKEUPrEXs76ClBuBzg4I3shzzZAr6xKfT4dvVK5lvQhlqmK4rcmulxb0o7KtGnsLoWkZyZ2/gJQw==`. Seven fresh Nx 24.1.1 consumers repeated the three direct-format cases, the transitive re-export, and the project extension, workspace extension and complete replacement. Across 45 invocations, the resolved app targets, dependency graphs, library output digests, task cache outcomes, exit codes and successful HTTP responses matched the corresponding proof cases above. In the complete replacement case, omitting the declaration input again replayed success until the cache was bypassed.

The installed-consumer regression builds an app through a library that re-exports a leaf type. It checks reuse after byte-identical declaration output, rejection of an incompatible leaf type, and consumer input precedence. The plugin's scope tests cover library manifests, native monorepos and alternative builders. Release verification still requires installing the published artifact.
