# @anarchitects/nest

Use stable **NestJS 12** applications and libraries in an Nx workspace, alongside
Angular and other projects. Generate native Nest code, adopt existing Nest
applications, and run their builds and servers through Nx.

Nest owns framework configuration, compilation, startup, and scaffolding. Nx
owns workspace integration, the project graph, task orchestration, and caching.
Choose this package when you want native Nest CLI conventions with Nx's workspace
and task tooling. The runtime contract is **NestJS 12 only**.

## Compatibility

| Component              | Supported contract                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nx and `@nx/devkit`    | `>=23.2.0 <25`; keep their versions aligned.                                                                                                                                                                              |
| Nest CLI and framework | Stable `>=12.0.0 <13`; other majors and prereleases are unsupported.                                                                                                                                                      |
| Node.js                | `^22.22.3` or `^24.15.0` or `>=26.0.0`.                                                                                                                                                                                   |
| TypeScript             | The generation runtime requires `>=6.0.0 <7`. Generated TypeScript projects use Nest 12 compiler conventions.                                                                                                             |
| Module systems         | Independent applications and native members support ESM and CommonJS. New Nx-native libraries are TypeScript, ESM, and source-only.                                                                                       |
| Package managers       | Workspace registration supports npm, Yarn, Bun, and pnpm. Verified HTTP workflows use Yarn 4 with `nodeLinker: node-modules` and npm 11.19.1; equivalent end-to-end support for every manager or Yarn PnP is not claimed. |

The supported ranges are broader than the verified combinations. Clean installed
publishable-library consumers are checked with Node 22.22.3 / Nx 23.2.0,
Node 24.21.0 / Nx 24.0.1, and Node 26.0.0 / Nx 24.0.1. Each uses Nest CLI 12.0.0,
Nest framework 12.1.2, TypeScript 6.0.3 and Yarn 4.19.0 with node-modules linking.
These samples do not certify every version combination or every custom builder.
Independently versioned integrations, such as Swagger, follow their own
compatibility requirements. Your application owns its framework dependencies and
platform adapter.

