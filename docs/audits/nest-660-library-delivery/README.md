# Independent Nest libraries and delivery on Nx 24.2.1

30 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [Commands, file inventories, hashes and results](observations.json)

**Keep library builds under their existing owners.** Nx scheduled a Nest
app and two built libraries in dependency order. A clean deployment with
a copied workspace library still failed on Yarn 4. Check the actual files
and install the emitted lock before relying on a successful `prune` task.

| Standalone app                                          | Fresh `yarn install --immutable`   | Runtime outside the workspace         |
| ------------------------------------------------------- | ---------------------------------- | ------------------------------------- |
| Registry dependencies only                              | Passed                             | HTTP 200, `Hello World!`              |
| One copied library with its generated dependency ranges | Failed on an empty lock descriptor | Stopped before startup                |
| Same copy recipe with aligned runtime versions          | Failed with `YN0028`               | Stopped before startup                |
| Separate local tarball and a new lock for that tarball  | Passed                             | Public import and HTTP 200, `built-A` |

## What the library generators own

Use separate empty solution workspaces and preview each command with
`--dry-run` before applying it. These are independent packages. For
libraries inside a Nest CLI owner, see the [member comparison](../nest-660-rspack-members/README.md).

```sh
yarn nx g @anarchitects/nest:library @proof/greetings --directory=libs/greetings --skipInstall --no-interactive
yarn nx g @nx/nest:library libs/greetings --importPath=@proof/greetings --linter=none --unitTestRunner=none --skipFormat --no-interactive
```

Both previews left files unchanged. Both generators linked the library in
the root TypeScript solution, marked it private and pointed the public
import and types at `./src/index.ts`. With an initially empty Nx plugin
list, neither source library had a build target. After installation,
`yarn tsc -b libs/greetings` passed in both workspaces.

| Check                                   | `@anarchitects/nest@0.2.0`                                      | `@nx/nest@24.2.1`                                                                                          |
| --------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Library manifest                        | ESM with Nest common, reflect-metadata and RxJS dependencies    | No module type or dependencies. The workspace supplied Nest.                                               |
| TypeScript output                       | JavaScript and declarations under `dist`                        | Declarations only                                                                                          |
| Direct Node import by package name      | Could not resolve `./greetings.module.js` from the source index | Could not resolve `./lib/greetings.module` from the source index                                           |
| Repeat at the same path                 | Rejected the existing package without writing                   | Succeeded and changed the solution. A replay with a second library present appended a duplicate reference. |
| Repeat after customizing `src/index.ts` | Rejected and preserved the index                                | Replaced the custom export with the generated module export                                                |

To reproduce the last row, prepend `export const preserved = 660;` to
the index. Repeat separately with only that line. Restore the original
files between attempts. The official generator replaced the index in
both cases. Its occupied-destination preview listed an update without
writing. The new missing-export diagnostic in the barrel helper did
not protect this user edit. Use new-project generation only at a fresh
destination.

In the native ESM app, declare `@proof/greetings` as `workspace:*` and
import `GreetingsModule` into `AppModule`. Even with the library compiled,
`api:build` passed and `node dist/main.js` failed resolving the source
index's relative import. A compiler output directory alone does not
redirect package exports. This result is for direct Node execution.
Source-aware bundlers have a different contract.

## What a packed consumer needs

In the official workspace, repeat the library command at `libs/parcel`
with `--importPath=@proof/parcel --publishable --service`. The generator
wrote 11 files or updates, including Verdaccio setup and an Nx release
pre-version command. Its install callback then hit the deliberate offline
restriction on Verdaccio (`YN0080`). The files remained on disk.

For the following control, preserve the generated library, restore the
original root manifest and Nx configuration, and set aside the registry
configuration. With that plugin list, `nx show project @proof/parcel`
listed only `nx-release-publish`. Compile with `yarn tsc -b libs/parcel`
and pack with `npm pack ./libs/parcel --ignore-scripts`. No registry or
release task ran.

- The 11-file archive exported JavaScript and declarations from `dist`
  and declared only `tslib`. In a clean consumer with just the tarball,
  the public import failed on missing `@nestjs/common`.
- With the host supplying Nest common and core, reflect-metadata, RxJS
  and tslib, the same archive loaded. A Nest application context resolved
  `ProofParcelService` from `ProofParcelModule`. A strict NodeNext consumer
  passed TypeScript 6 with Node types explicitly enabled.
- Withhold `dist/index.js` and the import fails. Withhold `dist/index.d.ts`
  separately and strict type checking fails with `TS7016`. Restoring each
  entry restored the corresponding pass.

Verify the host dependency contract explicitly. A workspace root can
satisfy an undeclared package dependency during development.

## Built libraries and transitive edits

