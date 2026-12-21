# ADR: Publish the approved npm archive

**Status** The one-time initial Rust upload was conditionally accepted
by the policy authority and Johan on 20 December 2026. The ongoing archive
adapter remains proposed. Neither decision authorizes any release or upload.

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

## Proposed ongoing adapter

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

## Accepted initial Rust upload

Only Johan may upload the original approved `@anarchitects/nx-rust@0.0.1`
tarball to `https://registry.npmjs.org/` with public access and `latest`,
interactive npm CLI authentication and 2FA. Nx retains selection, version
and notes. The approved App retains the commit, protected annotated tag
and GitHub Release. Require the reviewed production workflow, separately
authorized GitHub writes, independent verification of the signed original
and separate explicit upload authorization. Keep package scripts disabled.
Never rebuild, repack, stage or use an unsigned fallback.

The exception expires **27 December 2026 at 18:15:42 UTC** or earlier on
first successful upload, revocation or material change of scope or trust.
No automatic renewal. Reassess if npm supports compliant new-name
bootstrapping or Nx supports direct archive handoff. Configure package
trust after creation for subsequent Nx and OIDC releases.

## Consequences

The [hosted rehearsal](../releases/nx-rust-0.0.1.md#hosted-provenance-rehearsal)
demonstrated signature and supplied-file verification. Registry acceptance
still requires the actual authorized upload. Keep first npm publication
on hold across release events and retries. Reconcile uncertainty read-only,
preserve history and require proven absence and explicit recovery authority
before another attempt. The [runbook](../../CONTRIBUTING.md#release-publication-and-recovery)
covers the controls, evidence retention and recovery.
