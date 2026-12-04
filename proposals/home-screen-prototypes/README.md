# Home screen prototypes (13 concepts, classic to wild)

Status: proposed

Branch: `proposal/home-screen-prototypes` (proposals only; nothing is wired into `src/`)

## Context

The home screen is the Overview route (`#/dashboard`, rendered by `dashboard()` in
`src/platform/ui.js`). It is the first thing a rider sees when opening the app between
sessions — not mid-ride, so glanceability-under-load matters less than clarity of
"what should I do now" and "where does my training stand". Today it is a stack of panels:
today hero, streak, weekly goals, week momentum, 8-week load, Coach note, recent activities.
It works, but it is a generic dashboard and does not differentiate.

Data available to any redesign (all already computed for the current dashboard): today's
Coach recommendation (title, family, duration, reason, evidence snapshot), goal with days
remaining, streak, weekly stats (time, rides, adherence), 7-day load heat strip, 8-week
load chart with acute/chronic/form, Coach guidance note, recent activities table.

## Research / inspiration

Mainstream apps:

- **Strava / Endurain** — home is a feed of what you did, with a prominent start/record
  action. Endurain (self-hosted, privacy-first, like this app) proves a feed home works
  without social noise. Lesson: recent rides as rich cards, not a bare table.
- **Zwift** — 2022 home overhaul moved to a tile structure grouping functions; in-game HUD
  is user-configurable tiles. Lesson: one dominant action tile, everything else one tap away.
- **Garmin Connect / WHOOP** — readiness ring + stat cards + weekly charts. Lesson: a
  single synthesized "how ready am I" number up top.
- **TrainerRoad / "Just The Watts" (r/IndoorCycling)** — deliberately minimal, "no
  gamification, just data visualization". Lesson: a single-session screen with one CTA is a
  legitimate home for serious riders.
- **intervals.icu** — the PMC (CTL/ATL/TSB) chart is the dashboard centerpiece. Lesson:
  for data-driven riders, the form chart deserves hero placement.

Original indie web apps found on r/IndoorCycling (per the request to go beyond Zwift):

- **BrowserTurbo.com** — a browser-based trainer app where you *describe the workout in
  plain words* ("type it, ride it"). Lesson: a natural-language "describe today's ride"
  prompt is a memorable, original hero that fits this app's local Coach.
- **"Ride your real local roads indoors"** and **incyclist.com** — GPX/Streetview-based
  indie apps. Lesson: route/context-first homes exist; not adopted here but noted.
- **RCycle**, **indieVelo**, **MyWhoosh** — smaller players competing on focus/racing;
  smarttrainerapps.com tracks the launch cadence of new apps on the subreddit. Lesson: the
  indie scene rewards distinct, opinionated UIs over feature checklists.
- **WHOOP journal / Hevy-style trackers** — calm daily-card homes; "fully offline, paste a
  summary into any AI" apps show the privacy-first aesthetic is a design direction of its own.

Design-skill guidance applied to all prototypes: one obvious primary action, 44px touch
targets, tabular numerals, no color-only meaning (zones always paired with text), visible
focus, `prefers-reduced-motion` respected (the generative canvas stops), WCAG-AA contrast,
SVG icons only, plain sentence-case copy.

## The 12 prototypes

Open `index.html` in this folder (or any file directly from disk; each shares only
`assets/shared.css` app chrome and `assets/mock.js` mock data — the same rider state the
live `dashboard()` renders; no server needed). Mock rider: FTP 250 W, planned "Sweet Spot +2"
75 min, form −17, streak 6 days, Gran Fondo goal in 84 days.