For a separate consumer-owned build, keep the generated native library
module and change the package's public import, default, main and types to
the emitted `dist/index.js` and `dist/index.d.ts`. Export a string constant
from the index. Return it from the app's injected service. Add a cacheable
library `build` command, `tsc -b libs/greetings`, with output
`{projectRoot}/dist`, inputs `default`, `^default` and TypeScript, and a
`^build` dependency. These are fixture choices, separate from the
generated source package.

For the transitive check, add `@proof/leaf` with the same build layout.
Declare it in greetings via `workspace:*`, reference its
`tsconfig.lib.json` and re-export its constant through greetings. Import
only from package names. Both the project and build graphs followed
`api → @proof/greetings → @proof/leaf`. A leaf edit selected all three
projects as affected.

Run `yarn nx run api:build` and start the compiled app after each success.
Move both library output trees, app output and app build info outside
the workspace between runs.

| Only change                       | Local build hits | Result                                                              |
| --------------------------------- | ---------------: | ------------------------------------------------------------------- |
| Initial `leaf-A`                  |              0/3 | HTTP 200, `leaf-A`                                                  |
| No change                         |              3/3 | Byte-identical outputs and HTTP 200, `leaf-A`                       |
| Change the leaf value to `leaf-B` |              0/3 | HTTP 200, `leaf-B`                                                  |
| Export the number `660` instead   |                0 | App compilation failed with `TS2322` at the service's string return |
| Restore `leaf-A`                  |              3/3 | Original bytes and HTTP response restored                           |

The app's emitted JavaScript stayed identical across the two strings.
Checking its bytes alone would have missed the runtime change.

## What the copied artifact contains

Use the [standalone recipe](../nest-660-standalone-delivery/README.md#reproduce-the-comparison)
with the native app, first without libraries and then with only the built
greetings package returning `built-A`. Declare Yarn 4.19.0 at both root
and app. Keep only runtime dependencies in the app, use Node types in
`tsconfig.build.json` and bind the app to an ephemeral loopback port.
For this check the response comes from the library. The earlier asset
proof stands separately.

Run `api:prune` with the build followed by `@nx/js:prune-lockfile` and
`@nx/js:copy-workspace-modules` in the app's `dist`. Removing outputs
and repeating restored both builds and both packaging tasks byte for
byte. The aggregate used `nx:noop`. Two independent problems remained.

1. **Contents.** Restrict the library's `files` to `dist` excluding
   `**/*.tsbuildinfo`. Add harmless source and test markers outside it.
   The npm tarball contained 10 files. The copied directory contained
   all 10 plus nine more, including both markers, TypeScript sources,
   project configuration and build info. Review the copied tree against
   the deployment's allowed files independently of the npm pack list.
2. **Install.** With the generated ranges, the library resolved Nest common
   12.7.6 alongside the app's 12.5.0. The emitted lock had an empty key for
   12.7.6. Yarn stopped with `Invalid descriptor ()`. Aligning the three
   library runtime dependencies with the app removed that key. The manifest
   still requested `file:./workspace_modules/@proof/greetings`, while the
   lock requested `npm:workspace:*` and lacked the directory locator. Yarn
   rejected the unchanged artifact with `YN0028`, reproducing
   [nrwl/nx#38297](https://github.com/nrwl/nx/issues/38297).

For a positive control, take a **separate copy** of the app, replace the
copied directory with the 10-file archive, declare `file:./greetings.tgz`
and generate a new lock for that input. A fresh immutable install with
this new lock loaded the public package and served `built-A`. Removing
the installed entry point broke startup and restoring it recovered HTTP 200. Neither failed Nx artifact was repaired. Keep the copied-module
route open until the original emitted files pass both checks.

## Reproduction limits

Use the [matched versions and root resolutions](../nest-660-nx-24-2-1/observations.json)
on macOS arm64 with Node 24.24.0, TypeScript 6.0.3, Yarn 4.19.0
node-modules linking and Nx 24.2.1. Use a private `@proof/source` root,
`apps/proof/*` and `libs/*` workspaces, an empty solution extending
`tsconfig.base.json`, NodeNext, composite declarations and decorator
metadata. Disable install scripts, remote caching and the daemon.
Use `yarn install --immutable --mode=skip-build` outside the source
workspace with no ancestor dependencies for delivery checks.

Recursive audits reported no security advisories. The official workspace
retained three deprecations and ten unsatisfied transitive peer requirements.
The [observations](observations.json) record the file differences and
archive digests. Output tree hashes use the SHA-256 of a compact JSON
object mapping sorted relative paths to file SHA-256 values, with
`app`, `lib`, `leaf` and `app.info` for the collected outputs.
This exercise covers local solution workspaces and direct Node consumers.
Legacy aliases, mixed hosts, remote replay and migration remain separate.
