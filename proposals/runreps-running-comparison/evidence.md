# RunReps comparison evidence

Captured: 2026-12-01

## Public RunReps pages reviewed

| Page | Observed running capability |
|---|---|
| [Homepage](https://runreps.com/) | 59+ free tools grouped across Performance, Health & Body and Training |
| [Running Plan Generator](https://runreps.com/tools/running-plan-generator) | Fixed 5K–marathon plan from race, level, weeks and days; target pace; printable PDF, CSV and `.ics`; explicitly does not save, adapt or sync |
| [Interval Generator](https://runreps.com/tools/interval-generator) | Generates one interval session from duration, focus, race distance, pace and experience |
| [Interval Designer](https://runreps.com/tools/interval-designer) | Manual interval-session design and estimated volume/load |
| [Training Paces Calculator](https://runreps.com/tools/training-paces-calculator) | Easy, Threshold, Interval and Repetition paces from a recent race using Daniels VDOT |
| [Run-Walk Calculator](https://runreps.com/tools/run-walk-calculator) | Jeff Galloway-style run/walk ratios and effective finish time |
| [Pace to Heart Rate Zone Calculator](https://runreps.com/tools/pace-hr-zone-translator) | Translates pace references and maximum-HR zones |

## TMW evidence reviewed

- [Running Coach domain](../../src/coaching/running.js): run-walk stages, threshold-speed fractions,
  race-to-threshold pace estimation, pace formatting and running quality caps.
- [Coach workout conversion and export](../../src/coaching/workouts.js): running Coach sessions
  become app workouts and export as running ZWO.
- [Workout library](../../src/platform/library.js): cycling/running sport filter and run-workout
  cards.
- [Running workout detail and player UI](../../src/platform/ui.js): Start run, pace profile, live
  pace, target pace, next interval and disabled ERG controls.
- [Run timeline](../../src/platform/ride.js): threshold-speed fractions remain separate from
  absolute pace.
- [Run movement handling](../../src/watch.js): speed drives run mode and trainer commands are
  suppressed.
- [Run recipes](../../src/workouts/workouts.js): 15 authored running workouts with
  `sportType="run"`.
- [Current editor](../../src/views/editor.js): editor fields and export remain power/cycling
  oriented.

## Verification

Current running behavior was checked with:

```sh
npm test -- --runInBand \
  test/coaching/running.test.js \
  test/platform/run-trainer-ui.test.js \
  test/platform/ride.test.js \
  test/platform/library.test.js \
  test/workouts/library.test.js \
  test/watch/run-mode.test.js \
  test/fit/fit.test.js
```

Implementation verification on 2026-12-01:

- 11 focused Jest suites and 55 tests passed.
- 6 Chromium smoke journeys passed, including pace-guide navigation and run-ZWO download.
- ESLint and the production Parcel build passed.

## Limitations

- RunReps was reviewed through its public pages and visible descriptions; no account or paid
  product was used.
- TMW evidence reflects the checked-out `feat/run-trainer` branch, including its current
  uncommitted work and the branch's committed run feature.
- This is a product comparison, not a validation of either product's training-science claims.
