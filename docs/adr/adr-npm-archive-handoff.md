# ADR: Publish the approved npm archive

**Status** Proposed. Owner review and acceptance are pending. This proposal
authorizes no release, policy exception or change to repository access.

## Context

The [initial release decision](adr-package-initial-release-and-nx-versioning.md)
requires an explicit first version of `0.0.1`. The current
[npm trust command](https://docs.npmjs.com/cli/v11/commands/npm-trust/)
requires an existing package. [Staging a new name](https://docs.npmjs.com/staged-publishing/)
creates a public placeholder. Creating a temporary CI token would also expand
credential exposure for a one-time operation.

Nx 24.1.0's standard JS publish executor accepts a package directory.
It asks npm to pack that directory and can run `npm dist-tag add` when
the version already exists. The reviewed artifact is a tarball. Rebuilding
or packing again in the OIDC job would require an independent demonstration
of equivalence. Some existing manifests also disable provenance.

## Proposed decision

Keep Nx Release responsible for selection, versions, notes and routine
publication. A credential-free run prepares a versioned tree and checks
the actual archives. The protected App job only applies reviewed changes.
An approved record and tarball accompany each GitHub Release.

For subsequent releases, run the standard Nx publisher in an isolated
workspace with a single target. An npm adapter accepts its version query,
the exact registry lookup and the expected publish invocation. It supplies
the original verified archive to npm with explicit provenance and scripts
disabled. All other invocations, including dist-tag writes, fail. The
adapter never selects a version, computes release scope or retries a write.
The [workflow tests](../../tools/testing/publish-workflow.test.cjs) cover
these boundaries. Recheck the executor and the bundled npm verifier when
upgrading Node, npm or Nx. Remove the adapter when upstream supports the
same archive and recovery guarantees directly.

Request a narrow exception for Johan to perform **only the initial npm
upload of `@anarchitects/nx-rust@0.0.1`** with the interactive npm CLI and
2FA. Keep the release commit, tag and GitHub Release automated. Require
the original archive, independent digest comparison and a verified signed
[npm provenance file](https://docs.npmjs.com/cli/v11/commands/npm-publish/).
A local upload cannot itself establish the GitHub workflow identity.
Demonstrate the complete signing and verification path before enabling
the handoff. No unsigned fallback is proposed.

## Consequences

Until the affected owner and policy authorities accept the exception and
the signing path is demonstrated, first-release preparation stops before
any release write. Activation needs a reviewed change. An operator mistake,
changed archive, delayed handoff or lost evidence stops execution. Reconcile
uncertain results through read-only verification and preserve existing tags.
The proposed exception ends on the first successful upload, revocation or
a change of scope or trust. Revisit it if npm adds new-name bootstrapping.
No other package inherits this exception. Follow the
[release runbook](../../CONTRIBUTING.md#release-publication-and-recovery)
for prerequisites, verification and recovery.
