---
name: ride-cockpit
description: Work on the Too Many Watts live ride — cockpit UI, live readings, watch, and timer in src/platform/ride.js, src/watch.js, src/timer.js, src/views/watch.js, and src/views/data-views.js. Use when a task mentions ride, cockpit, live readings, countdown, laps, splits, or pedaling.
---

# Ride Cockpit

1. Trace the ride loop through `src/platform/ride.js` -> `src/watch.js` -> `src/timer.js` before editing; live state is `db`, not IndexedDB.
2. Keep rendering in `src/views/watch.js` and `src/views/data-views.js`; respect the 700px mobile layout.
3. Interval timing edge cases (zero, pause, resume, finish) belong in `test/watch/timer.test.js` style tests.
4. Do not convert sensor dropouts into zero power/HR; keep missing-data behavior explicit.
5. Run `test/platform/ride*.test.js` and `test/watch/` focused suites.
