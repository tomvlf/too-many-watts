# Review: making the repository easier for agentic coding

Status: retired - recommended operating-system changes landed; this record is retained
after repository cleanup (2026-12-01)

## Context

The review assessed whether coding agents could navigate, change, and verify this
browser-only application without duplicating repository knowledge or guessing at
module boundaries. It examined the agent entry points, instructions, module structure,
tests, coverage, security gates, and workflow hygiene.

## Problem

The strongest existing guardrails were documentation-only. Event names, security
sinks, module navigation, per-file coverage, and end-to-end behavior needed
machine-checkable contracts so an agent could detect a violation before merge.

## Options and trade-offs

- Keep prose guidance only: low tooling cost, but silent drift and weak enforcement.
- Add strict generated rules everywhere: stronger consistency, but risks brittle gates
  and unrelated churn in generated or legacy files.
- **Add focused contracts:** enforce security sinks, event registration, routing
  documentation, and per-file floors while migrating legacy hotspots incrementally.
  Expand Playwright only around critical browser journeys.

## Recommendation

Adopt the focused-contract approach: lint and test security boundaries, register new
event names, generate a module map, publish an `llms.txt` entry point, add coverage
floors for key modules, keep large-module refactors test-gated, and preserve proposal
records through retirement rather than deletion.

## Outcome

The accepted recommendations became the current event registry contract, security
lint checks, module-map tooling, coverage ratchet, expanded browser tests, canonical
agent documentation, and workflow hygiene rules. Probe scripts and captured snapshots
were removed during cleanup; the findings and accepted direction remain summarized
here.
