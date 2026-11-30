---
name: storage-backup
description: Work on Too Many Watts persistence — IndexedDB helpers and backup/restore in src/storage/, live page state in src/db.js, and settings/profile storage. Use when a task mentions IndexedDB, backup, restore, export, import, settings, migrations, or storage keys.
---

# Storage and Backup

Use `doc/backend.md` as the storage source of truth; remember `src/db.js` is live page state, not IndexedDB.

1. Identify the exact store/key before changing it; storage keys and backup formats are compatibility boundaries — escalate schema changes.
2. Backup/restore must exclude credentials and must never report partial success as complete.
3. Restore paths parse untrusted backups; sanitize through the existing safe parsers only.
4. Add or update the nearest test in `test/storage/`, `test/server/backup.test.js`, or `test/platform/profile-sync.test.js`.
5. For format changes, also use the `migration-work` skill.
