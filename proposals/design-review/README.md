# Full-application design review

Status: retired - accepted fixes landed; this record is retained after repository
cleanup (2026-12-01)

## Context

The review covered every platform route at desktop and mobile sizes, both primary
color schemes, the ride cockpit, settings, calendar, and mobile More sheet. It checked
the shipped interface against accessibility, responsive behavior, the product
guidelines, and the existing brand system.

## Problem

The review needed to distinguish real defects from subjective style preferences.
Priority was given to focus visibility, low-contrast indicators, mobile layout,
layout stability, motion behavior, touch interaction, and text wrapping.

## Options and trade-offs

- Leave minor differences unchanged: lowest churn, but retains measurable defects.
- Redesign major surfaces: could improve perceived novelty, but risks unnecessary
  visual churn and brand drift.
- **Repair focused P0/P1 findings:** preserve the established visual language while
  fixing accessibility and responsive defects; evaluate stylistic P2 findings
  individually.

## Recommendation

Repair programmatic-focus rings, light-scheme focus contrast, mobile hero spacing,
settings heading focus, scheme-aware browser chrome, broad transitions, missing image
dimensions, touch handling, heading balance, and dark-scheme seams. Avoid changes to
brand-pinned assets and the cockpit information hierarchy.

## Outcome

The `fix/design-review-fixes` work added contract tests and fixed the accepted
findings. Follow-up fixes flattened the mobile calendar treatment and removed a
transparent-background artifact in exported backdrop PNGs. Rendered screenshots and
the capture script were removed during cleanup; the decisions and completed fixes
remain summarized here.