Workspace registration uses the plugin's pinned `minimatch` 11.0.9 dependency.
This removes its former 9.0.5 dependency from the affected ranges of
[GHSA-3ppc-4f35-3m26](https://github.com/advisories/GHSA-3ppc-4f35-3m26),
[GHSA-23c5-xmqv-rm74](https://github.com/advisories/GHSA-23c5-xmqv-rm74),
[GHSA-7r86-cg39-jmmj](https://github.com/advisories/GHSA-7r86-cg39-jmmj), and
[GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).
The plugin's Node and Nx compatibility ranges are unchanged. Other tools,
including Nx, may install separate affected versions; this is not a claim that
the entire consumer dependency tree is free of advisories.

### Verified HTTP generation

| Selection                                     | Independent application            | Native sub-app (`app` alias)                         | Default behavior |
| --------------------------------------------- | ---------------------------------- | ---------------------------------------------------- | ---------------- |
| `--platform=node`                             | Explicit `NodeAdapter`, ESM/CJS    | Selected new member only, owner's module format      | Opt-in           |
| `--platform=express`                          | Explicit `ExpressAdapter`, ESM/CJS | Selected new member only, owner's module format      | Opt-in           |
| `--platform=fastify`                          | Explicit `FastifyAdapter`, ESM/CJS | Selected new member only, owner's module format      | Opt-in           |
| Omitted, with no applicable generator default | Native Express bootstrap           | Native Express member, regardless of owner's adapter | Unchanged        |

The installed-consumer baseline tests all three explicit adapters in both module
formats in these lanes. The packed tests use Nest **12.7.3**, CLI **12.0.15**,
schematics **12.0.17** and TypeScript **6.0.3**.

| Node    | Nx     | Package manager           | Observe |
| ------- | ------ | ------------------------- | ------- |
| 22.22.3 | 23.2.0 | Yarn 4.19.0, node-modules | Off     |
| 24.21.0 | 24.0.1 | Yarn 4.19.0, node-modules | On      |
| 26.0.0  | 24.0.1 | Yarn 4.19.0, node-modules | Off     |
| 24.21.0 | 24.0.1 | npm 11.19.1               | On      |

These lanes sample the eligible versions. Node 22 CJS supports build, start,
lint and real HTTP, but native CJS Jest needs Node 24.9 or newer to load Nest's
ESM packages. ESM Vitest is verified in all four lanes. Member tests also cover
12.3.0 and 12.5.0 owners. A packed ESM consumer on Node 24.24.0, Nx 24.0.7, Yarn 4.19.0
and TypeScript 6.0.3 verified adding a Node member to an Express **12.7.3** owner.
Optional capabilities use a narrower matrix below.

## Installation

Run commands from an existing Nx workspace. These examples use Yarn; use your
workspace's package-manager prefix for Nx commands (`npm exec -- nx`, `pnpm nx`,
or `bunx nx` as appropriate).

Ensure a workspace or project declares stable Nest CLI 12 as a dependency or
devDependency before initialization. For a new Nest workspace:

```sh
yarn add -D @nestjs/cli@^12
yarn nx add @anarchitects/nest
```

`nx add @anarchitects/nest` installs the plugin and invokes `init`. Initialization
validates declared Nest framework versions and registers `@anarchitects/nest/plugin`
in `nx.json`. It preserves existing plugin options and does not generate application
code, change Nest configuration, or install framework dependencies.

If you installed the package with your package manager, initialize it explicitly:

```sh
yarn add -D @anarchitects/nest @nestjs/cli@^12
yarn nx g @anarchitects/nest:init
```

An existing Nest 11 workspace must be upgraded separately before initialization.
Host framework dependencies and CLI declarations must stay within stable v12;
tags such as `latest`, prereleases, and unresolved local protocols are not
accepted as version guarantees.

For an HTTP host, install dependencies before running `init`. The plugin reads
each owner's declarations and installed packages, including required peers and
any installed optional peers. Common, core, testing (when declared) and all
declared HTTP adapters must resolve to the same stable release.

| Adapter             | Eligible installed Nest versions |
| ------------------- | -------------------------------- |
| Express and Fastify | `>=12.0.1 <13`                   |
| Node                | `>=12.3.0 <13`                   |

Nest 12.0.0 declared Nest 11 peers. The Node adapter first shipped in 12.3.
Keep Node adapter declarations within its range, for example `^12.3.0`.
Compatible patches and minors can pass these checks without a plugin upgrade.
Only the combinations above have the stated test coverage. The CLI stays on
its own stable v12 version, and integrations such as Swagger have separate versions.

Published libraries may retain bounded Nest 11/12 runtime peer ranges such as
`^11 || ^12` or `>=11 <13`. These describe library compatibility, while the
plugin still runs against Nest 12 only. When broader peers are present, `init`
reads installed Nest versions from each declaring package's location and checks
them against its declarations and the framework packages' Nest peer requirements.
Install the stable v12 host and CLI before running `nx add`/`init`; a peer range
alone is insufficient. Missing, malformed, prerelease, incompatible or nested
older installs fail before configuration changes. Absent optional framework
dependencies are allowed; the CLI and explicitly declared library peers require
installed evidence. Workspaces with only stable v12 declarations and no
declared HTTP adapters retain declaration-only checks.

The installed-version check supports workspace `node_modules` layouts, including
hoisting and package-manager symlinks. Installations above the workspace and
Yarn PnP are not evidence for broader peer acceptance. A root publishable package
can retain dual-major peers alongside v12 development dependencies. Initialization
does not rewrite those peers, existing library build targets, exports or release
outputs. Library authors remain responsible for verifying each advertised major.

## Quick start

With default registration, generate a fresh full TypeScript app and run its native lifecycle through Nx:

```sh
yarn nx g @anarchitects/nest:application api --directory=packages/api --packageManager=yarn
yarn nx show project api
yarn nx build api
yarn nx start api
```

Open `http://localhost:3000`. Stop the server with Ctrl+C. Nest handles compilation
and startup. Nx caches the build and treats start as a continuous task. Where
the names collide, the generator adds `nx.includedScripts` in the app's package.json.
The list exposes the other generated scripts through Nx, including native lint
and tests. Direct `yarn build` and `yarn start` in the app still use its package
scripts. Editing those scripts changes the direct commands. Add each new script
to the allowlist if you want to invoke it as an Nx target.

### Enroll a new ESM app in a TypeScript solution

For a new independent full TypeScript ESM app, select `--typescriptProject=solution` when the consumer wants its root TypeScript build to check the app. The destination must already be included in the package-manager workspaces. Nx and `@nx/js` must be installed at matching versions. The existing `@nx/js/typescript` registration must cover the app's `tsconfig.json` with a `tsc` typecheck and enabled `@nx/js:typescript-sync`. The workspace solution extends `./tsconfig.base.json`, has empty files/include, and has a composite base with declarations enabled.

```sh
yarn nx g @anarchitects/nest:application api --directory=apps/product/api --type=esm --typescriptProject=solution
yarn nx sync
yarn nx sync:check
yarn nx show project api --json
```

The generator configures the app. Review the root membership and dependency references written by Nx JS during sync. Use the consumer's inferred typecheck target, ordinarily `yarn nx run api:typecheck`. Native compilation writes to the app's `dist`. The solution check writes declarations and incremental state to its own `.tsbuild` directory. Account for that directory in the consumer's ignore and artifact-publication policy. The production config selects Node types while the broader app config retains the native test globals.

To select enrollment for future apps, set `nx.json` → `generators` → `@anarchitects/nest:application` → `typescriptProject` to `"solution"`. An explicit `--typescriptProject=standalone` overrides that default for a fresh app. Omitting both selections preserves native standalone generation. Repeating the same solution selection preserves app files.

For rollback, revert the enrollment changes to the app's two TS configs and its `typescriptProject` metadata in `project.json`. Restore the prior membership in root `tsconfig.json`, preserving unrelated references. Review and remove obsolete app checker outputs, then run `nx sync:check` and rebuild. Running the application generator against an existing standalone app is outside the enrollment workflow. This feature was verified on Nx 24.1.1 with Yarn workspaces. [Enrollment and rollback proof](https://github.com/anarchitects/anarchitecture-plugins/blob/main/docs/audits/nest-646-typescript-enrollment/README.md)

### Test the running application from a separate Nx project

The default `--e2eProject=native` keeps the Nest in-process suite and its
`test:e2e` script. Use `separate` to **also** exercise the compiled bootstrap,
HTTP adapter and public routes. Start with one of these alternatives.

```sh
# New independent app
yarn nx g @anarchitects/nest:application api --directory=apps/api --e2eProject=separate

# Existing independent app with custom test location
yarn nx g @anarchitects/nest:e2e-project --project=api --e2eDirectory=checks/api
```

Both generate `api-e2e`. The default directory is `apps/api-e2e`. Use an
unused workspace-relative directory outside other projects. Preview with
`--dry-run`. Repeating the same E2E configuration preserves edits to the test.
For an existing app use `e2e-project`, which only writes the sibling. Changing
the directory, runner or build mapping requires reconciling the old project first.

CLI flags override defaults under `generators` in `nx.json` for the selected
generator. For example, set `"@anarchitects/nest:application": { "e2eProject": "separate" }`
to opt in across a workspace. On `application`, `--e2eDirectory` and
`--e2eTestRunner` require `separate`. Use the full TypeScript template with
specs. `--no-spec` alone retains Nest behavior and conflicts with `separate`.

The sibling uses Vitest for ESM or Jest for CommonJS independently of
`--unitTestRunner`. Override with `--e2eTestRunner=vitest` or
`--e2eTestRunner=jest`. Declare and install the chosen runner (Vitest 4 or 5,
Jest 30) and `@types/node` in the app or workspace. For Jest, include
`ts-jest` and `@types/jest` as in the Nest CommonJS template. The standard
templates already declare their respective tools. No extra Nx test plugin
or app script is needed.

```sh
yarn nx run api:test:e2e
yarn nx run api-e2e:e2e
yarn nx affected -t e2e --base=origin/main --head=HEAD
```

Both projects follow the [Nest testing convention](https://docs.nestjs.com/fundamentals/testing#end-to-end-testing).
Use the app's `test/app.e2e-spec.ts` for in-process tests with a Nest testing
module, provider overrides and Supertest. Use the sibling's
`test/app.e2e-spec.ts` for real HTTP requests to the compiled app. The sample
expects `GET /` to return `Hello World!`. Adjust it for your routes.

Add sibling specs under `test/**/*.e2e-spec.ts`. Import `appUrl` from
`test/support/http.ts` to resolve paths against `NEST_E2E_URL`. The executor
starts one app per invocation and shares its origin with all specs in that
run. Keep mutable test data isolated between parallel tests. Run the Nx target
so the origin is available. The sibling's `tsconfig.json` scopes editor types
to the selected runner. Check them with `yarn tsc -p apps/api-e2e` for the
default location. The executor selects `vitest.e2e.config.ts` or
`jest.e2e.config.cjs` explicitly to avoid inferring a second unit-test target.

The explicit `e2e` target records the app, runner and inferred build prerequisite.
The project dependency selects the suite when the app changes. A test-only
edit leaves the app build eligible for cache reuse. With `compile` and `serve`,
Nx schedules `compile`. The executor launches the compiled entry directly so
`serve` stays an independent, uncached continuous command and no second
compiler writes to the same output. The live test always runs uncached.
Schedule it on a regular CI runner outside [Nx distributed execution](https://nx.dev/docs/reference/project-configuration#cache).
Use the Nest plugin's opt-in split tasks below for distributed CI. Mapping the
suite directly to an Nx Vitest or Jest target would skip the HTTP bootstrap.

**Upgrading a 0.2.2 sibling** is optional. Its `suite.config.mjs` and
`src/**/*.http.mjs` (or Jest `.cjs` equivalents) continue to run. Repeating
generation preserves that layout. To switch, move the entire sibling outside
the workspace as a backup, rerun `e2e-project` with the original options and
port your assertions and runner customizations into the new files. Keep only
one runner configuration. Run both targets above before discarding the backup.
To undo the migration, move the new sibling aside and restore the old directory.

Use an independent app below the workspace root with a local package,
Nest-managed build and start targets, and one compiled entry under the local
output directory or its `src` subdirectory. A plain HTTP bootstrap must
honor `process.env.PORT`. In the child process the executor restricts the HTTP
listener to loopback and requests an OS-assigned port. It waits for the
listening event (30 seconds by default, configurable via `--startupTimeout`
in milliseconds) and stops its own processes after success or failure.
Use isolated test services and credentials. Startup runs real application code.
Fixed ports, HTTPS, multiple services and native monorepo members need a
different setup. To roll back, remove the sibling directory and its CI
selection and undo any workspace defaults you set.

Packed checks cover ESM/Vitest and CommonJS/Jest with Node 24 and Nx 24,
plus Node 22.22.3 and Nx 23.2.0. The native CommonJS Jest restrictions still
apply to in-process tests. The Nx 24.0.1 compatibility job exercises custom
lifecycle names on Linux, macOS and Windows. These are samples of the supported ranges.

The [Nx Node application generator](https://unpkg.com/@nx/node@24.2.1/dist/src/generators/application/application.js)
creates the app together with its tests. In `@nx/node` 23.2.0 and 24.2.1 the
standalone E2E generator is internal. Its lifecycle assumptions include
`serve` and port-based cleanup. This plugin uses public Nx project configuration
to support existing apps, custom target names and process-owned cleanup.

#### Distribute reproducible HTTP tests

Use `--e2eCi` only when replaying a successful result is safe. Each spec must
run independently against a local app with controlled test data. Keep tests
that need live services, credentials, shared databases or a fresh result on
the uncached `e2e` path. For a small suite a single startup may be faster.

```sh
# New app
yarn nx g @anarchitects/nest:application api --directory=apps/api --e2eProject=separate --e2eCi

# Alternatively, add to an existing app or enable an existing typed sibling
yarn nx g @anarchitects/nest:e2e-project --project=api --e2eCi

yarn nx show project api-e2e
yarn nx run api-e2e:e2e-ci --parallel=2
yarn nx run api-e2e:e2e-ci--test/app.e2e-spec.ts
```

Keep the original directory and runner options when enabling an existing
sibling. Migrate a 0.2.2 sibling first. The generator adds
`nest-e2e-ci.json` with `{ "cache": true, "env": [] }`. Include the file and
all sibling specs in the Nest plugin's scope. Commit them and keep the
generated runner selection intact. Use portable paths without symlinks or
glob characters. The plugin infers one task per `test/**/*.e2e-spec.ts`
and an `e2e-ci` target that depends on those tasks. Reserve those names for
Nest. No Cloud connection or CI workflow is created.

Each task depends on the same cacheable app build. It starts the compiled
app on its own loopback port and runs just its spec. Put temporary data in
Node's `tmpdir()`, which is unique per attempt and removed at teardown.
The child processes run with `NODE_ENV=test`, `TZ=UTC`, `CI=true`, isolated
home and temporary directories, and basic system paths. To pass a non-secret
setting, list its name in `env`, for example `["NEST_E2E_INPUT_MODE"]`.
Keep secrets out of configuration files, application logs and test output.
The app and runner can still read files, including local environment files.

Nx hashes the declared environment settings, Node version, OS, architecture,
workspace settings and lockfiles, sibling files, dependency inputs and build
outputs. A sibling edit conservatively invalidates all its split results.
Keep shared setup and test data in tracked inputs. On a workspace already
using Nx Agents, select `yarn nx affected -t e2e-ci` in the distributed run.
Check the task graph, agent placement and cache hits in your workspace.
To disable splitting, remove `nest-e2e-ci.json` and the CI selection. The
original `e2e` target continues to work.

### Select Nx Vitest for a new ESM app

For a new independent full TypeScript ESM app, select Nx Vitest on stable Nx
`>=24.1.1 <25`. Use the same version of `@nx/vitest` as `nx`.

```sh
yarn nx g @anarchitects/nest:application api --directory=apps/product/api --unitTestRunner=vitest --packageManager=yarn
yarn nx test api
yarn nx run api:test:e2e
```

Clean setup uses the matching public Nx Vitest project generator, keeps the native unit and HTTP suites and selects Node as the test environment. With no existing version selection, it aligns workspace and app tooling to Vitest and V8 coverage 4.1.12 and Vite 8.4.1. Compatible installed workspace selections take precedence. Preview and `--skipInstall` require the matching generator package to be available first. A normal run can fetch it and returns the workspace dependency install.

A configured workspace reuses its applicable `@nx/vitest` registration, target name and cwd. To share unit-test settings, pass `--vitestSharedConfig=tools/vitest/shared.mjs`, or set that option in the application generator defaults. The module must default-export an object literal or `defineConfig({ ... })`. The generated local unit config composes it with the Nest config and anchors the test root to the app directory. A projects-only root config supplies suite discovery. For a workspace with other root test policy, select the module to import explicitly. The direct shared file is added to the target inputs. Declare its own imported helpers in the consumer’s effective inputs and use app-specific report paths and outputs, for example `{workspaceRoot}/reports/{projectName}.json`. Use the registered target name for custom configurations.

Run `yarn nx test api --coverage` to produce reports. New Nx Vitest apps declare
`./coverage` relative to the app so Nx can restore those files on a cache hit.
A shared `test.coverage.reportsDirectory` takes precedence. Check the resolved
target's `outputs` with `yarn nx show project api --json` if you customize the path.
Existing apps keep their config. If cached runs omit reports, set
`test.coverage.reportsDirectory` explicitly in the unit config to match the
directory where Vitest writes them.

With the ordinary target name, Nx owns `test` and `yarn workspace api test` still
calls Nest’s generated package script. With a distinct registration name, both Nx
targets can coexist. An omitted selector follows the explicit Nx application-generator
default, then native behavior. Use `--unitTestRunner=native` to override a workspace
default. Select native mode for CJS/Jest or native member workflows.

On stable Nx `>=24.1.1 <25` you can select both integrations for the same ESM app:

```sh
yarn nx g @anarchitects/nest:application api --directory=apps/api --type=esm --linter=eslint --unitTestRunner=vitest --packageManager=yarn
yarn nx run-many -p api -t lint test
```

With custom registrations, use the workspace’s target names. Give ESLint a name distinct from the Vitest unit target, CI target and the CI target’s `--` namespace for individual suites. If your ESLint policy enforces module boundaries, check that it permits your selected shared config import from the app’s `vitest.config.ts`. For joint preview or `--skipInstall`, preinstall both matching Nx generator packages.

### Share Oxlint rules across new apps

After installing the plugin with `yarn nx add @anarchitects/nest`, choose an existing
workspace policy for a **new full TypeScript app**. The first command uses the root
`.oxlintrc.json`. The second selects a workspace-relative file for a CommonJS app.

```sh
yarn nx g @anarchitects/nest:application api --directory=apps/product/api --linter=oxlint --packageManager=yarn
yarn nx g @anarchitects/nest:application worker --directory=apps/product/worker --type=cjs --linter=oxlint --oxlintSharedConfig=tools/rules.json --packageManager=yarn
yarn nx show project api --json
yarn nx run-many -t lint -p api worker
```

To share one policy by default, add this entry under `generators` in `nx.json`.

```json
{
  "@anarchitects/nest:application": {
    "linter": "oxlint",
    "oxlintSharedConfig": "tools/rules.json"
  }
}
```

CLI choices override generator defaults. Pass `--linter=native` to skip the shared
policy for one app. With no selection, generation keeps Nest's defaults even when
a root policy exists. An inherited Oxlint path applies only to the Oxlint selection.

The generator adds a relative `extends` to the app's `.oxlintrc.json`. Nest's local
rules and Node environment remain in place, including the error for floating promises
and the exception for explicit `any`. The native dependencies and typed package command
stay local. Nx runs `oxlint --type-aware src/ test/` through `nx:run-script` in the
app directory. With `--no-spec` the command checks only `src/`. Keep other lint plugins on
distinct target names or exclude this app from their scope. No `@nx/oxlint`
registration or additional dependency is required.

Use tracked JSON or JSONC files with relative `extends` arrays. Missing files,
cycles, paths outside the workspace and JS plugins stop generation before writes.
Use `--dry-run` for a preview. The generator leaves the shared files untouched.
It records the selection and extends the lint inputs in `project.json` with the
app, dependencies, workspace lockfile, ancestor ignore and TypeScript files, and each policy file
resolved at generation time. Caching respects an explicit `cache: false` on
`lint` or `nx:run-script` defaults. After adding another inherited file, add its
`{workspaceRoot}/...` path to every affected lint target before relying on cache
hits. Check the effective inputs with `nx show project` and rerun with
`--skipNxCache` when debugging rules.

Existing apps need no migration. Repeating the same selection preserves edits.
To roll back, remove the generated `extends` entry, lint cache settings and
Oxlint selection metadata from that app, preserving any later changes. Remove
the generator default if future apps should use native settings.

### Select workspace ESLint for a new app

For a new independent full TypeScript app (ESM or CommonJS), use stable Nx
`>=24.1.0 <25`, a matching `@nx/eslint` and ESLint 10 with flat config.
Generate the app and run its lint target:

```sh
yarn nx g @anarchitects/nest:application api --directory=apps/product/api --linter=eslint --packageManager=yarn
yarn nx lint api
```

In a clean workspace the generator composes the matching public Nx ESLint project generator.
Nx adds the dependencies, plugin registration, root flat config and app config. Normal generation
can fetch the matching generator and installs the workspace dependencies after writing files.
For preview or `--skipInstall`, make the matching version of `@nx/eslint` available first. A successful
`--skipInstall` leaves installation to you. If the deferred install fails, resolve the
package-manager diagnostic and run the workspace install again.

In a configured workspace, the generator reuses the applicable `@nx/eslint/plugin`
registration and ancestor flat config (`.js`, `.mjs` or `.cjs`). With a custom target,
use its registered name, for example `yarn nx run api:quality`. Check the resolved target
with `yarn nx show project api --json` and the effective rules with
`yarn eslint --print-config apps/product/api/src/app.service.ts`. If your flat config
imports a local rule helper outside the app, include it in the actual target’s cache
inputs, for example `["...", "{workspaceRoot}/policy/shared-rules.mjs"]` under
`targetDefaults.quality.inputs`. The workspace owns rule coverage and cache policy.

The CLI choice takes precedence over `nx.json.generators["@anarchitects/nest:application"].linter`.
Omit both to keep native scaffold tooling, or pass `--linter=native` to override a workspace
ESLint default. Existing applications need no migration. ESLint-selected apps omit the
fresh scaffold’s Oxlint config, script and dev dependencies and record the choice in
`project.json` metadata. The plugin’s sub-app and native-library generators reject
adding members to these owners. Direct Nest CLI commands bypass this safeguard.
Independent libraries keep their existing generator path.

**Upgrade and custom names.** Existing apps retain their current script ownership
on upgrade. To keep same-named package scripts as Nx targets in a new app,
configure distinct inferred names **before** generating it. The following
alternative is used by examples referring to `compile` and `serve`. Changing
an existing registration affects every matching project. If you rename targets
after generation, review that app’s allowlist to expose any script names you
want Nx to discover again.

```sh
yarn nx g @anarchitects/nest:init --buildTargetName=compile --startTargetName=serve
yarn nx g @anarchitects/nest:application api --directory=packages/api --packageManager=yarn
yarn nx run api:compile
yarn nx run api:serve --watch
```

Add a REST resource and run the application tests:

```sh
yarn nx g @anarchitects/nest:resource orders --project=api --type=rest --crud
yarn nx run api:test
yarn nx build api
yarn nx start api
```

The generated resource registers with the application. `GET /orders` returns the
native placeholder response; replace its implementation with your domain logic.

## Discovery and tasks

The plugin discovers `nest-cli.json` at the workspace root or in nested
directories. Its directory must also contain `package.json` or `project.json`.
Nx resolves the project name from that metadata; use `yarn nx show projects`
and `yarn nx show project api` to inspect it.

| Default inferred target | Behavior                                                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `build`                 | Runs `nest build` from the Nest owner's directory. Cacheable; waits for dependency projects' `build` targets where present. |
| `start`                 | Runs `nest start` from the Nest owner's directory. Continuous, uncached; Nest handles compilation and startup.              |

For an adopted project without overriding package scripts, the defaults work as:

```sh
yarn nx build api
yarn nx start api
```

Change target names with `init`, as in the quick start, or merge options into the
existing plugin registration in `nx.json`:

```json
{
  "plugins": [
    {
      "plugin": "@anarchitects/nest/plugin",
      "options": {
        "buildTargetName": "compile",
        "startTargetName": "serve"
      }
    }
  ]
}
```

Names must be nonempty and different. Renaming replaces the inferred names;
`compile` then depends on `^compile`. Repeating `init` without name options keeps
existing choices. Preserve other plugins and any registration include/exclude scopes.
Nx target defaults and explicit project configuration retain their usual precedence.

Build caching includes project and dependency source (`production`/`^production`,
or `default`/`^default`), Nest CLI, and relevant TypeScript configuration.
Selection uses Nest's `tsConfigPath`, then a tsc builder's `configPath`, then
`tsconfig.build.json` or `tsconfig.json`.

- TSC and SWC outputs follow the effective TypeScript `outDir`, including
  inherited configuration. The fallback is `dist`.
- Independent applications using Nest's default Rspack or Webpack configuration
  put bundles in the app's `dist`. When Nest copies assets to a separate
  TypeScript `outDir`, Nx caches both directories. For example, with
  `outDir: "./compiled"` and `assets: ["assets/**/*"]`, a cache hit restores
  both `dist/main.js` and the files under `compiled/assets`.
- For custom bundler configurations, libraries and native monorepos, inference
  keeps the TypeScript output convention. The plugin does not execute bundler
  configs during discovery. Check the resolved target with
  `yarn nx show project api --json` and set `outputs` to cover the actual bundle
  and any separately redirected assets. Preserve dependency inputs and give
  each output directory a single writer.

When `nest-cli.json` selects SWC, Rspack or Webpack, the inferred build lets
Nx hash all resolved external dependencies.
This covers optional tools such as `@swc/cli` and `webpack-node-externals`, so
removing one from the dependency graph invalidates cached builds. An unrelated
dependency change can also invalidate these builds. Native members inherit the
owner's builder unless they override it. TSC builds keep the narrower Nest CLI
dependency filter unless they load TypeScript configuration from a package.
Use an immutable install to keep installed tools consistent with the lockfile.

Independent native TypeScript apps hash the `.d.ts`, `.d.mts` and `.d.cts`
files emitted by scheduled dependency tasks, including transitive dependencies.
A library can re-export another library's type while its own output stays
byte-identical. Changing the underlying declaration then invalidates the app build.
Each library must declare its Nx build outputs and participate in the task graph.

To extend the app's inferred inputs, start the target's `inputs` list with
`"..."` in `project.json` or `nx.json` target defaults, then add your files.
A complete replacement gives the consumer ownership of the list. To keep the
declaration check in such a list, include the following entry alongside the
source, configuration, toolchain and dependency inputs your build needs:

```json
{ "dependentTasksOutputFiles": "**/*.{d.ts,d.mts,d.cts}", "transitive": true }
```

For independent apps using the native TypeScript builder, Nx also tracks the
incremental compiler file resolved from the selected TypeScript configuration.
A typical generated app emits `tsconfig.build.tsbuildinfo` next to `dist`.
The build target excludes that exact file from its inputs and declares it as an
output. If the file lives inside the output directory, that directory already
covers restoration. This applies to existing inferred targets on upgrade, including
custom target names. An explicit consumer override takes precedence.

Configure shared or external compiler-state paths at the workspace level.
Automatic file ownership is limited to literal paths inside the app, outside
symlinked paths, package-manager/runtime directories and nested directories with
project, package or Nest manifests.
Native monorepos and alternative builders retain their existing output inference.

An existing Nest monorepo is discovered as one owner project. Native members with
Nx project metadata also receive their own named build targets; application
members receive start targets. The member generators below add this metadata.

### Check native task and output ownership

When the default member and its Nest owner build the same application, both
commands can write to the same output directory. Renaming a target can free it
from a package script, but the two builds can still overwrite each other's files.

Choose one existing Nx project to host a workspace-wide check. For example,
after registering inference with `init`, use a project named `host`.

```sh
yarn nx g @anarchitects/nest:check-ownership-configuration --project=host --dry-run
yarn nx g @anarchitects/nest:check-ownership-configuration --project=host
yarn nx run host:check-ownership --outputStyle=static
```

Setup adds one target in `project.json` or the package's `nx.targets`. It runs
no builds or installs. Repeating setup leaves an equivalent target alone.
Use `--targetName=inspect-nest` if a script, an inferred or explicit target, or
workspace defaults conflict. Resolve ambiguous project declarations first.
You can also add this entry to the project's `targets` directly.

```json
{
  "check-ownership": {
    "executor": "@anarchitects/nest:check-ownership",
    "cache": false
  }
}
```

The inventory is advisory. It lists effective commands by owner and member
without printing their arguments. Check any overrides with `yarn nx show project host`.
If the workspace cannot be resolved, the check fails.

To gate a particular build, export its **exact** selection, including prerequisites.
This shell example assumes custom `compile` targets and three projects that write
to separate directories. Keep the export private, outside task inputs, on the
machine running the check. It can contain project configuration and arguments.

```sh
set -e
plan=$(mktemp)
trap 'rm -f "$plan"' EXIT
yarn nx run-many -t compile -p edge-service courier standalone --graph=stdout > "$plan"
yarn nx run host:check-ownership --taskGraph="$plan" --outputStyle=static
yarn nx run-many -t compile -p edge-service courier standalone
```

Relative paths start at the workspace root. An explicit `--taskGraph` requests
strict validation. Missing, invalid or detectably stale plans fail. The check
compares effective native commands, compiler writes and expanded cache outputs,
including nested directories. If `host:compile` and `edge-service:compile` share
an output, select just one. If a dependency brings the other back, review the
prerequisites or give the builds distinct physical outputs. Serial execution
can still overwrite files.

Use a fresh Nx CLI JSON export with both `graph` and `tasks`. The check supports
native TypeScript builds with literal workspace paths and verifiable dependencies.
It fails closed for unsupported writers, starts or watches, CLI overrides,
ambiguous paths, unverified compiler settings or missing native tasks. Review
custom builders and complex dependency selectors manually. A passing check cannot
detect an omitted project or lock the checkout against changes or other writers.

Keep the check uncached, local, without prerequisites, outputs, persistent options
or continuous execution. Neither `init` nor inference enables it. Existing projects
need no migration. To roll back, remove the workflow step and only the target you added.

### Adopt an existing application

If it already has `nest-cli.json` and project/package metadata, install the plugin
and run `init`. No source regeneration is necessary. To add a missing native Nest
configuration to an existing Nx project:

```sh
yarn nx g @anarchitects/nest:configuration --project=api --dry-run
yarn nx g @anarchitects/nest:configuration --project=api
yarn nx show project api
```

Alternatively use `--directory=packages/api`. Supply one selector; with neither,
configuration targets the workspace root. The directory must contain project or
package metadata. This command adds Nest CLI configuration, not an application,
TypeScript setup, dependencies, or a package-manager workspace link. Existing
conflicting configuration is not overwritten; edit it explicitly.

### Manual adoption and rollback

Start from a clean version-control checkpoint and preview generation with
`--dry-run`. `init` and `configuration` adopt tooling; they do not replace an
existing adapter or upgrade Nest. Explicit platform selection applies to a new
application/member only. Changing an existing bootstrap is a manual application
change: align its adapter dependency, HTTP tests and consumer-owned integration
configuration, then validate build, tests and real HTTP behavior.

A native owner can contain Node, Express and Fastify members simultaneously.
Their adapter dependencies belong in the shared owner's manifest, not separate
member packages. Retain dependencies needed by existing members or native tooling;
the generator does not prune them. Native monorepo conversion can relocate the
original application while preserving its bootstrap and HTTP-test contents.

To roll back generation, restore the coherent checkpoint for source, Nest/Nx
configuration, workspace registration, manifests and lockfile, then install with
the workspace package manager and rerun its checks. Review intervening changes
before restoring files. Removing a generator default affects future generation
only; it does not switch or undo an existing application's adapter.

## Applications and native sub-apps

`application` creates an independent Nest package. `--directory` is the complete
workspace-relative destination; without it, the normalized application name is
the directory. Nest keeps an existing `README.md`, `.gitignore` or `CLAUDE.md`
in that directory. Conflicting source files and duplicate project names are rejected.

```sh
yarn nx g @anarchitects/nest:application api --directory=packages/api --type=esm
yarn nx g @anarchitects/nest:application legacy-api --directory=packages/legacy-api --type=cjs
```

| Option                                                            | Behavior                                                                          |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `--type=esm` / `--type=cjs`                                       | ESM with Vitest is the default; CommonJS uses Jest. Both use the native scaffold. |
| `--e2eProject=separate` / `--e2eProject=native`                   | Add a sibling HTTP project or keep just native testing.                           |
| `--e2eDirectory` / `--e2eTestRunner`                              | Select the sibling directory and Vitest or Jest.                                  |
| `--unitTestRunner=vitest` / `--unitTestRunner=native`             | Select Nx Vitest or native scaffold testing.                                      |
| `--typescriptProject=standalone` / `--typescriptProject=solution` | Select standalone TypeScript or enroll a fresh ESM app in the existing solution.  |
| `--vitestSharedConfig=<path>`                                     | Workspace-relative shared Vitest unit config module.                              |
| `--linter=oxlint` / `--linter=eslint` / `--linter=native`         | Select shared Oxlint, Nx ESLint or native scaffold tooling.                       |
| `--oxlintSharedConfig=<path>`                                     | Workspace-relative shared Oxlint policy. Defaults to `.oxlintrc.json`.            |
| `--directory`                                                     | Exact destination for the independent package.                                    |
| `--strict`                                                        | Strict TypeScript; enabled by default.                                            |
| `--packageManager`                                                | Forwarded to Nest; the containing workspace determines actual installation.       |
| `--spec`, `--specFileSuffix`                                      | Native generated test options.                                                    |
| `--skills`                                                        | Native documentation targets (agents, claude, cursor or all). Installs no skills. |
| `--observe`                                                       | Opt into native Nest observe instrumentation.                                     |
| `--platform=node` / `--platform=express` / `--platform=fastify`   | Explicit adapter for a TypeScript HTTP application; no platform default.          |
| `--format`                                                        | Opt into native source formatting.                                                |
| `--skipInstall`                                                   | Write the package and workspace changes without installing.                       |

For native Observe instrumentation on a new independent application:

```sh
yarn nx g @anarchitects/nest:application observed-api --directory=packages/observed-api --platform=node --type=esm --observe
```

Generation registers the package in the workspace and installs required
changes automatically after successful generation. `--dry-run` previews without
writing files or installing. After an intentional `--skipInstall`, run your normal
workspace install before executing tasks.

### Explicit HTTP applications

```sh
yarn nx g @anarchitects/nest:application api --directory=packages/api --platform=node --type=esm
yarn nx g @anarchitects/nest:application web --directory=packages/web --platform=express --type=cjs
yarn nx g @anarchitects/nest:application fast-api --directory=packages/fast-api --platform=fastify --type=esm
```

Fresh explicit applications use the plugin's managed **12.7.3** baseline for
common, core, the selected adapter, the native Express dependency and, when
generating tests, `@nestjs/testing`. With `--no-spec` Nest omits test files,
test scripts and the testing dependency. Use the native runner selection for
that mode. Explicit Nx Vitest needs generated tests.
Independent ranges could resolve different versions of core and the adapter,
especially when adding an adapter to a locked workspace. The generator checks
the native template's ranges before writing one aligned version. Revisit these
pins when the adapter contract permits mixed releases or the package manager
can enforce alignment across installs.
It keeps Express typings, ESM/CJS and Observe support. Omit the selection for
Nest 12's native implicit Express bootstrap.

- `node` uses `NodeAdapter` and `NestNodeApplication` in the bootstrap and HTTP test.
- `express` uses `ExpressAdapter` and `NestExpressApplication` without adding Node or Fastify.
- `fastify` uses `FastifyAdapter` and `NestFastifyApplication`. Its generated HTTP
  test awaits Fastify readiness before Supertest assertions. The adapter supplies
  Fastify. The plugin adds no multipart, Swagger, static/view or schema library.

Optional platform features need their own explicit
configuration and validation.

The selection is limited to new TypeScript HTTP applications and the verified
sub-app path below. It does not select an adapter for libraries, resources or
non-HTTP transports. Explicit selection requires the full TypeScript template; `--minimal` and JavaScript are not supported with an explicit platform. Independent
applications and native sub-apps accept Node, Express or Fastify.
Identical output can be generated again; conflicting files are rejected without
overwriting the existing application. This command is not an adapter migration.
Basic generated HTTP execution is checked; optional integrations and production
HTTP/security parity require their own validation.

Swagger/OpenAPI, Standard Schema documentation, bounded in-memory uploads,
static files and EJS views have separate
[three-adapter capability evidence](https://github.com/anarchitects/anarchitecture-plugins/blob/main/docs/guides/nest-http-consumer-matrix.md#optional-http-capabilities).
These integrations require consumer-owned configuration and explicit optional
dependencies; the generator does not provide feature presets. Standard Schema
validation alone does not supply an OpenAPI schema. Fastify uploads use Nest's
Fastify interceptor, and Fastify static/view setup uses its adapter-specific
options. Consult the matrix for exact tested versions and remaining restrictions.

| Optional capability | Verified on all three adapters                              | Important boundary                                                                                                                                                                    |
| ------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Swagger/OpenAPI     | `@nestjs/swagger` 12.1.2; JSON and UI assets                | Standard Schema needs JSON-schema conversion or an explicit converter; validation alone is insufficient. Browser execution and production documentation access policy are unverified. |
| Multipart uploads   | Native adapter `FileInterceptor`; bounded memory upload     | One 64-byte file, one 16-byte text field, three parts. No disk/cloud storage, content-safety or streaming-upload claim.                                                               |
| Static files        | Public adapter API, GET/HEAD and hidden/traversal rejection | Fastify requires explicit `dotfiles: 'ignore'`; alongside Swagger use `decorateReply: false` for the application static directory.                                                    |
| Server views        | EJS 5.0.1 and escaped template data                         | Other engines and frontend SSR are unverified.                                                                                                                                        |

These optional checks use independent ESM/CJS applications on Node 24.21.0,
Nx 24.0.1 and Yarn 4.19.0 with Nest 12.7.3. Fastify additionally uses
`@fastify/static` 10.1.11, `@fastify/multipart` 10.1.8 and `@fastify/view` 12.0.1.
Its native upload interceptor registers multipart automatically. Optional-feature
composition in native members, with Observe/Rspack, or in other runtime lanes
remains unverified. No optional-feature generator presets are provided.

To configure the option, use Nx generator defaults in `nx.json`:

```json
{
  "generators": {
    "@anarchitects/nest:application": { "platform": "node" }
  }
}
```

Explicit command options take precedence over Nx's applicable project defaults,
then workspace defaults. Fully qualified generator keys take precedence over
nested collection keys at each level. Direct programmatic calls use their
supplied options. To return to native generation, remove the applicable platform
default; there is no per-command reset value. Explicit `--platform=express`
overrides a configured Node or Fastify generator default and still generates
an explicit adapter. Independent applications also accept `--platform=fastify`
or a Fastify application-generator default; explicit options override configured
Node or Express defaults.
Inference plugin options, `targetDefaults` and `nest-cli.json` do not select an
HTTP platform.

### Native sub-apps

Use `sub-app` (alias **`app`**) to add an application inside an existing Nest owner:

```sh
yarn nx g @anarchitects/nest:sub-app worker --project=api
yarn nx show project api-worker
yarn nx run api-worker:compile
yarn nx run api-worker:serve
```

These commands assume the quick start's custom target names. Nest may convert the
original standalone application into a native monorepo; its application member
then becomes `api-api`. Members share the owner's package, Nest configuration,
and tooling. New member Nx names are `<owner>-<member>`; existing explicit names
are preserved. Native `sub-app` and `library --project` accept `--no-spec`
to omit tests for the new member. By default, sub-app generation follows the
owner's test runner. `app` is **not** an alias for independent `application` generation.

### Explicit HTTP sub-apps

```sh
yarn nx g @anarchitects/nest:sub-app worker --project=api --platform=node --dry-run
yarn nx g @anarchitects/nest:sub-app worker --project=api --platform=node
yarn nx g @anarchitects/nest:app web --project=api --platform=express
yarn nx g @anarchitects/nest:sub-app fast-worker --project=api --platform=fastify
```

To add a Node member to an existing Express app, install a matching set of
common, core, testing and Express on a stable Nest 12 release from 12.3 onward.
Run the `sub-app` command above with `--platform=node`. The generator adds
`@nestjs/platform-node` at the owner's installed version if undeclared. It leaves
the Express app on Express. Install the new dependency yourself if you used
`--skipInstall`.

All three selections follow the [HTTP host rules](#installation). Members also
require testing and a stable v12 CLI. Declare the selected adapter in the owner's
runtime dependencies if it is already present. Existing compatible ranges stay
intact. A different root install cannot override a nested host. Missing declared
packages, mixed versions and unmet peers stop generation before files change,
including with `--skipInstall`. The generator never upgrades an existing owner.

Original Node/Express/Fastify/custom bootstrap and HTTP-test bytes are preserved,
including when native conversion relocates them. Shared dependencies remain.
Custom integration behavior still needs its own tests; preservation is not
certification of arbitrary custom code. Observe in the original application is
preserved; native sub-app generation does not expose an Observe option.
Fastify members use `NestFastifyApplication` and await Fastify readiness in their
generated HTTP tests. Additional Fastify members reuse a compatible installed
adapter without duplicating or replacing its dependency declaration. Optional
multipart, static/view, Swagger and schema integrations remain separate choices.

Supported locations use the native `apps/<name>` layout. Custom rootDir/path
containers and path-qualified names are rejected: the audited native compiler and
start templates hard-code `apps` output paths and two-level relative paths. Duplicate member names
are rejected without changes. Tooling setup and source generation are committed
together only after all steps succeed.

Omission retains native member behavior, even in an explicitly selected owner.
To configure a platform for future members, use the canonical Nx generator key
`@anarchitects/nest:sub-app` (also used by the `app` alias). The same precedence
and reset rules as independent applications apply. `--project` selects the Nest
owner; it does not change which invocation project supplies Nx generator defaults.
The invocation project's defaults come from Nx's working-directory context.
Defaults for `@anarchitects/nest:application` are not inherited by `sub-app`.

## Choose a library model

Supply **exactly one** of `--project` or `--directory` to `library`/`lib`.

|                        | Native Nest CLI library                       | Nx-native Nest library                                                                  |
| ---------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------- |
| Command selector       | `--project=api`                               | `--directory=libs/users`                                                                |
| Ownership              | Member of the existing Nest owner             | Independent Nx project and package                                                      |
| Package manifest       | Shares the owner's manifest                   | Own manifest and framework dependencies                                                 |
| Workspace registration | No separate package-manager workspace         | Registered as a workspace package                                                       |
| Nest configuration     | Entry in the owner's `nest-cli.json`          | No `nest-cli.json` membership                                                           |
| Build/tooling          | Owner's native compiler and test/lint tools   | Source-only; consumer chooses compilation/test/lint tooling                             |
| Choose when            | Code belongs inside one native Nest workspace | Code needs an independent package identity and dependency edges across the Nx workspace |

### Native Nest CLI library

```sh
yarn nx g @anarchitects/nest:library internal --project=api
yarn nx g @anarchitects/nest:service cache --project=api-internal
yarn nx run api-internal:compile
```

Nest creates `packages/api/libs/internal` by default and registers the library in
`packages/api/nest-cli.json`. Use native `--rootDir`, `--path`, or `--prefix` to
customize its layout/import alias. Paths are relative to the owner. Extra directory
depth may require adjusting the member's relative TypeScript config inheritance.
Libraries have a build target and no start target. Test/lint tasks remain on the owner.

### Independent Nx-native Nest library

```sh
yarn nx g @anarchitects/nest:library users --directory=libs/users
yarn nx g @anarchitects/nest:service audit --project=users
yarn nx g @anarchitects/nest:resource users --project=users --type=rest --crud
```

This creates a private TypeScript package with `package.json`, `project.json`,
local TypeScript configuration, `src/index.ts`, and a Nest module. The package
and Nx project name are the same. Scoped identities also work:

```sh
yarn nx g @anarchitects/nest:lib @acme/support --directory=libs/support
yarn nx g @anarchitects/nest:service tickets --project=@acme/support
```

The package owns `@nestjs/common`, `reflect-metadata`, and `rxjs`. Additional
native resource dependencies belong to that package, not the workspace root.
Names and destinations must be available; repeating library creation does not
update an existing library. `--rootDir`, `--path`, and `--prefix` are native-library
options and cannot be combined with `--directory`.

The initial package is **ESM and source-only**, with exports pointing to
`src/index.ts`. It is not a precompiled Node package or a publishing setup, and
has no generated build, start, test, or lint target. Use TypeScript-aware consumer
tooling as shown below. Other installed Nx plugins may infer their own tasks.

A same-name resource can be generated into the initial module. When both native
classes are named `UsersModule`, the import is aliased to avoid a compilation
collision; their exported names remain unchanged. If registration is ambiguous,
use `--skipImport` and register the resource module yourself.

### Existing publishable libraries

Adopt the workspace containing the library; do not rerun a library generator over
the package. For example, an existing standalone library can keep this manifest
fragment, merged with its own dependencies, exports and build configuration:

```json
{
  "peerDependencies": {
    "@nestjs/common": "^11 || ^12",
    "@nestjs/core": "^11 || ^12"
  },
  "devDependencies": {
    "@nestjs/cli": "12.0.0",
    "@nestjs/common": "12.1.2",
    "@nestjs/core": "12.1.2"
  }
}
```

The peers describe the library's verified consumer compatibility. The development
dependencies select this workspace's stable Nest 12 host. In a mixed monorepo,
the application owns its stable v12 runtime dependencies and the library retains
its own peer declarations. Install them normally before adding the plugin:

```sh
yarn install
yarn nx add @anarchitects/nest
yarn nx g @anarchitects/nest:init --dry-run
yarn nx g @anarchitects/nest:init
yarn nx show project @acme/shared
yarn nx run @acme/shared:build
```

Replace `@acme/shared` with the existing Nx project name. If the plugin is already
installed, use the `init` commands directly. Successful initialization adds its
inference registration; repeating it preserves that registration and existing
options. A dry run writes nothing. Use the README bundled with your installed
plugin version: an older release may reject broader library peers. Update the
tooling to a release supporting this adoption flow instead of narrowing verified
library compatibility merely to pass initialization.

Keep an existing library's build and release targets, package exports, module
formats, declarations and output directories. `init` can register native Nest
inference alongside `@nx/js:tsc` or custom library builds; it does not convert
those libraries into native Nest members or source-only packages. A library
without `nest-cli.json` or native membership receives no Nest build/start target.

Declare the library dependency in the consuming application's package and import
its public entry points. For a precompiled library, its build must run before
the application compiles. The default inferred `build` target uses `^build`.
If you use `compile` for Nest while libraries retain `build`, merge this into
the consuming application's (or native member's) `project.json`:

```json
{
  "targets": {
    "compile": { "dependsOn": ["^build"] }
  }
}
```

Preserve any other required prerequisites. Inspect the resolved target with
`yarn nx show project <app>` and its task graph with
`yarn nx run <app>:compile --graph`. Keep dependency source/configuration inputs
and all library outputs declared so Nx can invalidate and restore artifacts.
The library owns its supported import/require exports and matching declarations;
Nest adoption does not add module formats or secondary entry points.

Keep Nx and this plugin as development tooling. A packed library must resolve
through its authored JavaScript and declaration exports in a consumer that has
no Nx installation. A generated source-only library instead needs the consuming
compiler to handle its TypeScript and decorators; initializing the plugin does
not turn either model into the other.

### Adoption boundaries

Initialization does not upgrade a Nest 11 application, migrate legacy application
code, or select a different HTTP adapter. Upgrade and validate the host separately
before adoption. Native Nest scaffolding owns new framework code; an existing
application keeps its bootstrap and platform dependencies. Explicit Fastify
selection creates new applications or members; initialization and configuration
do not migrate existing apps. Keep existing Fastify setup under the application's
own configuration and test it separately.

## Generator reference

Run `yarn nx g @anarchitects/nest:<generator> --help` for its complete option list.
All framework scaffolding follows stable NestJS 12 conventions.

| Generator                       | Alias    | Purpose                                                     |
| ------------------------------- | -------- | ----------------------------------------------------------- |
| `init`                          | —        | Validate Nest versions and register inference.              |
| `e2e-project`                   | —        | Add a sibling HTTP suite for an independent Nest app.       |
| `check-ownership-configuration` | —        | Configure a workspace-wide check on one existing project.   |
| `application`                   | —        | Independent Nest application/package.                       |
| `sub-app`                       | `app`    | Application member of a native Nest owner.                  |
| `library`                       | `lib`    | Native member or independent Nx-native library.             |
| `configuration`                 | `config` | Add native Nest CLI configuration to an existing project.   |
| `resource`                      | `res`    | Transport-specific resource and optional CRUD entry points. |
| `class`                         | `cl`     | Class.                                                      |
| `interface`                     | `itf`    | TypeScript interface.                                       |
| `module`                        | `mo`     | Nest module.                                                |
| `provider`                      | `pr`     | Provider.                                                   |
| `service`                       | `s`      | Injectable service.                                         |
| `controller`                    | `co`     | Controller.                                                 |
| `decorator`                     | `d`      | Reflector decorator.                                        |
| `filter`                        | `f`      | Exception filter.                                           |
| `gateway`                       | `ga`     | WebSocket gateway.                                          |
| `guard`                         | `gu`     | Guard.                                                      |
| `interceptor`                   | `itc`    | Interceptor.                                                |
| `middleware`                    | `mi`     | Middleware.                                                 |
| `pipe`                          | `pi`     | Pipe.                                                       |
| `resolver`                      | `r`      | GraphQL resolver.                                           |

### Select the destination

For artifacts and resources, `--project` selects an **existing Nx project**:

```sh
yarn nx g @anarchitects/nest:controller health --project=api
yarn nx g @anarchitects/nest:service users --project=api-worker
yarn nx g @anarchitects/nest:service cache --project=api --nestProject=internal
yarn nx g @anarchitects/nest:guard access --project=users --spec=false
```

`--nestProject` selects a native member by its key in the chosen owner's
`nest-cli.json`. It is optional when selecting that member's Nx project directly;
it does not apply to independent Nx-native libraries. Without `--project`,
selection prefers the root Nest owner, then a single nested owner. Ambiguous
workspaces require an explicit project. Independent Nx-native libraries always
require their project name.

Artifact `--path` is relative to the selected source root. An explicit
`--sourceRoot` is package/owner-relative; for an Nx-native library it must stay
inside that library's configured source root. Native defaults for language,
layout, specs, and suffixes follow the selected project and its Nest configuration
where present. Use `--flat`, `--spec`, `--specFileSuffix`, `--skipImport`, and
`--format` only on generators that expose them. Guards, filters, interceptors,
middleware, and pipes are not automatically bound to routes or the application.

Application, sub-app, library, resource, and artifact generators support
`--skipInstall`. `init` and `configuration` do not install dependencies.
Nx's `--dry-run` is available for previewing generator changes. Framework/package
upgrades are separate maintenance work; there is no `upgrade`/`update` generator.

### Resources and transports

```sh
yarn nx g @anarchitects/nest:resource orders --project=api --type=rest --crud
yarn nx g @anarchitects/nest:res messages --project=users --type=microservice --crud=false
```

| `--type`               | Native resource style           |
| ---------------------- | ------------------------------- |
| `rest`                 | HTTP REST controllers; default. |
| `graphql-code-first`   | Decorator-based GraphQL schema. |
| `graphql-schema-first` | Schema-first GraphQL.           |
| `microservice`         | Message-pattern handlers.       |
| `ws`                   | WebSocket gateways.             |

`--crud=true` is the default; `--crud=false` generates the smaller resource shape.
`--spec=false` omits generated tests, `--flat` places files directly in the selected
location, and `--skipImport` leaves module registration to you. Resource dependency
changes, such as mapped types, are installed in the owning package. Transport
packages and runtime configuration remain your responsibility unless the native
schematic adds them. Generating GraphQL or WebSocket source alone does not configure
a working server for those transports.

## Workspace and TypeScript integration

Independent applications and libraries are registered only when an existing
workspace entry or glob does not already cover their directory:

| Workspace      | Registration                                                     |
| -------------- | ---------------------------------------------------------------- |
| npm, Yarn, Bun | Root `package.json` workspaces; Yarn's object form is preserved. |
| pnpm           | `pnpm-workspace.yaml` packages.                                  |

Explicit exclusions are respected and reported rather than silently removed.
Existing hoisting policies and unrelated settings are preserved. The containing
workspace's package-manager declaration and lockfile take precedence over a
new application's package-manager preference.

Nx-native libraries follow the active supported TypeScript model:

- **Project references:** an empty root solution with references (or an empty
  solution extending a composite/declaration-enabled `tsconfig.base.json`) gains
  a library reference. No path aliases are added. Existing Nx TypeScript sync
  tooling can maintain dependency references as imports are introduced.
- **Path aliases:** an existing `tsconfig.base.json` paths map gains the library's
  package-name entry. Existing mappings and compiler policy are preserved.
- **Neither model:** the library keeps local configuration; no root linking model
  is invented.

Nest-specific compiler options stay local to the library. Generating Nest code
does not rewrite unrelated Angular project/compiler configuration. For example,
`apps/web` and `libs/contracts` can coexist with `libs/users`, `packages/api`, and
`packages/api/libs/internal`. Keep browser-safe contracts in the shared package;
do not import server-side Nest modules into Angular.

Consumers must declare workspace dependencies explicitly. Generators do not infer
which applications should consume a new library:

```sh
yarn workspace api add users@workspace:*
```

Use your package manager's workspace dependency syntax. Nx derives graph edges
from ordinary package/import metadata. For project-reference workspaces with Nx's
TypeScript sync integration, run `yarn nx sync` after introducing imports.

## Consume an Nx-native library from an application

This ESM/Yarn example extends the quick start's `packages/api` application and
uses an independent library at `libs/users`. In a fresh workspace, generate it:

```sh
yarn nx g @anarchitects/nest:library users --directory=libs/users
yarn nx g @anarchitects/nest:resource users --project=users --type=rest --crud
yarn workspace api add users@workspace:*
```

If you already created `users`, reuse it. Import its entrypoint in
`packages/api/src/app.module.ts` and add it to the existing module imports:

```ts
import { UsersModule } from 'users';

// In the existing @Module metadata:
// imports: [UsersModule],
```

Do not register this library in the application's `nest-cli.json`. Its TypeScript
and decorators must be compiled by the consumer. Plain Node execution and leaving
this source package external in the application bundle are not supported.

### Bundle the library with Nest's Rspack builder

```sh
yarn workspace api add -D @rspack/core@2.1.10 webpack-node-externals@3.0.0 tsconfig-paths-webpack-plugin@4.2.0
```

Merge this into `packages/api/nest-cli.json`'s `compilerOptions`:

```json
{
  "builder": {
    "type": "rspack",
    "options": { "configPath": "rspack.config.cjs" }
  }
}
```

Create `packages/api/rspack.config.cjs`, or merge equivalent behavior into an
existing custom configuration:

```js
const { builtinModules } = require('node:module');
const { resolve } = require('node:path');
const nodeExternals = require('webpack-node-externals');

module.exports = (options) => ({
  ...options,
  externals: [
    nodeExternals({
      modulesDir: resolve(__dirname, 'node_modules'),
      additionalModuleDirs: [resolve(__dirname, '../../node_modules')],
      allowlist: ['users'],
      importType: 'module',
    }),
    ({ request }, callback) => {
      const bare = request?.replace(/^node:/, '');
      return bare && builtinModules.includes(bare)
        ? callback(null, 'module ' + request)
        : callback();
    },
  ],
});
```

This replaces the default externalizer so the source package is bundled while
installed framework packages remain external. Add every source-only dependency,
including transitive shared packages, to the allowlist. Adjust module directories
for other layouts. Nest's ESM Rspack configuration supplies TypeScript compilation,
decorator metadata, and resolution of relative `.js` imports to TypeScript source.
A separate library build is not required for this consumption model.

### Test imported Nest modules

Vitest must retain Nest decorator metadata when compiling application and library
source. Install the transform in the application:

```sh
yarn workspace api add -D @swc/core@1.16.13 unplugin-swc@2.0.0
```

For a standalone application, use this `packages/api/vitest.config.ts`, preserving
any additional plugins or settings you already use:

```ts
import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

export default defineConfig({
  plugins: [
    swc.vite({
      tsconfigFile: false,
      swcrc: false,
      module: { type: 'es6' },
      jsc: {
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
  ],
  test: { globals: true, environment: 'node', include: ['src/**/*.spec.ts'] },
});
```

Apply the same transform to a separate Vitest HTTP-test config if it imports
these modules. Library-owned tests likewise need their own test tooling and
Nest testing dependencies; the library generator does not install a test runner.

```sh
yarn nx run api:test
yarn nx run api:compile
yarn nx run api:serve
```

`GET /users` now executes the library's resource. `yarn nx graph` shows
`api → users`; library source changes invalidate the inferred application build.
For a scoped library, use its full package name consistently in dependencies,
imports, and the Rspack allowlist. This recipe covers source consumption, not
precompiled publication or default CJS/Jest consumption of source-only packages.

## Testing, linting, and build tools

Build/start delegate to the Nest CLI and its configured builder. Test/lint tasks
come from package scripts or the appropriate Nx integrations (`@nx/jest`,
`@nx/vitest`, `@nx/eslint`, or your chosen tools), not Nest build/start inference.
Continue to orchestrate them with Nx:

```sh
yarn nx run-many -p api -t compile,test,lint
```

Generated ESM applications retain Nest's Vitest conventions; CJS uses Jest.
When generating native members, the plugin completes the native Rspack setup
for hoisted dependencies, configures Nest-compatible Vitest/SWC integration for
ESM owners, and expands the native default Oxlint scope to include members, including custom
member roots. When native conversion adds the forked TypeScript checker, the
plugin supplies its missing Webpack peer while preserving existing declarations;
Nest still selects Rspack as the compiler.
Custom configurations remain yours to maintain. Tests/lint normally run on the
owner (`api:test`, `api:lint`), while member builds/servers use member Nx names.

## Troubleshooting

### HTTP generation

| Symptom                                                               | What to check                                                                                                                                                                                          |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `platform` is unknown or the generated output differs from this guide | Use the README bundled with your installed plugin version. Upgrade the plugin if it does not provide the option you need.                                                                              |
| A member's host is rejected                                           | Check the [adapter minimum](#installation), installed versions and peers in the declaring owner. Align the runtime and reinstall before retrying.                                                      |
| Explicit platform rejects a template or location                      | Use full TypeScript templates and native `apps/<name>` members; JavaScript, minimal applications and custom member path/rootDir layouts are outside this contract.                                     |
| An unexpected adapter is selected                                     | Check explicit options, the invocation project's defaults, then workspace defaults. Use canonical `sub-app` defaults for `app`; the owner's existing adapter does not select the new member's adapter. |
| CJS Jest fails on Node 22                                             | Use a verified Node 24/26 lane for generated Jest, or use ESM/Vitest. Node 22 CJS runtime coverage does not include Jest.                                                                              |

### Published-library initialization failures

Read the diagnostic's manifest path and dependency section first. A root Nest 12
installation cannot prove compatibility for a nested package that resolves a
different framework version. Preflight rejection leaves configuration unchanged;
correct the reported declaration or install and rerun the dry run.

| Diagnostic or situation                                                                                    | Action                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A host dependency selects `^11 \|\| ^12`                                                                   | Select stable v12 in the application's dependencies or the standalone library's development dependencies. Broader compatibility belongs in library peers.                             |
| A library peer excludes the installed host, includes other majors, is open-ended, or includes a prerelease | Verify the library's actual compatibility. Use a compatible library/host combination; do not assert a peer range that its artifact does not support.                                  |
| Installed version conflicts with the declaration, including a nested v11 install                           | Align the declaring package's host dependencies, install them normally, and check its actual resolution. Root hoisting must not hide an older nested install.                         |
| No installed package can be resolved, or installed metadata cannot be read                                 | Repair the workspace's node-modules installation and lockfile using its package manager. Parent/global installations and Yarn PnP do not supply supported evidence for broader peers. |
| CLI is missing or declared only as a peer                                                                  | Add a stable v12 CLI development dependency to the workspace or Nest owner and install it before initialization.                                                                      |

An optional framework dependency may be absent, but explicitly declared library
peers and the CLI need installed evidence. Accepting dual-major peers on a Nest 12
host does not establish Nest 11 runtime compatibility; library authors must test
each major they advertise. Do not force an install or edit installed metadata to
bypass these diagnostics.

### Project and task setup

| Symptom                                                 | What to check                                                                                                                                                                                                                      |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project is missing from Nx                              | Register the plugin with `init`; ensure `nest-cli.json` has sibling project/package metadata and is not excluded. Inspect `yarn nx show projects`. A standalone Nx-native library intentionally has no Nest build/start inference. |
| Ambiguous generator selection                           | Pass the Nx project name with `--project`. Use `--nestProject` only to select a native member within an owner.                                                                                                                     |
| Library selector error                                  | Use exactly one of `--project=<owner>` for a native member or `--directory=<destination>` for a new independent package. Neither selector is implicit for library creation.                                                        |
| Package is not linked                                   | Check workspace entries/exclusions and the dependency in the consuming manifest. Existing globs are sufficient; explicit exclusions must be changed by you. Adopted packages need explicit workspace registration.                 |
| Dependencies are missing after generation               | If you used `--skipInstall`, run the containing workspace's install command. Otherwise resolve the reported install error; generated files may already have been written.                                                          |
| Build never restores from cache                         | A same-named package script or explicit target may override inference. Use distinct `compile`/`serve` names and inspect `yarn nx show project api`.                                                                                |
| Node cannot load a library's TypeScript/decorators      | Bundle the source-only workspace package with a TypeScript-aware compiler; see the consumption recipe.                                                                                                                             |
| A gateway/resolver cannot resolve its framework package | Install and configure the chosen transport in the owning package; scaffolding does not imply transport setup.                                                                                                                      |
| Native member is addressed incorrectly                  | `api-internal` is an Nx name; `internal` is a Nest member key used with `--project=api --nestProject=internal`. Independent `users` needs only `--project=users`.                                                                  |

### Verified HTTP consumer combinations

The [packed HTTP matrix](https://github.com/anarchitects/anarchitecture-plugins/blob/main/docs/guides/nest-http-consumer-matrix.md) records
exact Node/Nx/TypeScript/package-manager combinations, resolved dependency versions
and exclusions. All three adapters have real independent/member HTTP coverage.
Native CommonJS Jest tests require Node 24.9 or newer to load Nest's ESM packages;
Node 22 CommonJS build/start/lint is covered, but its generated Jest workflow is
explicitly unsupported. ESM Vitest is covered on Node 22, 24 and 26.

### CommonJS Jest with Yarn hoisting

Native CJS scripts refer to local `node_modules/jest/bin/jest.js`. With default
Yarn hoisting, Jest may live at the workspace root instead. Keep hoisting and use
Yarn's binary resolution from the project directory through Nx (POSIX shells):

```sh
NODE_OPTIONS=--experimental-vm-modules yarn nx exec --projects=legacy-api -- yarn jest --runInBand
NODE_OPTIONS=--experimental-vm-modules yarn nx exec --projects=legacy-api -- yarn jest --config ./test/jest-e2e.json --runInBand
```

Alternatively merge `"installConfig": { "hoistingLimits": "workspaces" }` into
that application's `package.json` and run `yarn install`. Native scripts then
resolve their local Jest installation. Neither policy is imposed on other packages.

The native schematic emits `void bootstrap();` for CJS sub-apps, so
fresh members pass the native floating-promise rule. Older generated code may
still need `void bootstrap();` or an explicit startup error handler.
For a custom Vitest config that cannot be updated automatically, configure SWC
and include the native members in your test scope explicitly.

## Documentation and contribution

- [Nest documentation](https://docs.nestjs.com/)
- [Nx documentation](https://nx.dev/docs)
- [Source and contributions](https://github.com/anarchitects/anarchitecture-plugins)

The package is MIT-licensed. Its integration keeps framework behavior with Nest
and workspace orchestration with Nx.
