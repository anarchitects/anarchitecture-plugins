# Nest ESLint selection and member ownership on Nx 24.1.0

A disposable packed candidate based on Plugins `4786d55` exercised the public
application, sub-app and library generator entry points. The candidate added
a linter option, modeled the known Oxlint omission in a fresh destination and
read an explicit ownership marker before native member generation. The run
used Node 24.22.3, Yarn 4.19.0 with the node-modules linker, Nx/devkit/ESLint
integration 24.1.0, ESLint 10.9.1, typescript-eslint 8.74.0, TypeScript 6.0.3
and schematics 12.0.13 on macOS 27.2.1 arm64. Clean setup, preview and
skip-install have separate evidence. [#652](https://github.com/anarchitects/anarchitecture-plugins/issues/652) · [Preview proof](../../guides/nest-eslint-preview-proof.md)

## Selection at the public entry point

A root ESLint flat config and applicable registration were present throughout.
The fixture set the default under `nx.json.generators["@anarchitects/nest:application"]`.
Fresh apps used `apps/product/<name>`. Each CLI dry run left consumer files
unchanged. A second packed consumer generated apps at identical paths using
unmodified Plugins main for the byte comparison.

| CLI linter | Nx generator default | Module   | Effective ordinary Nx lint | Difference from main   |
| ---------- | -------------------- | -------- | -------------------------- | ---------------------- |
| Omitted    | Omitted              | ESM      | Native Oxlint script       | All 18 files identical |
| `eslint`   | Omitted              | CommonJS | Inferred workspace ESLint  | Three paths differ     |
| Omitted    | `eslint`             | ESM      | Inferred workspace ESLint  | Three paths differ     |
| `native`   | `eslint`             | CommonJS | Native Oxlint script       | All 18 files identical |

For the ESLint apps, the three differences were the omitted `.oxlintrc.json`,
the package manifest and the Nx project manifest. The package manifest removed the
fresh lint script, its entry in `nx.includedScripts`, and the two scaffold-added
Oxlint dependencies. The Nx project manifest gained the marker below. All other
generated files matched, including Nest source, configuration and compiler inputs.

## Member safeguard

The accepted marker is `project.json` metadata on the independent app:

```json
{ "metadata": { "@anarchitects/nest": { "linter": "eslint" } } }
```

Both marked apps retained the value in the resolved Nx project. In separate
CLI processes, real sub-app and native-library requests against each marked
owner exited 1 before any consumer file changed. On an unmarked native app and
an existing unmarked custom app without Oxlint config, both generators previewed
successfully. Independent library generation with `--directory` also previewed
successfully. These controls covered the plugin routes; direct Nest CLI member
creation bypasses the plugin.

Write the marker only during successful explicit ESLint generation, including
an explicit consumer generator default. Preserve unrelated metadata. Check the
owner's stored value after selecting the owner and before any native schematic
runs. Missing metadata on an existing owner preserves its established behavior.
Guard and preservation tests against the production candidate remain necessary.

## Partial ESLint setup

Two existing apps shared a flat config. Removing the ESLint registration while
retaining the installed packages left both without inferred lint targets.
Standard `@nx/eslint:init` then changed only `nx.json`, preserved the root
config and inferred lint on **both** apps. Repeating init changed zero files.
An edit confined to registration can therefore change command ownership beyond
the destination. Diagnose that case before writing and let the workspace owner
choose the intended scope.

A consumer-managed registration with `include`, `exclude` and target name
`quality` covered the included app and left the excluded sibling without
that target. Its resolved command was `eslint apps/product/api` from workspace
cwd. The consumer's existing `targetDefaults.lint.inputs` did not follow
the rename. After the fixture explicitly declared the helper on `quality`,
an unchanged repeat hit cache 1/1 and changing only the shared rule made
`yarn nx run api:quality` execute and fail with `no-debugger`.

A separate control retained the host's ESLint 10.9.1, root flat config and
shared helper, but removed the matching Nx ESLint package and registration.
A temporary `ensurePackage` load followed by the public `lintInitGenerator`
failed during project configuration with an ESLint resolution diagnostic.
The host's files and lockfile remained unchanged. This particular composition
requires further upstream assessment before admission. The earlier clean-workspace
setup and configured reuse remain independently usable.

## Compatibility and implementation entry

Use opt-in `feat(nx-nest)` intent for the implementation if the
verified fallback and existing-owner behavior survive the production build.
Consumers can opt out of an explicit workspace default using `--linter=native`.
Existing apps need no migration. Meta ADR-0013 treats a compatible feature on
a published zero-major package as a patch increment. The earlier build/start
change carries its own breaking intent, so release history can determine a larger
increment. Run the normal version dry run on the real candidate. This proof
allocates no version. [Meta ADR-0013](https://github.com/anarchitects/anarchitecture-meta/blob/fbd4177a409cee38a6e1dcc5ec8e9984b841918b/adr/0013-package-initial-release-and-nx-versioning.md#zero-major-versions-and-explicit-stabilization)

Johan approved the #672 recommendation for implementation entry. Accept
`--linter=eslint|native` with CLI choice first, then the explicit Nx application
generator default, then native fallback. Use the project metadata marker above
and admit clean setup and compatible configured reuse on the tested Nx 24.1.0
lane. Diagnose partial setups before writing when registration would widen scope
or tool resolution fails. Production evidence must still
cover fail-before-mutation on the caller Tree, preservation of explicit dependency
additions, unfamiliar scaffold output, the effective rules and cache dependencies
for each supported config, and the packed public generator across the accepted
paths. The fixture modeled a configured workspace and observed consumer-visible
disk state; it did not implement a general configuration evaluator or authorize
a new release.

## Reproduce

1. Build `nx-nest` at `4786d55` and pack its unmodified package as the control.
   Extract a copy into an isolated directory and apply the [fixture patch](prototype.patch)
   there with `git apply --no-index --unidiff-zero`. Pack the resulting private
   `0.0.0-proof.652` package locally. Install each tarball into its own Yarn
   consumer. Use the root manifest/configuration and helper from the
   [preceding consumer experiment](../../guides/nest-eslint-preview-proof.md).
   The [observations](observations.json) include both package integrity values,
   the consumer lock hashes, CLI options and the actual file and target deltas.
2. Run the four application cases with `--skipInstall` and `--no-interactive`,
   previewing each first. Inspect `yarn nx show project <name> --json`.
   Compare the complete app directories against the unmodified generator using
   matching names, module formats and destinations. Check marked owners with
   real member requests and the unmarked controls with dry runs.
3. For the registration control use installed `@nx/eslint@24.1.0`, two nested
   apps with no competing lint scripts, and a root flat config importing
   `policy/shared-rules.mjs`. Capture targets before/after `yarn nx g @nx/eslint:init`
   and after repeating it. Then register the plugin with target name `quality`,
   include `apps/product/**/*`, exclude `apps/product/api-cjs/**/*` and use
   workspace cwd. Compare effective inputs before and after the consumer adds
   `["...", "{workspaceRoot}/policy/shared-rules.mjs"]` to the custom target defaults.
   Hold a literal debugger statement fixed in the included app while changing
   the imported rule from off to error. Repeat the separate temporary-package
   control from a consumer with the registration and Nx ESLint dependency absent.
