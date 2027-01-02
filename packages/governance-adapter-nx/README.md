# @anarchitects/governance-adapter-nx

## Overview

@anarchitects/governance-adapter-nx provides Nx-specific extraction and mapping for Governance. It reads Nx workspace/project graph information and maps that data into Governance Core contracts.

Use this package when you need programmatic access to canonical Nx governance inputs, capabilities, and adapter results.

Governance Foundation owns the canonical model and evaluation. The adapter
maps facts from the public Nx graph into that model.

## Key Concepts

- Adapter snapshot: normalized Nx projects, dependencies, ownership evidence, and profile discovery.
- Capability emission: machine-readable nx.\* capability signals for host and extension packages.
- Core contract mapping: conversion from Nx workspace state into Governance Core adapter results.

## Installation

Most users install @anarchitects/nx-governance (the Nx host package):

```bash
yarn nx add @anarchitects/nx-governance
```

For the API below, install `yarn add @anarchitects/governance-adapter-nx`
directly and declare matching `nx` and `@nx/devkit` versions. You can use
this API independently of the plugin's executors.

## Quick Start

```ts
import {
  readNxWorkspaceSnapshot,
  createNxWorkspaceAdapterResult,
} from '@anarchitects/governance-adapter-nx';

const snapshot = await readNxWorkspaceSnapshot();
const adapterResult = createNxWorkspaceAdapterResult(snapshot);

console.log(snapshot.projects.length, adapterResult.capabilities.length);
```

## Architecture

This package sits between Nx data and Governance Core contracts.

```mermaid
flowchart LR
	A[Nx workspace and project graph] --> B[@anarchitects/governance-adapter-nx]
	B --> C[@anarchitects/governance-core]
	D[@anarchitects/nx-governance] --> B
```

## Responsibilities

This package owns:

- Nx extraction
- canonical nodes
- canonical relations
- capabilities
- ownership evidence mapping
- Governance Core adapter mapping
- Nx graph JSON fallback handling

This package does not own:

- canonical governance semantics
- canonical ownership-gap semantics
- applicability semantics for generic metadata rules
- Governance rule evaluation
- recommendation generation
- Nx host orchestration
- Nx generators and executors
- report rendering
- TypeScript workspace discovery
- `tsconfig` parsing
- TypeScript path-alias or import-graph analysis
- TypeScript-specific diagnostics, signals, metrics, or recommendations
- TypeScript adapter or extension semantics

## Public API

### Functions

- readWorkspaceGraphSnapshot
- readWorkspaceGraphSnapshotFromJson
- summarizeWorkspaceGraph
- createNxCapability
- createNxCapabilities
- createNxCanonicalCapabilities
- readNxWorkspaceSnapshot
- createNxWorkspaceAdapterResult
- readNxWorkspaceAdapterResult
- loadNxGovernanceWorkspaceContext
- resolveProjectTagsAndMetadata
- discoverGovernanceProfileFiles

### Types and constants

- GraphAdapter and related snapshot types
- AdapterWorkspaceSnapshot and related adapter types
- NX_CANONICAL_CAPABILITY_IDS and NxCanonicalCapabilityId

## Usage

Use the adapter directly for extraction and capability analysis:

```ts
import {
  readNxWorkspaceSnapshot,
  createNxCanonicalCapabilities,
} from '@anarchitects/governance-adapter-nx';

const snapshot = await readNxWorkspaceSnapshot();
const capabilities = createNxCanonicalCapabilities({
  workspaceRoot: snapshot.root,
  snapshot,
});
```

## Configuration

- Reads workspace data through Nx APIs.
- Discovers governance profiles under tools/governance/profiles/\*.json.
- Supports JSON graph fallback input when consuming exported Nx graph JSON.
- Leaves TypeScript source discovery to the TypeScript adapter.
- Merges package, project and graph metadata in that order. Absent top-level
  values such as an undefined Nx description are omitted. Explicit values
  such as `false` remain part of the evidence.
- Surfaces Nx ownership evidence, including adapter-local CODEOWNERS mapping
  where supported, but does not decide canonical ownership semantics itself.

## Related Packages

- @anarchitects/nx-governance: composes this adapter into Nx executors and generators.
- @anarchitects/governance-core: target contract model and deterministic governance logic.
- @anarchitects/governance-extension-nx: consumes adapter capabilities for Nx-specific governance interpretation.
- @anarchitects/governance-adapter-typescript: TypeScript discovery and normalization.
- @anarchitects/governance-extension-typescript: TypeScript interpretation.

## Compatibility

- Nx / `@nx/devkit`: >=19 and <25, including Nx 24.
- Uses the public `@anarchitects/governance-core` contracts (`^0.4.7`).

### Nx host dependencies

Declare matching `nx` and `@nx/devkit` versions in your workspace. These are
peer dependencies so the plugin uses your existing host toolchain. When
upgrading from a release that installed devkit transitively, add it explicitly
at your workspace's Nx version before installing this release.

## FAQ

### Should workspace users call this package directly?

Usually no. Nx users typically interact with @anarchitects/nx-governance commands. Direct adapter usage is for library integration and advanced tooling.

### Does this package evaluate governance rules?

No. It extracts and maps Nx data; rule and metric evaluation belongs to Governance Core and extension packages.

### Does this package parse tsconfig files or build a TypeScript import graph?

No. Those responsibilities belong to the TypeScript adapter. This
package only extracts Nx-owned workspace and graph context.

### Does this package make every Nx node a project-like governance subject?

No. The adapter supplies Nx facts. Foundation Core determines whether
missing-domain and missing-layer rules apply.

## License

Copyright © 2026 Optimalist BV and Anarchitects contributors.

This package includes the [Apache License, Version 2.0](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/governance-adapter-nx/LICENSE)
and [notices](https://github.com/anarchitects/anarchitecture-plugins/blob/main/packages/governance-adapter-nx/NOTICE).
For the installed version, see `LICENSE` and `NOTICE` alongside this README.
