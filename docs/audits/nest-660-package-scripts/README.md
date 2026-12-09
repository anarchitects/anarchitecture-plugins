# Package-script cache inputs on Nx 24.1.1

**Reuse Nx's package-script hashing.** On all three installed consumers, changing the selected package script reran its task and produced the new output, even with an explicit input list that omitted the package manifest. The same task replayed a stale success when its driver imported a shared helper outside those inputs. Declaring the helper fixed the stale hit. This finding applies to consumer-owned `nx:run-script` tasks. [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [Targets, hashes, outputs and exit codes](observations.json)

| Change or control                                           | Official Nx Nest 24.1.1            | Published Anarchitects 0.1.2 | Merged Anarchitects after #679                                     |
| ----------------------------------------------------------- | ---------------------------------- | ---------------------------- | ------------------------------------------------------------------ |
| Add `verify` to the app's package scripts                   | Visible in Nx                      | Visible in Nx                | Visible after adding it to the app's existing `nx.includedScripts` |
| Delete its output and repeat                                | Hit, restored report               | Hit, restored report         | Hit, restored report                                               |
| Edit only the selected script argument                      | Miss, report changed               | Miss, report changed         | Miss, report changed                                               |
| Change an undeclared helper from accepting to rejecting     | Stale hit, exit 0                  | Stale hit, exit 0            | Stale hit, exit 0                                                  |
| Run the rejecting helper with cache bypassed                | Nx exited 1, direct Yarn exited 42 | Same                         | Same                                                               |
| Include the helper in the inputs, then repeat the rejection | Miss, exit 1                       | Miss, exit 1                 | Miss, exit 1                                                       |

**An unrelated script can also cause a cache miss.** With both script names already present, switching the unrelated command from `node --version` to `node -v` kept the selected task's hash when the unrelated script was excluded from `nx.includedScripts`. Exposing it as an Nx target made the same edit change the selected task's hash in each consumer. Both variants produced identical report contents. This was an extra execution. The undeclared-helper case was a correctness failure because cached and fresh execution disagreed.

## Consumer configuration and replay

1. Reuse the independent ESM consumers, Yarn settings and matching 24.1.1 locks from the [cold-restore comparison](../nest-660-cold-restore/README.md). Use default plugin registration, generated app targets and the official app's original TS parent. For merged Anarchitects use the [#679 implementation tarball](../nest-646-transitive-declarations/README.md#implementation-verification) and apply the [merged lock delta](merged-lock.patch) to the prior main lock. The observations identify base and final lock digests. All three installs passed `yarn install --immutable` on macOS arm64, Node 24.22.3 and Yarn 4.19.0.
2. Add `"verify": "node ../../tools/verify.cjs alpha"` to the app scripts. Capture `yarn nx show project api --json` before exposing it explicitly. Append `verify` to the merged app's existing allowlist. Create the driver recorded under `driver` in the observations. It reads `contract.txt` from the app and imports `tools/policy.cjs` from the workspace. Start with `input` in the local file and `module.exports = "first";` in the helper. Extend the app's `project.json` with the following target settings. Check the resolved executor is `nx:run-script`.

   ```json
   {
     "targets": {
       "verify": {
         "cache": true,
         "inputs": [
           "{projectRoot}/contract.txt",
           "{workspaceRoot}/tools/verify.cjs"
         ],
         "outputs": ["{projectRoot}/script-report.txt"]
       }
     }
   }
   ```

3. With daemon and cloud disabled, run `yarn nx run api:verify --output-style=static` and delete the report before every run. Capture the restored content plus the task hash and cache status from `.nx/cache/run.json`. Prime, repeat, add an unrelated script, then change only `verify` from `alpha` to `beta`. Compare with `yarn workspace api verify` and with `--skipNxCache`. Change only the helper export to `"reject"` and repeat all three executions. The ordinary task restored the previous report. Both fresh executions rejected the contract and left the report absent.
4. Restore the helper. Add `{workspaceRoot}/tools/policy.cjs` and the selected package-manifest JSON field (`scripts.verify`) to the target inputs. Repeat the command, local-input and helper edits independently, then restore the valid helper. As an isolation control, remove the JSON-field input, keep the helper input, prime and repeat, and edit an unrelated script's body with its name first excluded and then included in the allowlist. The rejecting helper still invalidated with only its path added to the original input list.

## Roadmap consequence

C07/C08, S08/S09 gain evidence for script selection, output restoration and invalidation on the sampled patch. Consumers own script exposure and the files their scripts read. The measured behavior supports retaining the existing allowlist policy and using Nx's public inputs for external helpers. Native compilation, startup and #652 lint acceptance retain their separate evidence. Continuous startup readiness, failure propagation and cleanup are the next independent lifecycle comparison.

PR #679 merged at `f23038c`. npm still listed 0.1.2 as latest on 9 December 2026. Registry verification of the incremental-cache and declaration-output fixes remains due when a containing package is published. This assessment covered 69 Nx task invocations and six direct Yarn controls in installed consumers. Architecture preflight covered the 31 Meta and seven Plugins ADRs at `fbd4177` and `f23038c`, ownership, SDLC and the Nest guides. Johan owns technical and capability acceptance.
