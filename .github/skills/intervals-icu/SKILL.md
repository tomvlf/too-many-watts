---
name: intervals-icu
description: Work on the Too Many Watts Intervals.icu integration — athlete sync, workout upload, and API calls in src/models/intervals.js, src/models/intervals-data.js, and src/models/api.js. Use when a task mentions intervals.icu, provider sync, upload, or API tokens.
---

# Intervals.icu Integration

Use `doc/intervals-guide.md` as the integration source of truth.

1. All network calls go through `src/models/api.js`; only intervals.icu origins are allowed.
2. Never log, commit, or echo credentials/tokens; treat provider responses as untrusted input.
3. Keep provider failures explicit — no silent empty success on a failed sync.
4. Mock provider responses in tests; add coverage in `test/models/api.test.js`, `test/models/intervals.test.js`, `test/platform/profile-sync.test.js`.
5. Run the focused model tests plus lint.
