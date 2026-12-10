# Cache eligibility of existing backend CI targets

On 10 December 2026 a mixed Angular/Nest consumer ran `nx run-many -t lint test build` on Nx 24.0.7 with `@anarchitects/nest@0.1.2`. Nx Cloud had caching enabled for the run. All six tasks succeeded. The three frontend tasks were eligible and had remote hits. Cloud marked all three backend tasks ineligible. The backend had a separately named, cacheable native build that the CI command never selected.

| Backend target | Resolved owner and operation                                                                   | Nx Cloud result  | Unchanged local repeat          |
| -------------- | ---------------------------------------------------------------------------------------------- | ---------------- | ------------------------------- |
| `build`        | `nx:run-script` runs the package’s `nest build`                                                | Ineligible, miss | Executed again                  |
| `lint`         | `nx:run-script` runs a read-only, type-aware Oxlint check                                      | Ineligible, miss | Executed again                  |
| `test`         | `nx:run-script` runs Vitest once                                                               | Ineligible, miss | Executed again                  |
| `compile`      | Nest inference runs `nest build` with `cache: true`, `^compile` and an app-local `dist` output | Unscheduled      | Local hit restored all 18 files |
| `serve`        | Nest inference runs continuous `nest start` with `cache: false`                                | Unscheduled      | Outside replay                  |

## Evidence and replay

1. Inspect the executed command and individual tasks in Nx Cloud. Record the run’s `cacheEnabled` and each task’s `cacheable` and `cacheStatus`. A displayed miss alone leaves eligibility unknown.
2. Resolve `yarn nx show project <backend> --json` at the CI revision. Each CI-selected backend target had a package-script executor and omitted the `cache` property. The workspace registered the Nest build as `compile`, scoped Nx ESLint to the frontend and had no Nx Vitest registration for the backend.
3. In a disposable checkout of that revision, use its installed dependencies, Node 24.24.0 and Yarn 4.19.0. Disable Cloud and the Nx daemon. Run `yarn nx run-many -p <backend> -t build lint test --output-style=static` twice. Compare each invocation’s `.nx/cache/run.json`. All three hashes stayed identical across the two runs. All six executions reported `cache-miss` and exited zero.
4. Move the app’s `dist` out of the workspace. Run `yarn nx run <backend>:compile` and record the relative paths and SHA-256 digests of its 18 files. Move that directory out and rerun. Nx recorded a miss followed by a same-hash `local-cache-hit`. The restored path set and every digest matched. Remote restoration of this target remains unverified.

## Consequences for #646 and #660

- **Build (C07/C08).** First prove the consumer can route its backend build to the existing inferred `compile` while keeping the frontend build in CI. Check the original package command for extra hooks or prerequisites before changing routing. The fresh-app target ownership introduced in 0.2.0 preserves existing projects and custom names. A package upgrade alone leaves this adoption decision open. [Target ownership contract](../../guides/nest-nx-workspace-integration.md#semver-assessment-for-generated-build-and-start-targets)
- **Unit test and lint (C04/C06/C08).** Compare opt-in `@nx/vitest` inference with the current unit selection and config. Preserve the consumer’s Oxlint policy and assess released `@nx/oxlint` or an explicitly configured read-only task against the same files, rules and type-aware diagnostics. Shared ESLint remains available to consumers choosing it under #652. A package-script hash alone cannot account for every imported rule or helper. [Package-script negative control](../nest-660-package-scripts/README.md) · [Joint tooling proof](../nest-683-joint-tooling/README.md)
- **Acceptance (S08/S09).** For each proposed CI target, record the resolved owner, inputs, outputs and effective command. Demonstrate a warm hit, restoration of declared outputs from an empty output directory, and invalidation on a relevant source, transitive dependency or shared config edit. Introduce a failing test or lint violation, observe failure and verify recovery. Then repeat on two equivalent clean CI agents and capture task eligibility, stable hashes and a remote hit. Check the frontend tasks still run. Keep cache declarations scoped to the verified operations. Continuous servers, write-mode formatters and live database operations retain their existing semantics.

The published-plugin observation and local restore establish a consumer routing gap. The next decision belongs to the consumer owner for CI routing and to the capability owner for any additional plugin behavior. Existing roadmap dispositions and accepted tooling choices still apply.
