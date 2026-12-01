# Dreeve analysis features: fit assessment

Status: retired - implementation completed in PR #40; this record is retained after
repository cleanup (2026-12-01)

## Context

Too Many Watts is a browser-only indoor-training PWA. The analysis reviewed Dreeve's
server-backed activity analytics to identify calculations that could be implemented
from the power, heart-rate, cadence, route, and summary data already stored on the
device.

## Problem

The app needed a higher-value Progress page without introducing an account service,
server-side processing, or third-party runtime dependencies. Dreeve features were
therefore evaluated by data availability and by compatibility with the local-only
architecture.

## Options and trade-offs

- **High fit:** power curves, performance-management data, Eddington totals,
  cumulative milestones, route heatmaps, and rolling summaries. These use existing
  local records and can remain dependency-free, but require tested calculation
  modules and clear unavailable-data states.
- **Medium fit:** FTP estimation, year-in-review views, custom segments, and
  heart-rate zone summaries. The data exists, but each feature adds UI, storage, or
  interpretation work.
- **Low or no fit:** configurable dashboard drag-and-drop, photos, gear catalogs,
  country geocoding, external-provider history, and server-side analysis. These add
  dependencies or infrastructure outside the browser-only boundary.

## Recommendation

Implement the high-fit calculations as pure client-side modules and render them on
the existing Progress page. Keep calculations explainable and preserve missing values
as unavailable rather than fabricating zeroes.

## Outcome

The accepted direction landed on `feat/progress-analysis` and was merged as PR #40.
The Progress page gained power curves, load and form, Eddington, rolling totals,
FTP estimates, route heatmaps, rewind, milestones, segments, and heart-rate zones.
Supporting screenshots and copied source excerpts were removed during cleanup; the
decision and implementation record remain here.
