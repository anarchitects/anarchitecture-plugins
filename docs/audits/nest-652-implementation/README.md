# Packed Nest application ESLint verification

On 8 December 2026 the public application, sub-app and library generators ran
from a cleanly compiled local tarball. The package retained the manifest
version 0.1.2 for this experiment. Distinguish the candidate by its integrity,
`sha512-UBuZHPZOAVIQbmwGM+0tuQ6tgKRiPpMwHhGl7UlmOE0idM0OxYFwvE8AH2xU0B9/eyaEv4ntgrNmsoDZGaGWsQ==`.
The archive contained 184 entries including the compiled generator, option schema,
README, types and license. No new package version was allocated.
[Implementation authority and acceptance](https://github.com/anarchitects/anarchitecture-plugins/issues/652)
· [Selection proof and control](../nest-652-selection/README.md)

## Consumer runs

All workspaces used macOS 27.2.1 arm64, Node 24.22.3, Yarn 4.19.0 with
node-modules linking, Nx/devkit 24.1.0, installed root Nest CLI 12.0.13,
framework 12.5.0, generator schematics 12.0.13 and TypeScript 6.0.3.
The local Nx cache was enabled with the daemon and Nx Cloud disabled.
Yarn reported peer warnings during successful installs.

| Starting workspace                                         | Public generator and resulting ownership                                                                                                                                                                                                                                    | Observed evidence                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean, no ESLint integration                               | In two fresh workspaces, select ESLint for the first ESM or CommonJS app under `apps/product`. Standard Nx setup fetched `@nx/eslint@24.1.0`, added dependencies, registered inference and generated root and app flat configs. Generate the opposite module format second. | First app ran after a single public generation command. The second reused the root config. Each `nx lint` ran `eslint .` in the app, passed, hit cache 1/1 on repeat, and failed on a new debugger statement. Nx’s ranges resolved ESLint 10.16.0 and typescript-eslint 8.75.0.                                         |
| Clean config, generator installed                          | Preview then generate with `--skipInstall` and inspect the generated root and app configs. Install the newly declared dependencies with Yarn before executing lint.                                                                                                         | Preview changed zero consumer files. Real generation left the lockfile unchanged. Both operations made zero observed install attempts. Both apps linted after installation.                                                                                                                                             |
| Existing root MJS policy                                   | ESLint 10.9.1, typescript-eslint 8.74.0, workspace cwd, `targetDefaults.lint.inputs` extended with the imported rule helper. Generate independent ESM and CommonJS apps.                                                                                                    | No local configs. Consumer root manifest, config, helper, registration, existing source and lockfile stayed byte-identical across generation. Each `eslint apps/product/<name>` passed with a fixed debugger statement and severity off, hit cache 1/1, then executed and failed when only the helper changed to error. |
| Existing JS or CJS flat config and scoped `quality` target | Use an explicit generator default for one app and CLI selection for another. Include `apps/product/**/*`, exclude one sibling, and declare the external rule helper and TypeScript declaration on `targetDefaults.quality.inputs`.                                          | Both registrations inferred `quality` with workspace cwd. Cold and cached results, helper-only failure, declaration-only type-aware failure, ancestor-config-only failure and source edit were observed for each config. An excluded destination failed before file changes.                                            |

The custom policy enabled `@typescript-eslint/no-floating-promises` with project
service, prohibited `node:fs` via `no-restricted-imports`, selected source,
tests, tool scripts and a project config file, and ignored `dist`. Changing an
imported declaration from `void` to `Promise<void>` made the unchanged call
fail on ordinary lint. Real violations failed in each selected scope. The
ignored output passed. After a successful check with a fixable `prefer-const`
warning, `nx run <app>:quality --fix` executed and rewrote the source.
ESLint print-config on the CommonJS fixture resolved the shared severity
to 0 and 2 as the helper changed. Consumers own the applicable rule set
and inputs. Imported npm policy packages, other package managers and other
Nx versions need their own evidence.

## Preservation and failure controls

- Comparing identical destinations with the unmodified main generator control,
  both native fallback and explicit native overriding an ESLint default matched
  all 18 app files byte for byte. Explicit ESLint and an ESLint generator default
  each differed on exactly `.oxlintrc.json`, `package.json` and `project.json`
  in configured workspaces.
- Both clean consumers with missing `@nx/eslint` diagnosed preview and real
  `--skipInstall` before staging. Full consumer-file snapshots including the
  lockfile matched. A subprocess sentinel observed zero install attempts.
  Available-package previews showed the generated paths without committing them.
- Library-member and sub-app requests on marked owners rejected before changing
  consumer files. Standalone library generation has its separate existing route.
  Missing registration with an existing config, explicit Oxlint additions,
  JavaScript selection and an excluded scope produced diagnostics.
- The generator tests compare the caller Tree and pending changes before and
  after rejection, including a target-name collision with a fresh native script.
  They also check unfamiliar scaffold content and preservation of other metadata.

## Repeating the checks

Install the packed tarball in a disposable Yarn workspace on the versions above.
Use the package README’s ESLint quick start. Repeat with `--type=cjs` in another
clean workspace, then generate a second app with the opposite module format.
Inspect the target with `yarn nx show project <name> --json`, run ordinary lint
twice and add a debugger statement without clearing cache. For configured reuse,
start with the [shared-policy fixture and cache control](../../guides/nest-eslint-preview-proof.md).
Declare helper and type inputs on the effective target name. Keep the violating
source fixed while changing a single input between ordinary runs.

This evidence covers new independent full TypeScript apps and the plugin's
member safeguard. Issue #652 remains open for review and acceptance of the
implementation. Versioning and publication follow the repository release process.
