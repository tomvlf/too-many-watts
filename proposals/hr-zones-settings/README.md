# Heart-rate zones in Settings > Rider: colored, per-sport, editable zones

- Date: 2026-11-29
- Status: retired — 2026-11-29: removed from the active proposal set (commit `deb57eb`);
  the folder is restored and kept as the record per [proposals/README.md](../README.md)
- Scope: `src/platform/ui.js` (settings Rider group), `src/coaching/domain.js`,
  `src/coaching/state.js`, new markup for the zone bar and edit dialog, tests

## Problem

Heart-rate zones exist only as hard-coded defaults: `DEFAULTS.heartRateZones`
([0.6, 0.7, 0.8, 0.9] of max HR) and `DEFAULTS.heartRateZonesLthr`
([0.81, 0.89, 0.95, 1.03] of threshold HR) in `src/coaching/domain.js:54-57`.
`intensityDistribution` in `src/coaching/state.js:87-113` picks one of the two
automatically based on whether the profile declares `thresholdHeartRate`. Zones are
not visible anywhere in the UI, not editable, and not per sport even though the
athlete profile and every activity carry a sport (`cycling` / `running`).

The athlete heart-rate values (`maxHeartRate`, `thresholdHeartRate`, `restingHeartRate`)
live in the Coach profile (`src/views/coaching-panel.js` "More options"), validated by
`validateProfile` in `src/coaching/domain.js:343-353`. Settings > Rider currently shows
only FTP and body mass (`src/platform/ui.js` `settings()`).

Reusable assets already in the repo:

- Zone colors `--zone-gray/blue/teal/green/yellow/orange/red` and `.zone-one..seven`
  in `src/css/base.css:249-311`, so every color scheme (incl. cyberpunk) follows automatically.
- A blocking-dialog pattern: `<dialog>` + `showModal()` (`modal-error` in
  `src/views/data-views.js:1651`, `request-popup` in `src/views/ant-device-scan.js`).
- Settings rows: `settingsRow` / `settingsGroup` in `src/platform/ui.js:758-798`.

## Data model proposal

- New optional profile field `heartRateZones: {cycling?: number[], running?: number[]}`
  with zone boundaries in **absolute bpm**, stored in the coaching record, so backup and
  restore (`src/coaching/storage.js`) carry it automatically.
- Absent means current behavior: the fraction-based defaults multiplied by max HR, or by
  threshold HR when `thresholdHeartRate` is set. No migration needed; existing plans and
  tests keep working.
- `validateProfile` extends: boundaries strictly increasing, each within 40-255 bpm,
  consistent with the existing HR sanity checks (resting < threshold <= max).
- `intensityDistribution` uses the zones of the activity's sport when present, falling
  back to `profile.sport`, then to the current fraction logic.
- Display: in Settings > Rider, one stacked horizontal bar per sport, five segments in
  the existing zone colors, labeled with bpm ranges (e.g. `Z2 114-133 bpm`) computed from
  the profile's max/threshold HR. When cycling and running zones differ, both bars are
  shown with a "Cycling" / "Running" label; when they are equal, one bar.

## Options

Screenshots are in `screenshots/`, generated from `mockups.html` by `mock-shots.mjs`
(run from the repo root: `node proposals/hr-zones-settings/mock-shots.mjs`).

### A — Inline editable bar

`variant-a-inline.png`

The bar segments are directly editable: clicking a boundary turns it into a number input
in the bar; Enter/blur saves.

- Pros: fastest editing, no popup, compact.
- Cons: editing happens inside the visual display itself, which the requester explicitly
  wants to avoid; cramped on mobile (<= 700px breakpoint) with five segments.

### B — Read-only bar + popup with per-zone fields (recommended)

`variant-b-popup-fields.png`

The bar is read-only; an "Edit zones" button opens a `<dialog>` (same pattern as
`modal-error`) with one row per zone boundary (color dot, name, bpm input), a sport
selector, a reference selector (max HR vs threshold HR) and a reset-to-default action.

- Pros: editing stays out of the visual display; reuses the existing dialog and settings
  patterns; works on mobile; validation errors surface in the dialog.
- Cons: one extra click to edit.

### C — Read-only bar + popup with preset alternatives

`variant-c-popup-presets.png`

Same read-only bar, but the dialog offers switchable zone models: standard 5 zones
(max HR), threshold-based (LTHR), 3 zones (easy/moderate/hard), and custom boundaries
(which reveals the per-zone fields of variant B).

- Pros: quick switching between common zone models; custom still possible.
- Cons: more complex dialog; presets must stay in sync with `DEFAULTS`.

## Recommendation

Variant B, because the request is "edit via a popup, not directly in the visual display".
Variant C if the preset alternatives are wanted; variant A is kept here only as the
inline-editable alternative for comparison.

## Implementation notes (once accepted)

1. `src/coaching/domain.js`: validate `heartRateZones` per sport in `validateProfile`.
2. `src/coaching/state.js`: `intensityDistribution` uses per-activity-sport bpm boundaries
   when present, else the current fraction logic.
3. `src/platform/ui.js` settings Rider group: render the zone bar(s) from
   `coachingData().profile` (already imported) plus a `<dialog>` for editing; save via
   the coaching service and re-render on `coaching:changed`.
4. Styles: reuse `--zone-*` variables; new classes next to the settings styles in
   `src/css/base.css` (and scheme overrides in `cyberpunk.css` only if needed).
5. Tests: settings rendering in `test/platform/ui.test.js`, validation in
   `test/coaching/`, and a focused view test (e.g. `test/views/hr-zones.test.js`).
   Backup/restore coverage comes for free via the coaching record tests.
