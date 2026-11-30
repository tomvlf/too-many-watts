---
name: fit-activities
description: Work on Too Many Watts FIT file handling and the activity model — encoding/decoding FIT recordings in src/fit/, recording and save/discard in src/activity/, and the activity model in src/models/models.js. Use when a task mentions FIT, laps, records, activity recording, or ride files.
---

# FIT and Activities

Use `doc/backend.md` for how activities persist.

1. Read the smallest module in `src/fit/` (plus generated `src/fit/profiles/` dictionaries, which are never hand-edited) before changing encode/decode.
2. Never fabricate missing laps, records, or sensor data; keep missing-data semantics explicit.
3. Save/discard/recovery flows live in `src/activity/` and ride outbox/sync in `src/storage/ride-outbox.js` and `src/storage/ride-sync.js`.
4. Add or update the nearest test in `test/fit/`, `test/models/activity.test.js`, `test/watch/`, or `test/server/ride-sync.test.js`.
5. Malicious FIT/backup import scenarios must have a focused security test.
