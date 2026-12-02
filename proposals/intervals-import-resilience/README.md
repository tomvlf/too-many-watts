# Proposal: import more Intervals.icu activities with fewer failed syncs

Status: implemented on `feat/intervals-import-resilience` (2026-12-07). Builds on
`proposals/intervals-import-failures/` (root causes). All five options landed; one adjustment during
implementation: a failed profile sync still imports history but then rethrows
("... History was still imported.") so the Train Now "last known Coach data" fallback keeps working.

## Problem

Two distinct problems, both confirmed in the investigation:

1. **Import runs abort too easily.** One failed batch request, one 429, a too-short profile gate,
   or a 25 s timeout on a large `streams.json` ends the whole sync with `status: 'error'`
   (`src/models/intervals.js:370-446`).
2. **Too many activities are blocked or degraded.** Activities without `moving_time`/`elapsed_time`
   are skipped outright (`src/models/intervals-data.js:89-90`); zone-less `start_date` fails the
   normalizer regex (`src/coaching/normalizer.js:32-33`); activities whose `stream_types` is missing
   never get full data fetched at all (intervals.js:392); profile-sync failure blocks history import
   even though each activity carries its own `icu_ftp`.

## Options

### A. Retry with backoff inside a run (targets failure problem)

Wrap each batch list request and each full-data fetch in a small retry helper: up to 3 attempts,
exponential backoff (2 s, 8 s, 30 s), and on 429 honor `Retry-After` (fall back to 60 s) instead of
aborting. Keep the existing `nextDate` checkpoint so an ultimately-failed run still resumes.

- Pros: removes most transient aborts (timeouts, 5xx, brief rate limits); no storage or schema change.
- Cons: a run can take minutes on a bad connection; sync still only runs while the page is open.
- Effort: small, contained in `request()`/`sync()`.

### B. Decouple the profile gate from history import

In `syncIntegration()` (`src/platform/ui.js:1248-1272`), treat `syncProfile()` failure as a warning:
still run `intervals.sync()`, because imported activities carry `icu_ftp`/`icu_weight` per record and
the Coach tolerates a missing profile (`normalizeActivity` defaults time zone; FTP warnings are
per-activity). Surface the profile error in Settings as today.

- Pros: a missing Intervals.icu FTP/weight no longer zeroes out the entire history import.
- Cons: Coach plan recalculation still needs a profile; riders see history without profile sync —
  acceptable, since the error stays visible.
- Effort: small UI/service change.

### C. Accept more activities instead of skipping them

In `intervalsActivity()`:

- Duration fallback chain: `moving_time` → `elapsed_time` → `icu_recording_time` (already mapped as
  `recordingTime` in `detailFields`), keeping the `>= 1` second minimum.
- If `start_date` lacks a timezone designator, assume UTC rather than failing the normalizer regex;
  optionally prefer `start_date_local` + `timezone` when `start_date` is unusable.

- Pros: paused/short trainer sessions and zone-less timestamps stop landing in `skipped`.
- Cons: duration from recording time can overstate moving duration — but it is only a fallback, and
  `movingTime`/`elapsedTime` are stored separately for what they are worth.
- Effort: small, in `intervals-data.js` + normalizer regex relaxation.

### D. Probe full data even when `stream_types` is missing

When `stream_types` is absent (not merely empty), still attempt one `streams.json` fetch with
`time,watts,heartrate,cadence` — `optionalRequest` already swallows 400/404. Only skip permanently
when the provider explicitly lists no sensor types.

- Pros: activities with missing metadata get charts/max power/route instead of being summary-only
  forever; the probe is one cheap request per such activity.
- Cons: a few extra requests for activities that genuinely have no streams.
- Effort: small change at intervals.js:392 (`hasSensorData` computation).

### E. Differentiated timeouts and adaptive concurrency

Keep 25 s for list/profile calls but allow 120 s for `streams.json`/`/map`; on the first 429 in a
batch, drop `FULL_SYNC_CONCURRENCY` from 4 to 1 for the remainder of the run.

- Pros: large stream downloads stop timing out; rate-limit pressure self-corrects.
- Cons: slightly more complex request plumbing (timeout per call site).
- Effort: small.

### F. (Rejected) Continue past a failed `importActivities` batch

Logging and skipping a batch whose local import throws would hide real storage corruption behind a
"successful" sync. Keep the abort; the checkpoint already makes it resumable.

## Recommendation

Implement **A + B + C + D + E** together; they are independent, each small, and they address the two
user-visible symptoms directly. Order: C and D first (more data per activity, fewer blocks), then A
and E (fewer aborts), then B (profile gate no longer blocks history). Add tests in
`test/models/intervals.test.js` for: retry-then-succeed on 429, zone-less start accepted, recording-
time duration fallback, and full-data probe when `stream_types` is missing.
