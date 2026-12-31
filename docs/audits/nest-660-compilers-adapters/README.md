# Nest compilers and HTTP adapters on Nx 24.2.1

31 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [Versions, output digests and observations](observations.json)

**Keep TSC for ordinary independent apps.** All three explicit HTTP adapters
worked in both module formats. Standalone SWC needed an explicit type check
to catch the invalid return value. The deprecated Nest Webpack builder rejected
ESM. Both optional builders had a cache gap when their tools disappeared.

## What Nx restored

Each successful row passed a direct Nest build, a cold inferred build and
a local hit after deleting every declared output. The three file inventories
matched byte for byte, including the asset. We started each emitted
`dist/main.js` and requested `GET /`. The injected service returned HTTP 200
and `Hello World!` in all three runs.

| Nest CLI builder | Independent apps                                    | Output per app                                                        |
| ---------------- | --------------------------------------------------- | --------------------------------------------------------------------- |
| TSC, default     | Node, Express and Fastify, each in ESM and CommonJS | Four JS files, source maps, declarations, asset and incremental state |
| SWC              | Node ESM and Fastify CommonJS                       | Four JS files, source maps and asset                                  |
| Webpack          | Express CommonJS                                    | Main bundle, second chunk and asset                                   |
| Webpack          | Express ESM                                         | Both commands exited 1. Only the asset remained.                      |

This is standalone SWC, separate from [SWC inside Rspack](../nest-660-rspack-members/README.md).
The ESM restriction belongs to Nest CLI's Webpack builder. The
[Nx Node Webpack comparison](../nest-660-nx-24-2-1/README.md) used a
different owner and configuration.

## When a cache hit hides a missing tool

The resolved build inputs included `@nestjs/cli` as the external dependency
filter. The task plans omitted `@swc/cli` and `webpack-node-externals`.
We warmed the Node ESM SWC and Express CommonJS Webpack builds, removed
both tools from the root development dependencies, updated the lock and
replayed an immutable install. Both packages were absent. We deleted
outputs before each run.

| Same two apps                                          | Inferred inputs              | Inferred inputs plus the workspace lock |
| ------------------------------------------------------ | ---------------------------- | --------------------------------------- |
| Tools installed, second run                            | Hit                          | Hit                                     |
| Tools removed                                          | Hit, restored original bytes | Miss, both failed on the missing tool   |
| Original manifest and lock restored, immutable install | Hit                          | Hit                                     |

With the tools absent, `--skipNxCache` on the original targets exposed both
failures. To reproduce the correction on these Yarn apps, set
`nx.targets.build.inputs` in each affected app's `package.json` to
`["...", "{workspaceRoot}/yarn.lock"]`. The spread retained the inferred
inputs. This broader check also invalidates the app on unrelated lock edits.
It covers a changed resolution graph. A broken install with an unchanged
lock needs its own installation check.

For C08, keep this removal case as a regression test for any narrower
builder-specific input list. The comparison used the released plugin.
It changes no shipped target or consumer configuration.

## Diagnostics, dependency injection and watch

We changed one input at a time for Node ESM TSC, both SWC apps and
Express CommonJS Webpack. Every source edit caused a miss and changed
the response to `source-B`. Changing only the inherited
`emitDecoratorMetadata` from true to false also missed in all four cases.

| Check                                                 | TSC and Webpack                                                                              | SWC                                                                                                   |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Inherited metadata disabled                           | Controller parameter metadata disappeared. Startup succeeded, then the request returned 500. | Nest's SWC transform still emitted metadata. Identical bytes and HTTP 200.                            |
| Return `42` from a method declared to return a string | Exit 1 with TS2322. Files remained on disk.                                                  | Exit 0 and HTTP 200 with body `42`. Adding `--type-check` failed with TS2322 directly and through Nx. |
| Restore source and config                             | Local hit, original bytes and HTTP 200                                                       | Same recovery. Valid code also passed both checked builds.                                            |

