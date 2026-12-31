# Nest Nx workspace integration: capabilities and acceptance

Date: 2026-11-20. Architecture and convergence direction accepted by Johan on
2026-11-30; expanded implementation/compatibility evidence remains pending.

Convergence amendment: 2026-11-30. The original capability, scenario and workstream
contracts remain intact. See the [current evidence review](nest-upstream-convergence-review.md)
and [accepted convergence direction](#upstream-convergence-amendment--30-november-2026).

**31 December 2026.** Start with the [recommendations for Nx 24.2.1](#capability-recommendations-for-nx-2421)
and [next steps for #646](#next-steps-for-646). The earlier assessments
describe their original releases and fixtures.

- [Accepted architecture decision](../adr/adr-nest-nx-workspace-integration.md)
- Delivery epic: [Epic #646](https://github.com/anarchitects/anarchitecture-plugins/issues/646)
- Capability owner / technical maintainer: Johan; no implementation assignees or dates are allocated here.
- Document executor: Codex at the maintainer's request. Critical design review is recorded below; Johan's capability-owner and technical approval is recorded below; implementation evidence remains pending.

## Review baseline and evidence limits

The original 20 November baseline is published `@anarchitects/nest@0.1.1`, inspected in an installed
consumer and against Plugins main at
`31a5e31bdf00c4a408db5b59bf3fc9391a0ef165`. Meta main was checked at
`dd0bda9ca3692a45366fb3156ca7b57d5fdf5f0b`. This documentation change does not
include concurrent uncommitted TypeORM work or claim its results.

Source inspection establishes implementation shape, not fresh test execution.
Prior release records retain their own exact tested lanes. The new scenarios
below are **pending**, including those which reuse existing fixture mechanisms.
No runtime implementation, dependency change, new test run or support expansion
is delivered by this document.

### Source evidence

All repository paths in this table refer to the immutable Plugins revision above.

| ID  | Inspected source                                                                                                                  | Observation                                                                                                                                |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| E01 | `packages/nest/src/plugins/plugin.ts`; `src/utils/build-target.ts`, `start-target.ts`, `read-build-outputs.ts` under that package | Native config discovery, build/start inference, effective outputs/config inputs and conservative native-owner inputs exist                 |
| E02 | `packages/nest/src/generators/application/generator.ts`; `packages/nest/schemas/application.json`                                 | Official schematic invocation, workspace registration and project metadata; no application linter/formatter/test-runner policy selection   |
| E03 | `packages/nest/src/utils/setup-vitest.ts`, `setup-lint.ts`; package README testing section                                        | Native-member integration adds tooling that independent application generation does not apply equivalently                                 |
| E04 | `packages/nest/src/utils/library-typescript-linking.ts`, `generate-nx-nest-library.ts`; package README consumption recipe         | Linking-model-aware source-only libraries; manual application bundler/test setup is documented; other library modes are not thereby proven |
| E05 | `packages/nest/src/utils/register-package-workspace.ts`, `dependency-install.ts`, `validate-dependencies.ts`                      | Workspace registration, deferred installs and host compatibility mechanisms exist                                                          |
| E06 | `packages/nest/package.json`, `generators.json`, `src/nx-api-boundary.spec.ts`                                                    | Public exports/schemas and Nx API boundary checks exist; no package migration collection; explicit Nx/devkit peers                         |
| E07 | `packages/nest/src/generation-adapter/`; generator and inference specs                                                            | Staged transforms, conflict handling and deterministic-inference checks exist; not proof of every new scenario                             |
| E08 | Fresh 0.1.1 application output and resolved Nx consumer targets reviewed on 2026-11-20                                            | Local Prettier/Oxlint/TS/Vitest defaults; package-script build/test/lint; separate inferred compile/serve retain richer metadata           |

The consumer observation in E08 motivated this audit but defines no generic
directory, domain, database, licensing or deployment requirement. It is not
evidence that all native defaults are incorrect. Project-local config is valid
when its ownership and inheritance are intentional.

### Applicable decisions and unresolved questions

Read root AGENTS and CONTRIBUTING before implementation. The relevant design
sources include the accepted local first-party scaffolding and HTTP-overlay ADRs,
the historical generation proposal (not governing), and the package-versioning
and public-documentation decisions with their recorded statuses. Meta ADRs
0008 HTTP independence, 0009 native defaults, 0010 Nest-first, 0013 versioning,
0014 dependency maintenance, 0015 Nx caching, 0016 ownership, 0017 release authority,
0018 upstream-first, 0022 framework lifecycle and 0024 public documentation apply
within their scopes. Accepted Meta ADR-0026 additionally governs Anarchitects product-host
paths; generic plugin portability is not a waiver. Meta ownership records identify Johan as Nx Plugins capability
owner and technical maintainer; ecosystem policy authority remains separate.

This is a documentation/design review, not a substitute for the mandatory complete
current local/Meta ADR and engineering-guide preflight before implementation.
Re-enumerate and read all required decisions when implementation scope/revisions
change. Do not apply Blueprint's standalone exception to generic plugin consumers.

Decisions still needing review: initial supported tool-choice set and fallbacks;
target collision/migration strategy; admitted builder/library combinations;
package-manager/OS fixture lanes; public dependency distribution policy; handling
custom dynamic configs. The proposed ADR establishes behavior requirements without
inventing shipped CLI options or preselecting these mechanisms.

## Capability matrix

For the current released comparison and remaining owner decisions, see the [9 December capability assessment](#published-capability-assessment--9-december-2026). The baseline below records the original requirements and scenario IDs.

Baseline labels: **Present** means inspected mechanisms exist; **Partial** means
coverage/behavior is uneven; **Gap** means the inspected public surface lacks the
proposed integration; **Audit** means evidence is insufficient for a conclusion.
None of these labels means the new acceptance scenarios have passed.

| ID  | Capability / baseline                                                                  | Required outcome                                                                                                                                                         | Verification / workstream |
| --- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| C01 | Workspace/project discovery — Present (E01/E05)                                        | Preserve explicit roots/names, scope/exclusions and metadata across root, nested, mixed and owner/member layouts                                                         | S01–S04, S12; W2          |
| C02 | Policy resolution — Partial (E02/E04)                                                  | Document explicit-option/default/workspace/fallback resolution; preserve existing custom configs; diagnose ambiguity before mutation                                     | S01–S04, S11; W1/W2       |
| C03 | Formatting/editor/ignore integration — Gap (E02/E08)                                   | Honor selected formatter and shared config; local exceptions deliberate; check/write semantics separate; no accidental Prettier shadowing or duplicate tool installation | S02/S03/S10/S11; W3       |
| C04 | Linter integration — Gap for independent apps (E02/E03)                                | Reuse supported workspace linter and Nx integration; accurate source/test/tooling scope and optional boundary rules                                                      | S02/S03/S07/S10; W3       |
| C05 | TypeScript scopes/linking/sync — Partial (E04)                                         | Respect admitted references/aliases/independent models; keep Nest settings and test globals in correct scopes; use existing sync authority                               | S02/S05/S06/S10; W4       |
| C06 | Tests/coverage/typecheck — Partial (E03/E08)                                           | Supported unit/HTTP test transforms, production/test/tooling typechecks, project-specific report outputs; runner compatibility explicit                                  | S05/S07/S08; W3/W4        |
| C07 | Task naming/ownership — Partial (E01/E08)                                              | Resolved ordinary commands preserve declared task semantics despite scripts, target defaults and competing inference; unsupported conflicts diagnosed                    | S04/S07/S11; W2           |
| C08 | Cache/affected/parallel behavior — Partial (E01)                                       | Complete inputs/outputs; clean restoration; correct affected closure; isolated reports/ports; non-cacheable external mutations                                           | S08–S10/S12; W5           |
| C09 | Dependency ownership and linking — Partial (E05)                                       | Correct runtime/tooling/peer placement under admitted installation layouts; no accidental parent/global dependency resolution                                            | S01/S05/S06/S13; W4       |
| C10 | Library consumption and boundaries — Partial (E04)                                     | Declare supported source/buildable/publishable modes; prove transitive runtime consumption; preserve existing external build/release owners and workspace tags/rules     | S05/S06/S10; W4           |
| C11 | Production artifact contract — Audit (E01/E04)                                         | Entry/module format, runtime dependencies, assets and packaging proven in clean runtime; custom builders supported explicitly or classified for manual review            | S06/S08/S11; W5           |
| C12 | Safe generation/adoption — Present mechanisms (E05/E07)                                | Public dry-run has no persistent writes/install; rejection preserves caller Tree; setup reruns idempotent; staged edits and deferred installs                            | S01/S04/S11; W2/W6        |
| C13 | Upgrade/migration lifecycle — Gap for new integration policy (E06)                     | Versioned migration path and rollback for plugin-owned changes; preserve customization and delegate legacy conversion to #558                                            | S11/S13; W6               |
| C14 | Public UX and documentation — Partial (E02/E06/E08)                                    | Accurate schemas/Nx Console options, diagnostics, workspace commands and support boundaries; no accidental deployment/telemetry commitment in generated guides           | S01/S03/S13; W7           |
| C15 | Portable plugin/runtime/distribution — Present mechanisms, further Audit (E01/E06/E07) | Public APIs, deterministic fast inference, packed exports/licenses/schemas, reviewed dependency strategy and truthful compatibility matrix                               | S12/S13; W7/W8            |
| C16 | Cross-plugin composition — Audit                                                       | Coexist with Angular, JS, test/lint and optional persistence plugins without conflicting target/config/dependency ownership                                              | S02/S07/S14; W4/W8        |

## Scenario acceptance matrix

Every row is **pending**. Capture before/after files and resolved projects/tasks,
exact commands, exit codes and artifact assertions. For negative cases specify
the expected diagnostic and prove absence of side effects. A command merely
appearing in a task graph does not pass execution acceptance.

| ID  | Fixture / action                                                                                                        | Exact expected result                                                                                                                                                   | Negative / preservation assertion                                                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S01 | Empty Nx workspace; generate an app using explicitly selected supported policy                                          | One correctly named project at requested root; workspace membership established once; selected tasks execute; effective policy recorded                                 | Non-interactive ambiguous/unsupported choice fails before file/install changes; dry-run leaves zero changed files                                              |
| S02 | Existing Angular/JS workspace with shared lint/format/TS/test configs; add Nest                                         | Existing policy reused through supported composition; Nest requirements local; existing projects still build/test; correct shared config dependency                     | Existing project source/config and unrelated plugin options unchanged; no second formatter/linter or global Nest compiler settings                             |
| S03 | Add a second independent app with intentional local overrides                                                           | Shared policy not duplicated; overrides preserved; both apps use their own names/roots and report paths                                                                 | No implicit policy replacement or overwriting of first app; local formatter config does not accidentally mask selected shared policy                           |
| S04 | Adopt standalone Nest and owner/member workspaces; include script/explicit/inferred target conflicts                    | Deterministic ownership report; supported adoption preserves source bytes and identities; resolved commands have declared cache/continuous/output behavior              | Custom/ambiguous conflict gets actionable manual-review result before mutation; init never converts source                                                     |
| S05 | App consumes explicitly declared source library A, which consumes library B; references and legacy-alias fixtures       | Graph contains app → A → B; build/typecheck/unit/HTTP tests and runtime pass using the admitted model; existing sync updates correct references                         | Missing declaration/bad export fails clearly; no reliance on root hoisting or global packages; no silent conversion of linking model                           |
| S06 | Consume existing built/publishable library and package app for clean runtime                                            | Existing library builder, exports and release config unchanged; declared entrypoint runs with only delivered artifacts and production dependencies; assets present      | Missing asset/dependency detected; source-only package is not falsely claimed runnable as untransformed external JS                                            |
| S07 | Unit/HTTP tests, lint, typecheck and format check/write across src/test/tools/config                                    | Every declared scope is checked; Nest injection/metadata path exercised; reports isolated; ordinary Nx target names resolve to intended owner                           | Controlled lint/type/test failure produces nonzero result; formatter check does not write; writes/fixes are not falsely replayed from cache                    |
| S08 | Build/test/check miss then hit; delete outputs and restore in clean checkout                                            | Eligible tasks replay; required outputs byte-match prior result; restored production artifact runs; report outputs restored                                             | Undeclared/missing outputs fail the check; mutating database/deploy/publish tasks remain uncached                                                              |
| S09 | Change source, transitive dependency, shared config, compiler/builder version and declared environment input separately | Each relevant change invalidates/selects expected consumer tasks; unchanged repeat reuses eligible results                                                              | Unrelated project change does not select unrelated work unless a documented conservative owner scope requires it; missing base fails safely                    |
| S10 | Tags and dependency constraints, source/test/tooling scopes and concurrent tasks                                        | Valid architecture passes; prohibited dependency fails via selected workspace mechanism; independent tasks run without report/output/port collisions                    | Plugin preserves tag taxonomy and exceptions; no invented business layers; tests/tooling cannot evade their declared checks                                    |
| S11 | Customized configs, malformed files, occupied destinations, install failure and migration rerun/rollback                | Supported transforms preserve custom content; repeat setup has zero diff; unsupported state has exact file/option diagnosis; install failure documented and recoverable | Dry-run has no persistent writes/install; rejected preflight preserves caller Tree; migration rollback restores fixture; no partial failed transform           |
| S12 | Root/nested/owner-member layouts, include/exclude scopes, symlink/path cases; cold/warm graph load                      | Stable project/edge/task result with no inference subprocesses or writes; measured graph cost stays within a reviewed budget                                            | Excluded projects stay excluded; unrelated directories not scanned as projects; unsafe paths rejected; Windows cases required if claimed                       |
| S13 | Install packed plugin and upgrade previous supported configuration in clean supported lanes                             | Public exports, schemas, migration metadata and license files resolve; nx add/list/help and representative generation work; exact versions/OS/manager recorded          | Missing peers and unsupported framework/module/layout combinations fail honestly; no unbuilt sibling checkout dependency or implicit new support claim         |
| S14 | Nest plus Angular/JS/test/lint and optional TypeORM integration                                                         | Each plugin retains target/config/dependency ownership; Nest builds/tests and supported persistence commands execute through resolved inferred targets                  | Separate plugin defects stay separately reported; no direct CLI bypass counted as inferred-target success; no database/tool dependency added to every Nest app |

S07 includes a nontrivial dependency-injection path; a trivial smoke test alone
does not establish transform compatibility. S08–S09 must distinguish local cache
proof from any separately authorized remote-cache evidence. S14's database work
uses disposable resources only when that integration is explicitly in scope.

## Compatibility dimensions and evidence record

Select a bounded, risk-based matrix before implementation and map every advertised
combination to evidence. Do not require an unbounded Cartesian product or use one
successful lane as proof of all combinations. Include the supported Nx floor and
ceiling representatives, admitted Node/Nest/TypeScript/test-tool versions, ESM/CJS,
builders, package managers/install layouts and operating systems. Mixed-framework,
root/nested project and native-member fixtures exercise different ownership paths.
PnP or a platform without evidence must remain explicitly unsupported/unverified.

For each acceptance result record:

- Capability and scenario IDs; fixture identity and source revision.
- Plugin package version and archive integrity; exact resolved toolchain versions.
- OS/architecture, package manager/linker, module mode, builder and workspace model.
- Before/after diff; resolved Nx project/task/dependency evidence; command and exit code.
- Expected and observed positive/negative assertions, including cache provenance.
- Artifact/runtime evidence and logs with no secrets; CI URL when actually run.
- Pass/fail/blocked/not-run, limitation, executor, technical reviewer and acceptance date.

No cells currently have fresh acceptance records. Existing
[HTTP consumer evidence](nest-http-consumer-matrix.md),
[three-adapter release evidence](../releases/nest-three-adapter-generation.md)
and library fixtures are reusable baselines, with their original limitations.

## Workstreams and sequencing

W1–W8 remain epic workstreams rather than eight native child issues. The bounded
shared ESLint proposal now has child issue #652, with implementation deferred.
Split remaining work after contract review and reuse existing owners/issues.
No schedule or implementation assignee is implied.

| ID  | Deliverable                                                                          | Depends on / boundary                                                               |
| --- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| W1  | Review ADR, supported choices, ownership and fixture plan                            | First; capability owner review, Meta review only for ecosystem-policy changes       |
| W2  | Shared detection/plan/apply model; target collision contract and safe setup/adoption | W1; preserve native source and existing registration/scopes                         |
| W3  | Formatter, lint and test composition; complete check scopes and public options       | W2; reuse supported tooling APIs; standalone/member parity                          |
| W4  | TS/dependency/library/architecture and cross-plugin composition                      | W2; integrate W3 where test/TS scopes intersect; preserve established linking modes |
| W5  | Build outputs, runtime packaging, cache/affected/parallel evidence                   | W2/W4; integrate W3 task outputs; no deployment or CI rollout                       |
| W6  | Versioned upgrade path and customization/rollback evidence                           | W2 plus affected W3–W5 changes; legacy conversion remains #558                      |
| W7  | Schemas, generated/public guides, compatibility/distribution decision                | W1 then accompany every shipped slice; no future capabilities advertised as current |
| W8  | Focused packed consumer acceptance and technical readiness report                    | Evidence accumulates per slice; final review after admitted W2–W7 capabilities      |

## Bounded shared ESLint slice: SI-646.1

Tracking: [#652](https://github.com/anarchitects/anarchitecture-plugins/issues/652),
under [#646](https://github.com/anarchitects/anarchitecture-plugins/issues/646).
The maintainer requested design review and documentation only. Implementation and
runtime acceptance remained pending at that review. Johan subsequently accepted
the architecture/convergence direction on 30 November; the implementation and
expressly reserved slice-specific decisions remain pending.

### Dated source evidence

The 2026-11-20 follow-up inspected the application generator and member lint
helper at Plugins `ef118bebcba1cdacbe69111265ce4346bf325ba7`, the 0.1.1
manifest's pinned schematics 12.0.13, and published package sources for Nest CLI
12.0.15, schematics 12.0.16 and `@nx/eslint` 24.0.6 (Nx registry version
24.0.6). These are source/registry observations, not fresh scaffold execution,
installed-consumer acceptance or a supported-version expansion.

Neither the current CLI options nor application schema provides an ESLint
selector. Full TypeScript ESM/CJS templates add Oxlint; minimal templates omit
linting. The plugin invokes schematics directly, so upgrading only the CLI does
not establish shared ESLint integration. Schematics 12.0.16 also changes test
omission and adds skills: any pin upgrade needs its own compatibility review.

Nx ESLint can infer tasks from ancestor configuration and lintable files, including
a config importing a shared package. Mere presence of a config does not prove
coverage: exclusions, parser/type-aware scope, plugin scopes and resolved target
precedence still matter. The current lint-project generator can create local
config and migrate root configuration; invoking it unconditionally is not proof
of non-destructive reuse. Verify the public integration API at each admitted Nx
version and preserve consumer configuration.

[#536](https://github.com/anarchitects/anarchitecture-plugins/issues/536) is a
completed repair of native-member Oxlint scope, not an ESLint integration.
[#506](https://github.com/anarchitects/anarchitecture-plugins/issues/506) is
completed native-tooling baseline coverage. Neither is reopened by this proposal.

### Historical critical review: policy and feasibility

The follow-up review used Plugins main
`6b7c09a0269c894ee00aaae03d4bd6d9db43506b`, PR head
`e35803a9bb35277ea5fe7fca7c9ab28b3e0c72a2`, and Meta
`665fe6b4761e9ec6a8ec47f82d8059474bf28641`. This is a focused design/source
review, not a claim to have completed the later all-ADR implementation preflight.

| Finding                                                                                                 | Required disposition                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Removing fresh Oxlint artifacts is non-additive; the current guard exposes no deletion/replacement API. | Explicit local reconciliation with the accepted first-party ADR before implementation; retain the generic guard. HTTP precedent is not lint authorization.                                          |
| Automatic shared-policy selection changes current generator output.                                     | Record compatibility/default opt-out and SemVer impact even though existing apps are not migrated. No release version is assigned.                                                                  |
| “Established ESLint workspace” was too broad.                                                           | Use the minimum admission profile in ADR 2a; defer automatic setup, local config creation, legacy/config-loader conversion and executor-only setups.                                                |
| Member support could turn this into another integration epic.                                           | Initial path rejects plugin-mediated member generation into an app created by this new ESLint mode before mutation; full support is separate. Preserve unrelated existing native behavior.          |
| Dry-run and failed preflight were conflated.                                                            | Nx public dry-run may populate its virtual Tree, with no persisted files or installs. Failed preflight/staging preserves the caller Tree. Adapter preview additionally preserves its supplied Tree. |
| Shared config imports and rules do not automatically have correct cache inputs.                         | Prove local helper/shared-package invalidation; unsupported dependency tracking needs a diagnosis/upstream issue or separately reviewed consumer setup, not Nest-owned inference.                   |
| Generic layout freedom omitted accepted ecosystem host policy.                                          | Include `apps/<product>/<host>` with an independent stable Nx identity; no hardcoded organization layout in the generic generator.                                                                  |

Applicable authority:
[local accepted scaffolding ADR](../adr/adr-nest12-first-party-defaults-and-compatibility.md),
[Meta ADR-0013](https://github.com/anarchitects/anarchitecture-meta/blob/665fe6b4761e9ec6a8ec47f82d8059474bf28641/adr/0013-package-initial-release-and-nx-versioning.md),
[ADR-0015](https://github.com/anarchitects/anarchitecture-meta/blob/665fe6b4761e9ec6a8ec47f82d8059474bf28641/adr/0015-nx-task-caching-and-distributed-execution.md),
[ADR-0016](https://github.com/anarchitects/anarchitecture-meta/blob/665fe6b4761e9ec6a8ec47f82d8059474bf28641/adr/0016-sdlc-ownership-and-architecture-authority.md),
[ADR-0024](https://github.com/anarchitects/anarchitecture-meta/blob/665fe6b4761e9ec6a8ec47f82d8059474bf28641/adr/0024-public-package-documentation.md)
and [ADR-0026](https://github.com/anarchitects/anarchitecture-meta/blob/665fe6b4761e9ec6a8ec47f82d8059474bf28641/adr/0026-product-grouped-application-host-layout.md).
Meta ADR-0024 is accepted; the local public-documentation ADR remains Proposed.
Shared-config reuse does not accept the proposed governance hierarchy model or
authorize a private cross-product shared package under Meta ADR-0021.

### Bounded delivery and review gates

[ADR section 2a](../adr/adr-nest-nx-workspace-integration.md#2a-proposed-shared-eslint-integration-for-new-applications)
applies to full TS ESM/CJS independent apps in empty non-root destinations.
Explicit ESLint selection uses Nx's standard project setup in a clean workspace.
An existing compatible shared policy is reused with its registration, rules,
target names and cache inputs. Verify policy coverage and preserve exclusions.
Shared imports require effective-rule and helper-only invalidation evidence.

The original candidate matrix is one Nx 24 / matching Nx ESLint / ESLint 9 /
supported Node 24 / node-modules package-manager lane, for both ESM and CJS.
The inspected Nx 24.0.6 is a candidate only. Fix exact versions and package manager
before code work. Existing plugin peers remain `>=23.2.0 <25`; narrower new-feature
admission must be documented and diagnosed without silently withdrawing native
support on existing lanes. Additional ESLint/OS/package-manager lanes need evidence,
not a Cartesian-product test obligation.

The [post-#663 follow-up](#nx-241-follow-up-after-pr-663) proposes a primary
Nx 24.1.0 / ESLint 10 lane for the same bounded scope. Owner admission remains
pending; the earlier candidate and its dated source observations are retained.

The owner accepted the lint-specific exception for explicit shared ESLint selection.
For implementation entry, record the option and default semantics, destination
detection and durable owner identification, compatibility/SemVer impact, and
the exact task/config/cache proof lane. Omission based on automatic detection
requires a further decision. Evaluate `@nx/oxlint` separately for consumers who
choose Oxlint. [Owner decision](https://github.com/anarchitects/anarchitecture-plugins/issues/652#issuecomment-7526829140)

The #652 installed-consumer comparison covered standard setup and configured
reuse in ESM and CommonJS on Nx 24.1.0. Verify the proposed precedence in a packed fixture: a CLI choice overrides
the Nx generator default, an omitted CLI option honors an explicit consumer
default, and omitting both retains native behavior even with a root ESLint config. Explicit selection preserves consumer tooling versions, scopes and
TypeScript policy. Configured reuse needs no generated local ESLint config.

The capability owner accepted a clean-workspace preview diagnostic when Nx
cannot resolve the matching ESLint generator package. Check zero consumer-file
changes and zero install attempts on rejection. With the package available,
check the normal Nx virtual preview. For real `--skipInstall`, the owner also
accepted a check before staging: a missing generator package requires a
diagnostic, while an available package permits generation without installs.
[Decision and executed comparison](https://github.com/anarchitects/anarchitecture-plugins/issues/652) ·
[Preview and skip-install proof](nest-eslint-preview-proof.md)

A [packed selection and member proof](../audits/nest-652-selection/README.md)
verified CLI precedence over explicit Nx defaults and native fallback, checked
the accepted project metadata marker against existing-owner controls, and compared
the generated files with unmodified main. Standard init in a partially configured
workspace also added a lint target to an existing sibling. The report records
the scope and package-resolution limits and the opt-in SemVer recommendation.

For the first delivery, test the narrow pre-mutation guard for plugin member routes;
do not implement full member lint support or an existing-app converter. Direct
Nest CLI conversion is outside that safeguard and must be documented. Keep
#558/#565 ownership and closed #536/#506 intact. Schematics updates, formatter/test
overhauls, HTTP changes, CI rollout and release/adoption remain separate.

### Focused acceptance plan

These are **selected assertions** from parent scenarios, not completion of all
S01–S14. In particular, no new build packaging, transitive library integration,
migration engine, performance programme or TypeORM acceptance is required here.

| Parent scenarios | Minimum evidence for this slice                                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S02–S03, S12–S14 | Packed public ESM/CJS generation in the single admitted lane; nested product/host root with independent project name; second app and existing Angular/JS source/config unchanged.                                                                                                                                                                                       |
| S04, S07         | Resolved default/custom lint task, cwd, scopes and precedence; excluded destination and conflicting targets diagnosed; no shadowing or duplicate Nest-owned lint target.                                                                                                                                                                                                |
| S07, S10         | A fixture with selected shared, type-aware and boundary rules rejects deliberate violations; one simpler policy remains unchanged. Check declared src/test/tool/config scope, parser resolution and ignored outputs. No new rule mandate.                                                                                                                               |
| S08–S09          | Local cache hit plus invalidation for source, ancestor config, imported helper/shared package and relevant rule/type dependencies. Fix mode must execute rather than replay a check result. No remote-cache rollout.                                                                                                                                                    |
| S11              | Public dry-run previews available tooling or diagnoses the accepted missing-package case; neither writes consumer files nor installs packages; failed preflight/staging preserves caller Tree; occupied/custom destinations rejected; deferred install/skip-install behavior retained. Post-commit install failure has recovery guidance, not a false rollback promise. |
| S04, S11         | Plugin member generation into an app created by the new ESLint mode rejects before mutation; representative native/Oxlint owner behavior stays intact. Direct CLI limit is documented.                                                                                                                                                                                  |
| S07, S13         | Exact pinned scaffold comparison: only approved lint artifacts/metadata differ; no added Oxlint in ESLint mode; explicit/custom entries preserved or diagnosed; native and minimal/JS baseline behavior retained.                                                                                                                                                       |
| S13              | Schemas and package/generated docs match the packed candidate; executable quick start and archive contents checked per ADR-0024. Relevant build/test smoke checks preserve existing documented limitations; this is not a whole-suite compatibility claim.                                                                                                              |

Initial scope excludes minimal/JavaScript ESLint generation, root hosts, new-library
lint setup, implicit policy initialization and existing-project conversion. Unsupported ESLint
requests must not break the established native routes.

Record exact artifact integrity, versions, OS/manager/linker, command exit codes,
before/after diff and positive/negative assertions. Keep existing limitations
(such as CJS/Jest installation and Node-version constraints) visible. An upstream
or pre-existing failure remains separately recorded; do not silently weaken the
acceptance assertion or patch a different integration to make this slice pass.

Sources: [Nest CLI reference](https://docs.nestjs.com/cli/usages),
[Nx ESLint integration](https://nx.dev/docs/technologies/eslint/introduction),
[ESLint configuration resolution](https://eslint.org/docs/latest/use/configure/configuration-files),
[staged adapter](https://github.com/anarchitects/anarchitecture-plugins/blob/6b7c09a0269c894ee00aaae03d4bd6d9db43506b/packages/nest/src/generation-adapter/run-nest-schematic.ts)
and [additive guard](https://github.com/anarchitects/anarchitecture-plugins/blob/6b7c09a0269c894ee00aaae03d4bd6d9db43506b/packages/nest/src/generation-adapter/additive-transform.ts).

## Existing work and closure boundaries

- [#478](https://github.com/anarchitects/anarchitecture-plugins/issues/478),
  [#498](https://github.com/anarchitects/anarchitecture-plugins/issues/498),
  [#543](https://github.com/anarchitects/anarchitecture-plugins/issues/543) and
  [#607](https://github.com/anarchitects/anarchitecture-plugins/issues/607) provide
  earlier core/generation/library/HTTP work. This epic extends their baseline;
  it does not reset completed work or claim all new criteria were previously met.
- [#558](https://github.com/anarchitects/anarchitecture-plugins/issues/558) and its
  #559–#568 children own legacy Nx-to-native conversion. Coordinate target, TS,
  tooling and packaging contracts with them; do not duplicate or reparent them.
  [#636](https://github.com/anarchitects/anarchitecture-plugins/issues/636) remains
  independently deferred bulk migration. No new blocker edge is implied.
- [#581](https://github.com/anarchitects/anarchitecture-plugins/issues/581) owns
  optional canonical contract verification; it is not a generic core dependency.
  Optional HTTP presets remain separately tracked under #635.
- TypeORM [#642](https://github.com/anarchitects/anarchitecture-plugins/issues/642)
  and [#644](https://github.com/anarchitects/anarchitecture-plugins/issues/644)
  concern another plugin. Their fixes and consumer proof are independent; this
  broader epic must not become a blanket prerequisite for bounded defect fixes.

Close the epic only after the ADR's status is resolved, all admitted capability
rows have accepted evidence (or explicit owner-accepted deferrals with rationale
and revisit criteria), upgrade/docs contracts match actual delivery, and a
technical readiness record identifies the exact artifact/revision. Deferral is
not a pass. Release/publication, consumer adoption and CI rollout require their
separate authorizations. No future package version is reserved by this plan.

## Official guidance consulted

- [Nx plugin architecture](https://nx.dev/docs/features/nx-plugins)
- [Nx TypeScript linking](https://nx.dev/docs/kb/typescript-project-linking)
- [Nx Vitest integration](https://nx.dev/docs/technologies/test-tools/vitest/introduction)
- [Nx Oxlint integration and experimental limits](https://nx.dev/docs/technologies/oxlint/introduction)
- [Nx ESLint integration](https://nx.dev/docs/technologies/eslint/introduction)
- [Nx module boundaries](https://nx.dev/docs/core-features/code-organization/enforce-module-boundaries)
- [Nx sync generators](https://nx.dev/docs/concepts/sync-generators)
- [Nx migration generators](https://nx.dev/docs/kb/migration-generators)
- [Nx deployment pruning](https://nx.dev/docs/kb/deploying-node-projects)
- [Nx public plugin distribution guidance](https://nx.dev/docs/kb/publish-plugin)
- [Prettier resolution](https://prettier.io/docs/configuration) and [shared configurations](https://prettier.io/docs/sharing-configurations/)

Consulted on 2026-11-20. Recheck exact installed-version APIs during each
implementation slice; a current web page is not proof that an API exists at every
advertised Nx version.

## Upstream convergence amendment — 30 November 2026

**Accepted architecture/planning direction on 30 November 2026; comparative
runtime proof remains pending.** [Johan's capability-owner and technical approval](https://github.com/anarchitects/anarchitecture-plugins/pull/662#issuecomment-7281028014)
covers the reviewed roadmap and target contract. Proposed disposition/owner and
proof-lane labels below identify future implementation choices subject to their
recorded gates; they do not authorize execution or transfer ownership. This amends the proposal delivered by merged [#647](https://github.com/anarchitects/anarchitecture-plugins/pull/647).
It preserves every C01–C16 capability, S01–S14 scenario and W1–W8 workstream above.
The plugin is both a viable production-oriented integration and a portable
incubator for upstream Nx integration. Its continued existence is justified by
verified gaps, rather than a preference for permanent duplication.

The [dated review](nest-upstream-convergence-review.md) records the complete
architecture preflight, exact released artifacts, source revisions, upstream
ancestry, security reconciliation and actual Project #23 changes. Its source
observations are **not** new packed-consumer passes. The earlier E01–E08 evidence
retains its original date; published 0.1.2 and Nx 24.1.0 are the new comparison
baseline, not a retroactive rewrite of the original audit.

### Capability ownership and convergence matrix

Read the following two tables together by C ID. Each row retains the original
requirement and authoritative S/W mapping above. Additional authorities:

- **N:** accepted local first-party Nest/HTTP ADRs and Meta 0008 HTTP, 0009,
  0010, 0011 and 0022: native ownership, explicit adapters, security and latest
  stable framework lifecycle. Omission follows the supported Nest default;
  the plugin does not switch to Node ahead of Nest.
- **X:** Meta 0015 and #646: Nx graph/orchestration/cache; consumer-owned tools,
  scopes and task policy. Meta 0026 applies product/host layout to Anarchitects
  consumers without imposing it on unrelated public users.
- **L:** accepted #585 evidence, Meta 0012 and 0021: independent publishable
  libraries, canonical Contracts ownership and public upstream reuse.
- **G:** Meta 0013/0016/0017/0018/0024/0028: compatibility, architecture and
  release authority, required-tooling/upstream remediation, public documentation.
  Accepted consumer requirements, including Blueprint ADR-0012, remain binding.

“Nx released” below means the inspected **24.1.0** artifact, including its use
of companion Nx integrations. It is not a claim of fresh execution. “U1” is open
Nx #35551 (native discovery/build/start); “U2” is open #36881 (bundler selection);
“U3” is #35503 (native integration direction). Follow-ups are proposals, not
upstream commitments. No Nx native Nest inference entry point was found in the
24.1.0 archive. `@anarchitects/nest` observations refer to **0.1.2**.

| Capability / authority                          | Current Anarchitects implementation                                                                  | Released Nx equivalent                                                     | Upstream opportunity                                                 | Remaining gap                                                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| C01 — topology; N/X                             | Read-only owner/member discovery with metadata and scope checks                                      | Nx project discovery exists; no released native Nest owner/member plugin   | U1/U3; member topology separately                                    | Released native discovery parity; custom paths and measured graph cost                                   |
| C02 — policy resolution; N/X/G                  | Native scaffolding, explicit HTTP defaults and bounded metadata overlays; no general tooling planner | Generator linter/formatter/test choices via Nx Node integration            | Separate native-generation/policy integration after U1               | Consumer-policy precedence, ambiguity and safe native integration                                        |
| C03 — formatting/editor/ignore; X               | Native local formatting; shared-policy integration gap                                               | Nx formatter selection and workspace format tooling                        | Separate policy adapter; no new formatter engine                     | Real shared resolution and avoiding unintended local shadowing                                           |
| C04 — lint; X/G, #652                           | Native Oxlint/member scope; independent shared ESLint gap                                            | Existing Nx ESLint inference/execution and generator integration           | #652 reuse; generic native policy seam separately                    | Explicit omission accepted; verify effective rules, cache and member safeguards                          |
| C05 — TS/linking/sync; N/X/L                    | Model-aware library aliases/references; local Nest config                                            | Nx JS linking, graph and sync mechanisms                                   | Native composition follow-up                                         | Native app → transitive libraries across admitted models without root policy rewrite                     |
| C06 — tests/coverage/typecheck; N/X             | Native ESM Vitest/CJS Jest; member SWC setup; uneven independent composition                         | Nx 24.1 Vitest/Vite 8 metadata guard and Jest 30.5/Node 24.9 gate          | Separate native test integration; fork #2 only fixes plugin tests    | Nontrivial DI, all scopes/reports and native/custom runner parity                                        |
| C07 — task ownership; N/X                       | Configurable registration-wide build/start names; collisions remain a risk                           | Nx precedence/orchestration exists; generated Webpack/Node tasks differ    | U1 native build/start; collision follow-up if outside admitted scope | Effective script/explicit/inferred target behavior and safe naming migration                             |
| C08 — cache/affected/parallel; X                | Config-chain inputs, outputs, owner-wide inputs and dependency builds                                | Nx cache/affected/scheduling; no released native Nest metadata adapter     | U1 related correctness; broader member/cache follow-up               | Prove inference-cache and task-cache invalidation independently; restoration and isolation               |
| C09 — dependencies/linking; N/X/L               | Workspace registration, dependency ownership, deferred install and installed-host checks             | Nx generators/package-manager integration                                  | Separate native setup/adoption follow-up                             | Native owner resolution, strict peers and consumer-policy preservation                                   |
| C10 — libraries/boundaries; N/X/L               | Native members, independent source libraries, preserved external publishable builds                  | Nx JS/library builds, exports and selected boundary integrations           | Separate native composition/compatibility follow-up                  | Transitive source and published artifacts; no forced conversion to Nest members                          |
| C11 — production artifacts; N/X/L               | Native outputs and existing consumer recipes; arbitrary packaging unaudited                          | Nx JS prune/copy/deployment mechanisms exist                               | U2 concerns Nx bundlers; packaging integration separately            | Exact native assets, dependency manifests, module format and clean production runtime                    |
| C12 — safe generation/adoption; N/G             | Official schematics, staged transforms, init/dry-run and deferred installs                           | Nx Tree/callback/setup mechanisms; app generation owns different templates | Separate native generator/adoption PRs under U3                      | Native source preservation, members, explicit adapters, custom rejection and rollback                    |
| C13 — upgrades/migration; N/G, #558             | No public migrate-to-native generator or package migration collection                                | Released Nest 11→12 migration, not legacy Nx→native lifecycle conversion   | Separate migration PR after supported target exists                  | Effective build/deploy parity, versioned upgrades and safe single-project rollback                       |
| C14 — UX/docs; G                                | Packaged README, schemas, aliases, exact limitations                                                 | Nx help/list/add and public docs                                           | Focused inference docs after U1; later native lifecycle docs         | Consistent public contract and verified quick start for each replacement                                 |
| C15 — portability/distribution/performance; X/G | MIT core/E2E; public Nx API boundary and explicit peer strategy                                      | Nx-owned package distribution/internal APIs in core                        | U1 portable core; distribution agreement separately                  | Exact Nx 24.1 proof, OS/manager coverage, graph budget and external-plugin API discipline                |
| C16 — cross-plugin composition; N/X/L/G         | Generic Nest integration; TypeORM and other owners remain separate                                   | Nx graph/task composition plus tool plugins                                | Separate composition fixtures/issues                                 | Effective inferred persistence tasks and mixed Angular/JS/tool ownership; no runtime policy substitution |

Maintenance cost is a qualitative estimate of the **residual adapter**, not a
staffing commitment: low = documentation/configuration glue; medium = bounded
versioned integration and fixtures; high = transformation, migration or broad
composition maintenance. The proposed long-term owner does not transfer authority
before acceptance. Every replacement criterion also requires gates R1–R6 below.

| ID  | Proposed disposition | Verification required                                                         | Consumer impact                                                 | Maintenance cost | Proposed long-term owner                                       | Evidence-driven replacement criterion                                                            |
| --- | -------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| C01 | CONTRIBUTE UPSTREAM  | S01–S04/S12; root/nested/member/excluded paths and cold/warm graph            | Preserve names/roots/member identities                          | Medium           | Nx native integration; Nest config owner                       | Released discovery passes every admitted topology; retain member adapter until its parity passes |
| C02 | RETAIN               | S01–S04/S11; explicit/default/destination/fallback and ambiguity              | Preserve chosen tooling and custom configs                      | High             | Consumer policy; Nx native integration                         | Released planner preserves accepted precedence and diagnostics with no policy substitution       |
| C03 | REUSE                | S02/S03/S10/S11; check vs write, ancestor/imported config                     | Avoid config shadowing or extra tool installs                   | Low–medium       | Selected formatter and Nx                                      | Native generation composes selected policy; remove only redundant formatting glue                |
| C04 | REUSE                | #652 gates plus S02/S03/S07/S10/S11; actual ESLint failure/cache probes       | Existing lint/native routes preserved; new default needs review | Medium           | Nx ESLint + consumer policy                                    | Released native path passes accepted lint-specific selection/omission/member contract            |
| C05 | REUSE                | S02/S05/S06/S10; references and aliases separately                            | Preserve TS model and library build owners                      | Medium           | Nx JS/sync + consumer TS policy                                | Native app/library chains pass without competing sync or path workarounds                        |
| C06 | REUSE                | S05/S07/S08; DI metadata, positive/negative tests and isolated reports        | Runner changes require explicit consumer decision               | Medium           | Native Nest conventions + selected Nx test tools               | Same admitted native runner/typecheck behavior and published-library DI pass                     |
| C07 | CONTRIBUTE UPSTREAM  | S04/S07/S11; resolved tasks, names, continuous/cache semantics                | No silent target rename or script shadowing                     | Medium           | Nx native inference + consumer targets                         | Released inference and reviewed migration preserve ordinary command semantics                    |
| C08 | CONTRIBUTE UPSTREAM  | S08–S10/S12; inherited/package config, lock/tool inputs, restore/affected     | Prevent stale or incomplete build reuse                         | High             | Nx cache/graph; native metadata adapter                        | Released adapter passes task and graph-cache mutations, restoration and parallel isolation       |
| C09 | REUSE                | S01/S05/S06/S13; clean strict install, owner-local resolution                 | Keep manifests/lock/workspaces and library peers                | Medium           | Package manager + Nx setup; consumer deps                      | Released native setup preserves ownership and unsupported-install diagnostics                    |
| C10 | RETAIN               | S05/S06/S10; source chains, import/require/declarations without Nx at runtime | Preserve independent packages, exports and releases             | High             | Library owner + Nx JS; bounded native bridge                   | Released native integration passes #585 preservation and transitive consumption evidence         |
| C11 | REUSE                | S06/S08/S11; clean delivered runtime, assets, custom negative                 | Deployment owner accepts packaging changes                      | High             | Native builder + existing Nx packaging + App PO                | Proven native output/packaging mapping; custom unsupported shapes remain manual review           |
| C12 | RETAIN               | S01/S04/S11/S13; native-byte parity, HTTP selection, failed stages/dry-run    | No overwrite, automatic conversion or adapter switch            | High             | Nest schematics + Nx native adoption adapter                   | Released native generation/adoption preserves all admitted source/member/adapter/safety behavior |
| C13 | CONTRIBUTE UPSTREAM  | S04/S11/S13 and #559–#568; exact before/after and rollback                    | Opt-in per app; library/deploy targets preserved                | High             | Nx migration APIs + native integration owner                   | Released conversion meets #558 independently of framework-major migration                        |
| C14 | REUSE                | S01/S13; packed help/schema/quick-start/public license checks                 | Document exact limits and migration/deprecation                 | Low              | Nx public UX + package documentation owner                     | Replacement docs and executable public workflow match the accepted artifact                      |
| C15 | RETAIN               | S12/S13; declared peers vs tested lanes, API boundary, cost                   | No unsupported narrowing or dependency rewrite                  | Medium           | Nx core for upstream portion; Plugins for residual MIT adapter | Released parity, compatible distribution and measured performance accepted by owners             |
| C16 | REUSE                | S14 plus relevant S05/S08/S09; real inferred tasks and failures               | Preserve required tooling, Contracts and plugin ownership       | High             | Respective plugins + consumer owners                           | Released composition passes exact consumer lanes; no direct CLI bypass as substitute             |

No C row currently selects RETIRE: absence of released full parity prevents that
decision. RETIRE remains the intended disposition for **proven redundant local
implementation**, never for an accepted requirement. DEFER applies to optional
#635/#636 and unadmitted expansions of these rows; it cannot hide a required
consumer gap or mark an unrun scenario passed. Existing #581 contract verification
remains independent and does not transfer canonical contract ownership to Nest.

### Capability recommendations for Nx 24.2.1

**31 December 2026 · #660 · Proposed for Johan's review.** Keep a thin
complementary plugin. Nest owns generation, configuration, build and start.
The plugin translates native projects and commands into Nx metadata through
public APIs. Nx owns the graph, scheduling, affected selection and cache.
The [released Nx generator](nest-upstream-convergence-review.md#what-changed-in-the-published-files)
creates a Node and Webpack app and offers no native Nest discovery plugin.
Switching generators would change how the app runs.

This applies the [accepted convergence direction](../adr/adr-nest-nx-workspace-integration.md)
to the [matched comparisons](#nx-2421-comparison-priorities). Those used
`@anarchitects/nest` 0.2.0 for independent fixtures and 0.1.2 for the
mixed host upgrade. The [earlier matrix](#capability-ownership-and-convergence-matrix)
still defines requirements, owners, recurring costs and replacement criteria.
The last column describes one-time work or a reason to hold off. **REUSE**
can mean letting Nx schedule an existing command. It never requires the
consumer to switch tools.

| Capability                       | Recommendation      | What works today                                                                                          | Before changing ownership or configuration                                                                                |
| -------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| C01 Discovery                    | CONTRIBUTE UPSTREAM | Native inference maps Nest owners and members into the Nx graph.                                          | Compare roots, exclusions and member names when Nx ships native discovery.                                                |
| C02 Policy                       | RETAIN              | The generator resolves explicit choices before workspace defaults. Omission keeps Nest's Express default. | Preserve explicit Node, Express and Fastify choices independently of the builder.                                         |
| C03 Formatting                   | REUSE               | Keep app Prettier by default. Nx can select workspace Prettier or Oxfmt.                                  | Assign one writer per file and track shared policy and ignores. The two formatters disagreed on wrapping.                 |
| C04 Lint                         | REUSE               | Native Oxlint and manually configured Nx ESLint caught floating promises in source and tests.             | Match source and test scope. The published ESLint selector rejects this host.                                             |
| C05 TypeScript                   | REUSE               | Nx JS manages solution references. Built dependencies propagated a leaf edit and a type error.            | Check solution enrollment and duplicate references. Legacy runtime aliases remain unverified.                             |
| C06 Tests and coverage           | REUSE               | Keep native Vitest for ESM and Jest for CommonJS. Nx can schedule both.                                   | Correct Vitest report outputs and check Jest resolution and VM flags. The published Nx Vitest selector rejects this host. |
| C07 Targets                      | CONTRIBUTE UPSTREAM | Nx can run native build and continuous, uncached start. Existing scripts can win a name collision.        | Select one writer per output. Scope optional Nx Rspack discovery to avoid replacing the owner's build.                    |
| C08 Cache and affected           | CONTRIBUTE UPSTREAM | Nx restores native outputs locally. The plugin supplies native inputs and outputs.                        | Check inherited config, shared policy and optional builders against fresh failures. Remote replay is open.                |
| C09 Dependencies                 | REUSE               | Package managers install tools. Nx setup and generator checks cover selected integrations.                | Verify tools from the actual owner directory. Hoisting hid missing declarations and broke launcher paths.                 |
| C10 Libraries                    | RETAIN              | Library owners keep builds and public exports. Nx orders dependent builds.                                | Supply runnable JavaScript and declarations for Node. Both source entry points failed direct import.                      |
| C11 Delivery                     | REUSE               | Nx pruning worked for registry dependencies. A separate tarball passed with its own lock.                 | Hold copied-library deployment until the pack list and immutable install both pass.                                       |
| C12 Generation and adoption      | RETAIN              | Nest schematics with plugin guards preserved edited files on repeat generation.                           | Keep an adoption checkpoint. Repeating official library generation replaced a custom export.                              |
| C13 Migration                    | CONTRIBUTE UPSTREAM | Nx provides framework upgrades. The earlier plugin rollback preserved one customized app.                 | Keep lifecycle conversion in #558. Prove an opted-in app's deployment and rollback before conversion.                     |
| C14 Public interface             | REUSE               | Nx discovers both generator collections. Identical aliases can select different operations.               | Use full generator names in automation. Verify arguments, help and recovery before redirecting callers.                   |
| C15 Distribution and performance | RETAIN              | The published adapter supplies native discovery through public Nx APIs.                                   | Recheck graph cost and supported hosts on a replacement. The earlier timing sample covers one layout.                     |
| C16 Composition                  | REUSE               | Nx preserved the frontend production build and TypeORM discovery across the host upgrade.                 | Compare the full task graph on a routing change. Discovery alone gives no TypeORM execution result.                       |

For C05 and C12–C16, retain the [earlier scoped evidence](#evidence-by-comparison)
and [installed interface and graph checks](#public-integration-choices-after-707)
on their recorded versions. Packed candidate safeguards do not establish
published behavior. [Security findings](nest-upstream-convergence-review.md#scoped-security-reconciliation--653)
remain scoped to the dependency paths reviewed. Fixture substitutions give
no consumer permission to override required tooling.

### Next steps for #646

1. **Protect existing consumer commands first.** Blueprint can keep its
   current tooling. The [local replay](../audits/nest-660-consumer-ci-cache/README.md#local-replay-on-nx-2421)
   matched all 57 files in `dist`, 54 unit tests and 25 linted files.
   The build hit omitted incremental state outside `dist`. The consumer
   owner decides whether to route the backend to inferred
   `compile` and add cache metadata to the existing check scripts. Keep
   [clean-agent replay](../audits/nest-660-consumer-ci-cache/README.md#remaining-evidence-for-s08s09)
   open under #660 for all three tasks. Neither hosted run had remote
   storage available. Preserve the frontend production build throughout.
2. **Fix false cache hits before expanding options.** Under #646, start
   with the [missing build tools regression](../audits/nest-660-compilers-adapters/README.md#when-a-cache-hit-hides-a-missing-tool).
   Removing `@swc/cli` or `webpack-node-externals` from the resolved
   dependencies must expose the same failure on warm and fresh builds.
   Target the [CLI-only dependency filter](../../packages/nest/src/utils/build-target.ts)
   and check that unrelated lockfile changes do not force every native
   app to rebuild. Keep consumer-owned shared settings explicit.
3. **Evaluate explicit selectors separately.** For Nx ESLint and Nx Vitest,
   verify [generated configurations](../audits/nest-660-tooling/README.md#what-can-a-consumer-select)
   on the requested versions before widening either guard. Preserve native
   defaults, failure propagation, report restoration and existing apps.
4. **Keep independent library delivery with the package owner.** Revisit
   [Nx #38297][nx-copy] when the released copy behavior changes.

Keep #661 focused on upstream native discovery and build/start inference.
Retain local integration where gaps remain. Transfer a capability only
when a released alternative meets [R1–R6](#replacement-and-retirement-gates)
and reduces ongoing work. Retire the package only if every required
capability has an accepted replacement and affected consumers have verified
cutover and rollback. No row warrants retirement or deferral today. This
recommendation leaves the accepted ADR, support ranges and consumer
decisions unchanged.

### Nx 24.2.1 comparison priorities

**31 December 2026 · [#660](https://github.com/anarchitects/anarchitecture-plugins/issues/660).**
Prioritize the mixed Angular and Nest workspace for near-term consumer
feedback. Keep the independent library, standalone delivery and native
multi-project comparisons in scope. The [published file comparison](nest-upstream-convergence-review.md#nx-2421-release-comparison)
and [three-way runtime results](../audits/nest-660-nx-24-2-1/README.md)
support retaining native Nest build and start with Nx orchestration. An
existing app's `build` script can still own that target after plugin registration.
Check the resolved command before counting a CI run as an inferred build.

1. **Isolate the Nx upgrade (C02–C09/C16).** The [mixed workspace comparison](../audits/nest-660-consumer-ci-cache/README.md#mixed-workspace-after-the-nx-2421-upgrade)
   held the Nest plugin at 0.1.2. Both main runs passed the same seven
   tasks. The frontend production build and TypeORM discovery survived the
   upgrade. Backend build, type-aware lint and unit tests remained uncached
   scripts. Selecting the inferred `compile` directly in place of the backend
   build preserved the other six tasks in both graphs. The [local replay](../audits/nest-660-consumer-ci-cache/README.md#local-replay-on-nx-2421)
   restored all 57 build files and invalidated on a service edit. Keep
   [one build writer](nest-native-task-ownership.md). The existing Vitest
   and Oxlint scripts also passed local cache checks with explicit inputs
   for shared settings. Consumer CI routing and clean-agent replay remain open.
2. **Compare released alternatives (C01/C07/C08/C12/C14/C15).** The native
   CLI, `@nx/nest@24.2.1` and `@anarchitects/nest@0.2.0` all built and served
   independent Express apps. Both Nx builds restored runnable outputs.
   The generated Webpack target repeated the [inherited config false hit](../audits/nest-660-2026-12-05/README.md)
   and hid a real injection failure. [Extending its inputs](../audits/nest-660-nx-24-2-1/README.md#inherited-typescript-configuration)
   corrected both cases. The [native member and Rspack comparison](../audits/nest-660-rspack-members/README.md)
   also verified member startup, local restoration and watch reload. Keep
   explicit Nx Rspack configuration scoped to the projects that select it.
   The [lint, formatting and test comparison](../audits/nest-660-tooling/README.md)
   found that same-name package scripts still owned `lint` and `test`.
   The [explicit adapter comparison](../audits/nest-660-compilers-adapters/README.md)
   verified Node, Express and Fastify in ESM and CommonJS. An explicit
   choice overrode the workspace default. Keep the native Express path
   when neither sets a platform.
3. **Check library consumers and deployment (C05/C09–C11/C13).** Both
   [independent library generators](../audits/nest-660-library-delivery/README.md)
   exported TypeScript source by default. Keep the existing builder and
   check public JavaScript and declaration exports before using a library
   in a direct Node runtime. With built packages, a leaf edit changed the
   app response and an incompatible type failed compilation. The standalone
   registry-only app passed. The [copied library](../audits/nest-660-library-delivery/README.md#what-the-copied-artifact-contains)
   included nine files outside its pack list and failed immutable installation.
   Verify both the inventory and the original lock before adopting this route.

The second comparison used the [19 December versions](../audits/nest-660-standalone-delivery/observations.json)
with Nx packages advanced together to 24.2.1 where present. It used Node
24.24.0, Yarn 4.19.0, TypeScript 6.0.3, Nest CLI and schematics 12.0.13,
and Nest common, core, testing and Express adapter 12.5.0. See the
[resolved versions and substitutions](../audits/nest-660-nx-24-2-1/observations.json).
These versions isolate the comparison and impose no new consumer pins.

**First-class Nx integration with Nest-native defaults** means that direct
Nest commands and Nx tasks can use the same project configuration. Keep
ordinary TSC builds and Nest-selected Rspack builds under Nest CLI control.
Nx can discover, schedule and cache them. When adding an explicit Nx bundler,
verify the resolved command for every existing owner, including owners whose
Nest configuration already uses a file named `rspack.config.cjs`. Check the
expanded outputs and change a shared dependency before accepting cache hits.

For standalone SWC, use `--type-check` when the build must reject type
errors. For SWC and legacy Nest Webpack, check optional tool inputs before
relying on a cached build. On Nx 24.2.1, [removing required tools](../audits/nest-660-compilers-adapters/README.md#when-a-cache-hit-hides-a-missing-tool)
still produced successful local hits. Extending the affected apps' inferred
inputs with the Yarn lock exposed both failures. This also invalidates those
builds on unrelated lock changes.

For tooling, keep the generated type-aware Oxlint command, local Prettier
policy and module-specific test runner. On Nx 24.2.1 the published plugin
can generate native Vitest for ESM, while its explicit Nx Vitest and ESLint
selectors reject this host. Compare alternatives under separate target
names. Check an unhandled promise in both source and tests, change a shared
formatting rule and remove coverage before a warm run. The [coverage
results](../audits/nest-660-tooling/README.md#unit-tests-http-and-coverage)
show why a hit alone cannot establish restoration. For CommonJS, verify
Jest resolution after hoisting and preserve the VM module flag.

For an [Oxfmt workspace](../audits/nest-660-tooling/README.md#oxfmt-versus-prettier),
check which formatter Nx selects and which one the app script invokes.
Nx 24.2.1 chose Oxfmt when both root configs were present. The generated
app still ran Prettier. Single quotes and a width of 80 aligned this
fixture. Choose one writer per file and track the selected policy and
ignore files in the read-only check.

Each comparison can proceed independently after its own prerequisites are
met. Use the [replacement and retirement gates](#replacement-and-retirement-gates)
for any ownership change. An unavailable remote cache leaves the remote
result open without blocking the other comparisons.

### Published capability assessment — 9 December 2026

**Recommendation for #660.** Retain native Nest scaffolding, compilation and startup. Reuse Nx for project and task orchestration, caching, ESLint and Vitest in the verified independent-app cases. Keep the native inference adapter while pursuing the bounded upstream contribution under #661. Whole-plugin retirement still requires a released replacement and consumer cutover under R1–R6.

The registry replay installed `@anarchitects/nest@0.2.0` on Nx 24.1.1 with Yarn 4.19.0 and Node 24.22.3 on macOS arm64. The npm digest and tag matched the release record. Separate consumers exercised released `@nx/nest@24.1.1`. Its generated app used Webpack and Nx Node serve. The earlier three-way comparison includes the native Nest CLI control on its recorded pins. Each result below applies to the package and fixture actually run. [Registry replay][registry-020] · [Official two-hop comparison][nx-two-hop] · [Official ESM provider comparison][nx-provider] · [Earlier native CLI control](../audits/nest-660-2026-12-05/README.md)

Read this assessment with the original requirements, S/W mappings and row-specific replacement criteria above. The disposition names the proposed long-term treatment of the capability. The owner and cost refer to the ongoing integration work. An open proof identifies the evidence that could change that decision.

| ID and capability                         | Proposed disposition · owner · ongoing cost                                     | Released behavior and evidence                                                                                                                                                                                                                                                                                                | Remaining decision or proof                                                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C01 · Discovery                           | CONTRIBUTE UPSTREAM · Nx with the Nest configuration owner · medium             | 0.2.0 discovered independent apps and the two-hop graph. Released Nx selected the same dependents in its own topology.                                                                                                                                                                                                        | Retain native discovery until released upstream inference preserves owner/member names, roots and exclusions, including cold and warm graph loads (S04/S12).                                                                             |
| C02 · Policy resolution                   | RETAIN · consumer policy, Plugins generator · high                              | 0.2.0 composed explicit ESLint/Vitest selection in a clean workspace and reused generator defaults in a configured one. Repeated generation preserved shared policy.                                                                                                                                                          | Compare effective settings in a mixed workspace with local overrides. Preserve explicit HTTP selection and the accepted omission default (S02/S03/S11).                                                                                  |
| C03 · Formatting, editor and ignore files | REUSE · consumer-selected formatter and Nx · low–medium                         | Native scaffold config shadowed root Prettier. Keeping its package script also exposed an inferred write target that rewrote a root-ignored file. The official Prettier lane inherited root policy. [Formatter proof](../audits/nest-660-format-policy/README.md)                                                             | Review explicit workspace Prettier selection and omission of the template script for new apps. Preserve consumer-owned commands.                                                                                                         |
| C04 · Lint                                | REUSE · Nx ESLint and consumer rule owner · medium                              | Standard setup and configured reuse passed on 0.2.0. Editing one declared rule helper failed both lint tasks and preserved unit cache hits. #652 also records its accepted 24.1.0 lane. [ESLint implementation](../audits/nest-652-implementation/README.md)                                                                  | Keep the explicit shared-ESLint path. Verify member scope before extending it. Assess Nx Oxlint separately when an Oxlint consumer selects it.                                                                                           |
| C05 · TypeScript linking and sync         | REUSE · Nx JS and consumer TS owner · medium                                    | Nx JS synced both two-hop chains. Root TypeScript builds covered the official app and skipped the default non-composite native app. Scoped Nx typechecks caught the broken export in both. [C05 proof](../audits/nest-660-typescript-sync/README.md)                                                                          | Agree when native apps join a consumer solution, how production/test globals are scoped and which legacy aliases are supported. Validate the selected model on consumer pins.                                                            |
| C06 · Tests, coverage and typecheck       | REUSE · Nx test tools, Nest and consumer test owners · medium                   | Registry Vitest, native HTTP, provider failure/recovery and isolated unit reports passed. Official Vitest also passed the provider unit case. Earlier official builds needed a separate typecheck to reject a type mismatch. [Build/typecheck comparison](../audits/nest-660-dependency-invalidation/README.md)               | Preserve the scoped ESM path. Verify coverage, test and tooling typechecks, and any requested CJS/Jest or member lane before claiming runner parity (S05/S07/S08).                                                                       |
| C07 · Target ownership                    | CONTRIBUTE UPSTREAM · Nx inference and consumer targets · medium                | Fresh 0.2.0 apps inferred native build/start. An existing app with `compile`/`launch` kept script-owned `build`/`start` through upgrade and rollback. Official build/serve used different commands.                                                                                                                           | Retain native target metadata. Reassess released upstream discovery/build/start against collisions, custom scripts, readiness and failure after startup. [Continuous-task comparison](../audits/nest-660-continuous-start/README.md)     |
| C08 · Cache, affected and parallel tasks  | CONTRIBUTE UPSTREAM · Nx orchestration, Plugins native inputs/outputs · high    | Both released paths selected the changed chain and excluded its sibling. Three native local hits restored all 18 files and served the edited value. Declaration-only invalidation and override controls have separate packed-candidate evidence. [Declaration controls](../audits/nest-646-transitive-declarations/README.md) | Reuse the Nx cache engine now. Replace native metadata only after owner/member graph invalidation, inherited inputs and dependency-output cases pass on the proposed released replacement.                                               |
| C09 · Dependency ownership                | REUSE · package manager, Nx setup and consumer · medium                         | Immutable Yarn installs passed. With tools absent, preview and skip-install stopped before writing an app. Prepared workspaces reused matching tools.                                                                                                                                                                         | Prove owner-local peer resolution and unsupported-install diagnostics for another requested layout before extending the support claim (S01/S06/S13).                                                                                     |
| C10 · Independent libraries               | RETAIN · library owner, Nx JS and Plugins native integration · high             | Native build/start consumed the independent ESM provider with its public exports intact. Official Vitest passed. Official direct startup required consumer Webpack configuration even after declaring the library output fixed Nx-served HTTP.                                                                                | Keep library exports/build/release with their owner. Reconsider the adapter when a released native Nx path passes the same direct HTTP and missing-provider controls under the consumer's export contract.                               |
| C11 · Production artifacts                | REUSE · Nest builder, Nx packaging and deployment owner · high                  | Restored workspace outputs ran under Node. In a separate standalone deployment, Nx prune/copy produced the library and Yarn rejected the emitted lockfile with YN0028. [Upstream reproduction][nx-copy]                                                                                                                       | Leave standalone copied-library deployment open. Retest a released fix with a source-free immutable install, assets and a runtime import. The consumer chooses its output layout and deployment recipe (S06/S08/S11).                    |
| C12 · Generation and adoption             | RETAIN · Nest schematics and Plugins adoption integration · high                | Clean generation, pre-write refusals and configured reruns passed on 0.2.0. Prior adapter certification covers named framework versions. [HTTP consumer matrix](nest-http-consumer-matrix.md)                                                                                                                                 | For existing native owners and members, check source preservation, explicit adapter/default handling, staged rejection and rollback before handing generation or adoption to Nx (S04/S11).                                               |
| C13 · Upgrades and migration              | CONTRIBUTE UPSTREAM · Nx migration APIs, Plugins and app owner · high           | Registry 0.1.2 → 0.2.0 → 0.1.2 preserved one existing app's source, custom names, build step and HTTP response.                                                                                                                                                                                                               | Broader customization and legacy Nx-to-native conversion remain with #558 and its children. Require an opted-in app, its actual deploy contract and a restorable checkpoint before conversion.                                           |
| C14 · Public interface and docs           | REUSE · Nx public CLI and package documentation owner · low                     | Release-tag exports, peers, packaged README and generator selectors matched npm. Public generation and startup passed from the registry install.                                                                                                                                                                              | Review aliases, help, deprecation guidance and recovery instructions for each proposed replacement. Preserve existing callers through any future cutover (S13).                                                                          |
| C15 · Distribution and performance        | RETAIN · Plugins for the portable adapter, Nx for upstream integration · medium | The registry SHA-512 and tagged source were verified. The published files ran on the stated platform and Nx patch.                                                                                                                                                                                                            | Estimate graph cost on a representative owner/member workspace and test any additional OS, package manager or peer floor for which support is proposed. Review public API use, licensing and release evidence before transfer (S12/S13). |
| C16 · Cross-plugin composition            | REUSE · respective plugin and consumer owners · high                            | Nx ESLint and Vitest shared two independent Nest apps, with isolated failures and report restoration.                                                                                                                                                                                                                         | In a confirmed mixed consumer, run the actual Angular/JS and Nest targets. For TypeORM, exercise an inferred task and its failure control while preserving required tooling and Contracts ownership (S14).                               |

#### Proofs that could change ownership

Blueprint already requires `@anarchitects/nest`, `@nx/angular` and `@anarchitects/nx-typeorm`, with upstream remediation for required-tool defects. Bricks 3-Tier requires independent verification of Nest runtime support and publishes packages such as `@anarchitects/auth-nest` with their own entry points and types. These requirements identify two concrete consumer shapes. Adoption of 0.2.0 in either repository still needs its owner's decision. [Blueprint ADR-0012](https://github.com/anarchitects/anarchitecture-blueprint/blob/f1b726cda977746db6a8a563f7f0079011814a00/docs/adr/0012-nx-tooling-and-upstream-blockers.md) · [Bricks ADR-0011](https://github.com/anarchitects/anarchitecture-bricks-3tier/blob/c4437d42f8198559bddfc192206c107a2e62ef87/docs/adr/0011-verify-nest-runtime-support-independently-of-tooling.md) · [Bricks package manifest](https://github.com/anarchitects/anarchitecture-bricks-3tier/blob/c4437d42f8198559bddfc192206c107a2e62ef87/libs/auth/nest/package.json)

**19 December 2026 · #660 status.** The 9 December dispositions stand. Keep the thin native integration and reuse existing Nx facilities where the comparisons passed. The published baseline is still `@anarchitects/nest` 0.2.0. The TypeScript, shared Oxlint and ownership changes below have been merged and tested as packed candidates.

1. **Shared workspace composition (C02–C06/C16, S02/S14).** The mixed workspace preserved Angular targets and exercised TypeORM failure handling. The remaining questions include workspace Prettier selection, legacy runtime aliases and [remote cache replay on a clean consumer agent](../audits/nest-660-consumer-ci-cache/README.md#remaining-evidence-for-s08s09).
2. **Native discovery and adoption (C01/C07/C08/C12/C15).** The published baseline exposed conflicting output paths. The optional check merged in [#706](https://github.com/anarchitects/anarchitecture-plugins/pull/706) detects the tested collisions. Repeat the upstream comparison when a release exposes equivalent native discovery.
3. **Standalone delivery (C10/C11/C13).** Both [registry-only apps](../audits/nest-660-standalone-delivery/README.md) installed and served the required asset outside the workspace after declaring Yarn in the app manifest. Root-only declarations failed with `YN0028` on both cold and restored builds. Keep the [copied-library check](nest-upstream-convergence-review.md#standalone-results-and-next-check) open until a release addresses [Nx #38297][nx-copy].

#### Evidence by comparison

**10 December follow-up on proof 1.** The [S02/S14 registry proof](../audits/nest-660-mixed-workspace/README.md) preserved all five neighboring Angular target definitions. Shared ESLint selection required explicit destination coverage (C02/C04). App-local Nx Vitest worked with strict module boundaries; a shared config imported by relative path failed API lint (C06). The required TypeORM plugin inferred the backend-only migration listing and propagated a real PostgreSQL validation failure (C16). These results support REUSE for the tested composition. The formatter and TypeScript follow-ups below used separate fixtures. Adoption on Blueprint's actual pins remains open.

**Shared Oxlint for new apps (C04/C08).** With [#704](https://github.com/anarchitects/anarchitecture-plugins/pull/704) merged, the [application generator](../../packages/nest/README.md#share-oxlint-rules-across-new-apps) now accepts `--linter=oxlint` for full TypeScript ESM and CommonJS apps. Each app extends an existing workspace policy and keeps its native typed package script. The generator includes the selected JSON file and its local inheritance chain in Nx lint inputs. The [packed candidate](../audits/nest-660-shared-oxlint/README.md) caught a shared rule change in both apps and preserved the unaffected sibling's cache hit after a local edit. The selector adds no `@nx/oxlint` registration. Existing apps and native member ownership stay unchanged.

**10 December C03 follow-up.** The [formatter comparison](../audits/nest-660-format-policy/README.md) verified workspace Prettier inheritance when the app has no nearer configuration. On Nx 24.1.1 an explicit-file check left the tree intact. The corresponding write also formatted two unselected root configs. The generated native app script rewrote a root-ignored test file. Keep C03 at REUSE and seek owner review of explicit inheritance and write scope.

**10 December C05 follow-up.** The [project-reference proof](../audits/nest-660-typescript-sync/README.md) verified Nx JS as the reference writer. Explicit consumer enrollment made the native app visible to root compilation. A production-only types override kept Vitest globals available to tests. The legacy Angular neighbor resolved a root alias that the standalone Nest config could not resolve. Carry enrollment, alias support and test scope into the #646 consumer contract before implementing generator changes.

**C05 implementation merged under #646.** Johan approved the [enrollment contract](../adr/adr-nest-nx-workspace-integration.md#3a-proposed-typescript-solution-enrollment-for-fresh-native-apps) in #690. The implementation merged in [#691](https://github.com/anarchitects/anarchitecture-plugins/pull/691). The [packed generator replay](../audits/nest-646-typescript-enrollment/README.md#packed-generator-candidate) verified workspace-default selection, explicit standalone override, zero-write rejection, repeat invocation, two-hop library references, root and scoped type errors, independent cache restoration and linked HTTP startup after rollback. Nx JS remains the reference owner. Release and consumer adoption require their own decisions. Legacy runtime aliases remain open.

**C03 contract for review.** For fresh apps with an explicit workspace Prettier selection, the [#646 proposal](../adr/adr-nest-nx-workspace-integration.md#2b-proposed-workspace-prettier-selection-for-new-apps) recommends leaving the package format command to the consumer. In the [script ownership proof](../audits/nest-660-format-policy/README.md#package-script-and-target-ownership), that choice preserved all 13 other target definitions. A consumer-defined check target remained usable without the scaffold script. Runtime implementation and adoption require separate decisions.

**18 December cache follow-up (C04/C06–C08).** In the [two-project Oxlint comparison](../audits/nest-660-check-targets/README.md#local-oxlint-results), default Nx 24.1.1 inference missed four typed errors. Explicit source and test paths plus `--type-aware` matched the native script. Keep the script and declare the shared rule file before enabling caching. Omitting that input produced two stale passes. For Vitest, preserve project-local execution with a relative test root and declare shared policy helpers and required reports. All six recorded tasks replayed stale passes when a shared helper was omitted. The [consumer build comparison](../audits/nest-660-consumer-ci-cache/README.md#local-build-comparison) separately verified local routing and restoration. Consumer adoption and clean-agent remote replay remain open.

**18 December follow-up on proof 2 (C01/C07/C08/C12/C15).** The [native adoption comparison](../audits/nest-660-native-adoption/README.md) verified custom project names, exclusion, member rename and rollback on 0.2.0. Default registration silently left two existing build commands in charge. With separate `compile` and `serve` names, the owner and its default member both claimed the same API output. Inspect expanded task outputs before scheduling parallel builds. Selecting the two members and the independent app restored all three runnable files from local cache.

**19 December ownership checks (C01/C07/C08/C12/C15).** Following the [accepted ownership design](nest-native-task-ownership.md), the optional `check-ownership-configuration` generator sets up one target on an existing project. The uncached `check-ownership` executor reports workspace overrides and checks the supplied task graph. On Nx 23.3.3 and 24.1.1 the [packed candidate](nest-native-task-ownership.md#packed-candidate) detected one overlap when the owner and its default member ran together, including when a prerequisite added the owner. Each route alone and the three disjoint builds passed. Rollback restored the original graph and task definitions. The check leaves scheduling to the caller. Separate concurrent invocations remain outside its scope.

For the verified independent-app lane, the thin complementary plugin keeps Nest-owned generation/build/start and supplies Nx with native metadata through public plugin APIs. For Blueprint, the one-time cost of a cutover includes reconciling inferred targets and deploy scripts. Ongoing cost includes testing three plugin registrations against workspace policy. For a Bricks library consumer, changing the app bundler is a one-time cost and maintaining its external dependency list and resolution conditions is recurring work. The native provider fixture avoided that configuration. These estimates need consumer-owner review. Johan reviews the capability dispositions and residual costs. Blueprint and Bricks owners decide adoption for their own consumers. Any ecosystem-policy change goes to PWG under Meta ADR-0016. Revisit affected rows manually on a relevant upstream release under the rolling re-evaluation rules below. Retirement still requires the affected consumer and R1–R6.

[registry-020]: https://github.com/anarchitects/anarchitecture-plugins/issues/660#issuecomment-7566554048
[nx-two-hop]: https://github.com/anarchitects/anarchitecture-plugins/issues/660#issuecomment-7565619770
[nx-provider]: https://github.com/anarchitects/anarchitecture-plugins/issues/660#issuecomment-7566021676
[nx-copy]: https://github.com/nrwl/nx/issues/38297

### Public integration choices after #707

**19 December 2026 · #660.** Keep the thin native adapter. The
[published interface review](../audits/nest-660-published-interfaces/README.md)
found that 17 of 18 shared generator names bind the first argument differently.
For example, `@nx/nest:app` selects independent application generation while
`@anarchitects/nest:app` selects member generation. Keep C14 at REUSE for Nx command discovery and C15
at RETAIN for the portable integration. Review community listing separately
from the consumer installation contract.

| Consumer need                                          | Existing mechanism                                                                                                     | Decision and evidence boundary                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enforce import policy in linted files (C04/C10)        | [Nx ESLint module boundaries](https://nx.dev/docs/kb/enforce-module-boundaries)                                        | Keep the consumer's matching files, exceptions and external import rules. In the [mixed workspace](../audits/nest-660-mixed-workspace/README.md) a relative import of shared Vitest configuration failed lint even though unit and HTTP tests passed.                                                                                  |
| Enforce local project dependencies (C10/C16)           | [Nx Conformance](https://nx.dev/docs/reference/conformance/overview) with `@nx/conformance/enforce-project-boundaries` | Optional for workspaces that need graph-wide enforcement. The 24.1.1 rule examines edges between local projects, including implicit dependencies. It cannot cover a file import missing from the graph or replace external package restrictions.                                                                                       |
| Detect multiple writers in a selected build (C07/C08)  | [Native ownership check](nest-native-task-ownership.md#packed-candidate)                                               | Keep the task graph check separate. A valid project dependency can still schedule two tasks writing to one directory. The candidate examines selected tasks and prerequisites.                                                                                                                                                         |
| Version and publish independent packages (C10/C13/C15) | [Nx Release](https://nx.dev/docs/features/manage-releases) and the public `nx/release` entry point                     | Keep versioning, changelogs and publication with the package owner. The [version-only preview](#semver-assessment-for-generated-build-and-start-targets) covered one change. The [standalone delivery check](../audits/nest-660-standalone-delivery/README.md) covered application artifacts. Neither transfers publication authority. |

#### S10 dependency boundaries on Nx 24.1.1

The [installed comparison](../audits/nest-660-boundaries/README.md) found
that ESLint and Nx Conformance both rejected a prohibited library import in
production, test and tooling files. Only Conformance caught a dependency
declared solely in `project.json` or `package.json`. Only ESLint caught a
banned external import. Keep file policy with ESLint and use Conformance
when a workspace also needs checks across local project dependencies.

**Test the translated rule with a prohibited dependency.** Conformance
printed the copied ESLint key `onlyDependOnLibsWithTags` and reported no
violations. Changing only that key to `onlyDependOnProjectsWithTags` made
the check fail on the same import and graph. The [published schemas](../audits/nest-660-published-interfaces/README.md#archive-checks-and-limits)
also distinguish `notDependOnLibsWithTags` from `notDependOnProjectsWithTags`.
The comparison exercised the allowlist pair only.

Preserve consumer tags and exceptions. This result covers the dependency
checks in S10.

#### S10 concurrent tasks

**Check which app answered.** In the [two-app comparison](../audits/nest-660-concurrency/README.md),
both builds ran concurrently and local cache restored all 26 files. Each
Vitest report contained only its own controller test. With separate loopback
ports, each app returned its own response and survived its sibling stopping.
When a third listener occupied the API port, Nx exited 1 with `EADDRINUSE`.
That port still returned HTTP 200 from the third listener.

**Assign ports separately from build outputs.** The
[published plugin](https://registry.npmjs.org/@anarchitects/nest/-/nest-0.2.0.tgz)
infers a continuous, uncached `nest start` in each app directory. The
[Nest 12.0.13 ESM scaffold](https://registry.npmjs.org/@nestjs/schematics/-/schematics-12.0.13.tgz)
reads `PORT` and falls back to 3000. Two apps inheriting the same environment
therefore request the same port by default. The fixture explicitly requested
OS-assigned ports and checked each response body.

Before scheduling builds, [compare the expanded output paths](nest-native-task-ownership.md#manual-selection-on-020)
including prerequisites. For parallel tests, [verify which suites each report contains](../audits/nest-660-vitest/README.md#opt-in-nx-inference-on-native-apps).
The ownership check covers selected builds. The workspace controls test scope,
report paths and listener ports.

#### S12 discovery and graph cost

The [25-project comparison](../audits/nest-660-discovery/README.md) measured
a median increase of 82 ms with fresh Nx data and 88.5 ms with reused data
when registering the published 0.2.0 plugin on Nx 24.1.1. All ten internal
dependencies survived. An invalid member path still let `nx graph --print`
exit 0 with all 25 names and a partial graph. Inspect stderr and verify
the expected targets with `yarn nx show project <name> --json` before
relying on the graph. Use regular sibling manifests for standalone discovery.

#### S13 installed generator compatibility

**Use the full collection and generator name in automation.** The
[installed comparison](../audits/nest-660-installed-generators/README.md)
confirmed that `@nx/nest:app` created an independent application while
`@anarchitects/nest:app` converted the existing owner and moved its sources.
Nx resolved all 21 aliases to their canonical help. On 0.2.0, 18 native
schemas lacked a description and their help summaries displayed `undefined`.
Keep Nx CLI discovery (C14) and supply meaningful descriptions in the plugin.

Check the graph after generation and retain a rollback checkpoint through
installation. Native member generation with `--skipInstall` registered a
missing Vitest plugin. In the official TypeScript solution, `--skipPackageJson`
still allowed Yarn to run during library generation. An immutable lockfile
blocked linking after nine files had changed. Both cases have
[recovery evidence](../audits/nest-660-installed-generators/README.md#installation-and-recovery).

### Replacement and retirement gates

- **R1 — Released identity:** published version, source tag/commit, digest,
  executable exports/schemas and dependency/engine intersection recorded. An
  open/merged PR, roadmap or compatible-looking peer range is insufficient.
- **R2 — Behavioral parity:** relevant original S scenarios pass independently
  using packed artifacts, positive/negative assertions and clean installs.
  Record unsupported dimensions honestly; preserve accepted requirements.
- **R3 — Composition and recovery:** effective graph/tasks, shared policy,
  HTTP/defaults, independent libraries, canonical contracts, required tooling,
  packaging, upgrade/coexistence and rollback accepted by affected consumers.
- **R4 — Ownership and benefit:** per-capability residual gap and maintenance
  comparison reviewed by Johan. Keep a complementary adapter where upstream
  parity is incomplete; do not fork released native framework behavior.
- **R5 — Authority and compatibility:** consumer-owner acceptance and any
  required PWG amendment precede changed policy. Separately review deprecation,
  migration, public API/SemVer and release intent; no silent support withdrawal.
- **R6 — Verified delivery:** released replacement and migration guidance checked
  in the actual consumer before cutover. Retain a rollback checkpoint and
  record the exact removed implementation; close only its supported scope.

### Reconciled execution roadmap

The [31 December recommendations](#next-steps-for-646) prioritize the
confirmed correctness gap within this broader roadmap.

| Execution focus                                  | Delivery home                                                          | Entry and evidence boundary                                                                                                       |
| ------------------------------------------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Priority 0 — security and continuity             | #653/#654/0.1.2; other required-tooling findings keep their own issues | Plugin-owned minimatch fix has release/consumer evidence; never infer whole-tree clearance. Urgent independent fixes continue.    |
| Priority 1A — released comparison                | #660, bounded W1/W8                                                    | Nx 24.2.1 reproduced the copied-library failure. Clean-agent replay still needs consumer routing and remote storage.              |
| Priority 1B — upstream contribution readiness    | #661; bounded W1/W5/W7/W8                                              | Parallel with #660; discovery/native build/start and related correctness only. Separate execution plan in the dated review.       |
| Priority 2 — shared tooling and policy           | #646, building on #652, W1/W2/W3                                       | Preserve the accepted ESLint selection. Check new versions and member scope before extending support.                             |
| Priority 3 — native correctness and composition  | W2/W4/W5; C01/C05–C12/C15/C16                                          | Split bounded residual gaps using released evidence; independent consumer-critical work can proceed under its existing authority. |
| Priority 4 — safe legacy application migration   | #558 and #559–#568; W6                                                 | Preserve native children, safety order and real consumer manual-review cases; not a Nest-major or HTTP conversion.                |
| Priority 5 — demand-driven optional capabilities | #635/#636; #581 retains its own authority                              | Repeated real demand and accepted scope before implementation; no bulk/preset dependency on first migration delivery.             |

W7 documentation and W8 packed evidence accompany each delivered slice. Priority
numbers express execution focus, **not blanket completion dependencies**. Existing
bounded W1/W2 decisions and #558's real safety prerequisites remain meaningful.
#660 and #661 run in parallel. Migration safety, required-tooling repairs
and Blueprint work can proceed independently of upstream PR #35551.

### Proposed comparative proof plan — #660

The [5 December installed-consumer proof](../audits/nest-660-2026-12-05/README.md)
records the first executed native lifecycle and local cache comparison, including
resolved target collisions, restored HTTP responses and an invalid inherited
TypeScript configuration that produced a cached success on the official Webpack
path. The [8 December target-ownership proof](../audits/nest-646-2026-12-08/README.md)
tested ordinary build, start and lint in ESM and CJS apps. A per-app script
allowlist exposed native lifecycle and workspace ESLint inference. A shared
lint helper needed an explicit cache input. Both reports feed #646 and #652.
Johan accepted ordinary inferred build and start targets for fresh independent
TypeScript apps using default registration. Consumers maintain the app-local
allowlist when exposing later-added scripts to Nx. Existing projects retain
their script overrides and configured target names.
[Target ownership decision](../adr/adr-nest-nx-workspace-integration.md#target-ownership-for-newly-generated-independent-applications)

#### SemVer assessment for generated build and start targets

**Breaking generator change for `nx-nest`.** The published 0.1.2 quick start
documents that same-named package scripts take precedence over Nest inference.
After the accepted change, generating a fresh independent TypeScript ESM or
CommonJS app with default registration gives Nx ownership of the ordinary
build/start targets. For example, a consumer that adds a pre-build step to
the app's `build` script will still run it with `yarn build`, while
`nx build <app>` will run the inferred `nest build` with its declared
dependencies, outputs and cache. The same generator invocation therefore
changes a documented customization path. [Published quick start](https://github.com/anarchitects/anarchitecture-plugins/blob/829014a18212998a643f9098e2425d57b79c8794/packages/nest/README.md#L127-L141)

**Upgrade guidance.** Existing apps need no migration. For a fresh app that
requires script-owned `build` and `start` in Nx, configure distinct inferred
names **before generation** (the published guide uses `compile` and `serve`).
Changing an existing registration affects its whole scope. In the default-name case, use
the package manager for customized direct scripts and add any later script
that should be an Nx target to the app's `nx.includedScripts` allowlist.
Include these choices in the implementation's quick start and release notes.

For existing consumers, compare the CI command with the resolved target names.
One mixed workspace scheduled three ineligible backend package scripts while its
inferred `compile` restored the complete native output on a local replay.
[Consumer CI cache assessment](../audits/nest-660-consumer-ci-cache/README.md)

**Release intent.** Use a breaking implementation commit such as
`feat(nx-nest)!: infer build and start for newly generated apps` and describe
the script-ownership change in its `BREAKING CHANGE:` footer. Preserve the
marker when squashing. Meta ADR-0013 maps breaking intent on a published
`0.x` package to a minor increment. This documentation uses the non-bumping
`docs(nx-nest)` type. [Meta zero-major policy](https://github.com/anarchitects/anarchitecture-meta/blob/fbd4177a409cee38a6e1dcc5ec8e9984b841918b/adr/0013-package-initial-release-and-nx-versioning.md#zero-major-versions-and-explicit-stabilization)

**Version-only verification (8 December 2026).** npm reported `latest=0.1.2`
and its `gitHead` matched the commit tagged `nx-nest@0.1.2`. In a disposable
clone of Plugins `b36ee06`, Nx 24.1.0 ran `nx release version
--projects=nx-nest --dry-run` twice, with the workspace pre-version build hook
omitted in both runs. The existing history produced a patch preview of
`0.1.3`. Adding a synthetic package-local commit with the breaking subject
and footer produced a `major` specifier and a zero-major preview of **0.2.0**.
The actual implementation and release history determine the eventual version.
Repeat the normal release dry run against the implementation candidate.

#### Implementation and lint follow-up

The #646 assessment covers the accepted build/start default. For delivery, compare a fresh default
app with a workspace using distinct names. Verify effective commands, cwd,
build restoration and HTTP startup, preservation of a custom direct script,
visibility of a later-added script, and preservation of existing apps on
upgrade. Exercise a conflicting owner and verify that the generator reports
the collision before writing. The [#660 cold-cache comparison](../audits/nest-660-cold-restore/README.md)
isolated the first native restore miss on Nx 24.1.0 and 24.1.1 to the generated
TypeScript incremental file outside the declared output. A consumer target
control verified exact input exclusion and output restoration. #646 owns
assessment of a production inference fix.

Johan accepted #652's Nx 24.1.0 implementation after #673 merged. The
[packed ESLint evidence](../audits/nest-652-implementation/README.md) covers
clean setup, configured reuse and helper-only invalidation. The 24.1.1 build
comparison exercised native build ownership; #652 admission covers 24.1.0.

The original comparative proof plan follows.

All new execution below is pending separate implementation/test authorization.
This assignment inspected artifacts and source without generating consumers or
running runtime suites. Reuse existing #585/#611–#613 fixtures and assertions;
do not create a duplicate full CI matrix or weaken an inconvenient assertion.

1. **Freeze the lane.** Candidate first comparison: Node 24.22.3, Nx/devkit and
   companion Nx tools 24.1.0, TypeScript 6.0.3, Yarn 4.17.0/node-modules,
   Nest runtime 12.5.0, native CLI 12.0.13 and pinned plugin schematics 12.0.13.
   Record actual transitive resolutions, OS and integrity. These are proposed
   comparison pins, not a fresh certified lane. Inspect both dependency graphs
   first: if no common supported intersection exists, report separate lanes and
   the conflict rather than forcing peers/overrides. Latest framework/tooling
   candidates require a separate rebaseline; TypeScript 7 is not admitted here.
   The post-#663 follow-up proposes Yarn 4.19.0 instead for the new execution
   lane; select and record the exact lane before running it. Root CLI/schematics
   updates do not silently replace the comparison's independent Nest pins.
2. **Use matched fixtures.** Same empty/mixed workspace, product/host nested roots,
   ESM/CJS, independent app and native owner/member shapes. Compare native CLI
   control, released Anarchitects and released Nx paths. Document unsupported
   paths as gaps rather than adapting the requirements to Nx's generated shape.
   Open PR builds may form a separately labelled experiment, never release proof.
3. **Inspect generation and ownership.** Capture native source/config differences,
   explicit/omitted adapters, install/dry-run/failure/repeat behavior, resolved
   `nx show project`, project and task graphs, target precedence and tool scopes.
   Compare transitive source libraries and independently packed libraries with
   dual-major peers, import/require/typed exports and no Nx in the runtime.
4. **Exercise behavior.** Native build/start, real HTTP/DI, tests, lint, typecheck,
   check-vs-fix formatting, production assets and dependency packaging; positive
   and controlled failure cases. Include selected existing TypeORM inferred
   operations with disposable resources only under that slice's authority.
5. **Prove caches separately.** Cold/warm inference, task miss/hit, delete outputs
   and restore/run; mutate non-root inherited TS config, package-provided config,
   source, transitive library, builder/tool version, lockfile and admitted env
   inputs. Check affected closure, exclusion scopes and parallel report/port
   isolation. Local cache evidence is not remote-cache certification.
6. **Report by C/S ID.** Record exact artifact, commands/exit codes, assertions,
   cache provenance, failures, untested limits, reviewer and consumer acceptance.
   Add Nx peer-floor and additional OS/manager lanes only for affected claims.
   Compare implementation/fixture maintenance before accepting each disposition.

### Nx 24.1 follow-up after PR #663

Recorded 30 November 2026. This is a proposed proof-plan refinement and evidence
refresh within the accepted convergence direction. It preserves every C01–C16,
S01–S14 and W1–W8 contract, disposition and R1–R6 gate. The
[dated follow-up evidence](nest-upstream-convergence-review.md#post-663-evidence-refresh--30-november-2026)
separates merged workspace validation, released Nx functionality and open upstream
contribution reports. No additional runtime proof was executed for this document.

| Delivery home | Documentation and next bounded assessment                                                                                                                                                                                                                                                                                                                                                   | Capability / scenario coverage                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| #660          | Append #663's exact workspace baseline and successful CI, while preserving older independently pinned consumers. Execute the matched native CLI / released Nx / released Anarchitects comparison only after lane admission.                                                                                                                                                                 | C01–C16; selected S01–S14, W1/W8                   |
| #652          | Propose Nx and `@nx/eslint` 24.1.0, ESLint 10.9.1, typescript-eslint 8.74.0, TypeScript 6.0.3, Node 24.22.3 and Yarn 4.19.0/node-modules, ESM/CJS, as the primary candidate. Freeze compatible plugin/parser/transitive versions and OS at entry. Preserve all four design gates and required consumer tooling. ESLint 9 remains separately assessed when an admitted consumer requires it. | C02/C04/C07/C08/C16; S02/S03/S07–S11/S14, W1–W3/W8 |
| #646 / #660   | Exercise workspace-root versus project-root ESLint/Vitest execution: actual config lookup, shared imports, parser/type resolution, selected rules, report paths, custom target names and imported-config invalidation. Inspect effective tasks; a new root-cwd capability does not imply every existing task has migrated.                                                                  | C04/C06/C07/C08/C16; S02/S07–S10/S14, W3/W5/W8     |
| #646 / #660   | Verify dependency-output hashing where supported and preservation of native inputs/outputs. Mutate a built dependency, delete and restore outputs, change package scripts with explicit inputs, and check continuous start readiness/failure propagation and cleanup. Reuse Nx mechanisms only after these positive/negative proofs; no competing cache engine.                             | C07/C08/C10/C11/C16; S06/S08–S10/S14, W4/W5/W8     |
| #661          | Refresh the handoff for upstream head `0113cc2b6e79e84aa6153e651ade9038863606ff`. Review its reported validation, inherited-config cache fixes and preserved attribution; distinguish these from independent reproduction, upstream approval, merge and publication. Keep the admitted discovery/native build/start scope.                                                                  | C01/C07/C08/C15; S04/S08/S09/S12/S13, W1/W5/W7/W8  |
| #558          | Assess the released Nest 11→12 migration as an optional, separately validated framework-upgrade prerequisite where applicable. It does not perform native lifecycle conversion or change #558's stable-Nest-12 entry requirement. Preserve #559–#568's safety sequence, source/adapter/library ownership, custom-build manual review and rollback.                                          | C13 with C07/C11/C16; S04/S11/S13/S14, W6/W8       |

At the 30 November review, #652 still required the lint-specific omission refinement,
selection/default/durable-owner identification decision, compatibility/SemVer
decision and exact admission decision. The repository's ESLint 10 upgrade proves
neither native scaffold integration nor arbitrary consumer-policy compatibility.
Its explicit TypeORM E2E config selection is repository evidence, not a generic
instruction to rewrite consumer lint commands or configurations.

The priorities remain unchanged: #660 and #661 proceed in parallel; #652,
independent consumer-critical work and Blueprint development acquire no upstream
merge dependency. #635/#636 stay demand-driven. No issue completion, capability
retirement, support-range narrowing, framework default change, package release or
RVB automation activation follows from this update. Johan reviews the proposed
proof-lane refinements; affected consumer owners retain adoption authority and
actual ecosystem-policy changes go to PWG under Meta ADR-0016.

### Rolling re-evaluation and outstanding decisions

Johan coordinates a **manual** reassessment under #660/#646 when a stable Nx
release changes native Nest discovery/inference, generation, migration, test
transforms, lint policy, outputs/cache or supported APIs; when U1/U2 merge (a
source-review trigger only) and subsequently publish; when Nest/CLI/schematics,
Node or TypeScript change the compatibility intersection; or when a concrete
consumer regression, security finding or repeated optional demand appears.
Inspect release notes, tag and artifact, map affected C/S IDs, select bounded
proof, record a disposition and obtain the applicable owner decision. Do not
periodically rerun every scenario without a changed claim or risk.

[Meta #72](https://github.com/anarchitects/anarchitecture-meta/issues/72) records
PWG's accepted Rolling Validated Baseline policy. Its stale merged ADR wording
needs Meta-owned reconciliation. [Blueprint #105](https://github.com/anarchitects/anarchitecture-blueprint/issues/105)
retains local implementation/automation entry and its existing Meta relationship.
This plan supplies an assessment input, not permission to activate RVB or block
Blueprint development. Manual evidence works before automation is available.

Johan reviews the [updated dispositions](#capability-recommendations-for-nx-2421)
and residual costs. The consumer owner decides CI routing and any cutover.
Keep upstream coordination under #661. Revisit peer ranges, graph budgets,
migration and deprecation when a specific change warrants them. Refer
ecosystem policy changes to PWG under Meta ADR-0016.
