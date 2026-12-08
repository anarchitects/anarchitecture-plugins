# Nx ESLint preview and skip-install on Nx 24.1.0

Johan accepted a narrow exception for explicit ESLint selection in a clean workspace.
When Nx cannot load the matching `@nx/eslint` package, preview may stop with a
diagnostic before staging any consumer changes. Normal generation can install
the integration. The configured path continues to reuse applicable consumer policy.
[Capability proposal and earlier ESM/CommonJS lint and cache comparison](https://github.com/anarchitects/anarchitecture-plugins/issues/652)

## Observations

| Fixture and invocation                                                   | Result                                                                  | Consumer-file changes | Package-manager install attempts |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------- | --------------------- | -------------------------------- |
| Missing package, public dry run                                          | Nx refused preview while resolving the generator                        | 0                     | 0                                |
| Missing package, real skip-install, suppress final callback only         | Fixture intercepted the temporary Yarn add before execution             | 0                     | 1                                |
| Missing package, skip-install with a resolution check before composition | Fixture rejected before staging                                         | 0                     | 0                                |
| Package available, no ESLint policy, dry run                             | Preview included the app, ESLint registration and standard flat configs | 0                     | 0                                |
| Package available, no ESLint policy, real skip-install                   | Generated app, root and app flat configs, manifest and registration     | 21                    | 0                                |
| Configured shared ESLint, dry run                                        | Preview listed app changes                                              | 0                     | 0                                |
| Configured shared ESLint, real skip-install                              | Generated app, reused shared config and registration                    | 17                    | 0                                |

All seven invocations preserved the workspace lockfile byte for byte. The two
successful skip-install runs left dependency installation to the consumer.
In the configured workspace, the root manifest, Nx registration, ESLint config
and imported rule helper also matched their original bytes.

## How to repeat the checks

1. Use disposable Yarn 4.19.0 node-modules consumers with Node 24.22.3, Nx and
   devkit 24.1.0, TypeScript 6.0.3 and the installed Nest plugin 0.1.2. The run
   used macOS 27.2.1 arm64, local Nx execution, disabled daemon and no Nx Cloud.
   Prepare a workspace without Nx ESLint, one with the 24.1.0 package installed
   but no config/registration, and one with the shared flat config, helper and
   registration described in #652.
2. Use a disposable Nx generator to stage an independent ESM app at
   `apps/product/preview-api` with the native application generator and skip its
   install. Model the accepted fresh Oxlint omission. In setup mode call
   `ensurePackage('@nx/eslint', '24.1.0')` before staging the app, then call its
   `lintProjectGenerator` with the new project name, file patterns
   `['{projectRoot}']` and `skipFormat: true`. Under skip-install, discard the
   returned callback. In configured reuse mode leave ESLint setup untouched.
3. Disable package-manager networking. Instrument the synchronous package-manager
   commands Nx devkit uses, recording the command and working directory and
   stopping any install before execution. Hash workspace files before and after
   each invocation, including the lockfile. Exclude dependency trees and internal
   Nx, Yarn and Git state from the file count.
4. Run each mode with `--dry-run --skipInstall` and then with `--skipInstall`.
   Inspect preview paths, command traces and file hashes. For the missing-package
   control, try resolving the package before entering the generator, then repeat
   with the unguarded upstream call. The latter attempted
   `yarn add -D @nx/eslint@24.1.0` in Nx's temporary install directory before
   any workspace install callback existed.

## Implementation boundary

Re-run the missing-package preview against a released Nx version when its devkit
changes package resolution or its ESLint generator changes preview behavior.
If the upstream generator previews the expected app and ESLint setup with zero
consumer-file changes and zero installs, use that released path and retire the
version-specific diagnostic for that lane.

The missing-package preview diagnostic is accepted for the tested lane. Under real skip-install,
the proposed behavior for a missing integration is to reject before staging,
explain that the matching generator package is required, and keep normal
one-step setup available when installation is permitted. This additional
skip-install behavior needs capability-owner acceptance. A temporary install
would violate the existing no-install contract. The two paths with an available
package can proceed independently. Verify the diagnostic, pre-mutation rejection
and install behavior again through the eventual packed public generator.
[Upstream resolution and temporary installation](https://github.com/nrwl/nx/blob/24.1.0/packages/devkit/src/utils/package-json.ts#L847-L872)
