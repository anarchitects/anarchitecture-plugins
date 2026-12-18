# ADR: Nest projects participate fully in the Nx workspace lifecycle

- Status: Accepted target architecture and convergence direction; implementation and compatibility evidence remain pending.
- Date: 2026-11-20
- Acceptance: 2026-11-30 by Johan in capability-owner and technical-maintainer roles; [approval record](https://github.com/anarchitects/anarchitecture-plugins/pull/662#issuecomment-7281028014).
- Convergence amendment: 2026-11-30; accepted as architecture and planning direction.
- Scope: The portable `@anarchitects/nest` plugin and its supported consumers.
- Capability owner and technical maintainer: Johan. Ecosystem policy changes remain with the applicable Meta authority.
- Delivery: [Epic #646](https://github.com/anarchitects/anarchitecture-plugins/issues/646)
- Evidence and acceptance: [capability matrix](../guides/nest-nx-workspace-integration.md).

## Context

The published 0.1.1 plugin supplies native Nest generation, project discovery,
package-manager registration and build/start inference. Its applications, native
Nest members and independent Nx libraries receive different levels of tooling
integration. Running a generated application successfully does not establish
shared configuration, dependency graph correctness, task caching, library
consumption, deployable output or upgrade safety.

The review was prompted by a consumer, but the contract is generic. It covers
empty and established Nx workspaces, mixed frameworks, independent projects and
native Nest monorepos. It does not make Blueprint's product, DDD, database or
hosting choices defaults for unrelated consumers. Within Anarchitects, accepted
[Meta ADR-0026](https://github.com/anarchitects/anarchitecture-meta/blob/665fe6b4761e9ec6a8ec47f82d8059474bf28641/adr/0026-product-grouped-application-host-layout.md)
requires new product hosts at `apps/<product>/<host>`. Preserve explicit nested
roots and stable project identities; portability does not waive that consumer
policy or impose it on unrelated public consumers. No bulk layout migration is
part of this proposal.

The [accepted first-party scaffolding ADR](adr-nest12-first-party-defaults-and-compatibility.md)
keeps native Nest schematics authoritative for framework code and assigns Nx
integration and additive overlays to this plugin. This proposal elaborates that
integration responsibility. It does not revive the
[historical generation proposal](adr-nest-generation-strategy.md), alter the
[HTTP default contract](adr-nest-http-platform-scaffolding.md), or replace
the shipped package README with unimplemented promises.

## Decision

### 0. Preserve requirements while converging on released upstream capabilities

The plugin remains a production-oriented native Nest integration and an
upstream-compatible incubator. Maintaining a competing implementation is not a
goal. Prefer released official Nx capabilities where independent installed-artifact
evidence demonstrates that they satisfy the same accepted requirements. Native
First means Nest retains scaffolding, configuration, compilation and startup;
Nx retains project graph, orchestration and cache ownership. An official package
name, peer range, open PR or merged source change does not establish that parity.

The [convergence matrix and execution roadmap](../guides/nest-nx-workspace-integration.md#upstream-convergence-amendment--30-november-2026)
extend, without removing, C01–C16, S01–S14 and W1–W8. Each capability has a
proposed disposition, evidence gap, verification, maintenance cost and long-term
owner. RETAIN preserves required integration while a gap exists; REUSE delegates
to an existing released owner; CONTRIBUTE UPSTREAM prepares a portable bounded
change; RETIRE removes redundant implementation only after the gates below;
DEFER retains a requirement or optional opportunity with explicit demand and
revisit criteria. These dispositions are accepted planning direction, not implementation approval.
No required capability is currently proposed for unconditional retirement.

The [9 December 2026 assessment](../guides/nest-nx-workspace-integration.md#published-capability-assessment--9-december-2026) applies these decisions to published `@anarchitects/nest@0.2.0` and released Nx 24.1.1. It records the independent-app evidence, consumer configuration costs and remaining ownership decisions by capability.

Before replacing or retiring a plugin-owned implementation:

1. Identify the exact released upstream package, immutable source and integrity,
   admitted versions and capabilities. Review its actual executable surface.
2. Independently pass the applicable original acceptance scenarios in clean
   packed consumers, including failures, restored outputs, inheritance and
   invalidation. Preserve native ownership, adapters/default policy, required
   tooling, canonical contracts and independent library/publication ownership.
3. Review effective targets, scopes, graph, tool selection and TypeORM/other
   plugin composition; prove supported migration, coexistence and rollback
   without replacing consumer policy or silently narrowing public compatibility.
4. Record residual gaps, maintenance benefit and the proposed next owner.
   Johan accepts technical/capability readiness; affected consumer owners accept
   their adoption. Escalate an actual ecosystem-policy change to PWG under Meta
   ADR-0016 before implementation. Requirements cannot be deleted to manufacture
   parity; an accepted owner decision is needed for any scope reduction.
5. Separately authorize implementation, versioned deprecation/removal and release
   under Meta ADRs 0013/0017/0028. Update public guidance and verify the published
   replacement artifact before consumer cutover. Keep a tested recovery path.

Partial parity permits capability-level reuse and a thin complementary plugin.
It does not justify removing the whole package. Required-tooling and upstream-only
remediation policies remain binding: no consumer fork, override, patch or tool
substitution is introduced to bypass a missing upstream capability.

[#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660) owns
released capability comparison. [#661](https://github.com/anarchitects/anarchitecture-plugins/issues/661)
independently owns bounded readiness for Nx PR #35551's discovery and native
build/start inference. They proceed in parallel. Neither is a blanket blocker
for #652, #558, consumer-critical fixes or Blueprint development. The
[dated evidence review](../guides/nest-upstream-convergence-review.md) distinguishes
release evidence, source findings, upstream proposals and pending comparative proof.

Rolling Validated Baseline policy and automation acceptance remain separate.
Meta #72 records PWG acceptance despite stale Proposed wording in the merged
ADR-0014 amendment; Blueprint #105 still needs its own implementation entry.
Manual release-triggered, evidence-based review remains sufficient until approved
automation exists. This amendment activates no automation and grants no new
release, consumer-tooling or public upstream branch authority.

### 1. Maintain explicit ownership

| Owner                         | Responsibility                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Nest                          | Framework scaffolding, module and decorator semantics, adapters, native compiler/start behavior                                            |
| Nest Nx integration           | Discover and adopt Nest projects; integrate configuration; contribute accurate graph/task metadata; provide safe generators and migrations |
| Tool integrations             | TypeScript synchronization, test/lint/format capabilities and their Nx tasks through supported public integrations                         |
| Consumer workspace            | Tool selection, shared policies, project layout/names/tags, dependency strategy, application behavior and delivery choices                 |
| Optional organization tooling | Organization-specific layout, architecture taxonomy, governance, contract and delivery presets                                             |

Reuse official Nest scaffolding and supported Nx/tool APIs. Do not fork framework
templates or create competing implementations of existing tool integrations.
Package scripts and native CLI usage may coexist with Nx, but advertised Nx
commands must retain the promised task semantics. The core remains portable and
MIT-licensed under the repository's existing package exception.

#### Target ownership for newly generated independent applications

**Accepted on 8 December 2026 by Johan as capability owner and technical
maintainer under #646.** [Acceptance record](https://github.com/anarchitects/anarchitecture-plugins/pull/667#issuecomment-7521901743)

For a new full TypeScript ESM or CommonJS app in an empty destination, use ordinary
`nx build <app>` and `nx start <app>` when the workspace uses the default Nest
inference names. Nest runs both commands from the app root. Nx supplies build
inputs, outputs and caching, and marks start continuous and uncached. Direct
package-manager commands retain the generated Nest scripts.

Where a known fresh script collides with its intended inferred target, add
`nx.includedScripts` to the **app's package.json**. Derive the list from
the actual scaffold and exclude only those verified collisions. Retain every
other generated script in the list. When there is no collision, ordinary Nx
script discovery can continue without an allowlist. Once an allowlist exists,
a consumer adding a script must add its name to expose it as an Nx script target.
Editing the direct build or start script then affects the package-manager command
only. Generated guidance must explain both consequences.

Honor the workspace's registered plugin scope and configured target names.
Distinct names such as `compile` and `launch` are a proven choice for consumers
who want their package scripts to own `build` and `start`. Renaming a registered
plugin target can affect every app in scope, so a generator must preserve that
registration. Preserve existing projects and their script overrides on upgrade.
If a selected target already has a custom owner, an existing allowlist conflicts,
or the staged script is unfamiliar, identify the conflict before writing.

Lint ownership follows the separate selection in section 2a. In native mode the
generated Oxlint script remains available to Nx. In admitted shared ESLint mode
the workspace's configured `@nx/eslint` target owns the check. Hiding an Oxlint
script from Nx still leaves it callable through Yarn, as the proof demonstrated.
Section 2a records the accepted exception for explicit ESLint selection. [Lifecycle comparison](../audits/nest-660-2026-12-05/README.md) ·
[Target and cache proof](../audits/nest-646-2026-12-08/README.md)

Changing the documented default script precedence for freshly generated apps
requires breaking-change release intent. The guide records the consumer
upgrade paths and the zero-major release dry run.
[SemVer assessment](../guides/nest-nx-workspace-integration.md#semver-assessment-for-generated-build-and-start-targets)

### 2. Resolve workspace policy before generating changes

Inspect existing project ownership, manifests, package-manager settings, Nx
plugin scopes, target names, shared tooling and TypeScript linking model.
Describe the effective selection and conflicts before mutation.

For new project choices, resolve explicit invocation options first, applicable Nx
generator defaults next, then existing compatible workspace policy, then a
documented supported fallback. Existing user-owned configuration is a preservation
constraint: an option does not silently authorize replacing it. Conflicts require
an actionable diagnosis or an explicit, reviewed migration path. Non-interactive
invocations must make deterministic choices or fail before writes; no hanging
prompt or unannounced tool switch.

Integrate an existing root, package-based or shared-package configuration using
that tool's actual resolution rules. Do not assume every tool supports `extends`
or that all workspaces need root config files. Initialize a missing shared policy
only through documented setup behavior. Keep necessary project-specific overrides
local; do not duplicate a shared policy into every generated application.

This includes linting, formatting, TypeScript, tests, editor settings, ignore files
and generated documentation. In particular, a generated local Prettier config
must not accidentally shadow a selected shared policy. Respect existing formatter
selection and documented opt-outs; do not install a second formatter implicitly.

### 2a. Proposed shared ESLint integration for new applications

[SI-646.1 / #652](https://github.com/anarchitects/anarchitecture-plugins/issues/652)
is a bounded proposal, not a shipped option or implementation authorization.

#### Accepted exception for explicit shared ESLint selection

Johan accepted the bounded omission for a consumer explicitly choosing ESLint. The first-party scaffolding ADR defines the eligible app and artifacts.
The workspace's Nx ESLint integration owns the lint check. In this mode
the scaffold contributes no direct Oxlint lint script. Implementation entry
still requires the selection contract, compatibility assessment and lane evidence.
[First-party scaffolding decision](adr-nest12-first-party-defaults-and-compatibility.md#explicit-shared-eslint-selection) ·
[Owner record](https://github.com/anarchitects/anarchitecture-plugins/issues/652#issuecomment-7526829140)

For consumers who choose Oxlint, the separate upstream candidate is
`@nx/oxlint`. Evaluate its released behavior against the native type-aware
checks, source/test scope, config inheritance, target ownership and cache
invalidation before recommending adoption. Formatter selection remains with
the consumer. [Nx Oxlint integration](https://nx.dev/docs/technologies/oxlint/introduction)

Automatic selection of shared ESLint changes current generation behavior even
without migrating existing files. Review compatibility, opt-out/default behavior,
upgrade notes and Conventional Commit/SemVer impact under
[Meta ADR-0013](https://github.com/anarchitects/anarchitecture-meta/blob/665fe6b4761e9ec6a8ec47f82d8059474bf28641/adr/0013-package-initial-release-and-nx-versioning.md).
No package version or release is selected here.

#### Minimum proposed admission profile

For a fresh, independent full TypeScript ESM or CommonJS app in an empty non-root
destination, an explicit ESLint choice supports two paths.

- In a clean workspace, compose the official Nx ESLint project generator at the
  workspace's Nx version. It supplies its standard dependencies, registration and
  root/project config. Nest schematics retain application scaffolding ownership.
- Where compatible tooling, registration and an ancestor flat config already
  cover the destination, reuse them unchanged. Verify the resolved lint command,
  effective rules and cache inputs for imported policy. A config with missing
  integration needs a separate proof before admission. Preserve exclusions,
  custom targets and tool versions. Diagnose conflicts before writing.

Johan accepted a narrow preview limitation. On Nx 24.1.0, when the matching
`@nx/eslint` package cannot be resolved, an explicit ESLint dry run may stop
before staging and explain that preview requires the package to be available.
The rejection must leave consumer files and the lockfile unchanged and run no
installation. Normal generation can acquire the package. When it is available,
preview the applicable changes without writes or installs. [Owner decision and proof](https://github.com/anarchitects/anarchitecture-plugins/issues/652)

Johan also accepted the behavior for real generation with explicit ESLint and
`--skipInstall`. Honor the Anarchitects generator's no-install contract,
including temporary installs. If the matching ESLint generator package is
unavailable, stop before staging changes and explain both recovery options:
make the matching package available and retry, or allow standard Nx setup by
omitting `--skipInstall`. When the package is available, generate the files
and leave dependency installation to the consumer. [Decision and proof](../guides/nest-eslint-preview-proof.md#implementation-boundary)

The original candidate proof used Nx 24 / matching `@nx/eslint` / ESLint 9,
with observed 24.0.6 remaining unverified. The
[post-#663 follow-up](../guides/nest-nx-workspace-integration.md#nx-241-follow-up-after-pr-663)
proposes Nx 24.1.0 / ESLint 10 as the primary new proof lane, on supported Node 24
with node-modules, covering ESM and CJS. This candidate change is not accepted
new-feature support or implementation authority. Record owner admission of exact
versions before implementation; other lanes need separate evidence.
Preserve the plugin's existing support contract and native path; a narrower new
ESLint capability must not silently narrow existing Nx peers or generation support.

For #652, the proposed selection order is the linter supplied on the command
line, then the consumer's explicit Nx default for this application generator,
then native Nest behavior. The proposed public spelling is `--linter=eslint`.
An existing ESLint config alone cannot select the linter. Once the consumer
selects ESLint, check whether the config and plugin cover the destination.
Record durable identification of apps generated by the new
ESLint mode for later member guards; a filename heuristic must not reclassify
unrelated existing custom owners.

Keep official schematics as the framework source. For explicit shared ESLint selection,
stage the new scaffold and omit only its known Oxlint script/config/tooling entries.
Explicit extra dependencies and unfamiliar upstream output are diagnosed, never
silently stripped. Do not use a minimal template to obtain different framework or
test output. The selected effective Nx task remains owned by `@nx/eslint`, with
its existing custom name and scopes; remove fresh script shadowing, not consumer
targets. Executor-only setups or unresolved target collisions receive guidance.

Preserve the consumer's selected rules and scope; do not introduce type-aware or
architecture-boundary rules where none were selected. Fixtures must nevertheless
prove those policies are retained when enabled, including shared imports and
parser/tsconfig resolution. Preflight checks bounded configuration/version and
ownership prerequisites; it is not a general evaluator or proof of arbitrary
JavaScript config behavior. Run actual rule and cache checks during acceptance.
Imported shared helpers/packages must be represented in effective cache inputs;
config presence alone cannot prove this. If correctness needs an upstream fix or
consumer configuration change, diagnose and track it rather than creating competing
Nest inference or silently changing shared policy.

For initial delivery, plugin-mediated native-member generation into an app created by this new
ESLint mode is rejected before mutation. Full member support is deferred; this guard
does not change native/Oxlint owners or existing custom-owner behavior unrelated
to this capability. Document that direct Nest CLI usage is outside that safeguard.

Minimal/JavaScript ESLint generation, root hosts, new library lint setup,
legacy config migration, implicit workspace initialization and existing-app conversion
are excluded. Existing native behavior for those routes is not removed.
Existing Nx-to-native conversion stays with
[#558](https://github.com/anarchitects/anarchitecture-plugins/issues/558) and
[#565](https://github.com/anarchitects/anarchitecture-plugins/issues/565);
neither is a blanket dependency for fresh generation. Review only the lint-specific
W1/W2 decisions, with W7/W8 evidence accompanying later delivery.

### 2b. Proposed workspace Prettier selection for new apps

**Decision requested from Johan for C03.** For a new independent full TypeScript ESM app, propose `formatter=prettier` to reuse an existing consumer Prettier installation and policy. Propose `formatter=native` to select the native scaffold behavior. Selection on the invocation overrides an applicable Nx application-generator default. With neither selection, keep native behavior. The native boolean `--format` continues to control generation-time formatting. The released official Nx Nest generator also spells the Prettier choice `--formatter=prettier`. [Nx 24.1.1 application schema](https://unpkg.com/@nx/nest@24.1.1/dist/src/generators/application/schema.json)

| Case                                                                                                    | Proposed behavior                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Explicit Prettier with a configured workspace                                                           | Verify that the consumer supplies Prettier, Nx uses it for workspace formatting and the intended policy resolves for the destination. Preserve ancestor/imported config, EditorConfig, root ignores and dependencies.                                                                                          |
| Known, freshly staged native output                                                                     | Omit the scaffold `.prettierrc`, its `scripts.format` write command and its template-only Prettier dev dependency. Remove a corresponding `format` entry from a freshly generated `nx.includedScripts` allowlist. Expose workspace commands in guidance. Generate no package wrapper or project format target. |
| Direct invocation or project-specific command required                                                  | The consumer owns that command's scope. Preserve existing project targets, user-supplied dependencies and intentional project policy. Native selection retains the scaffold's direct package command.                                                                                                          |
| Missing Prettier, conflicting formatter choice, unsupported destination or unfamiliar scaffold contents | Explain the conflict before committing any changes. Clean-workspace setup and adoption of existing apps require separate evidence. Preserve the general additive guard.                                                                                                                                        |

The proposed omissions apply only in the empty destination during initial staging. The accepted ESLint omission has separate authority. This Prettier exception needs its own review under the [first-party scaffolding ADR](adr-nest12-first-party-defaults-and-compatibility.md#proposed-exception-for-explicit-workspace-prettier). No existing app changes merely because a consumer upgrades the plugin or sets a new generator default.

**Command boundary.** From the workspace root use `nx format:check --files=…` for a read-only check. On Nx 24.1.1, the corresponding write also considers root Nx and TS config. For a strict explicit-file write, the proven root command is `prettier --write <paths>`. In the fixture, preserving the app script also preserved a mutating inferred target that ignored the workspace's test-file exclusion. [Script ownership proof](../audits/nest-660-format-policy/README.md#package-script-and-target-ownership)

**Implementation entry.** Review the selector, scope of the omission and absence of a generated package script. A packed candidate must then exercise CLI selection, Nx defaults and native override, dry-run, no-write rejection, repeat invocation, scope under changed shared rules, clean install, independent lint/test selection, preservation of intentional overrides and rollback. Validate any combination with the native generation-time flag before advertising it. Oxfmt selection, automatic formatter installation, editor-on-save behavior, broader app shapes and actual consumer adoption remain separate.

### 3. Compose projects and TypeScript deliberately

Support and document each admitted workspace model: package workspaces with
project references, supported legacy path aliases, independent configurations,
and native Nest owner/member projects. Preserve the active model and do not
silently convert it. Keep Nest compiler requirements local so browser and
framework-neutral packages remain unaffected.

Separate production, test and tooling compilation scopes where needed. Integrate
existing Nx synchronization for reference-based workspaces; do not create a
second reference-maintenance authority. Dependencies must be declared in their
owning packages through the workspace package manager. Do not rely on hoisting
to conceal missing declarations or peers.

Distinguish source-only, buildable and publishable libraries. Preserve externally
owned library builds, exports and releases. A mode is supported only with a proven
consumer path, including transitive dependencies, test transforms and runtime
resolution. The generator must not infer which application consumes a new library.
Once that dependency is explicitly declared, the selected supported compilation
model must work without undocumented consumer repairs.

### 3a. Proposed TypeScript solution enrollment for fresh native apps

**Accepted by Johan in [PR #690](https://github.com/anarchitects/anarchitecture-plugins/pull/690#issuecomment-7577357720).** Offer a choice of TypeScript project model for new independent full ESM apps. The application option is `typescriptProject`, with values `standalone` and `solution`. The released 0.2.0 generator supplied the app used in the original configuration proof. The [packed candidate](../audits/nest-646-typescript-enrollment/README.md#packed-generator-candidate) verifies selection through the generator.

| Consumer selection                                   | Proposed behavior                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Invocation selects a model                           | Use the invocation, including an explicit standalone opt-out from a workspace generator default.                                                                                                                                                                                           |
| Invocation omits the option                          | Use the applicable Nx default for `@anarchitects/nest:application` if configured. Otherwise preserve the native standalone TS configuration. A composite root and registered Nx JS plugin establish capability. Enrolling apps requires consumer selection.                                |
| Solution selected in a compatible workspace          | Keep native Nest generation, compilation and startup. Compose only the new app's TypeScript settings. Allow the consumer's existing Nx JS sync to maintain its root reference and declared dependency edges. Expose which files need synchronization in preview or follow-up instructions. |
| Solution selected with incompatible or missing setup | Diagnose the specific missing workspace solution, package membership or effective Nx JS sync coverage before committing writes. The consumer owns changes to that setup. A legacy root alias on its own does not establish solution membership.                                            |
| Existing app, native member or upgrade               | Use the existing adoption or migration authority for any explicit enrollment. Preserve user-owned references, local overrides and existing published behavior.                                                                                                                             |

**Output and scope contract.** Keep production compilation and startup under Nest, with production-only ambient types. Preserve selected test globals in the test scope. Solution/compiler outputs and incremental state must have a separate, project-specific location so that either task can run or restore its cache without changing the other's files. Resolve both targets and verify actual emitted paths. Keep the existing deployment layout. The workspace owner controls ignore and artifact-publication policy.

**Entry to implementation.** Johan reviews selection, precedence and compatibility for this slice. An implementation needs tests for fresh generation, standalone override, workspace default, rejected preflight with zero writes, repeat invocation and rollback. Recheck a declared dependency chain, native HTTP, selected unit tests, root and scoped type errors, and independent clean output restoration against a packed candidate. Preserve the consumer's previous root membership on rollback. Reverting only the app config left a root reference in the released Nx proof. Legacy runtime aliases and actual consumer adoption require their own evidence and owners. [Fresh generation, output isolation and rollback](../audits/nest-646-typescript-enrollment/README.md) · [C05 dependency and alias proof](../audits/nest-660-typescript-sync/README.md)

### 4. Make graphs and task behavior trustworthy

Prefer deterministic, read-only, scoped inference through public Nx APIs. Graph
construction must not install packages, execute builds or mutate files. Use Nx's
existing JavaScript dependency analysis where sufficient; add dependencies only
for facts it cannot represent, with source evidence and incremental behavior.

Define target ownership and collision behavior across inferred targets, package
scripts, explicit project configuration and target defaults. Preserve Nx's actual
precedence rules. Validate resolved tasks rather than assuming registration means
the expected configuration won. Ordinary documented commands must not silently
lose caching, output restoration, prerequisite ordering or continuous behavior.

Model build, serve/watch/debug, test, lint, typecheck and formatting according to
their selected tools. Separate formatting/checking from mutating fix/write tasks.
Keep deploy, publish, database mutations and fresh external-state checks uncached.
Integration-test caching requires controlled, represented environment/fixtures.

Cacheable tasks must declare relevant source, dependency, toolchain, configuration,
environment and argument inputs and all required outputs. Prove restoration and
invalidation, not just task success. Shared native-owner builds may need broad
inputs initially; document this conservative choice and measure task granularity
before optimizing it. Validate affected selection and safe parallel execution
without requiring Nx Cloud connectivity or automatically configuring CI.

### 5. Define build and delivery boundaries

For every supported builder/library mode, document emitted entrypoints, module
format, assets, source maps, external runtime dependencies and output ownership.
Verify the declared output can run in a clean runtime environment. Reuse supported
Nx pruning/copying/packaging facilities where appropriate and preserve consumer
custom packaging. Unsupported custom builders receive precise manual-review
diagnostics, not a false success claim.

Application runtime dependencies are distinct from development tooling. No
deployment provider, container platform, telemetry service, release workflow or
secret is selected merely by generating or adopting a project. Optional integrations
remain explicit and independently tested.

### 6. Preserve customization through adoption and upgrades

Keep `init`, new-project generation, adoption and versioned migration distinct.
Initialization must not regenerate source or convert existing projects. Plan and
validate supported transforms before committing changes. Rejected preflight or a
failed staged transform must preserve the caller's Tree and persistent workspace.
A public Nx dry-run may stage virtual Tree changes for its preview, but must not
persist files/manifests/lockfiles or run installs. The adapter's separate `dryRun`
preview contract also preserves its supplied Tree. Re-running supported
setup must be idempotent; new-project generation may reject an occupied destination.
Install callbacks run only after successful generation and honor skip-install.

Provide reviewed migrations when plugin-owned configuration or public behavior
changes, with documented rollback and consumer customization boundaries. Assess
new-generation default changes even when no migration is needed; state explicitly
when existing applications require no file migration. An install failure after
files are committed is recoverable failure, not transactional filesystem rollback. Reuse
[epic #558](https://github.com/anarchitects/anarchitecture-plugins/issues/558)
for legacy Nx-to-native conversion; this proposal does not create a competing
converter or activate its separately deferred bulk migration.

### 7. Treat public usability and compatibility as part of the plugin

Schemas, Nx Console descriptions, errors and generated guides must match shipped
behavior. Generated documentation should explain workspace commands, configuration
ownership and supported production output without making a commercial service
the default operational path. Retain necessary upstream attribution and licenses.

Test the packed artifact, exported APIs, schemas, migrations and license material
in clean consumers. Publish exact supported and tested version/layout combinations;
an untested package manager, PnP layout, OS, framework or builder is not implicitly
supported. Retain public Nx API discipline and measure cold/warm graph overhead.

Resolve the current difference between Nx community-listing dependency guidance
and this plugin's tested `nx`/`@nx/devkit` peer strategy through a recorded
compatibility decision. Listing guidance is not evidence that the current runtime
is broken and does not authorize an untested dependency rewrite.

## Acceptance and rollout

Johan accepted the target architecture and convergence roadmap on 30 November 2026. Johan subsequently accepted the explicit-selection exception in section 2a. Exact comparison lanes and future capability replacements retain their evidence gates. Implementation, automation, publication and consumer adoption remain
separate; approval of this document does not waive those conditions.

The linked matrix defines capability IDs, positive/negative expectations,
evidence records, compatibility dimensions and phased work. Acceptance of this
ADR establishes the target contract, not a claim that every capability ships.
Each implementation slice requires current preflight, maintainer review and
focused packed-consumer evidence. Mark explicit limitations instead of treating
all tests or workspace combinations as passed.

The capability owner accepts technical readiness and separately authorizes any
release. Consumers separately authorize adoption. Ecosystem policy amendments
follow Meta authority. This proposal authorizes no publication, application
migration, CI rollout, framework-major upgrade or HTTP default change.

## Alternatives and consequences

- Retaining only native defaults plus build/start registration minimizes transforms
  but leaves workspace policy, library consumption and lifecycle integration to
  repeated consumer work. It does not meet the proposed full integration contract.
- Replacing native generation with custom templates gives uniform output but
  duplicates framework ownership and increases drift; rejected.
- Forcing one root toolchain/layout on all consumers simplifies tests but breaks
  legitimate package-based, mixed-framework and customized workspaces; rejected.
- Composing supported integrations adds compatibility and migration work. The
  benefit is consistent workspace behavior while preserving native Nest ownership.

## References

- [Nx plugins](https://nx.dev/docs/features/nx-plugins)
- [Nx project configuration and precedence](https://nx.dev/docs/reference/project-configuration)
- [TypeScript project linking](https://nx.dev/docs/kb/typescript-project-linking)
- [Sync generators](https://nx.dev/docs/concepts/sync-generators)
- [Migration generators](https://nx.dev/docs/kb/migration-generators)
- [Prettier configuration resolution](https://prettier.io/docs/configuration)
- [Nx plugin distribution guidance](https://nx.dev/docs/kb/publish-plugin)
- [Meta ADR-0015: task caching and distribution](https://github.com/anarchitects/anarchitecture-meta/blob/dd0bda9ca3692a45366fb3156ca7b57d5fdf5f0b/adr/0015-nx-task-caching-and-distributed-execution.md)
- [Meta ADR-0016: architecture and ownership](https://github.com/anarchitects/anarchitecture-meta/blob/dd0bda9ca3692a45366fb3156ca7b57d5fdf5f0b/adr/0016-sdlc-ownership-and-architecture-authority.md)
