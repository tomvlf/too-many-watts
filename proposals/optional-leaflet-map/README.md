# Optional interactive Leaflet map

Status: retired - accepted and implemented in PR #42; this record is retained after
repository cleanup (2026-12-01)

## Context

The project evaluated Dreeve's Leaflet rendering in the
[maps compatibility assessment](../dreeve-maps-compatibility/README.md). Too Many Watts
kept route SVG rendering as its default but needed an optional interactive view without
changing its browser-only data model.

## Problem

Leaflet added the project's first runtime dependency and normally relies on DOM HTML
sinks and third-party raster tiles. The implementation therefore had to preserve CSP,
privacy, offline fallback, and default bundle behavior.

## Options and trade-offs

- Keep SVG only: smallest and safest, but no pan or zoom interaction.
- Make Leaflet mandatory: simpler rendering path, but downloads mapping code and may
  expose network traffic even when users do not request a map.
- **Use opt-in Leaflet:** lazy-load the library, keep tiles off by default, and retain
  SVG as fallback. This adds complexity but preserves the normal zero-network path.

## Recommendation

Implement the opt-in Leaflet path. Vendor the pinned Leaflet runtime with a
Trusted Types-compatible SVG detection patch, disable built-in HTML controls, limit
tile URLs to the app origin, and mount the feature only when the user enables it.

## Outcome

PR #42 added the map setting, lazy route-map renderer, same-origin tile validation,
vendored Trusted Types fix, offline fallback, and focused tests. The proposal is retired
because the accepted design is now part of the application.
