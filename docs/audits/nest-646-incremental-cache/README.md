# Native Nest incremental build restoration

A locally packed `@anarchitects/nest` candidate restored an independent app on the first repeat of its ordinary `api:build` target on Nx 24.1.0 and 24.1.1. The target resolved TypeScript's incremental metadata path, excluded that exact file from the inputs and declared it as an output. The generated consumer needed no explicit target overrides. Released 0.1.2 and pre-fix main had each missed the first repeat. [Earlier comparison and controls](../nest-660-cold-restore/README.md) · [Lifecycle epic #646](https://github.com/anarchitects/anarchitecture-plugins/issues/646)

| Nx and devkit | Compiler metadata setting | Cold hash, also used for both restores | Hash after editing source |
| ------------- | ------------------------- | -------------------------------------- | ------------------------- |
| 24.1.0        | Generated default         | `11864897127430998638`                 | `14198603166398374827`    |
| 24.1.0        | Inherited custom path     | `9726210910820264022`                  | `2722387017972234030`     |
| 24.1.1        | Generated default         | `7521028446520712994`                  | `17599052866095506760`    |
| 24.1.1        | Inherited custom path     | `2443203683626047424`                  | `16251325686171375909`    |

Deleting only `dist` hit local cache immediately. Deleting both `dist` and the metadata file also hit and restored both outputs. In every case all 12 emitted files and the metadata matched their cold-build SHA-256 digests. Editing only `src/main.ts` then missed cache in all four cases and emitted the new source marker. The compiled app returned HTTP 200 and `Hello World!` after each of the 16 runs.

## Reproducing the proof

1. Use the independent ESM app, plugin registration, package pins and ignore list from the earlier main comparison. Start with the generated `project.json` and an empty Nx cache. Keep `dist` ignored and the compiler metadata visible. Compile the candidate package in a clean tree, pack it, install it as `file:./candidate.tgz` and verify the resulting lock with `yarn install --immutable`.
2. Run the default case with the generated config. For the inherited case, change `apps/api/tsconfig.build.json` to extend `../../shared/base.json`. Have that parent extend `../apps/api/tsconfig.json` and set `compilerOptions.incremental` to true and `tsBuildInfoFile` to `../apps/api/cache/custom.info` in the same options object. Start each case without `.nx`, `dist` or compiler state.
3. Inspect `yarn nx show project api --json`. The inferred command is `nest build`. Look for the exact metadata path in both outputs and negated inputs. Run `yarn nx run api:build --output-style=static` for the cold build and each deletion case. Record the task hash and cache status from `.nx/cache/run.json`, hash the restored files, start `node dist/main.js` from the app and request `/`. For the last run, remove `dist` and add a unique log statement to the source before building.

The consumers used macOS arm64, Node 24.22.3, Yarn 4.19.0 with node-modules linking, TypeScript 6.0.3, Nest CLI and schematics 12.0.13, and Nest core 12.5.0. The candidate kept the source manifest version 0.1.2 and had integrity `sha512-2GrZp2l6TDjf7Ms5NVcWvjZIY+hX1lyW8phFtHVruwPYS7LQ/RajAahv8DUv95U8HaRlyfUkZ69lQjX9L9gJdA==`. These results apply to the local package and local Nx cache. The [package guide](../../../packages/nest/README.md) describes the ownership boundary. Remote cache, shared compiler state and native monorepo members have separate evidence requirements.
