# What the installed Nest generators do

19 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [S13](../../guides/nest-nx-workspace-integration.md#s13-installed-generator-compatibility) · C09/C12–C15

**Keep the collection name when translating a command.** On Nx 24.1.1,
`@nx/nest:app` created an independent application. In an existing native
owner, `@anarchitects/nest:app` moved the original application into a member
directory and created a sibling. Both commands exited 0.

## CLI discovery

| Published collection       | Names in `nx list` | Aliases | Help exits of 0 | Summaries displaying `undefined` |
| -------------------------- | -----------------: | ------: | --------------: | -------------------------------: |
| `@nx/nest` 24.1.1          |                 18 |       3 |              21 |                                0 |
| `@anarchitects/nest` 0.2.0 |                 20 |      18 |              38 |                               36 |

Both lists contained every direct generator, including the official `init`
marked hidden. Each alias printed exactly the same help as its canonical
name. Both root exports loaded. The official root exposed 18 generator
functions. The native root and `./plugin` each exposed `createNodes`,
`createNodesV2` and `name`. All 38 direct factory exports resolved to functions.

**Check the summary text as well as the exit code.** The
[Nx 24.1.1 CLI](https://registry.npmjs.org/nx/-/nx-24.1.1.tgz) reads the
top-level schema `description` in `dist/src/utils/print-help.js`.
Only `init` and `application` supplied it in the native release. All 18
other names and their aliases printed `undefined` above the options, even
though `nx list` showed useful collection descriptions. The
[source at #708](https://github.com/anarchitects/anarchitecture-plugins/tree/cb8ac5cac866545b277e8ea222ffba99333184b9/packages/nest/schemas)
also lacks this field for the newer `check-ownership-configuration` generator.
That last observation is from source only.

## Which project changes?

Each pair began from identical files in separate runs. Both the preview
output and the resulting file contents matched within each pair. The first
argument to the official app and library generators was a directory.
The native generators took a name and a separate destination or owner.

| Collection and commands                          | Result                                                                                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Official `application` and `app`                 | One `@proof/api` project at `apps/proof/api`, with `webpack-cli build`.                                                                                                        |
| Native `application`                             | One `api` project at the same path, with `nest build`. This was the starting point for the member pair.                                                                        |
| Native `sub-app` and `app`                       | The owner kept its name. All five source files and the HTTP test moved byte-for-byte under `apps/proof/api/apps/api`. The new worker lives under `apps/proof/api/apps/worker`. |
| Native `library` and `lib`                       | Both created the independent `@proof/shared` project at `libs/shared`. Omitting both ownership selectors failed before writes.                                                 |
| Official `library` and `lib` with immutable Yarn | Both left the same nine changed files when workspace linking failed.                                                                                                           |

Without an owner, native `app worker --skipInstall` exited 1 and requested
the project owning `nest-cli.json`. Native `lib shared --skipInstall` exited
1 and requested exactly one of `--project` and `--directory`. Both failures
preserved every file in preview and on application.

## Installation and recovery

**Native member.** With `--skipInstall`, both member commands succeeded and
registered `@nx/vitest` in `nx.json`. The next `yarn nx show projects --json`
exited 1 because that plugin was absent. Repeating from a clean workspace
with the recorded Nx Vitest, Vite, Vitest, SWC and unplugin-swc versions
preinstalled restored graph discovery. Nx reported `api`, `api-api` and
`api-worker`. The last two build commands selected the corresponding
member from the owner directory. This checks discovery only.

**Official library.** In this TypeScript solution, `--skipPackageJson` still
allowed the [Nx JS library generator](https://registry.npmjs.org/@nx/js/-/js-24.1.1.tgz)
to call `installPackagesTask(tree, true)` to link workspaces. With writes
enabled, Yarn ran offline and added only the local workspace entry to the
lock. With `YARN_ENABLE_IMMUTABLE_INSTALLS=true`, both names exited 1 with
`YN0028` after writing the library, two formatter files and the root
`tsconfig.json`. The lock stayed unchanged.

Two recovery paths worked. Restoring the checkpoint removed the nine
changes. Alternatively, running `yarn install --mode=skip-build --immutable-cache`
offline with lock updates enabled produced the same files as the successful
run, including the lock. Yarn also removed an empty
`dependencies` object from the library manifest. An immutable repeat and
`yarn nx show project @proof/shared --json` passed. Restoring the original
workspace and reinstalling from its unchanged lock removed the local link.

## What init verifies

In the native workspace, temporarily withhold the installed `@nestjs/cli`
directory while keeping the v12 declaration. Verify that resolution fails
from both the workspace and plugin. Restore the initial files after each case.

| Native `init` input                                                | Exit | Effect                                        |
| ------------------------------------------------------------------ | ---: | --------------------------------------------- |
| Only v12 declarations, CLI missing on disk                         |    0 | Registered inference in `nx.json`             |
| Same missing CLI, add `@nestjs/common` peer `>=11.0.0 <13` at root |    1 | Identified the unresolved CLI, no writes      |
| Same broad peer, restore the CLI                                   |    0 | Registered inference                          |
| CLI installed, remove its declaration                              |    1 | Requested a stable CLI declaration, no writes |

The [published plugin](https://registry.npmjs.org/@anarchitects/nest/-/nest-0.2.0.tgz)
preserves declaration-only initialization for v12-only manifests. A broader
library peer activates installed-host validation. Successful initialization
alone cannot certify a working CLI installation.

The official plugin declares `@nestjs/core` as an optional peer. With its
directory withheld, `init --skipFormat --skipPackageJson` exited 0 without
writes. This limited check leaves runtime compatibility untested.

## Replay and evidence limits

Use the [root manifests, configuration, commands and digests](observations.json)
in separate Yarn node-modules workspaces on Node 24.24.0 and macOS 27.2.1
arm64. The `native-ready` workspace adds five dev dependencies to the native
manifest. Disable install scripts, Cloud, daemon, dotenv and plugin isolation.
Set `YARN_ENABLE_IMMUTABLE_INSTALLS=false` for initial setup. Install with
`--mode=skip-build`, repeat with `--immutable --immutable-cache`, audit
recursively and disable Yarn network access before invoking Nx. Enable
immutable installs for the official application and both frozen library cases.

1. Run `yarn nx list <collection>` and `yarn nx g <collection>:<name> --help`
   for each direct key and alias in the installed `generators.json`.
2. Preview and apply `init --no-interactive` for the selected collection,
   adding `--skipFormat --skipPackageJson` for the official package. Preserve
   this checkpoint. Preview each recorded command with `--dry-run` before
   applying it. Reset to the checkpoint between commands, except for member
   generation, which starts from the native independent app.
3. Compare relative paths and SHA-256 values before and after each command.
   Inspect `yarn nx show projects --json` and `yarn nx show project <name> --json`.
   All 25 preview invocations preserved files, including rejected previews
   and a repeated missing-CLI probe. Tree digests cover compact JSON mapping
   relative paths to file digests, traversing each directory in Node
   `localeCompare` order and excluding dependency trees and Nx, Yarn and Git
   internal state.

All 33 recorded archives matched npm SHA-512. The root manifests include
fixture-only dependency resolutions. Recursive audits reported three
deprecations in the official workspace and no security advisories. Yarn
reported peer declaration warnings in the official and prepared native
workspaces. The affected tools resolved the tested versions locally.

This extends the [archive review](../nest-660-published-interfaces/README.md).
The comparison excludes Nx Console rendering, full installation of generated
app dependencies, application execution, other host versions and upgrade
paths. It changes no supported defaults.
