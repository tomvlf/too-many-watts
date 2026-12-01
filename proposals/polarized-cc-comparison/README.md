# Competitive comparison: polarized.cc vs Too Many Watts

- **Status:** research record (no implementation proposed)
- **Date:** 2026-06-24
- **Sources:** live fetches of polarized.cc (homepage, /app, /knowledge-base, changelog
  and blog posts) plus web search; TMW facts from `README.md`, `doc/coaching.md`,
  `doc/backend.md` and `src/`. Raw notes with URLs in `research-notes.md`.

## Context

[polarized.cc](https://polarized.cc/) is a free, account-based web app that sells a
polarized (80/20) indoor-cycling training plan: it builds a 6-week adaptive plan,
pushes workouts to Zwift/Garmin, and can drive a smart trainer in ERG mode straight
from the browser. Too Many Watts (TMW) is a browser-only, account-free indoor training
cockpit with its own deterministic Coach. The overlap is real: both do plan ->
workout -> recording on a smart trainer. The difference is almost entirely in the
data model and business model, not the feature list.

## What polarized.cc is (from their own site)

- **Account required.** Email/password sign-in at `polarized.cc/app`; plan "picked up
  on any device" implies server-side storage. Android beta, iOS "coming soon".
- **Onboarding:** "Smart Strava import" analyzes the last 90 days of Strava activities
  to auto-detect FTP (best 20-min efforts), weight, weekly hours, preferred riding
  days and a rider profile; or a 4-step manual wizard (goal, weekly hours, days,
  level). Goals: Power Surge (FTP), Mountain Destroyer (climbing), Endurance Beast
  (gran fondo). Commitments: Starter 3-4 h/wk, Regular 4-6, Serious 6-8.
- **Plan:** fixed 6-week polarized block, 80% easy / 20% hard, "adapts to fatigue and
  missed sessions"; week redistribution by available time with hard workouts
  prioritized. Tabs: Today, Week, Progress, Club, Settings.
- **Execution:** workouts auto-sync into the Zwift Workouts library (or export
  .zwo / Garmin structured workouts), plus a built-in browser workout player that
  drives the trainer in ERG (Web Bluetooth/ANT+), worker-timed so intervals hold with
  the tab in the background; imports .zwo and records a real .FIT back.
- **Extras:** CTL/ATL/TSB form when Strava is connected, a "Club" community tab, an AI
  chatbot coach ("Paul"), extensive SEO content library (Seiler 80/20 science, zone
  guides, 21+ zone-2 and 22 interval workouts with downloads).
- **Business model:** free, funded by partner commissions (e.g. 10% off the Zwift
  Ride through their link). Has a privacy policy covering server-side data handling,
  retention, international transfers.

## Side-by-side

| Dimension | polarized.cc | Too Many Watts |
|---|---|---|
| Account / backend | Required (email+password), server stores plan and data | None; no account, no cloud, all data in browser/IndexedDB |
| License | Closed (implied) | AGPL-3.0, open source |
| Business model | Free, affiliate commissions (Zwift) | Free, no revenue channel |
| Primary ecosystem | Strava in, Zwift/Garmin out | Self-contained; optional Intervals.icu upload |
| Plan structure | Fixed 6-week polarized block, 3 goals, 3 time budgets | Goal + date + availability -> phased plan (base/build/peak/taper), any horizon (~6 wk to a year), cycling and running |
| Training philosophy | Strict 80/20 polarized only | Any session family from the 46-workout library; Coach picks per rules |
| Coach | "Adaptive" (fatigue/missed sessions), plus AI chatbot "Paul" | Deterministic rule-based Coach, no chatbot, no external AI; adaptations saved as reasoned revisions |
| Workout execution | Zwift sync, .zwo/Garmin export, built-in ERG player | Built-in ERG player, .zwo import, .FIT courses, workout editor |
| Recording | .FIT back from the built-in player | FIT files on device, backup/restore, analysis (power curve, PMC/CTL-ATL-TSB, Eddington, heatmap, segments) |
| Community/social | Club tab, Strava-centric | None (by design) |
| Mobile | Android beta, iOS soon | PWA, installs to home screen, offline from cache |
| Content/SEO | Large editorial library (science explainers, workout downloads) | None (product, not media site) |
| Privacy posture | Privacy policy for server data, Strava read access | Data never leaves the device except optional user-initiated Intervals.icu upload |

## Where they genuinely overlap

1. **Plan -> today screen -> ERG execution.** Both generate a dated plan, show
   "today's workout", and can hold power targets on a smart trainer from the browser.
2. **Adaptivity.** Both shorten/redistribute the week when life intervenes. TMW does
   it with saved, explainable rule-based revisions; polarized.cc describes six plan
   passes and fatigue-based adjustment (details not public).
3. **FTP-centric targets.** Both estimate FTP (polarized.cc from Strava 20-min
   efforts; TMW from settings or Intervals.icu) and scale zones in watts.
4. **Free entry.** Both let you create a plan and ride workouts without paying.

## Where TMW differs in kind, not degree

- **Data ownership.** polarized.cc is a server product: account, Strava OAuth, stored
  plan, privacy policy, affiliate monetization. TMW's entire value proposition is
  that nothing sits between you and your trainer — no account, no cloud, AGPL source.
  This is the philosophical split the user noticed.
- **Coach transparency.** TMW's Coach is deterministic and auditable ("Why this
  plan?", reasoned revisions, explicit heuristics); polarized.cc offers an AI
  chatbot on top of opaque adaptation. Opposite ends of the explainability spectrum.
- **Scope.** TMW covers the full loop on-device: recording (FIT), long-term history,
  analysis (PMC, power curve, Eddington, segments, milestones), backup/restore,
  workout editor, plus running. polarized.cc leans on Strava for history/progress and
  Zwift for the social/ride experience.
- **Philosophy breadth.** polarized.cc is a polarized-only product (80/20 by
  construction); TMW's Coach will prescribe sweet-spot, threshold, VO2 etc. according
  to its rules — polarized is one possible outcome, not the brand.

## What TMW could learn from polarized.cc (optional, not recommended as-is)

- **Strava import as onboarding.** polarized.cc's 90-day Strava analysis (FTP, weekly
  hours, preferred days) is a genuinely nice first-run experience. TMW already reads
  Intervals.icu optionally; a read-only Strava/intervals import could shrink setup
  time. Any such feature must stay opt-in and local-first to preserve the no-account
  invariant.
- **One-click export to the rider's existing platform.** Auto-push to Zwift/Garmin
  removes friction for riders who live there. TMW currently exports files manually.
- **Editorial content.** Their SEO library builds trust and answers "why polarized".
  TMW has doc/coaching.md internally but no public-facing education layer.
- **Background-proof workout player.** Their 3.0 changelog calls out a worker-timed
  player that holds intervals with the tab in the background — worth checking TMW's
  timer behavior under tab throttling (see `src/timer.js`, `test/watch/timer.test.js`).

## What polarized.cc would need to match TMW

- Drop the account/server or make it optional with local-only mode.
- On-device recording, history and analysis instead of Strava-dependent progress.
- Explainable, deterministic adaptations instead of (or alongside) a chatbot.

## Recommendation

No code change. Record this as market context: polarized.cc validates the
plan -> ERG execution -> adaptive week space TMW occupies, while confirming that
TMW's differentiators (no account, no cloud, AGPL, deterministic Coach, full
on-device history and analysis) are the defensible position against a
Strava/Zwift-anchored competitor. If onboarding friction is ever addressed, the
highest-value, convention-compatible idea is an opt-in, read-only import from
Intervals.icu/Strava — never an account.
