# Nx Governance Extensions

This is the practical guide for registering and authoring governance extensions for the Nx Governance host.

For the architecture-level model and roadmap context, see:

- [`docs/governance/governance-extension-host-v2.md`](../../docs/governance/governance-extension-host-v2.md)
- [`docs/governance/governance-ecosystem-migration-plan.md`](../../docs/governance/governance-ecosystem-migration-plan.md)

## Registering an extension

The host reads `options.extensions` on its single `nx.json` plugin entry.
Use the [migration steps](README.md#upgrade-an-existing-workspace) for older
top-level registration or implicit probing. Keep `@anarchitects/nx-governance/plugin`
if your workspace uses that alias.

```json
{
  "plugins": [
    {
      "plugin": "@anarchitects/nx-governance",
      "options": {
        "extensions": [
          {
            "package": "@anarchitects/governance-extension-nx",
            "optional": false
          }
        ]
      }
    }
  ]
}
```

Install only the extensions you intend to use. The Nx adapter already
comes with the host. For the additional Nx extension shown above, run

```bash
yarn add -D @anarchitects/governance-extension-nx
yarn nx g @anarchitects/nx-governance:add-extension @anarchitects/governance-extension-nx --optional=false
```

The generator writes configuration without installing or importing the
package. It preserves the list order and any existing per-package settings.
New entries default to optional. An entry written by hand without
`optional` is required.

## Loading behavior

Each entry names a package or exported subpath. The host imports only the
listed modules in order. Other Nx plugins are never probed. Duplicate
package names or extension IDs fail. A custom extension may supply a JSON
object under `options` in its entry. Its `register` callback can read that
object as `host.context.options.extensionOptions`. Capture the settings
there for use in later callbacks. Each extension receives its own settings.
The host preserves the shared executor options.

## Optional vs required extensions

Use `optional: true` when an extension should not fail the governance run if the package is absent.

Current behavior:

- optional missing extension: skipped
- required missing extension: fails
- invalid installed extension: fails
- registration failure inside an installed extension: fails

Missing dependencies inside an installed extension still fail the run.
Check `extensionDiagnostics` in the JSON health report for loaded and skipped
registrations.

## Minimal extension authoring example

```ts
import type { GovernanceExtensionDefinition } from '@anarchitects/governance-core';

export const governanceExtension: GovernanceExtensionDefinition = {
  id: 'example-extension',
  register(host) {
    host.registerRulePack({
      evaluate(input) {
        return [];
      },
    });
  },
};
```

Requirements:

- export a named `governanceExtension`
- declare a unique, non-empty `id`
- depend on governance contracts, not Nx APIs
- use capabilities for ecosystem awareness

## Public extension contracts

Use the published `@anarchitects/governance-core` package for extension-facing contracts:

- `GovernanceExtensionDefinition`
- `GovernanceExtensionHost`
- `GovernanceExtensionHostContext`
- `GovernanceWorkspaceEnricher`
- `GovernanceExtensionRulePack`
- `GovernanceSignalProvider`
- `GovernanceMetricProvider`
- `GovernanceCapabilityRegistry`

Extensions should also reuse shared output contracts such as:

- `GovernanceSignal`
- `Violation`
- `Measurement`

The `@anarchitects/nx-governance` package root remains a compatibility shell for existing consumers, but it is no longer the canonical extension authoring surface.

## Capability usage

Extensions should feature-detect capabilities instead of importing adapter internals.

Example:

```ts
const nxCapability = host.context.capabilities.get('capability:nx');
```

`capability:nx` currently exposes stable, minimal Nx-aware data:

- workspace root
- project names
- project roots
- project types
- project tags
- project target names

It does not expose raw Nx project graph internals or `@nx/devkit` types.

## Contribution lifecycle

At runtime, governance executes extension contributions in this order:

1. register extensions
2. apply enrichers
3. evaluate core policies
4. evaluate extension rule packs
5. build core signals, then collect extension signals
6. calculate core metrics, then collect extension metrics

This keeps scoring and reporting centralized while allowing ecosystem-specific intelligence to plug into the shared pipeline.
