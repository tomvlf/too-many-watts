# Menu horizontal-scrollbar investigation

Status: retired - fixes merged; this record is retained after repository cleanup
(2026-12-01)

## Context

At mobile widths the navigation could show a native horizontal scrollbar. The
following verification also found that the More overlay could collapse to a narrow
strip above the bottom tab bar.

## Problem

The mobile pill retained the desktop sidebar's fixed width, while several scrollable
containers implicitly enabled horizontal overflow. A filtered ancestor additionally
caused the fixed More overlay to size against the tab bar instead of the viewport.

## Options and trade-offs

- Hide overflow globally: fast, but risks clipping legitimate navigation content.
- Reduce navigation items: avoids overflow but changes mobile information architecture.
- **Correct sizing and containment:** make the pill's width fluid, clip horizontal
  overflow where scrolling is unnecessary, hide the pre-boot fallback scrollbar, and
  move the More overlay outside the filtered sidebar. This fixes the geometry without
  reducing navigation.

## Recommendation

Apply the sizing and containment fixes, retain keyboard and touch access to every
route, and verify 320px, 390px, 700px, and desktop boundary widths.

## Outcome

The fix landed on the tab-bar and More-menu work merged in PRs #39 and #41. Probe
measurements confirmed no page or menu horizontal overflow and a full-viewport More
overlay. The screenshots, probe, and log were removed during cleanup; the diagnosis
and verified outcome remain here.
