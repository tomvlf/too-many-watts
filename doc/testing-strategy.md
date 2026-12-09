# Testing Strategy

## Priority Matrix

| Priority | Behavior | Preferred test |
|---|---|---|
| P0 | Ride save/discard, recovery and backup integrity | Jest integration plus real-browser smoke |
| P0 | Credential exclusion and storage failure semantics | Jest storage/backup integration |
| P0 | Trusted Types/CSP and unsafe sink regressions | Jest source and build/headers tests |
| P1 | Coach planning/adaptation/matching | Jest coaching suite |
| P1 | IndexedDB, provider sync and local restore | Jest fake-IndexedDB integration |
| P1 | Desktop/mobile route and ride-state resize | Jest platform plus Playwright viewport |
| P1 | Docker routes, headers, and hidden paths | Container smoke test |
| P2 | Protocol encoders/decoders | Jest byte fixtures |
| P2 | Brand and visual consistency | Real-browser screenshots plus semantic assertions |

## Existing Coverage Worth Keeping

- Full run on 2026-11-30: 1287 tests across 126 files — 1273 passing, 11 skipped, 1 skipped suite. Two suites (Parcel build timeout, coaching UI timeout) can flake under full parallel load and pass with `--runInBand`. Coverage spans Coach, platform, storage, BLE/ANT, FIT, workout, model, view, and agentic-routing behavior.
- Deliberately skipped historical tests remain explicitly labelled.
- CSP, Trusted Types, HTML sink, backup, service-worker, mobile, and version-build regressions have dedicated tests.
- A real Parcel build is covered in the Docker build and version build tests.

## Browser Gate

Playwright proves:

- The dashboard loads.
- Library and calendar routes update.
- Mobile navigation activates at 390 px.
- Desktop navigation activates at 1024 px.
- Critical save failure/retry, discard, backup/erase/restore and Coach reload journeys.
- Provider authentication failures are visible without exposing a browser credential.
- Keyboard skip-link operation, wizard focus movement and core-route 200% reflow.

It does not prove live Bluetooth, ANT+, a real trainer, real Intervals.icu access, or physiological validity.

Run the production service-worker journey separately:

```sh
npm run test:e2e:pwa
```

That command builds the production bundle, activates its service worker in Chromium and reloads
the dashboard offline. Physical-device compatibility remains a manual qualification recorded
according to [hardware-qualification.md](./hardware-qualification.md).

## Quality Thresholds

- Statements: 68%
- Branches: 68%
- Functions: 65%
- Lines: 69%

Coverage is a floor, not a substitute for behavior assertions or user-journey validation.

