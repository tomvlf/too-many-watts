# Reliable Deployments

**Status: proposed**

## Context

The GitHub Actions release workflow currently validates, builds, signs and publishes after direct
pushes to `master`. A failed gate therefore appears as a failed deployment even though publication
is correctly blocked. The 2026-12-02 failure was a per-file coverage regression introduced by the
automatic-segment feature: `src/platform/ui.js` fell below its 80% line floor and
`src/analysis/segments.js` fell below its 100% floor.

The local pre-push signal was also unreliable on Windows. Jest wrote backslash-separated LCOV paths,
while the ratchet compared forward-slash paths and treated a missing lookup as 100% coverage.

## Problem

Three properties need to hold together:

1. A failed test or coverage gate must be visible before a change reaches `master`.
2. Local validation must produce the same result as GitHub-hosted validation.
3. Integrating code into `master` should not implicitly deploy an image unless a release is intended.

## Options

### Option A: Keep direct pushes and run `npm run check` locally

- Pros: minimal process and repository-setting change.
- Cons: relies on individual discipline; does not prevent bypassing or forgetting the check.
- Decision: use as a convenience, not as the primary protection.

### Option B: Require a pull request and passing checks before merging to `master`

Protect `master`, require pull requests, and require the existing `workflow-lint`, `quality`,
`browser-e2e`, `secret-scan`, `codeql` and `container-security` jobs.

- Pros: catches coverage, build and container failures before integration; preserves the current
  merge-to-deploy behavior.
- Cons: every merged change still becomes a release automatically; branch protection requires a
  repository-administration change that cannot be expressed only in workflow YAML.

### Option C: Separate integration from publication

Run the full validation workflow for pull requests, but publish only an approved `v*` tag or a
manually approved production workflow. Reuse the exact validated image artifact and preserve the
current SHA check, SBOM, provenance, Cosign signature and post-push smoke test.

- Pros: makes deployment intentional; allows `master` to stay continuously integrated without
  producing an unplanned image.
- Cons: release automation and documentation must change, and tagging needs a clear ownership
  process.

## Recommendation

Adopt Options B and C:

1. Make the cross-platform `npm run check` command the supported local pre-push gate.
2. Keep coverage floors immutable; add focused tests when behavior changes instead of lowering them.
3. Require the GitHub checks above on protected `master`.
4. Stop direct pushes to `master` and publish only from an approved version tag or production
   workflow dispatch.
5. Preserve exact-artifact promotion so the published image is byte-for-byte the image that passed
   validation.
6. Digest-pin each container base and refresh the complete installed Alpine runtime package set so
   newly fixed OS CVEs are incorporated before the Trivy policy scan.

The immediate implementation on `fix/failed-deploy` addresses the current failure and the Windows
false-positive: it normalizes LCOV paths, treats missing configured files as failures, and tests the
new segment-metric and automatic-discovery paths. The branch-protection and deployment-trigger
decisions remain proposed because they change repository administration and release behavior.
