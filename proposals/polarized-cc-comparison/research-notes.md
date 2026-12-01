# Raw research notes: polarized.cc (fetched 2026-06-24)

## Direct fetches

- https://polarized.cc/ — "Beat your friends. Without the 12-hour weeks." Free
  polarized plan for ~6 h/week; "Plan in 30 seconds"; syncs sessions into Zwift
  Workouts library ("No exports. No .zwo files"); Android beta live, iOS coming.
  FAQ: account + plan + all workouts free; funded by partner links (10% off Zwift
  Ride); without Zwift subscription you ride ERG in the browser; "Paul, your AI
  coach" chatbot on /app.
- https://polarized.cc/app/ — sign-in (email/password, "account created
  automatically" via Strava); Smart Strava import analyzes last 90 days: FTP from
  best 20-min power, weekly hours, preferred days, rider profile; manual 4-step
  wizard otherwise (goal, hours/week, days, level <2.5 to >4.5 W/kg); guided FTP
  ramp test; "Your 6-week polarized plan — 80% easy, 20% hard, no grey zone;
  adapts to fatigue and missed sessions"; health disclaimer.
- https://polarized.cc/knowledge-base/ — 5 tabs: Today, Week, Progress, Club,
  Settings. Quick start: Strava or manual setup -> goal (Power Surge / Mountain
  Destroyer / Endurance Beast) -> commitment (Starter 3-4h, Regular 4-6h, Serious
  6-8h) -> Today tab daily -> mark complete, monitor analytics. Week view:
  per-day available time (None/Short/Medium/Long/Extra), templates (3h/5h/8h/
  weekend warrior), smart redistribution prioritizing hard workouts, locked
  completed days. Indoor features: .zwo export, Bluetooth/ANT+ real-time control,
  live workout player, real-time watt targets. CTL/ATL/TSB shown when Strava
  connected.

## Search-result sources

- https://polarized.cc/polarized-3-0-changelog/ — 3.0 auto-pushes to Zwift, exports
  structured workouts to Garmin, drives trainer in ERG from the app with a
  rebuilt worker-timed player (holds intervals with tab in background); .zwo
  import, 3D velodrome ride, real .FIT activity back; laps/distance/fastest lap
  kept, Progress tab records.
- https://polarized.cc/why-we-built-polarized/ — "Most training apps are a
  calendar. Polarized spends its code on the gap between the plan and the ride:
  it rewrites your week, measures load the way your trainer does, and adds
  intensity back when time runs short"; "six plan passes, load measured like your
  trainer, Garmin that never overrules you."
- https://polarized.cc/free-cycling-training-plan-.../ — 80/20 = Zone 1-2 easy 80%,
  Zone 4-5 hard 20%, 0% Zone 3; ZWO downloads for every workout page; "Step 1: Go
  to Polarized.cc/app (15 seconds), no download."
- https://polarized.cc/zone-2-cycling/ — 21 zone-2 workouts with power profiles and
  Zwift downloads; Achten & Jeukendrup fat-oxidation reference (~63% VO2max).
- https://polarized.cc/the-80-20-rule-for-cyclists-.../ — Seiler research summary;
  "black hole" 76-105% of FTP; sessions not minutes.
- https://polarized.cc/privacy/ — server-side privacy policy: data collection,
  storage & security, retention, Strava integration, international transfers
  (effective 2025-01-15, updated 2025-10-08).

## TMW reference points (repo)

- README.md — "no account, no cloud and no server sitting between you and your
  trainer"; AGPL-3.0; 46 built-in workouts; Coach with goal/date/availability,
  phases, adaptation; FIT recordings, weekly/monthly totals, fitness/fatigue/form,
  power profiles; optional Intervals.icu upload; PWA offline; mobile layout <700 px.
- doc/coaching.md — deterministic rule-based Coach ("not a chatbot or external AI
  service"); goal types cycling/running, time frames ~6 weeks to a year; 4-step
  setup; sessions from built-in library; adaptations as saved reasoned revisions;
  "Why this plan?" rationale; readiness as context, not a gate; no HRV.
- doc/backend.md — local backups, storage and migration; no backend.
