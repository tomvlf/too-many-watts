# Backup restore file cap

Status: implemented (branch `fix/backup-activity-data`)

## Context

The local backup (`src/storage/backup.js`) was extended to include the full synced activity-data
store (sensor streams, GPS routes, route signatures) and the detected-segment state. This makes
backups larger: base64-packed activity data can add up to the 100 MB store budget
(`TOTAL_BUDGET_BYTES`), base64-expanded by 4/3 in the JSON file.

## Problem

A browser probe (`probe-backup.mjs`, run against `npm start`) showed:

- The export stays valid JSON, but a synced history produces a file whose base64 lines are
  megabytes long; text editors may choke on it and call it "corrupt".
- The restore screen rejected any file over a hardcoded 25 MB
  (`src/platform/ui.js`), so the app could export a backup it then refused to import.
  Restoring such a file only shows an error in the settings status area and does not reload.
- After a refused restore, re-selecting the same file did not fire a `change` event
  (the file input keeps its value), so a retry looked like a silent no-op.

Measurements from the probe: 12 seeded records (2.8 MB base64 each) produced a 33.6 MB backup
file, valid JSON, 218 lines, longest line 2,800,019 characters. A small backup round-tripped
correctly (settings and activity data restored after reload).

## Options

1. Keep the 25 MB cap and accept that large exports cannot be restored. Rejected: the export is
   the user's only portable copy of activity data.
2. Cap the export instead (leave activity data out of large backups). Rejected: silently
   incomplete backups are worse than large files.
3. Derive the restore cap from the export's own bounds. Chosen.

## Recommendation (implemented)

`MAX_BACKUP_FILE_BYTES` in `src/storage/backup.js` is computed from the validation bounds:
`MAX_TOTAL_ACTIVITY_BYTES` (250 MB of recordings) plus `TOTAL_BUDGET_BYTES` (100 MB of packed
activity data), base64-expanded, plus 1 MB of JSON structure. The restore screen uses this
constant, so the app never refuses a file it created itself while still rejecting absurd
uploads before parsing. The restore handler also clears the file input after every attempt so
re-selecting the same file always fires a `change` event. The invariant is pinned by a contract
test in `test/server/backup.test.js`.

## Trade-offs

- The cap is high (~468 MB). Memory-heavy files are still bounded after parsing by the backup
  validators; realistic backups stay far below the cap.
- Restoring a very large file does a single `JSON.parse` in the page; that is the pre-existing
  restore design, unchanged here.

## Re-running the probe

With the dev server running (`npm start`):

```sh
node proposals/backup-restore-file-cap/probe-backup.mjs
```

It seeds IndexedDB through the page, downloads real backups, and walks the restore flow,
printing file size, line statistics, JSON validity, and the restore result.

After the fix, the probe's 33.6 MB backup restored all 12 seeded records and the settings
after the page reload, with no error reported; re-selecting the same file restored again.
