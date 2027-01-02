# Governance Extension Host v2

## Purpose

This document records the implemented Governance Extension Host v2 model in `@anarchitects/nx-governance`.

It supports parent epic #219 and reflects the implementation work completed across #307 through #316. It also fits into the broader Governance Ecosystem roadmap documented in [governance-ecosystem-migration-plan.md](./governance-ecosystem-migration-plan.md), [governance-core-contracts.md](./governance-core-contracts.md), and [governance-workspace-adapter-contract.md](./governance-workspace-adapter-contract.md).

This document describes current behavior. It does not introduce new runtime features.

## What Extension Host v2 Means Here

Governance Extension Host v2 is the current transitional implementation that moves governance extensions toward:

- Core-owned extension contracts
- explicit governance-specific registration
- adapter-owned capabilities instead of adapter internals in extension context
- deterministic loading and contribution ordering
- structured extension-loading diagnostics
- explicit migration from the old top-level block and implicit probing

## Responsibility Split

| Area                      | Responsibility                                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Governance Core contracts | Own extension contracts, contribution interfaces, capability registry contracts, and diagnostic contracts.                        |
| Nx plugin host            | Read `nx.json`, discover/load extensions, build runtime context, and run the extension pipeline during Nx-hosted governance runs. |
| Nx adapter                | Produce adapter-owned capabilities such as `capability:nx` without exposing raw Nx internals.                                     |
| Extensions                | Contribute enrichers, rule packs, signal providers, and metric providers.                                                         |

In short:

- Core owns contracts.
- Hosts own discovery and loading.
- Adapters own capabilities.
- Extensions own ecosystem-specific intelligence.

## Implemented Configuration Model

Use the Governance entry in `nx.json.plugins[].options`. The
[registration guide](../../packages/governance/EXTENSIONS.md) describes the
supported shape. The existing `init` and `add-extension` generators use
the same validation and migration path. See the [upgrade procedure](../../packages/governance/README.md#upgrade-an-existing-workspace).

1. Resolve one host entry, allowing the package root or its `/plugin` alias.
2. Validate its `extensions` list and reject conflicting sources before loading modules.
3. Load explicit package specifiers in declared order during assessment.
4. Register valid definitions with Foundation Core. Duplicate extension IDs fail.

The old `nx.json.governance` block is accepted as a migration input with a
warning. An enabled `legacyPluginProbing` requires manual identification of
the modules to keep. The host never searches other plugin subpaths.

## Optional vs Required Extensions

Explicit extension registrations currently support optional vs required behavior through the `optional` flag.

Behavior summary:

- configured optional extension missing: skipped, diagnostic emitted, run continues
- configured required extension missing: diagnostic emitted, run fails
- invalid installed extension definition: diagnostic emitted, run fails
- registration-time error: diagnostic emitted, run fails
- unrelated module-resolution failure inside a loaded extension: run fails

This keeps optional ecosystem intelligence non-fatal while preserving strict failure behavior for explicit required extensions.

## Extension Contracts

The public extension-facing contract is intentionally small:

```ts
export interface GovernanceExtensionDefinition {
  id: string;
  register(host: GovernanceExtensionHost): void | Promise<void>;
}
```

The extension execution context is Core-owned:

```ts
export interface GovernanceExtensionHostContext {
  workspaceRoot: string;
  profileName: string;
  options: Readonly<Record<string, unknown>>;
  inventory: GovernanceWorkspace;
  capabilities: GovernanceCapabilityRegistry;
}
```

Important constraints:

- extension modules must export a named `governanceExtension`
- extension `id` must be unique and non-empty
- extension-facing contracts must remain Nx-free
- extension authors should depend on governance contracts, not Nx APIs
- Nx awareness should come through capabilities

## Minimal Extension Authoring Example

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

## Contribution Types

The implemented contribution surface is:

- `registerEnricher(...)`
- `registerRulePack(...)`
- `registerSignalProvider(...)`
- `registerMetricProvider(...)`

These contributions flow into the existing governance pipeline:

1. register extensions
2. apply enrichers
3. evaluate core policies
4. evaluate extension rule packs
5. build core signals, then collect extension signals
6. calculate core metrics, then collect extension metrics

Execution remains deterministic:

- extension registration follows discovery order
- enrichers run sequentially in registry order
- rule-pack results preserve registry order
- signal-provider results preserve registry order
- metric-provider results preserve registry order

## Capability Registry

Extension context exposes a generic capability registry:

```ts
export interface GovernanceCapability<TData = unknown> {
  id: string;
  version?: string;
  data?: TData;
}

export interface GovernanceCapabilityRegistry {
  has(id: string): boolean;
  get<TData = unknown>(id: string): GovernanceCapability<TData> | undefined;
  list(): GovernanceCapability[];
}
```

The registry is generic and not Nx-specific by contract.

### `capability:nx`

The current runtime exposes one adapter-owned Nx capability:

```ts
const nxCapability = host.context.capabilities.get('capability:nx');
```

Its payload is intentionally small and stable:

- `workspaceRoot`
- `projects[].name`
- `projects[].root`
- `projects[].type`
- `projects[].tags`
- `projects[].targets`

This allows extensions to inspect Nx-aware structure without seeing:

- raw Nx project graph objects
- raw `@nx/devkit` types
- full target configuration objects
- file maps
- adapter snapshots as-is

Richer framework/language capabilities remain future work.

## Diagnostics

Extension loading and registration now produce structured host-local diagnostics.

Supported diagnostic codes:

- `governance.extension.loaded`
- `governance.extension.skipped_optional_missing`
- `governance.extension.missing_required`
- `governance.extension.invalid_definition`
- `governance.extension.duplicate_id`
- `governance.extension.registration_failed`

Current diagnostic behavior:

- diagnostics are deterministic and ordered by discovery/registration flow
- fatal cases still throw
- optional skip behavior is observable through diagnostics
- diagnostics are currently local to extension loading, not a global diagnostics/reporting framework

Future reporting and observability expansion is outside this issue.

## Test Protection

The implementation is now backed by dedicated regression coverage for:

- explicit extension loading and precedence
- legacy migration, conflict handling and absence of implicit probes
- deduplication behavior
- optional vs required extension semantics
- diagnostics ordering and fatal/non-fatal behavior
- deterministic contribution execution ordering
- capability-registry behavior
- Nx-free extension contract boundaries
- adapter-only production of `capability:nx`
