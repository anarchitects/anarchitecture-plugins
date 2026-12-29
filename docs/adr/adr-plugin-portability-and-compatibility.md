# ADR: Plugin portability and compatibility

- Status: Accepted
- Date: 2026-12-29
- Accepted by: Johan, Plugins capability owner and technical maintainer
- Scope: All Plugins packages, generators, inferred tasks, executors, migrations
  and shared tooling
- Owner: Plugins maintainers

## Context

A team should be able to commit one Nx configuration and use it on Windows,
macOS and Linux. A developer changing laptops or a CI job changing runners
should not have to rewrite the project graph.

The Rust plugin exposed a gap in how we describe support. Version 0.0.6 can
build and stage native artifacts on all three priority hosts. Its older
`cacheBuilds` option builds fresh outside macOS ARM64, while opting into
`stageBuilds.<profile>.localCache` can make the same build fail there. Testing
ordinary execution alone missed the effect of enabling an optimization.

The repository also builds with one Nx version while consumers use several. A
development lockfile gives us a reproducible build. Consumers need to know which
combinations work for their projects.

## Decision

**Design for the widest practical range of supported consumer environments.**
Make portability the default for every applicable capability. Keep differences
in tool invocation, paths and artifact formats inside the plugin. Preserve
explicit project configuration and the public task names, dependencies, outputs
and failure behavior consumers rely on.

### Compatibility targets

- **Operating systems.** Support native Windows, macOS and Linux for development
  and CI. Start with Windows x64 (MSVC for Rust), macOS ARM64 and Linux x64
  glibc. Identify architecture, ABI, libc and toolchain where they affect
  behavior. Verify additional combinations such as macOS x64, Linux ARM64, musl
  and Windows ARM64 independently.
- **Node.js.** Support every
  [Active LTS and Maintenance LTS line](https://nodejs.org/en/about/previous-releases)
  compatible with the selected host stack. Check the intersection of Node, Nx,
  framework and tool requirements. State minimum minor or patch versions where
  required. Current and prerelease testing can give early warning.
- **Nx.** Aim for Nx 19 onward through the latest stable major for packages that
  integrate with Nx. Use stable public APIs available at the lowest viable
  version. Document the specific API or toolchain constraint behind a higher
  minimum and verify each new major before widening the advertised range. Keep
  host-owned `nx` and first-party `@nx/*` peers aligned.
- **Languages and runtimes.** Support the languages a capability serves,
  including mixed-language workspaces. Use native project metadata, tools and
  lockfiles. Require a language runtime or SDK only where needed. Keep unrelated
  projects usable without optional toolchains.
- **Frameworks and tooling.** Cover applicable framework versions, TypeScript,
  package managers, build tools, test runners, compilers and SDKs. Target stable
  releases and retain existing maintenance commitments. State any required
  linker, module format, package manager or platform-specific prerequisite.

These targets guide engineering work. The [support matrix](../support-matrix.md)
and versioned package guides describe actual coverage. This decision leaves
published ranges and release history unchanged.

### One configuration across hosts

- Use native path and process APIs. Handle spaces, separators, executable
  suffixes, argument boundaries, signals, locked files and cleanup. Avoid
  implicit dependencies on a particular shell or a developer's installed tools.
- Keep discovery free of installation, compilation and network side effects.
  Scope optional integrations to relevant projects. When a tool is required and
  unavailable, identify the affected task, missing prerequisite and remedy.
- Aim for full cache restoration on all three priority hosts. On a valid host
  without safe cache restoration, select fresh execution before cache lookup.
  Preserve the selected artifacts and downstream ordering. An optimization must
  not force consumers to maintain separate workspace configurations.
- Never treat a failed integrity check, unreviewed executable dependency,
  incompatible target or conflicting output owner as a cache miss. Stop the
  affected operation if the same safety guarantees cannot be met.
- Separate cache entries by all inputs that affect the result, including host
  and target, architecture, ABI, toolchain, relevant environment and resolved
  dependencies. Verify restoration after deleting outputs, compare bytes and run
  the real consumer. Local evidence alone cannot establish safe remote or
  distributed reuse.

### Versions and polyglot projects

Prefer compatible version ranges for consumer dependencies. Use exact versions
in lockfiles, reproducible fixtures and release records. Justify a consumer pin
with a concrete upstream or safety constraint and state when to revisit it. Use
public APIs and small compatibility adapters where they preserve behavior. Avoid
private imports, a second copy of the host tool or a forced upgrade for an
optional feature.

The package manager used to build this repository does not dictate the
consumer’s package manager. Exercise relevant differences in installation, peer
resolution and command invocation across npm, Yarn and pnpm when the plugin
interacts with them.

For example, a plugin using an API introduced in Nx 19.2 can set that floor. A
newer API used only by an optional integration should first be isolated from the
common path. A package that does not use Nx directly needs no Nx peer.

Nx owns orchestration. Native tools own resolution, compilation and packaging.
For example, a Rust crate can feed Node-API and WebAssembly consumers without
making Node a prerequisite for a Cargo-only build. Apply the same principle to
Python environments, JVM builds and other integrations where relevant. Keep
language bindings, distributed binaries and application runtime support with the
packages that own them.

Follow the
[Nest compatibility decision](adr-nest12-first-party-defaults-and-compatibility.md)
and applicable framework lifecycle policies. A framework-specific maintenance
window does not automatically apply to Node.js, Nx or other tools.

## Verification and rollout

Use existing package tests, packed consumers and CI. Select checks by what
changed and reuse passing evidence when the inputs and behavior still match.

1. Exercise a clean install and representative consumer workflow on each
   priority OS. For platform-sensitive changes, run the affected feature on real
   native runners with the same project configuration. Exercise generators twice
   where applicable, inspect the graph and execute the result.
2. Sample the lowest declared Nx version, each supported major and the newest
   compatible stable release. Cover every applicable Node LTS line across those
   jobs. Add combinations where constraints interact. Use representative
   combinations instead of repeating every permutation.
3. For optional features, exercise enabled and disabled paths, safe fallback,
   invalid inputs and recovery. Verify native binaries by loading or running
   them. A successful install or a mocked platform check alone is insufficient.
4. Record the supported range, tested combinations and known gaps by capability
   in the package guide and support matrix. Distinguish **verified**, **fresh
   execution only**, **unverified** and **unsupported**. For a gap, identify the
   reason, safe alternative, responsible maintainer and revisit condition.

For new features, verify equivalent behavior on all three priority hosts before
claiming general support. When a platform limitation is unavoidable, scope it to
the affected capability and document a safe path before release. Missing CI
coverage alone does not justify a permanent exclusion. Close existing gaps
incrementally, prioritizing configurations that break supported builds. A
confirmed portability regression belongs in the shared plugin. Use the existing
issue and PR process. Publish migration guidance and apply the
[versioning decision](adr-package-initial-release-and-nx-versioning.md) when
narrowing support or changing public behavior.

## Consequences

Consumers can adopt features without synchronizing every workstation and CI
image. Maintainers take on compatibility testing and occasional adapters.
Sampling limits CI cost but can miss interactions. Add a regression case for
each confirmed failure and expand coverage where the risk warrants it.

Restricting all packages to the repository's pinned stack would exclude viable
consumers. Promising every possible combination would hide upstream conflicts
and make the support matrix unreliable. Capability-specific evidence keeps the
broad portability goal measurable.
