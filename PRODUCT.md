# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Home indoor cyclists and runners who train on a smart trainer or connected sensors. Their job: follow a structured session mid-effort — read the live target, power and gap — get a planned week from the Coach, and keep every ride recorded. Primary use is on a phone or desktop while actually riding. (Confirmed against the README; user review answered "mostly" accurate with a refinement not specified, so treat audience wording as repo-evidenced.)

## Product Purpose

Turn a browser tab into an indoor cycling cockpit. Too Many Watts runs structured workouts, drives a smart trainer (ERG, resistance, slope), records every ride as a FIT file on the device, and plans the weeks ahead with a local Coach. Success means a athlete finishes a session having always known the target, and finds the recording and plan waiting afterwards.

## Positioning

A local-first indoor training app: no account, no server, and training data stays on the device unless the athlete explicitly uploads to Intervals.icu. The Coach is deterministic, rule-based guidance that explains its reasoning and states its limits — a mechanism a cloud-account product could not truthfully copy without giving up the on-device guarantee.

## Operating Context

- Ridden mid-effort: layouts switch automatically below 700 px, ride controls and metrics stay reachable while resizing or navigating.
- Web Bluetooth requires a secure context: Chrome, Edge, Opera, Brave or Samsung Internet over HTTPS (localhost during development); not supported on Firefox, Safari or iOS web.
- Equipment speaks FTMS, FE-C, Wahoo WCPS over Bluetooth, or ANT+ FE-C over a USB adapter; devices are chosen from the browser pairing prompt.
- Workouts are recipes (built-in library, imported `.zwo`, `.FIT` courses, editor-built sessions); activities are FIT recordings; sessions are in-progress ride state.
- Backups are a single local JSON download from Settings; clearing site data deletes training data.
- Installs to the home screen as a PWA; offline reopening from cache is best-effort, not a backup.

## Capabilities and Constraints

- Browser-only. No account server and no server-side Coach may be introduced.
- Missing sensor/provider data shows as `--`, never zero; incomplete totals are labelled as known values; no operation falsely reports success.
- Built-in workout IDs are stable; new recipes are appended.
- Zone, pace, duration, distance, FTP, threshold and RPE conversions are preserved as-is.
- Coach is deterministic and rule-based, not medical advice; running plans give pace guidance and treadmill-aware recording but no trainer ERG commands.
- Intervals.icu integration is optional; the API key is a browser credential, sent only to intervals.icu, and excluded from backup exports.
- Deleting local data and restoring backups are confirmed, destructive operations.
- Desktop/mobile boundary is 700 px.

## Brand Commitments

- Name: Too Many Watts. Grew out of Auuki by Dimitar Marinov; licensed GNU AGPL v3.
- `brand-guidelines.md` is binding and overrides generic color guidance: TMW monogram and exact SVG lockups in `src/images/logo/` are the source of truth; deep navy `#071827`, structure navy `#0B1F33`, electric blue `#1265FF`, cyan `#00C8F8`, paper `#F4F7FA`; the blue-to-cyan gradient is the only brand gradient.
- Typography: Inter (then system sans), tabular numerals for metrics; wordmark only from the supplied outlined SVGs.
- Interface: light surfaces throughout with a light ride cockpit; navy reserved for navigation and primary controls; panels 16–18 px radii; motion limited to transform/opacity and disabled for reduced-motion users.
- Training-zone colors are domain data and must not be changed to match the logo.

## Evidence on Hand

- `README.md` — product copy, feature descriptions, supported protocols and browsers.
- `brand-guidelines.md` — logo system, palette, typography, interface rules.
- `doc/` — code guide, backend/storage, intervals guide, coaching guide; screenshots in `doc/images/screenshots/` (overview, library, coach, calendar, activities, settings, ride, mobile).
- No testimonials, customers, benchmarks or pricing exist; future work must not fabricate them.

## Product Principles

1. Data stays on the device. No account, no server; the only network path is the athlete's own optional Intervals.icu upload.
2. The effort is the interface. Live target, actual power and the gap between them are the largest elements during a ride.
3. Honest data. Unavailable readings stay unavailable (`--`), and nothing claims success it did not achieve.
4. Usable mid-effort. Controls stay reachable while riding, on phone and desktop alike.
5. Explainable guidance. The Coach shows why it picked a session, adapts honestly, and states its limits.

## Accessibility & Inclusion

Repo practices are the commitment (user confirmed; no formal standard level named): visible focus, keyboard-operable controls, and status announcements; reduced-motion support; WCAG-conscious color use (navy on light background exceeds AA for normal text; cyan is not used as text on white); automatic phone layout below 700 px with 16 px inputs on mobile.
