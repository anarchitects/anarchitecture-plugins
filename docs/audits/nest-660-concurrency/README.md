# Can two independent Nest apps run together under Nx?

19 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) · [S10 concurrent tasks](../../guides/nest-nx-workspace-integration.md#s10-concurrent-tasks) · C07/C08

**Yes, with separate outputs, reports and listener ports.** The published
plugin inferred the build paths. The fixture configured the reports and
ports. An occupied port still returned HTTP 200 when the intended app failed
to start. Check the response body and the Nx exit status.

| Run                 | Nx exit | Observed result                                                                                                                                                               |
| ------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cold build          | 0       | Two misses overlapped for 1,521 ms. Each app emitted 12 files under its own `dist` and one `tsconfig.build.tsbuildinfo`. Each compiled service contained only its own marker. |
| Restore             | 0       | Moving both output sets out of the workspace and repeating the build gave two local hits. All 26 paths and SHA-256 digests matched.                                           |
| Unit tests          | 0       | Tasks overlapped for 1,877 ms. Each JSON report contained one passing controller test with its own app's marker.                                                              |
| Start both          | 0       | Two Express processes answered concurrent requests with `probe-api` and `probe-peer`. After `api` closed, `peer` still answered correctly.                                    |
| Occupy the API port | 1       | `api:start` failed with `EADDRINUSE` before readiness. The original listener kept returning `sentinel`. `peer` served `probe-peer` and exited cleanly.                        |
| Start both again    | 0       | Both responses matched. After `peer` closed, `api` still answered correctly.                                                                                                  |

After each start run both app processes had exited and every listener port
could be bound again. All 41 input files, 26 build files and two reports
retained their contents across the three runs. This comparison excludes
dependency trees and Nx, Yarn and Git internal state.

[Recorded versions, archives, paths, task intervals and HTTP results](observations.json)
include times relative to the beginning of each Nx run. Overlap is the
earlier task end minus the later task start. Each build digest covers the
compact JSON object mapping sorted workspace-relative paths to file SHA-256
hex digests. The measurements establish overlap on one machine.

## Replay

1. Use the recorded root manifest, Yarn 4.19.0 with node-modules linking,
   Node 24.24.0 and an empty Nx plugin list. Give the root `tsconfig.json`
   empty `files` and `references` arrays. Ignore `dist`, `reports`, `node_modules`,
   `.nx` and `.yarn` directories. Disable the daemon, Cloud, dotenv loading
   and install scripts. Run `yarn install --mode=skip-build`, repeat with
   `--immutable --immutable-cache` and audit with `yarn npm audit --all --recursive`.
   Repeat this install check after preparing the apps.
2. Preview each command with `--dry-run`, apply and repeat it. All nine
   invocations exited 0. Previews and repeats preserved file contents.

   ```sh
   yarn nx g @anarchitects/nest:init --no-interactive
   yarn nx g @anarchitects/nest:application api --directory=apps/proof/api --type=esm --packageManager=yarn --skipInstall --no-interactive
   yarn nx g @anarchitects/nest:application peer --directory=apps/proof/peer --type=esm --packageManager=yarn --skipInstall --no-interactive
   ```

3. Pin each app's runtime dependencies to the root versions. Keep CLI,
   schematics, testing, TypeScript, Node types, Prettier, Vite and Vitest
   as dev dependencies. Replace `Hello World!` in the service and test
   expectations with `probe-api` or `probe-peer`. Keep the generated
   `vitest run` script. In each Vitest config select the JSON reporter
   and set `outputFile` to `reports/unit.json`. Declare
   `{projectRoot}/reports/unit.json` in `targets.test.outputs` in each
   `project.json`.
4. In each bootstrap, await `app.listen` on `127.0.0.1` with the numeric
   value of `API_PORT` or `PEER_PORT`, using zero for an OS-assigned port.
   Record the PID, adapter and `app.getUrl()` after binding. Use separate
   readiness, failure, stop and closed files for each app outside the
   workspace. Bound the wait for stop to 30 seconds. Close the app in
   `finally` and propagate errors.
5. Inspect both projects with `yarn nx show project <name> --json` and each
   command below with `--graph=stdout`. Each graph contained two tasks
   without prerequisites. Build and start ran `nest build` and `nest start`
   in each app directory. Test used `nx:run-script`. Run each pair separately,
   repeating build after moving the outputs.

   ```sh
   yarn nx run-many -t build -p api peer --parallel=2 --outputStyle=static
   yarn nx run-many -t test -p api peer --parallel=2 --outputStyle=static
   yarn nx run-many -t start -p api peer --parallel=2 --outputStyle=static
   ```

6. Wait for both ready signals, then request `GET /` on both URLs together.
   Stop one app, rebind and release its port and request the sibling again.
   Stop the sibling and check the Nx exit. For the failure run, hold an
   ephemeral loopback port with an HTTP server returning `sentinel` and
   set only `API_PORT` to that port. Check the original listener before
   and after failure and after Nx exits. Release it and repeat the healthy
   run with shutdown order reversed.

## Limits

This run used macOS 27.2.1 arm64, published `@anarchitects/nest` 0.2.0,
Nx 24.1.1, Nest 12.5.0, CLI and schematics 12.0.13, TypeScript 6.0.3,
Vitest 4.1.12 and Vite 8.4.1. The fixture pinned schematics and resolved
three minimatch versions to 11.0.13. All 19 recorded archives matched npm
SHA-512 and the recursive audits returned no findings.

The generated bootstrap reads `PORT` and defaults to 3000. The fixture
changed that behavior explicitly. These results cover two independent ESM
apps, local build cache and native unit scripts. They leave shared native
owner/member outputs, remote cache, test report replay and production
supervision unverified. See the [separate dependency checks](../nest-660-boundaries/README.md)
for the other part of S10.
