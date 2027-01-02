# @anarchitects/nx-governance

## Overview

`@anarchitects/nx-governance` connects an Nx workspace to Governance Foundation.
Nx supplies the project graph. Foundation Core evaluates policy and calculates
metrics. The plugin presents the results as CLI output, JSON and report artifacts.

Use this package when you want to evaluate repository health, architecture boundaries, ownership signals, and dependency structure as part of local development or CI.

## Key Concepts

- Governance profiles define policy and reporting behavior for a workspace.
- Nx executors expose Governance analyses as stable Nx targets.
- Project Crystal inference can infer core governance targets from profile files.
- The host package composes adapter extraction, extension contributions, and core evaluation.

## Installation

Declare matching versions of `nx` and `@nx/devkit` in your workspace. Install
the host once. It brings the Nx adapter and Foundation Core with it.

```bash
yarn nx add @anarchitects/nx-governance
```

If you installed with your package manager and skipped initialization, run
`yarn nx g @anarchitects/nx-governance:init`. The optional Nx extension
is a separate package for hosts that explicitly request its contributions.

## Quick Start

For a portable assessment, start with the inferred health target on the
workspace root project. Run individual compatibility commands only when
you need their specific output.

```bash
yarn nx repo-health
```

## Plugin options and migration

Keep one Governance entry in `nx.json`. Both `@anarchitects/nx-governance`
and `@anarchitects/nx-governance/plugin` are supported. Reuse the spelling
already installed. The host includes the Nx adapter. Extra extensions are
optional and require an explicit registration.

```json
{
  "plugins": [
    {
      "plugin": "@anarchitects/nx-governance",
      "options": {
        "profileGlob": "tools/governance/profiles/*.json",
        "extensions": []
      }
    }
  ]
}
```

`profileGlob` narrows the discovered profile files. The host loads
`extensions` in order during governance runs. An empty list selects none.
Keep native Conformance and Owners settings in their existing Nx sections.

### Upgrade an existing workspace

If your previous setup relied on automatic probing, check the old health
report's `extensionDiagnostics` for loaded modules before upgrading. Include
each module you want to retain in the explicit list, using its full import
path such as `my-plugin/governance-extension`. Probing has been retired.
If `legacyPluginProbing` was true, add these entries to the old list and
set the flag to false before running the migration.

```bash
yarn nx g @anarchitects/nx-governance:init --migrateOnly --no-interactive --dry-run
yarn nx g @anarchitects/nx-governance:init --migrateOnly --no-interactive
yarn nx repo-health --output=json
```

Compare loaded extensions and findings with the previous run. The migration
only updates `nx.json`. It moves `governance.extensions` into the existing
plugin options, removes the old block and preserves filters, entry order and
extension settings. It also converts a bare plugin string to an object.
The runtime reads an old explicit list with a migration warning. Consolidate
duplicate plugin entries or competing lists manually before retrying.
To roll back, restore the previous `nx.json`, manifest and lockfile together.

To add an extension, install its package first. For example, to opt into
the additional Nx rules and metrics, run

```bash
yarn add -D @anarchitects/governance-extension-nx
yarn nx g @anarchitects/nx-governance:add-extension @anarchitects/governance-extension-nx --optional=false
```

`add-extension` updates only the configuration. It defaults new registrations
to optional and preserves an existing flag unless explicitly changed.
See the [extension guide](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/governance/EXTENSIONS.md)
for custom settings and failure behavior.

## Native checks on Nx 24.1 and later