| # | File | Concept | Inspiration | Trade-offs |
|---|---|---|---|---|
| 01 | `01-classic-grid.html` | Refined current layout: hero + 3-col card grid | In-house baseline, generic SaaS | Lowest risk, smallest gain; still a wall of similar cards |
| 02 | `02-strava-feed.html` | Start card + feed of recent rides as rich cards, side rail with goal/streak | Strava feed, Endurain | Feed pushes the "today" action down; more scrolling |
| 03 | `03-zwift-tiles.html` | Dark tile launcher, one big Start tile, stat tiles | Zwift home tiles | Tiles feel launcher-like, less "training story"; dark by default |
| 04 | `04-garmin-ring.html` | Readiness ring hero + stat row + charts | Garmin Connect, WHOOP | Synthesized readiness % can feel arbitrary for cycling form −17 |
| 05 | `05-trainerroad-minimal.html` | Single session: profile graph + one CTA + one line | TrainerRoad, Just The Watts | Almost no status context; weak for goal/streak motivation |
| 06 | `06-intervals-pmc.html` | PMC chart (CTL/ATL/TSB) as hero, form strip, compact table | intervals.icu | Data-first; the "what do I do today" action is below the fold |
| 07 | `07-browser-turbo.html` | "Describe today's ride" plain-language prompt + suggestion chips | BrowserTurbo (r/IndoorCycling indie) | Original but new interaction to learn; needs local parsing of free text |
| 08 | `08-bento-command.html` | Asymmetric bento: hero start cell, mini charts, next sessions | Linear/Arc bento dashboards | Dense; many competing cell sizes on small screens |
| 09 | `09-editorial-paper.html` | Warm paper broadsheet: serif headline, hairlines, fact columns | Editorial/print design | Distinctive but slow to scan for numbers; serif numerals less tabular |
| 10 | `10-dark-cockpit.html` | Dark OLED HUD: next target 225 W as giant mono readout + FTP gauge | Wahoo ELEMNT, volt scheme | Mirrors the ride screen; may feel like "pre-ride" not "home" |
| 11 | `11-neon-arcade.html` | Cyberpunk arcade: clipped panels, neon glow, scanlines, score digits | Arcade HUDs, indieVelo race vibe | Gimmicky for daily use; glow + animation cost battery; reduced-motion handled |
| 12 | `12-generative-wild.html` | Canvas particle storm driven by 8-week load behind display type | Generative art, music visualizers | Heaviest (canvas + blur), hardest to scan; best as opt-in theme |
| 13 | `13-ring-storm-pmc.html` | Hybrid: 04 readiness ring in a clean glass layout over 12's calmer particle storm, mono chip row (target/load/streak/goal), 06 PMC panel below | 04 + 06 + 12 combined | Canvas + backdrop-blur still cost GPU/battery; ring % next to honest form −17 needs careful copy; reduced-motion renders one static frame |

## Cross-cutting notes

- Every prototype keeps the same primary action ("Start training" for today's planned
  session) and the same data; only layout, hierarchy and skin change, so a real
  implementation would swap the markup inside `dashboard()` and add a theme block to
  `src/css/schemes.css` — no data-flow changes.
- All charts are inline SVG with `role="img"` + `aria-label`; missing data renders as `--`,
  never zero (repo invariant).
- All motion stops under `prefers-reduced-motion`; the canvas in 12 renders one static frame.

## Recommendation

- Ship **08 (bento command center)** as the default desktop home: it keeps today's action
  dominant (hero cell) while surfacing streak, load, profile and next sessions without
  scrolling — the best balance of the researched patterns. Keep **01's** plain card stack
  as the compact/mobile fallback (it collapses cleanly to one column).
- Borrow **07's** "describe your ride" prompt as the empty/unplanned state on top of 08
  (when Coach has no plan yet), since it is the most original idea in the set and matches
  the local, no-account ethos — but only if a local plain-text parser is in scope.
- Offer **10 (dark cockpit)**, **12 (generative storm)** and **13 (ring + storm + PMC)** as
  opt-in color-scheme-style themes in Settings, alongside the existing schemes; they cost
  GPU/motion and should never be the default. 13 is the strongest of the ambient trio: the
  ring gives the single synthesized signal, the chips give the four numbers riders ask for,
  and the PMC grounds it in real data — but it should stay opt-in because of the canvas.
- Do not adopt 04's synthesized readiness % as a headline number for cycling: form −17 is
  already the honest signal; 06's PMC is the better data-hero for riders who want it — keep
  it as the Progress-page lead instead.

## Status

Prototype **13 is implemented** on branch `proposal/home-screen-prototypes`: the home hero now
carries the readiness ring (form/TSB mapped onto a 0-100 ring, `--` when unavailable) and the
key-number chips (Today / Load / Streak / Goal), the load card renders the PMC chart
(`pmcChart()` in `src/platform/format.js`) when at least four of the eight weekly buckets have
measured load and falls back to the weekly bars otherwise, and a theme-tinted particle backdrop
runs behind `#/dashboard` only (single static frame under `prefers-reduced-motion`). Tests:
`test/platform/dashboard-home.test.js`. Prototypes 01-12 remain proposed; no other `src/`
changes. Re-runnable artifacts: `index.html` + `01..13-*.html` + `assets/shared.css` +
`assets/mock.js` in this folder.
