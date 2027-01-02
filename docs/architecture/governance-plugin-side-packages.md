# Governance Plugin-Side Package Architecture

This document captures plugin-side package boundaries and composition details that are intentionally kept out of package README files.

## Distribution decision

Use one entry point for workspace users. Installing `@anarchitects/nx-governance`
brings the adapter transitively. The host re-exports its API for compatibility.
The optional extension remains explicitly loadable. No Core CLI or native
toolchain is required.

The reference workspace uses the host directly and the adapter transitively.
The reviewed manifests showed no independent application dependency on either
side package. That observation cannot rule out external npm consumers. Both
packages document standalone APIs. Redirecting them through the host would
raise the adapter's Nx floor from 19 to 19.2 and add an Nx requirement to
the extension. Keep their published identities and import paths. Existing
consumers need no registration or import migration for this Core upgrade.

Use the public Foundation Core range `^0.4.7` throughout. Verify the adapter
version selected by Nx Release in the host manifest before publishing. A
workspace link can mask the previous adapter's exact Core 0.4.1 dependency.
Restore the earlier package set and lockfile together for rollback.

## Package Relationship

```mermaid
flowchart TD
  A[@anarchitects/nx-governance]
  B[@anarchitects/governance-adapter-nx]
  C[@anarchitects/governance-core]
  D[@anarchitects/governance-extension-nx]

  A --> B
  B --> C
  A --> C
  D --> C
```

## Boundary Summary

### @anarchitects/nx-governance

- Nx-facing host package.
- Owns plugin inference, generators, executors, extension loading, and output orchestration.
- Must not duplicate adapter extraction or core evaluation internals.

### @anarchitects/governance-adapter-nx

- Extracts Nx workspace/project graph facts.
- Produces canonical adapter results and capability signals.
- Must not own host orchestration, executor/generator concerns, or rendering concerns.

### @anarchitects/governance-extension-nx

- Extension boundary for Nx-specific governance interpretation.
- Uses Governance Core extension contracts.
- Must not own extraction, host orchestration, rendering, or Nx plugin command surfaces.

## Host Composition Expectations

- The Nx host composes adapter data and extension registrations with Governance Core contracts.
- Adapter capability signals are used by extensions as optional context for ecosystem-specific intelligence.
- Public APIs should remain package-oriented and avoid leaking internal source layout.