For workspace-wide checks, let [Nx Conformance](https://nx.dev/docs/reference/conformance/overview)
enforce graph boundaries across languages and [Nx Owners](https://nx.dev/docs/reference/owners/overview)
maintain project ownership. This optional route requires stable Nx
`>=24.1.0 <25`. Install `@nx/conformance`, `@nx/owners`, `@nx/js` and
`@nx/devkit` at the same version as the workspace's `nx`. Older hosts can
keep using the portable workflow without these optional checks.

Merge the following entries into `nx.json`. Keep existing plugins, rules,
owners and sync generators. Replace the example team and tags with yours.
In this example a TypeScript project tagged `layer:ui` depends on a Python
project tagged `layer:api`. If Nx cannot discover the edge, declare the
Python project's name in the app's `implicitDependencies`.

```json
{
  "plugins": [
    {
      "plugin": "@anarchitects/nx-governance",
      "options": { "extensions": [] }
    },
    "@nx/owners"
  ],
  "owners": {
    "format": "github",
    "patterns": [{ "projects": ["*"], "owners": ["@example/ui"] }]
  },
  "sync": { "globalGenerators": ["@nx/owners:sync-codeowners-file"] },
  "conformance": {
    "rules": [
      {
        "rule": "@nx/conformance/enforce-project-boundaries",
        "options": {
          "depConstraints": [
            {
              "sourceTag": "layer:ui",
              "onlyDependOnProjectsWithTags": ["layer:api"]
            }
          ]
        }
      },
      { "rule": "@nx/owners/ensure-owners" }
    ]
  }
}
```

Give each policy one owner. When Nx takes over layer and owner presence
checks, merge these settings into `tools/governance/profiles/frontend-layered.json`.
Keep separate domain rules enabled where they add a distinct constraint.
Review existing exceptions and project exclusions before switching.

```json
{
  "rules": {
    "layer-boundary": { "enabled": false },
    "ownership-presence": { "enabled": false }
  }
}
```

Add one target under `nx.targets` in the root `package.json` or `targets`
in the root `project.json`. Use a unique target name.

```json
{
  "verify": {
    "executor": "@anarchitects/nx-governance:repo-health",
    "cache": false,
    "options": { "nativeConformance": true, "output": "json" }
  }
}
```

Review existing CODEOWNERS rules before enabling sync. Run `yarn nx sync`
deliberately to generate the file and review the diff. Then use the same
checks locally and in CI, replacing `consumer` with the root project name.

```bash
yarn nx sync:check
yarn nx run consumer:verify
```

The target runs the workspace's `nx conformance:check` once without fixes.
Omit any separate Conformance step or dependency. Keep the report path
exclusive to this run. Nx writes `dist/conformance-result.json` by default.
An explicit `conformance.outputPath` must be a writable workspace-relative
file. Disabling output prevents verification. Use at least one active rule.
Graph discovery runs no assessment.

### Reading the result

The `nativeConformance` section records the source, Nx version, SHA-256
revision of the report, Git baseline when available, rule statuses, project
selectors, filtered and reported counts, and unique findings. Local edits
may differ from the Git baseline. Selectors describe configured scope.
They do not certify every project. Finding IDs use the rule, project,
normalized file path, workspace scope and message. A status change preserves
identity. Native findings stay outside the portable score and signal counts.

An enforced violation fails even at low severity and with `failOnViolation`
off. Evaluated violations are advisory. Disabled rules provide no coverage.
`failOnViolation` additionally gates portable policy violations. The live
check rejects missing, stale, malformed or incomplete results and inconsistent
exit codes. To test recovery, change the Python project's tag to `layer:core`,
verify the failure, then restore `layer:api` and run the same target again.

### Migrating existing workflows

| Existing surface                                                  | Recommended use                                                                                                                                                                                   |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `init`, `add-extension`, `eslint-integration`                     | Keep profile setup, optional extensions and the ESLint helper. Keep Nx plugins, tag constraints and owner mappings in consumer configuration.                                                     |
| `repo-boundaries`, `repo-ownership`                               | Replace equivalent enforcement with the native rules above. Use ESLint or Oxlint for supported source-level checks. Keep portable rules for distinct policies.                                    |
| `workspace-graph`, `governance-graph`                             | Prefer `yarn nx graph` for dependencies. Retain the adapter summary and Governance-specific overlays when needed.                                                                                 |
| `workspace-conformance`, `conformanceJson`                        | Retain legacy imports. A raw Nx `ruleResults` file is diagnostic only. Both the import command and health check report it as unverified and return failure. Choose either a live check or a file. |
| `repo-health`, `repo-architecture`, `repo-snapshot`, `repo-drift` | Keep Foundation assessment, metrics, exceptions, snapshots and comparisons. Only the explicit live health target verifies native evidence.                                                        |
| `repo-management-insights`, `repo-ai-*`                           | Keep analysis and handoffs on the shared portable assessment. These reports do not run native checks or authorize a pass.                                                                         |

Use `yarn nx affected -t lint test` with a known base and head for
project-level work. Run the full set when the base is uncertain. Keep
cacheable project tasks separate from the live workspace check. The public
[`createConformanceRule` API](https://nx.dev/docs/reference/conformance/create-conformance-rule)
is useful for graph or file rules. Calling the health target from a rule
would recurse into Conformance. Keep Foundation assessment in the target.

Existing commands remain available. To roll back, restore the previous
profile, targets, Nx configuration and ownership files together.

## Architecture

@anarchitects/nx-governance is the composition root on the Nx side.

```mermaid
flowchart TD
  A[@anarchitects/nx-governance] --> B[@anarchitects/governance-adapter-nx]
  B --> C[@anarchitects/governance-core]
  D[@anarchitects/governance-extension-nx] --> C
  A --> C
```

The [package boundaries](https://github.com/anarchitects/anarchitecture-plugins/blob/main/docs/architecture/governance-plugin-side-packages.md)
explain when to use a standalone API.

## Responsibilities

This package owns:

- Nx executors
- Nx generators
- Governance host runtime
- profile loading
- extension loading
- report/output orchestration

This package does not own:

- Nx metadata extraction
- Governance rule evaluation internals
- Governance metric calculation internals

## Public API

### Package entrypoints

- @anarchitects/nx-governance (compatibility root export surface)
- @anarchitects/nx-governance/host (host-owned TypeScript exports)
- @anarchitects/nx-governance/plugin (Nx plugin inference entrypoint)

### Nx generators

- @anarchitects/nx-governance:init
- @anarchitects/nx-governance:add-extension
- @anarchitects/nx-governance:eslint-integration

### Nx executors

- @anarchitects/nx-governance:repo-health
- @anarchitects/nx-governance:repo-boundaries
- @anarchitects/nx-governance:repo-ownership
- @anarchitects/nx-governance:repo-architecture
- @anarchitects/nx-governance:repo-snapshot
- @anarchitects/nx-governance:repo-drift
- @anarchitects/nx-governance:repo-management-insights
- @anarchitects/nx-governance:repo-ai-management-insights
- @anarchitects/nx-governance:repo-ai-root-cause
- @anarchitects/nx-governance:repo-ai-drift
- @anarchitects/nx-governance:repo-ai-pr-impact
- @anarchitects/nx-governance:repo-ai-cognitive-load
- @anarchitects/nx-governance:repo-ai-recommendations
- @anarchitects/nx-governance:repo-ai-smell-clusters
- @anarchitects/nx-governance:repo-ai-refactoring-suggestions
- @anarchitects/nx-governance:repo-ai-scorecard
- @anarchitects/nx-governance:repo-ai-onboarding
- @anarchitects/nx-governance:workspace-graph
- @anarchitects/nx-governance:workspace-conformance
- @anarchitects/nx-governance:governance-graph

## Usage

Run as root-level inferred/explicit commands:

```bash
yarn nx repo-health --profile=frontend-layered
yarn nx repo-architecture --output=json --outputPath=dist/governance/repo-architecture.json
yarn nx governance-graph --format=html --outputPath=dist/governance/graph.html
yarn nx governance-graph --format=json --outputPath=dist/governance/graph.json
```

## Configuration

The `/plugin` entry scans `tools/governance/profiles/*.json`. Its `profileGlob`
option narrows the matches. With a matching profile it infers `repo-health`,
`repo-boundaries`, `repo-ownership` and `repo-architecture` on the root project.
It prefers `frontend-layered`, then the first path in lexical order. Explicit
project targets take precedence. If a target is missing, check the plugin
registration and profile paths with `yarn nx show project <root-project>`.

The default init preset writes explicit `repo-health` and `governance-graph`
targets. Use `--targetPreset=full` for the additional explicit targets.
Keep existing extension registrations when upgrading. The
[extension guide](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/governance/EXTENSIONS.md)
explains loading and failure handling.

## Related Packages

- @anarchitects/governance-core: canonical contracts and deterministic governance logic.
- @anarchitects/governance-adapter-nx: Nx workspace extraction and canonical adapter mapping.
- @anarchitects/governance-extension-nx: Nx-specific extension boundary for rules, metrics, and enrichers.

## Compatibility

- Nx and `@nx/devkit` `>=19.2.0 <25`, TypeScript 5.9.x and 6.x. When upgrading
  from a version that installed devkit transitively, declare it explicitly.
  See the [support matrix](https://github.com/anarchitects/anarchitecture-plugins/blob/main/docs/support-matrix.md).
- The plugin consumes the public `@anarchitects/governance-core` API (`^0.4.7`).
  Core runs portable operations in Rust via Node-API where supported and
  bundled WebAssembly elsewhere. JavaScript retains extension callbacks.
  You do not need a Rust compiler or a separate CLI.
- Keep WebAssembly enabled when the addon is unavailable. If packaged files
  are missing, reinstall from the lockfile. To revert an upgrade, restore
  the previous manifest and lockfile together and reinstall.

## FAQ

### Should I install this package or only the adapter/extension package?

Install @anarchitects/nx-governance for end-user Nx workflows. It is the package that provides Nx commands, generators, and host orchestration.

### Does this expose every Foundation command?

The plugin exposes the Nx targets above. For programmatic architecture
assessment, declare Core directly and use its public
[`/architecture` API](https://www.npmjs.com/package/@anarchitects/governance-core).
Discovering a project alone does not verify its evidence requirements.

## License

Copyright © 2026 Optimalist BV and Anarchitects contributors.

This package includes the [Apache License, Version 2.0](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/governance/LICENSE)
and [notices](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/governance/NOTICE).
For the installed version, see `LICENSE` and `NOTICE` alongside this README.
