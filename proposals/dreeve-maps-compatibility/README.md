# Dreeve Leaflet compatibility assessment

Status: retired - option B was implemented in PR #42; this record is retained after
repository cleanup (2026-12-01)

## Context

Dreeve renders activity routes and heatmaps with Leaflet 1.9.4, raster tiles, JSON map
configuration, and dynamically loaded mapping code. Too Many Watts originally rendered
routes and heatmaps as dependency-free inline SVG to preserve its local-data and
privacy posture.

## Problem

The useful mapping behavior had to be separated from its infrastructure requirements.
Leaflet's rendering and configuration patterns were technically portable, while its
tile traffic could expose ridden locations and conflict with offline behavior.

## Options and trade-offs

- **A. Keep SVG:** no dependency or tile traffic, but no pan and zoom interaction.
- **B. Optional Leaflet:** lazy-load one runtime dependency and keep tiles disabled by
  default. This adds settings, bundle, Trusted Types, and offline fallback concerns.
- **C. Vector maps:** richer cartography but more bundle weight and self-hosted tile
  infrastructure, which conflicts with the browser-only architecture.
- **D. Port pure calculations only:** preserves the lightweight design but does not
  add an interactive map.

## Recommendation

Option B was selected on 2026-11-30. Use lazy loading, keep tiles off unless explicitly
configured, accept only same-origin tile URLs, patch Leaflet's Trusted Types-incompatible
module initialization, and preserve SVG as the fallback.

## Outcome

The implementation is recorded in
[the optional Leaflet map proposal](../optional-leaflet-map/README.md) and merged as
PR #42. This compatibility assessment is retained as the decision record after cleanup.
