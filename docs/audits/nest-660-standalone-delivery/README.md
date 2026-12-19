# Standalone Nest delivery with Nx JS and Yarn 4

19 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [Capability matrix](../../guides/nest-nx-workspace-integration.md#proofs-that-could-change-ownership) · [Recorded versions, hashes and HTTP results](observations.json)

**Declare `"packageManager": "yarn@4.19.0"` in the deployable app's source
manifest as well as at the workspace root for this recipe.** With only the
root declaration, both builds passed and all eight clean installs failed.
Adding the app declaration before running `prune` made all eight installs
pass with the emitted locks. Both apps ran directly under Node outside Nx.

| What the consumer configured | Official `@nx/nest` 24.1.1                | Native `@anarchitects/nest` 0.2.0                            |
| ---------------------------- | ----------------------------------------- | ------------------------------------------------------------ |
| Project and inferred build   | `@proof/api`, `webpack-cli build`         | `api`, `nest build` with TypeScript                          |
| Packaging                    | Kept the three generated targets          | Added the same targets to `project.json`                     |
| Required asset               | Used generated Webpack asset directory    | Added `assets/**/*` to Nest CLI compiler assets              |
| Delivered files              | 5 including a CommonJS bundle and one map | 15 including four ESM files, four declarations and four maps |
| Direct HTTP check            | `GET /api`                                | `GET /`                                                      |

Both apps delivered `main.js`, `assets/marker.txt`, `package.json`, `yarn.lock`
and an empty `workspace_modules/`. No tests or implementation TypeScript files
were present. The Webpack map embedded nine source entries including transpiled
application code. The native maps referenced files without embedding content.
The native build also restored `tsconfig.build.tsbuildinfo` beside `dist/`.
Keep that file outside delivery. Review maps, declarations and retained Nx
metadata or scripts against the deployment owner's file policy. The native
`start:prod` script assumes a parent containing `dist/`. From the artifact
root the command tested was `node main.js`.

## Why the lock failed

Neither generated app declared a package manager. In Nx 24.1.1 the
[prune executor](https://registry.npmjs.org/@nx/js/-/js-24.1.1.tgz) reads the app
manifest. The [Yarn lock writer](https://registry.npmjs.org/nx/-/nx-24.1.1.tgz)
checks that manifest's `packageManager` when constructing the root workspace
entry. The root-only case emitted six bare versions. Yarn requested six
`npm:` prefixes, for example `"npm:12.5.0"` for `@nestjs/core`, and stopped
with `YN0028`. Caching reproduced the same error.

The only input change between the two runs of each app was the app declaration.
The workspace passed an immutable install after that edit. Only the delivered
manifest and lock changed. The entire lock difference was those six prefixes.
Yarn added a final newline to the delivered manifest during successful installs
and left the lock byte-identical. No deployment file was hand-edited or
regenerated to pass the check.

This failure needs **no workspace library**. [Nx #38297](https://github.com/nrwl/nx/issues/38297)
concerns a copied directory whose descriptor and locator still need separate
verification. Keep C11 at REUSE for this registry-only recipe. Keep C10 library
ownership and C13 migration work separate. The checks cover parts of S06, S08
and S11. They establish neither clean-agent remote replay nor a migration path.

## Reproduce the comparison

1. Use separate clean Yarn node-modules workspaces on macOS 27.2.1 arm64,
   Node 24.24.0, Yarn 4.19.0, Nx 24.1.1 and TypeScript 6.0.3. Use a private
   `@proof/source` root, `apps/proof/*` workspaces, a solution tsconfig with
   project references and no pre-existing Nx plugins. Use the per-app tooling
   and resolutions in [observations.json](observations.json). Disable lifecycle
   scripts, Nx Cloud, daemon, dotenv loading and plugin isolation. Preview
   with `--dry-run` before applying each generator in its own workspace.

   ```sh
   yarn nx g @nx/nest:application apps/proof/api --linter=none --formatter=none --unitTestRunner=none --e2eTestRunner=none --skipFormat --no-interactive
   yarn nx g @anarchitects/nest:application api --directory=apps/proof/api --skipInstall --type=esm --packageManager=yarn --no-interactive
   ```

2. Save generated manifests first. Use a runtime-only dependency list in both
   app manifests. Pin common, core and platform-express to 12.5.0, reflect-metadata
   to 0.2.2, rxjs to 7.8.2 and tslib to 2.9.1. Keep build tools in the root.
   Remove app devDependencies for this probe and limit native build types to
   `node` in `tsconfig.build.json`. This omits the generated test and lint
   toolchains. Use CLI and schematics 12.0.13. Leave platform selection implicit.
3. Keep the generated controller and constructor injection. Have the injected
   service read `assets/marker.txt` from the process working directory when
   initialized. Return `injected:` plus the trimmed value. Start with
   `delivery-660-A` and a newline in `src/assets/marker.txt`. Bind loopback
   on port zero, report the actual adapter and URL and close on SIGTERM.
4. Inspect `yarn nx show project <name> --json` and the task graph from
   `yarn nx run <name>:prune --graph=tasks.json`. In both apps, the two
   cacheable `@nx/js:prune-lockfile` and `@nx/js:copy-workspace-modules` tasks
   depend on `build` with `buildTarget` set to `build`. Declare the manifest
   and lock as outputs of the first task and `workspace_modules` of the second,
   all under `apps/proof/api/dist`. The aggregate `prune` uses `nx:noop`.
5. Run `yarn nx run <name>:prune --outputStyle=static` with an empty local cache.
   Move all outputs out of the workspace after each run. Repeat with no change,
   then change only A to B, then revert. Each series gave three misses, three
   local hits, three misses and three local hits across the cacheable tasks.
   Only the asset bytes changed on B. All hashes returned to the original values
   on revert. Repeat the series with a fresh cache after adding the app declaration.
6. For every run, copy only the delivered directory into a fresh location with
   no ancestor dependencies. Run `yarn install --immutable --mode=skip-build`
   and check lock bytes. Stop on failure. For passing installs, audit, verify
   the six versions and the absence of Nx, then run `NODE_ENV=production node main.js`.
   All eight responses used Express and returned HTTP 200 with the expected A
   or B value. On each restored app withhold the asset, then separately
   `node_modules/@nestjs/core`. Each process exited 1 before listening. Restore
   the withheld item after each failure. All four recovery requests passed.
   All twelve successful processes closed and exited 0.

## Evidence limits

The archive record includes npm publication timestamps, declared licenses and
SHA-256 digests for 16 downloads verified against registry SHA-512. Hash arrays
use build, prune-lockfile, copy-workspace-modules order. File digests describe
the cold and restored outputs before install. Apply the two recorded file
changes for the app declaration and the marker digest for the B run.

The original dependency trees reported advisories. Both fixtures used
minimatch resolutions. Official tooling also needed glob and css-what
resolutions, including changes across major versions. The generated Webpack
dev server brought in uuid and websocket-driver findings, so the build-only
fixture omitted that optional server. These changes apply only to the
comparison. Recursive Yarn audits found no security advisories on the final
build trees or installed artifacts at execution time. The official build tree
retained deprecations for memfs, node-abort-controller and whatwg-encoding,
and peer declaration warnings. Host Nx, TypeScript, schematics and ESLint
resolved to the recorded local versions from the affected Nx packages.
This result excludes untouched generator dependency trees, development servers,
other package managers, custom builders and production rollout.