For both SWC apps and CommonJS Webpack, direct `nest start --watch` and
inferred `start --watch --output-style=stream` served the original response
and then `watch` after a service edit. Static Nx output buffered the
readiness line until shutdown in this harness. We used the streamed
loopback URL to check both responses. After removing the builder setting
and clearing outputs, all four switched apps recovered the original TSC
bytes and HTTP responses from local cache, including the rejected ESM case.

## Reproduce the comparison

1. Use the [recorded toolchain](observations.json) in a disposable Yarn
   workspace with `apps/proof/*`, an empty Nx plugin list and scripts
   disabled during installation. The tested host was macOS arm64. The
   fixture used dependency resolutions for the audit, including `minimatch`
   11.0.28 and `@isaacs/nonrecursive-glob-match` 1.1.13. Install the recorded
   tools at the root before generating the apps. Immutable replay passed.
   The recursive audit reported only two deprecations. These versions
   describe the experiment and impose no consumer pins.
2. Preview with `--dry-run` and apply the following command, varying the
   app name, module type and platform.

   ```sh
   yarn nx g @anarchitects/nest:application node-esm --directory=apps/proof/node-esm --type=esm --platform=node --packageManager=yarn --skipInstall --no-interactive
   ```

   After the first app, set `generators["@anarchitects/nest:application"].platform`
   to `node` in `nx.json`. Omit the flag for Node CommonJS. Explicit
   Express and Fastify selections overrode that default. The runtime
   adapter class confirmed each selection. The generated Node and Fastify
   manifests also included Express. All previews and a repeated Fastify
   ESM generation left files unchanged. An unknown platform, minimal Node
   and JavaScript Fastify requests each failed without writing files.
   [Omitting both selections](../nest-660-nx-24-2-1/README.md) keeps the
   native Express path.

3. Keep the generated runtime dependencies. For this build-only comparison,
   keep CLI and TypeScript as app development dependencies, supply the
   remaining build tools at the root and set TypeScript `types` to
   `["node"]`. Move `emitDecoratorMetadata` into `shared/base.json` and
   extend it from each app's `tsconfig.json`. Add `src/assets/marker.txt`
   and set Nest `compilerOptions.assets` to `["assets/**/*"]`. Bind the
   generated app to port zero on loopback. Log the URL, adapter class
   and first `design:paramtypes` entry for the controller. Leave its
   service injection intact.
4. Run `yarn install --mode=skip-build` and replay with `--immutable`.
   Compare the default with `compilerOptions.builder` set to `swc` or
   `webpack` in the selected app's `nest-cli.json`. With the daemon and
   remote cache off, inspect and run one writer at a time.

   ```sh
   yarn nx run node-esm:build --graph=stdout
   yarn nx show projects --affected --files=shared/base.json --json
   yarn workspace node-esm nest build
   yarn nx run node-esm:build
   yarn nx run node-esm:start --watch --output-style=stream
   ```

   Run the Nx build again after clearing its outputs to check restoration.
   For SWC, append `--type-check` to each build command in the diagnostic
   runs. Compare watch with `yarn workspace node-esm nest start --watch`.
   Stop watch before the next build. Nx ran `nest build` and continuous,
   uncached `nest start` from each app root. No app had a project or build
   prerequisite edge. Changing the shared config selected all six apps.
   Changing the Node ESM service selected only that app. Clear `dist` and
   the TSC output `tsconfig.build.tsbuildinfo` between builds. The recorded
   output digest hashes sorted lines of the file SHA-256, two spaces,
   app-relative path and LF. The HTTP tuples contain status, body,
   adapter and injected class.

**Decision for C07/C08/C12/C14.** Retain native generation and Nest CLI
ownership. Reuse Nx scheduling and keep explicit platform choices. For
new native bundles prefer Rspack. Treat SWC checking and optional tool
inputs as configuration costs. Mixed-workspace adoption, remote replay,
other operating systems and production HTTP behavior remain outside
these results.
