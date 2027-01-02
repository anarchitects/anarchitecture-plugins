# @anarchitects/governance-extension-nx

## Overview

@anarchitects/governance-extension-nx is the Nx-focused Governance extension package. It consumes canonical Governance workspace `nodes` and `relations`, then contributes Nx-specific enrichers, rule evaluation, signals, and metrics through Governance Core extension contracts.

Use this package when you want to register Nx-specific rules, metrics, recommendations, or enrichers in the Governance ecosystem.

## Key Concepts

- Extension boundary: isolates Nx-specific governance intelligence from host and adapter responsibilities.
- Canonical graph inputs: extension behavior reads `workspace.nodes`, `workspace.relations`, `metadata.nx`, and `capability:nx`.
- Capability-aware contributions: extension behavior can react to adapter-provided nx.\* capabilities.
- Core-first contracts: extension registration is defined through @anarchitects/governance-core extension APIs.

## Installation

For normal workspace checks, install the Nx host:

```bash
yarn nx add @anarchitects/nx-governance
```

The host does not install this optional extension. For the API below,
run `yarn add @anarchitects/governance-extension-nx`. To enable it in an
existing Nx Governance host, register it once:

```bash
yarn nx g @anarchitects/nx-governance:add-extension @anarchitects/governance-extension-nx
```

## Quick Start

```ts
import {
  governanceExtensionNx,
  createGovernanceExtensionNx,
} from '@anarchitects/governance-extension-nx';

const extension = createGovernanceExtensionNx();
console.log(governanceExtensionNx.id, extension.version);
```

The extension expects canonical workspace inventory:

```ts
const workspace = {
  id: 'repo',
  name: 'repo',
  root: '/repo',
  nodes: [
    {
      id: 'apps/store',
      kind: 'project',
      sourceSystem: 'nx',
      metadata: {
        nx: {
          projectType: 'application',
          tags: ['domain:commerce', 'layer:app'],
          targets: ['build', 'test'],
        },
      },
    },
  ],
  relations: [
    {
      id: 'nx:apps/store->libs/shared-ui:static:apps/store/src/app.ts',
      sourceNodeId: 'apps/store',
      targetNodeId: 'libs/shared-ui',
      kind: 'dependency',
      metadata: {
        nx: {
          dependencyType: 'static',
          sourceFile: 'apps/store/src/app.ts',
        },
      },
    },
  ],
};
```

## Architecture

```mermaid
flowchart TD
  A[@anarchitects/nx-governance] --> B[@anarchitects/governance-adapter-nx]
  B --> C[@anarchitects/governance-core]
  D[@anarchitects/governance-extension-nx] --> C
```

## Responsibilities

This package owns:

- canonical node enrichment
- canonical relation enrichment
- node/relation-referenced rule outputs
- node/relation-referenced signals
- Nx-focused metrics
- capability-aware Nx interpretation

This package does not own:

- Nx metadata discovery
- Nx extraction
- report rendering
- host orchestration
- Nx generators and executors

## Public API

- governanceExtensionNx
- createGovernanceExtensionNx
- GOVERNANCE_EXTENSION_NX_ID
- GOVERNANCE_EXTENSION_NX_NAME
- GOVERNANCE_EXTENSION_NX_VERSION
- GOVERNANCE_EXTENSION_NX_OPTIONAL_CAPABILITIES
- default export (governanceExtensionNx)

## Usage

Use the exported extension definition in a host composition flow that accepts Governance Core extension definitions.

```ts
import { governanceExtensionNx } from '@anarchitects/governance-extension-nx';

// Register the extension in your Governance host composition.
void governanceExtensionNx;
```

Registered contributions operate on canonical graph facts only. They do not read or emit `projects` or `dependencies` compatibility views.

## Configuration

This package has no standalone configuration file format. Configuration is provided by the host layer (for example, profile composition and extension registration in Nx governance setup).

## Related Packages

- @anarchitects/governance-core: extension contracts and canonical governance model.
- @anarchitects/governance-adapter-nx: supplies nx.\* capabilities and canonical workspace facts.
- @anarchitects/nx-governance: user-facing host that composes adapter and extension packages.

## Compatibility

- Uses Governance Foundation's public `@anarchitects/governance-core` extension
  contracts (`^0.4.7`). The extension has no direct Nx peer dependency.
- The JavaScript host invokes callbacks. Core owns portable evaluation and
  scoring. Use an Nx workspace inventory for Nx-specific contributions.

## FAQ

### Does this package replace the adapter package?

No. The adapter extracts Nx facts; this extension interprets Nx facts through extension contracts.

### Does this package render reports?

No. Rendering and output routing belong to host/runtime layers.

## License

Copyright © 2026 Optimalist BV and Anarchitects contributors.

This package includes the [Apache License, Version 2.0](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/governance-extension-nx/LICENSE)
and [notices](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/governance-extension-nx/NOTICE).
For the installed version, see `LICENSE` and `NOTICE` alongside this README.
