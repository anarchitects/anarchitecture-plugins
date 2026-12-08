# Which tool owns build, start and lint in a generated Nest application?

On 8 December 2026, two installed consumers of `@anarchitects/nest@0.1.2` exposed ordinary `nx build`, `nx start` and `nx lint` through their intended plugins. The consumer set `nx.includedScripts` in each app's package.json to the generated script names excluding `build`, `start` and `lint`. Every generated script remained callable through Yarn. The ESM and CommonJS apps gave the same results. [Lifecycle epic #646](https://github.com/anarchitects/anarchitecture-plugins/issues/646) · [Shared ESLint #652](https://github.com/anarchitects/anarchitecture-plugins/issues/652) · [Earlier lifecycle comparison](../nest-660-2026-12-05/README.md)

**Target selection alone left a stale lint cache entry.** A change confined to a shared helper made the effective rule an error. Ordinary lint replayed success until the consumer explicitly included the helper in the lint target's inputs. The following observations apply to this local-cache lane. [Resolved targets, commands, diagnostics and artifact hashes](observations.json) · [Consumer lock](consumer.yarn.lock)

| Command          | Generated scripts exposed to Nx                                                                                             | With the three names excluded from Nx script discovery                                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nx build <app>` | `nx:run-script` → `nest build`. Resolved target had no cache or output declaration.                                         | `nx:run-commands` → `nest build` in the app root. Cache enabled, `^build` dependency, declared `{projectRoot}/dist`.                                                      |
| `nx start <app>` | `nx:run-script` → `nest start`. Continuous metadata was absent.                                                             | `nest start` in the app root, continuous and uncached. Both apps returned HTTP 200 and `Hello World!`.                                                                    |
| `nx lint <app>`  | `nx:run-script` selected `oxlint --type-aware src/ test/` even though the target description said “Runs ESLint on project”. | `@nx/eslint/plugin` inferred `eslint apps/<app>` from workspace cwd `.`, with caching enabled. Direct `yarn lint` in each app still selected the generated Oxlint script. |

Direct `yarn build`, `yarn start` and `yarn lint` succeeded in both apps. The direct starts returned the same greeting. Every other generated script name still resolved to `nx:run-script`. An explicit allowlist makes newly added scripts a consumer maintenance decision. Existing consumers who customize a script must decide whether its custom behavior should also own the Nx name.

## Build restoration

In each app, the first build after deleting the initial `dist` missed cache, rebuilt 12 identical files and served the greeting from `node dist/main.js`. The generated incremental configuration placed `tsconfig.build.tsbuildinfo` beside the app config, outside the declared output. We did not isolate the cause of that first miss.

A later prime with existing incremental metadata and the default output layout gave a 1/1 hit after deleting `dist`. All 12 file hashes matched. In a separate control, we set `tsBuildInfoFile` to `./dist/compiler.tsbuildinfo` in the build config and removed the old sidecar. Deleting the primed output gave a 1/1 hit and restored all 13 files byte-for-byte. Direct execution of each restored entry point returned HTTP 200. This last control was a fixture-local compiler setting.

## Shared ESLint helper

The workspace flat config imported `policy/shared-rules.mjs`, selected the TypeScript parser for app source and test files, and assigned the helper's value to `no-debugger`. ESLint's `--print-config` for `src/app.service.ts` resolved parser 8.74.0 and showed severity changing from 0 to 2. A literal `debugger;` in that file stayed fixed throughout each helper-only comparison.

| Probe                                                                  | Ordinary lint                                                           | Cache-bypassed lint                 |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------- |
| Helper off, no explicit helper input                                   | Prime succeeded, repeat hit 1/1                                         | —                                   |
| Only the imported helper changed to error                              | **Exit 0, 1/1 hit**                                                     | **Exit 1**, one `no-debugger` error |
| Helper off, explicit helper input                                      | Prime succeeded, repeat hit 1/1                                         | —                                   |
| Only the declared helper changed to error                              | **Exit 1**, one `no-debugger` error                                     | **Exit 1**, same error              |
| Declared helper held at error, clean source then source-only violation | Clean run succeeded, repeat hit 1/1, source edit failed at the new line | —                                   |

The control added the following to the existing app project.json. Nx expanded the spread to retain `default`, `^default`, the root flat config, the standard tools/eslint-rules fileset and the external ESLint dependency. The added path lay outside those inferred inputs. A consumer using a different helper path or package needs evidence for that dependency.

```json
{
  "targets": {
    "lint": {
      "inputs": ["...", "{workspaceRoot}/policy/shared-rules.mjs"]
    }
  }
}
```

## Reproduce the comparison

1. Use macOS 27.2.1 arm64, Node 24.22.3 and Yarn 4.19.0 with the root manifest, ignore list and Yarn settings in [observations.json](observations.json). The direct pins include Nx/devkit/ESLint integration 24.1.0, ESLint 10.9.1, typescript-eslint 8.74.0, TypeScript 6.0.3, Nest CLI/schematics 12.0.13 and Nest runtime 12.5.0. Set `NX_DAEMON=false`, `NX_NO_CLOUD=true`, `NX_ISOLATE_PLUGINS=false` and `CI=true`. Allow an initial mutable install while creating the disposable workspace.
2. Start with `{"plugins":[]}` in nx.json. Run `yarn nx g @anarchitects/nest:application api --directory=apps/api --type=esm --packageManager=yarn --skipInstall --no-interactive`. Repeat with name `api-cjs`, directory `apps/api-cjs` and type `cjs`. Apply each recorded `packageBeforeSelection` to pin the comparison dependencies. The published generator supplies the app sources. Put the archived lock at the workspace root as yarn.lock and run `yarn install --immutable`. The observed install succeeded with peer warnings, including a webpack peer in the CJS app.
3. Apply the recorded root nx.json, eslint.config.mjs and helper with severity off. The root explicitly selects `cwd: "workspaceRoot"` for the ESLint plugin. Capture `yarn nx show project <app> --json` and run `yarn nx lint <app>`. Apply the recorded `packageNxAfterSelection` as the app manifest's `nx` field. Capture the targets again. Compare executor, command, cwd, cache, continuous flag, inputs and outputs.
4. For each app, run `yarn nx build <app>`, hash every file under dist by relative path, delete dist, repeat the same build and check both hashes and Nx's cache count. Run `node dist/main.js` from the app. Separately run `yarn nx start <app>`, then the direct Yarn build and start scripts in the app. Supply a free loopback PORT, request `/` and stop each process before starting the next one.
5. Append a debugger statement to src/app.service.ts. From the root, run `yarn eslint --print-config apps/<app>/src/app.service.ts` and run `yarn nx lint <app>` twice. Change only the helper to error, print config again and compare ordinary lint with `yarn nx lint <app> --skipNxCache`. Restore severity off, add the project lint input shown above and repeat the sequence. Restore clean source before the warm and contained build controls. With the helper declared, also compare clean and violating source while holding severity at error.

## Decisions for the owners

- **#646, C07/C08.** Johan can compare the per-app script allowlist with the distinct target names proven in #660. The allowlist preserves familiar Nx commands and requires upkeep when consumers add scripts. The first cold restoration miss remains open. Any generated default or migration needs an explicit compatibility decision covering existing script overrides.
- **#652, C04/C07.** Require the effective command and a helper-only cache test when admitting a shared policy. An Nx command and a package-manager command can still select different linters. The fixture establishes an existing-consumer configuration. Fresh Oxlint omission, selection and durable ownership, SemVer impact, and admission of an exact tooling lane remain capability-owner decisions. Type-aware and boundary rules, custom target/report/fix modes, package-provided helpers, nested product hosts and member safeguards remain outside this proof.
- **Authority.** The preflight covered the 31 Meta and seven Plugins ADRs at Meta `fbd4177` and Plugins `c85a93b`. Native Nest owns framework scaffolding and execution, Nx owns orchestration and cache, and the consumer owns shared tooling. The accepted additive scaffold policy still governs new apps. This evidence proposes no ecosystem policy change. [Proposed architecture and implementation gates](../../adr/adr-nest-nx-workspace-integration.md)
