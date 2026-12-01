# CI failures in the coverage ratchet

Status: retired - fixes landed on `fix/ci-coverage-ratchet-and-codeql`; this record is
retained after repository cleanup (2026-12-01)

## Context

Several `Publish Docker image` runs failed in the quality job after the optional map and
continuous-plan work added lines to coverage-floored modules. A separate CodeQL alert
flagged suffix matching in an OpenStreetMap hostname attribution helper.

## Problem

The coverage ratchet correctly failed when `src/coaching/service.js` remained below its
floor and correctly warned that newly added `src/platform/ui.js` behavior had little
margin. The CodeQL issue needed exact hostname matching so an unrelated host ending
with the same text could not pass as OpenStreetMap.

## Options and trade-offs

- Lower the ratchet floors: turns CI green but weakens the guardrail and was rejected.
- Move code out of floored modules: can improve measurements locally but fragments
  ownership and does not address the underlying uncovered service behavior.
- **Add focused tests and fix hostname validation:** directly covers the new behavior,
  preserves the floors, and clears the security alert.

## Recommendation

Add focused service and UI tests until the affected files are safely above their
floors, then compare exact hostnames and approved subdomains in the attribution helper.

## Outcome

The accepted fix raised `src/coaching/service.js` coverage above 95%, added a
maps-settings rendering and dispatch test, and replaced broad string suffix matching
with exact OpenStreetMap hostname checks. Historical GitHub Actions evidence was
removed with the cleanup; the diagnosis and completed remedy remain here.
