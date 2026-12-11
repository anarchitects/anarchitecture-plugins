# ADR: Nest 12 First-Party Scaffolding and Dependency Discipline

## Status

Accepted

## Context

`@anarchitects/nest` is Nest 12-only tooling. The ecosystem has selected A2/B2/C1/D2/E1/F1, with a target Nest 12-first stack, native authentication and authorization, native mail, Zod, patch-only Nest 11 maintenance and optional reliability composition. These decisions concern runtime package ownership and must not lead to a fork of native Nest schematics.

## Decision

1. Keep the plugin focused on Nx workspace integration, target inference and additive overlays. Native Nest v12 schematics remain the source of Nest scaffolding and versioned framework boilerplate; no duplicate custom Nest templates or speculative APIs.
2. New optional generator presets may compose `@nestjs/authentication`, `@nestjs/authorization`, `@nestjs/mail`, Zod/Standard Schema, and opt-in resilience/outbox/idempotency/locks only when installed official versions and public integration contracts are verified. Avoid making any optional capability a default dependency of all generated apps.
3. Authentication WebAuthn remains an optional `@simplewebauthn/server` adapter in the Auth Brick, not a generic Nest CLI dependency. Policy vocabulary currently belongs in `auth-ts`; Zod transport schemas and public API operations must have a single cross-repository authority, to be designated in a separate Meta contracts-ownership ADR. The Nx generator must never fork, independently author or promote an implementation-generated API spec as canonical.
4. **HTTP platform precedence:** native Node (`@nestjs/platform-node`, Nest 12.3+) is the **first new platform option to implement and independently validate** under amended [Meta ADR-0009](https://github.com/anarchitects/anarchitecture-meta/blob/main/adr/0009-native-node-candidate-default.md), subject to its production/default activation gates. Explicitly select supported platforms/presets through documented, idempotent additive configuration. Do not silently rewrite `main.ts`, change the **shipped** default adapter, remove working dependencies or implicitly migrate consumers; coordinate with [Fastify epic #508](https://github.com/anarchitects/anarchitecture-plugins/issues/508) and the [HTTP scaffolding ADR](adr-nest-http-platform-scaffolding.md). Express and Fastify support remain distinct from native Node support.
5. Nest 12 is the currently verified tooling target; new feature development aims at the latest stable Nest major through verified adoption under [Meta ADR-0022](https://github.com/anarchitects/anarchitecture-meta/blob/main/adr/0022-core-framework-lifecycle-90-day-maintenance.md). This Nest 12-only plugin must not claim Nest 11 tooling support by widening peer ranges or scaffolding obsolete majors. Published libraries with supported previous-major runtimes receive security/critical maintenance for 90 calendar days from their own first verified successor-major release, subject to documented grandfathered commitments. Generator upgrades and release-line changes require independent review.
6. Smoke-test generated clean consumers and dependency installation, ESM/CJS as supported, security/validation behavior and exact package API/peer availability. Update public README only when features ship.

### Explicit shared ESLint selection

Johan accepted one lint-specific exception for #652. When a consumer explicitly
selects ESLint through verified shared policy reuse or standard Nx ESLint setup
for a fresh independent full TypeScript
ESM or CommonJS app in an empty non-root destination, the generator may omit
the pinned scaffold’s known Oxlint config, lint script and Oxlint-only dependency
entries during staging. Preserve all existing files, explicit dependencies and
the general additive guard. Unexpected scaffold contents require a diagnostic
before writing. Automatic selection requires a separate decision.
[Initial omission decision](https://github.com/anarchitects/anarchitecture-plugins/issues/652#issuecomment-7526829140) · [Setup and preview decision](https://github.com/anarchitects/anarchitecture-plugins/issues/652)

### Proposed exception for explicit workspace Prettier

The [C03 proposal](adr-nest-nx-workspace-integration.md#2b-proposed-workspace-prettier-selection-for-new-apps) requests a separate exception for a consumer explicitly selecting existing workspace Prettier for a fresh independent full TypeScript ESM app. It would allow omission of the pinned scaffold's known formatter config, package write script, template-only dev dependency and corresponding generated script allowlist entry during staging. Existing files, explicit dependency choices and consumer-owned targets remain protected by the additive guard. Capability-owner review of this proposal is pending.

## References

- [Meta Nest-first policy](https://github.com/anarchitects/anarchitecture-meta/blob/main/adr/0010-nest-first-runtime-and-dependency-policy.md)
- [Meta auth migration policy](https://github.com/anarchitects/anarchitecture-meta/blob/main/adr/0011-nest12-authn-authz-contracts-and-compatibility.md)
