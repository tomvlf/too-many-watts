# Strava archive import

Status: accepted (implemented on `fix/strava-archive-import`, claim `strava-archive-import`)

## Context

Too Many Watts can import history through the optional Intervals.icu API, but Strava-origin
activities are not available through that API (the Intervals.icu integration screen already
says so). Riders whose history lives on Strava therefore had no way to bring it into the app.

Strava itself offers a bulk export: Settings → "Download your data" produces a ZIP
(`export_*.zip`) containing `activities.csv` (one summary row per activity) and one GPX file
per activity under `activities/`. That archive is a complete, offline source the rider already
owns — no Strava API, OAuth, account connection or network access is required to use it.

## Problem

Import that archive in the browser, honestly:

- No new dependency: the repo has no ZIP reader, and the app is browser-only with a strict
  dependency policy.
- No fabricated data: the archive has no time-zone column and no normalized power; GPX sample
  rates vary and pauses create gaps. Missing values must stay missing.
- One import path: imported activities must feed the same Coach normalizer, coaching service
  and activity-data cache as Intervals.icu imports, so the calendar, analytics, Coach, maps,
  segments, heatmap and similar efforts all work without new per-feature code.

## Options considered

1. **Parse the ZIP in-browser with a new dependency (fflate, jszip).** Rejected: adds supply
   chain surface for a one-shot import; the app's CSP/dependency posture stays minimal.
2. **Server-side conversion.** Rejected immediately: the app has no backend and must keep
   browser-only, local-data behavior.
3. **A minimal in-repo ZIP reader + Strava mapping module (chosen).** ~200 lines of
   well-understood ZIP central-directory parsing with CRC-32 verification, `DecompressionStream`
   for deflate, lazy `Blob.slice` reads so a multi-gigabyte archive never loads whole, and a
   `src/models/strava.js` that mirrors the `src/models/intervals.js` flow: CSV summaries, GPX
   routes and per-second samples, `service.importActivities()` commits, `putActivityData()`
   caching. ZIP reading cost is bounded to the central directory plus one entry at a time.

## Design decisions recorded

- Activity identity: `id: "strava:<Activity ID>"`, `source: "strava"`. Re-importing an archive
  refreshes through the existing `importActivities` merge path instead of duplicating.
- An activity already in the history from an Intervals.icu import (matched by the Strava id
  Intervals.icu records in `details.stravaId`) is skipped with a reason, never double-counted.
- Start timestamps come from the GPX (authoritative UTC) and otherwise from the CSV read as UTC;
  unrecognized CSV dates skip the activity with a reason. No time zone is invented, so the
  Coach's day computation uses the athlete profile zone.
- GPX sensor samples are placed on a per-second elapsed timeline; unrecorded seconds stay
  `null` (the activity-data codec's null sentinels). Coach summaries (average/max power, HR,
  distance, elevation) come from the CSV and keep their `source-summary` labels; normalized
  power is not invented.
- Guard rails: 2 GiB archive cap, 64 MiB CSV cap, 32 MiB GPX cap, DOCTYPE/ENTITY rejection,
  CRC-32 verification per entry, 2000-activity coaching history overflow reported as
  `truncated` instead of silently dropping the oldest rides.
- Settings UI: a dedicated "Strava" settings group (file input, confirmation, progress,
  results, skipped list) mirroring the Intervals.icu and backup patterns.

## Verification artifacts

- `test/models/zip.test.js` — ZIP reader: stored/deflate entries, Zip64, CRC refusal, friendly
  errors for non-ZIP data and unsupported methods.
- `test/models/strava.test.js` — CSV/GPX mapping, per-second nulls at gaps, dedup, skip
  reasons, empty-archive and oversized-file failures.
- `test/platform/strava-import-ui.test.js` — Settings wiring: import runs after confirmation,
  results render, oversized archives and an active ride are refused.
- `strava-archive-smoke.mjs` — manual real-browser probe (Playwright Chromium): builds a
  fictional deflate archive, imports it on the running dev server, and verifies the
  production-only paths jsdom cannot cover (`Blob.slice` reads and
  `DecompressionStream('deflate-raw')`), the result panel, the activity page source label and
  the stored samples. Run: `npx parcel --port 4123` then
  `node proposals/strava-archive-import/strava-archive-smoke.mjs`. Verified passing on
  2026-12-06; the full suite (`npm test`), affected checks and `npm run check:prepush` also
  pass on the implementing branch.

## Follow-up: language-independent import (claim `strava-archive-locale`)

The first implementation assumed the English export. Strava localizes the archive by athlete
locale — the CSV header names, the date and number formats and the activity-type values are all
translated — and two export generations ship different column sets (the classic bulk layout and
the newer ~104-column GDPR layout that repeats localized display columns before raw metric
columns). The `strava-archive-locale` branch makes the import work for any language:

- Column resolution is structural (`resolveColumns`): known header aliases first (English and
  Dutch observed so far), then language-independent value probing (the id, file-name and date
  columns are recognized by their value shapes), then the GDPR layout positionally — trusted
  only when its elapsed column really dominates its moving column. An unresolved id column
  fails loudly, asking for the first line of the file, instead of silently importing nothing.
- Values are read locale-tolerantly: `csvNumber` resolves both decimal conventions and refuses
  anything unrecognized; `parseArchiveDate` reads the localized month names of every language
  Strava's interface ships; localized activity types map to the English types the sport mapping
  understands, and unknown ones fall back to `other` rather than being guessed.
- `src/models/strava-file.js` (new) reads each per-activity file — FIT, TCX or GPX, each
  optionally gzip-wrapped (`.fit.gz`, `.tcx.gz`) through the new `zip.gunzip` — into one shared
  `{start, route, streams, sport}` shape. FIT and TCX are machine formats, so their timestamps
  and sport classification are identical in every export language and are the authority wherever
  present; the localized CSV stays a fallback. Per-second samples still land on the elapsed
  timeline with unrecorded seconds null.
- The Settings result panel reports `skippedTotal` (the true count) with a capped example list,
  instead of implying only the reported items were skipped.

Verification: `test/models/zip.test.js` (gunzip), `test/models/strava.test.js` (localized number,
date, header and type mapping; FIT/TCX/GPX file reading through `.gz`; both export generations
imported end to end; loud failure on an unrecognized layout), `test/platform/strava-import-ui.test.js`
(true skipped count). Lint, the full Jest suite with coverage, the coverage ratchet and
`npm run check:links` pass on the branch; `doc/module-map.md` is refreshed for the new module.

## Status

Accepted and implemented: `src/models/zip.js`, `src/models/strava.js`,
`src/models/strava-file.js`, Settings → Strava
(`src/platform/ui.js`), activity source label (`src/platform/activities.js`), README and
code-guide updates. Open follow-up: the In-Flight Work Registry row in
`doc/repository-ai-audit.md` could not be added by this claim (that file is owned by another
active claim); add it when this branch merges.
