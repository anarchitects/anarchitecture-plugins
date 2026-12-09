# Continuous startup on Nx 24.1.1

9 December 2026 · Plugins #660 / #646 · C07 target ownership, with partial S04 and S07 evidence.

**A dependent that needs a live native Nest app can reuse Nx readiness checks.** On both Anarchitects artifacts, the inferred target ran `nest start` in the app directory. A dependent with `waitFor: "ready"` made its first HTTP request too early until the consumer supplied a `readyWhen.url`. With that URL, the same request received the expected body. The official Nx Nest app's generated signal also released the dependent after the app listened. The two integrations differed when the app crashed after that point.

## Installed-consumer results

The official lane used `@nx/nest@24.1.1` and its generated Webpack build and `@nx/js:node` serve target. Registry `@anarchitects/nest@0.1.2` exposed ordinary `api:start` as a package script without continuous metadata. That target was inspected in the graph. The lifecycle runs set the plugin’s configurable start target name to `launch` to exercise inference. The packed #679 implementation used ordinary inferred `api:start`. All three installs used the [locks and artifact from the package-script proof](../nest-660-package-scripts/README.md).

| Case                                                        | Official `api:serve`                                                                                                 | Registry `api:launch` and merged `api:start`                                            |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| First dependent GET, generated readiness settings           | HTTP 200 after listen, Nx exit 0                                                                                     | Connection refused before bootstrap, Nx exit 1                                          |
| First GET with consumer URL                                 | Generated signal already passed                                                                                      | HTTP 200 after listen, Nx exit 0                                                        |
| App exits 37 before listen, readiness enabled               | Watch executor reported child exit. Signal check timed out at the proof's 12 s bound. Dependent never ran, Nx exit 1 | Native target reported exit 37 before the HTTP deadline. Dependent never ran, Nx exit 1 |
| App exits 37 after the dependent verifies HTTP 200          | Watch executor reported the crash and waited for changes. Dependent finished successfully, **Nx exit 0**             | Nx reported the failed continuous target and **exited 1** after the dependent finished  |
| Interrupt after verified response while dependent is active | SIGINT to Nx PID yielded exit 130                                                                                    | Same                                                                                    |

Both native lanes also ran two controls without a readiness check. A trivial successful dependent completed before the app reached bootstrap and Nx exited 0. Running the same failing startup target directly reached the injected exit 37 and Nx exited 1. This distinguishes a dependent that finishes too early from a launcher that loses the child exit code.

### Watch mode and endpoint controls

- **Official watch behavior.** With `serve.options.watch: false`, signal readiness and a 12 s bound, the healthy run still returned HTTP 200. A pre-listen exit 37 failed Nx in 2.8 s, before the timeout. A post-ready exit 37 now failed the overall run after the dependent finished. The generated watch configuration is suitable for a development loop. Consumers requiring a finite pass/fail result can select the verified non-watch option.
- **Native endpoint selection.** Pointing the readiness URL at `/missing` with a 6 s timeout let each native app reach listen, kept the dependent from running, and failed Nx. Both apps stopped and released the port. Consumers must select a route that actually represents their readiness requirement.

After the successful finite task and the interrupted live task in each lane, the recorded Nest PID was gone and the original port could be rebound before harness teardown. These measurements cover local execution on macOS arm64 with the daemon disabled. They do not establish remote-agent shutdown, Windows signals, production supervision or a graceful drain of in-flight requests.

## Replay

1. Recreate the three independent consumers from the [package-script proof](../nest-660-package-scripts/README.md#consumer-configuration-and-replay), stopping before its script edits. Install with Yarn 4.19.0 and `yarn install --immutable`. Use Node 24.22.3, Nx 24.1.1, Nest CLI and schematics 12.0.13, Nest runtime 12.5.0 and TypeScript 6.0.3. Restore the official app's original TS parent and both native apps' app-local build config. Capture `yarn nx show project api --json` with default plugin registration. In the registry lane set plugin options `buildTargetName: "compile"` and `startTargetName: "launch"` and capture the graph again. The observations include all three lock digests and the resolved startup targets.
2. Use a fresh loopback port per run and pass it to the generated app through `PORT`. In its existing bootstrap, record a marker and delay the generated listen call by 1.5 s. For a startup failure, record an exit marker and call `process.exit(37)` at the end of the delay. Otherwise record a marker after the awaited listen, preserving the official app's existing signal emission. For a post-ready crash, schedule the marked exit 37 two seconds after listen. Append markers from the app and dependent to one file outside the workspace.
3. Add an uncached consumer target like the example below. Run the default comparison first, omitting the `start` override. For the native HTTP comparison add the override. Substitute `launch` in both places on the registry lane. On the official lane depend on `serve` and preserve its generated `readyWhen.signal`. The startup-failure run shortened the signal timeout to 12 seconds.

   ```json
   {
     "targets": {
       "start": {
         "readyWhen": {
           "url": "http://127.0.0.1:{env.PORT}/",
           "interval": 100,
           "timeout": 12000
         }
       },
       "probe": {
         "executor": "nx:run-commands",
         "cache": false,
         "dependsOn": [{ "target": "start", "waitFor": "ready" }],
         "options": { "command": "node probe.cjs" }
       }
     }
   }
   ```

4. Have `probe.cjs` record entry and make one GET with a 2.5 s request timeout, checking status 200 and the complete generated response. Official served `{"message":"Hello API"}` at `/api`. Native served `Hello World!` at `/`. Exit 1 on error. For the pre-listen failure case use a successful entry-only sentinel, so the dependent itself cannot cause a failed run. For interrupt and post-ready crash, keep the dependent alive for 14 seconds after its successful request.
5. Run the installed Nx CLI from the consumer root with `run api:probe --output-style=static`, local binaries on PATH, daemon and cloud disabled, and plugin isolation disabled. Run the direct failure control against the selected native startup target. For interrupt, send SIGINT only to the Nx CLI PID after the verified response. Capture the CLI exit separately from the app's exit marker. After CLI exit, wait one second, check recorded application PIDs and attempt to bind the same IPv4 loopback port with `SO_REUSEADDR`. Use a separate process group per run and apply harness cleanup after measurement. The outer deadline was 25 seconds.

## Roadmap consequence

For #646, retain native `nest start` and reuse Nx's public readiness configuration for consumers that need a live dependency. The consumer owns the endpoint, timeout and dependent's `waitFor` setting. The official signal assumes app cooperation, and its generated watcher has different post-crash semantics. Replacing the native launcher would require a released candidate to preserve the admitted startup command, target ownership, readiness, failure and shutdown behavior together. This proof proposes no change to generator defaults.

For #660, the next independent comparison is Vitest configuration discovery from the effective task working directory, including a shared config import, an intentional failure and isolated report output. #652's accepted ESLint scope stays separate. Registry replay of the #679 declaration-output correction remains due when a release contains it. Johan owns technical and capability acceptance of this proof.

The [observations](observations.json) record 23 Nx runs across three immutable installs. All exited before the harness deadline. Preflight covered all 31 Meta ADRs at `fbd4177`, all seven Plugins ADRs at `8ac33f0`, ownership, SDLC and the applicable Nest guides.
