# Published Nest generator compatibility

19 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [Capability matrix](../../guides/nest-nx-workspace-integration.md#published-capability-assessment--9-december-2026) · C12–C15, S01/S04/S13

**Keep the collection name and generator name together when reviewing a caller.**
`@nx/nest:app` creates an independent application. `@anarchitects/nest:app`
adds a member to a Nest owner. Changing just the package name can change which
project owns the source, dependencies and build. An owner conversion can also
relocate the original application.

The two releases declare 18 generator names in common. **17 bind the first
positional argument to different options.** The exception is `init`, which
takes no positional argument and performs different setup in each package.
These are findings from the published archives. No generator was executed for
this review.

## What to preserve in a caller

| Caller intent                 | `@nx/nest` 24.1.1                                                                                          | `@anarchitects/nest` 0.2.0                                                                                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Independent app               | `application` or `app` takes the directory first. The name is optional.                                    | `application` takes the name first. Set the complete destination with `directory`.                                                                                              |
| Member of an existing owner   | No corresponding member generator.                                                                         | `sub-app` or `app` takes the member name. Select the owner with `project` when ambiguous. Keep defaults under `sub-app`.                                                        |
| Library                       | `library` or `lib` takes a directory. Options include `buildable`, `publishable` and `importPath`.         | `library` or `lib` takes a name. Choose exactly one of `project` for an owner member or `directory` for an independent source package. Preserve an existing publication setup.  |
| Resource or other source file | All 15 source generators take a path relative to the invocation directory.                                 | All 15 take a name. The Nx project, Nest member, path and source root have separate selectors.                                                                                  |
| Initialize tooling            | Hidden `init` (alias `ng-add`) checks framework support and can add tooling dependencies and format files. | `init` validates the Nest host and registers inference. It accepts custom build and start names. `configuration` (alias `config`) can add a missing Nest CLI config separately. |

The 15 source generators are class, controller, decorator, filter, gateway,
guard, interceptor, interface, middleware, module, pipe, provider, resolver,
resource and service. Only `app` and `lib` occur in both direct alias lists.
Only `lib` expands to the same name. The official collection also extends
`@nx/workspace`, whose 24.1.1 collection adds no conflicting alias here.

**Options need their own review.** Official application choices include
`formatter`, `linter` and separate unit and end-to-end runners. Native
`format` is a boolean for formatting generated files. The native application
schema selects ESM or CommonJS and optionally an HTTP adapter. It accepts
`native` or `eslint` for lint and `native` or `vitest` for unit tests.
The [shared Oxlint selector](../nest-660-shared-oxlint/README.md) is a later
packed candidate. A native scaffold using Oxlint and an explicit workspace
Oxlint selection are different cases.

## Which integration to reuse

- **C12/C14 · Nx CLI and generator defaults.** Inventory scripts, workspace and
  project defaults, working directory and owner selection before changing a
  call. Use the full generator name in the destination collection. Check the
  installed help, then preview and compare project identity, file destinations,
  configuration, inferred tasks and dependency changes. Preserve existing
  aliases. No new alias or automatic translation is proposed.
- **Programmatic callers.** The official package root exports generator
  functions. Its public application and library wrappers seed `useProjectJson`
  with true unless overridden. The CLI collection selects internal factories
  that derive the omitted option from TypeScript solution setup. Check whether
  Nx metadata lands in `project.json` or `package.json` before interchanging
  those calls. The Anarchitects root and `./plugin` expose inference hooks.
  Its generator collection does not imply matching root function exports.
- **C13 · Migration.** The official migration collection includes an optional
  Nest 11 to 12 upgrade. Neither archive supplies the [legacy lifecycle
  conversion](https://github.com/anarchitects/anarchitecture-plugins/issues/558).
  Preserve a checkpoint of sources, manifests, lock, workspace registration
  and project configuration. If adoption fails, restore those together and
  recheck the original graph and commands. The [adoption comparison](../nest-660-native-adoption/README.md)
  exercised that recovery on an existing owner.
- **C15 · Extension points.** The native release uses public `@nx/devkit`
  imports. Its optional integrations use `lintProjectGenerator` from
  `@nx/eslint` and `configurationGenerator` from `@nx/vitest/generators`.
  Both are exported in 24.1.1. Keep the public entry points. The official Nest
  package's use of `@nx/devkit/internal` and `@nx/js/internal` is specific to
  Nx's own implementation.

### Host compatibility and community listing

**Recommendation for owner review.** Keep the published host peers while the
plugin supports multiple Nx versions. The 0.2.0 manifest declares both `nx`
and `@nx/devkit` at `>=23.2.0 <25`. Nx's [plugin import guidance](https://nx.dev/docs/kb/migrate-nx-imports-to-devkit)
recommends a Devkit peer for published plugins. Its [community listing criteria](https://nx.dev/docs/kb/publish-plugin)
instead require a direct Devkit dependency and no direct Nx dependency or peer.
The current manifest misses both listing criteria. The [Nx 24 compatibility audit](../../migration/nx-24-compatibility.md)
explains why host resolution matters.

If listing becomes a delivery goal, compare a separately packed direct-Devkit
candidate with the released peer model on the supported floor and current
host. Record the actual Nx and Devkit paths and versions from the plugin,
exercise setup, inference, generation and rollback, and check a deliberately
incompatible host. Review any installation-contract change before release.
No change to the supported range or listing status follows from this audit.

## Archive checks and limits

All nine npm downloads matched registry SHA-512. Both Nest packages shipped a
README and MIT license, at `LICENSE` in Anarchitects and `dist/LICENSE` in Nx.
Every direct entry had a readable JSON schema and a corresponding JavaScript
factory file. File presence alone cannot establish that an export loads.

For replay, verify the [Nest and Nx core](../../guides/nest-upstream-convergence-review.md#published-packages)
and [Devkit](../nest-660-standalone-delivery/observations.json) SHA-256 values.
Read each archive's `package.json` and `generators.json`. Count direct keys
including hidden entries and compare aliases separately. Resolve each schema
and factory path relative to its collection, separating any named export
after `#`. Compare the required field and first argv binding on shared keys.
Check the export map, declarations, implementations and any migration paths.

| Additional npm archive                                                                              | SHA-256                                                            |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [@nx/workspace 24.1.1](https://registry.npmjs.org/@nx/workspace/-/workspace-24.1.1.tgz)             | `ed621c9b4e701b59e0724204441ed1bbc9e48a2ddead1b5711740228d88a4f55` |
| [@nx/eslint 24.1.1](https://registry.npmjs.org/@nx/eslint/-/eslint-24.1.1.tgz)                      | `397131f6da6a31f34ce96aa92d352875337b8383049f3a9eb856410e43bd0ac6` |
| [@nx/vitest 24.1.1](https://registry.npmjs.org/@nx/vitest/-/vitest-24.1.1.tgz)                      | `799673b62db8d58c46f3a098657c080e0de63701195a065a3076e9e95bd14762` |
| [@nx/eslint-plugin 24.1.1](https://registry.npmjs.org/@nx/eslint-plugin/-/eslint-plugin-24.1.1.tgz) | `beddca6237d0b29818944b7165255f92cdf7182ed9d4ae0897ea5108e2bd1382` |
| [@nx/conformance 24.1.1](https://registry.npmjs.org/@nx/conformance/-/conformance-24.1.1.tgz)       | `2229ba4a3762be07cbf491bf07595f527be0dcbeb7f5c827a44d5fae7283311b` |

The direct counts were 20 generators and 18 aliases in Anarchitects, 18
generators and three aliases in Nx. The [packed HTTP matrix](../../guides/nest-http-consumer-matrix.md)
exercised the native `app` alias and invocation-project defaults. The
[standalone comparison](../nest-660-standalone-delivery/README.md) exercised
the canonical application commands. The [installed S13 comparison](../nest-660-installed-generators/README.md)
checked all direct names and aliases through CLI help, generated representative
projects and tested missing prerequisites. Nx Console display, other peer
combinations and broader upgrades remain open.
