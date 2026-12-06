# Competitor positioning: comparison and README rewrite

Status: accepted (implemented in the README rewrite on branch `docs/readme-competitor-positioning`)
Date: 2026-12-06
Scope: `README.md`, `doc/images/screenshots/`, this folder. No application code changes.

## Context

The request: look at the well-known training and fitness apps (Zwift, Komoot, Strava and
peers), include every app listed on [smarttrainerapps.com](https://smarttrainerapps.com/),
build a comparison, and rewrite the README so the things Too Many Watts does better or
uniquely stand out, with screenshots.

Two artifacts in this folder ground the comparison:

- `smarttrainerapps.json` (produced by `scrape-smarttrainerapps.mjs`): all 146 apps
  tracked by smarttrainerapps.com on 2026-12-06, with kind, platforms, price and the
  site's own one-line description.
- `capture-readme-screenshots.mjs`: re-runnable Playwright capture of the app's current
  pages (fresh screenshots for `doc/images/screenshots/`, in the default Sage Light
  scheme, seeded with a Coach plan and nine weeks of imported rides). `verify-shots.mjs`
  dumps the visible text of each page as a capture sanity check.

## The landscape

smarttrainerapps.com tracks 146 smart-trainer apps (December 2026). The shape of the
field:

| Dimension | Split |
|---|---|
| Kind | Training 61, virtual world 34, real video 15, map and routes 15, game 13, game mod 8 |
| Platform | iOS 61, web 57, Windows 56, macOS 49, Android 49, Linux 20, Apple TV 10 |
| Price | Free 74, freemium 35, subscription 22, one-time 9, unknown 6 |
| Scale | Indie 126, major platform 20 |
| Source | Source available 23; OpenBikeControl 32 |
| Features | Structured workouts 113, ERG 95, GPX import 58, multiplayer 41 |

Where Too Many Watts sits in that field: it is one of the 57 web apps, one of the 74
free apps and one of the 23 with source available. The intersection it occupies alone
is described in the next section.

## What the field does and does not offer

Deep-dives on the well-known apps (primary sources, prices checked December 2026):

| App | Positioning | Price (Dec 2026) | Browser? | Account? | Trainer control | Built-in coach/plan | Data |
|---|---|---|---|---|---|---|---|
| Zwift | Virtual worlds, races, 1000+ workouts | $19.99/mo, $199.99/yr (Coach and video in Zwift Plus, $29.99/mo) | No | Yes | ERG | Paywalled (Plus) | Cloud |
| TrainerRoad | Adaptive, science-based training | $21.99/mo, $209.99/yr | No | Yes | ERG | Yes (cloud AI) | Cloud |
| Wahoo SYSTM | Plans, video workouts, strength | Wahoo Pro $17.99/mo, $179.99/yr | No | Yes | ERG | Yes | Cloud |
| MyWhoosh | Free virtual cycling | Free | No | Yes | ERG | Plans, no adaptation | Cloud |
| TrainingPeaks Virtual | Realistic physics, plan sync | With Premium $19.95/mo, $134.99/yr | No | Yes | ERG | Via TrainingPeaks | Cloud |
| Xert | Fitness Signature, adaptive advice | $14.99/mo, $99.95/yr | Web (analysis) | Yes | ERG (EBC app) | Yes | Cloud |
| TrainerDay | Cheap structured training | Free tier, Pro $4.99/mo | Web (rides need app login) | Yes | ERG, slope, HR+ | Coach Jack | Cloud |
| FulGaz | Real-video routes | $14.99/mo, $125.99/yr | No | Yes | ERG | No | Cloud |
| Rouvy | AR real routes | $19.99/mo, $179.99/yr | No | Yes | ERG | Static plans only | Cloud |
| intervals.icu | Free analytics platform | Free, supporter $4/mo | Web | Yes | No (analysis only) | Basic | Cloud |
| Golden Cheetah | Desktop analysis suite | Free, GPL v3 | No (desktop) | No | ANT+/BTLE | No coach or plans | Local |
| Strava | Social fitness network | $11.99/mo, $79.99/yr | Web (viewer) | Yes | No | Running plans via $149.99 bundle | Cloud, ad cookies |
| Komoot | Route planning and navigation | Regions $3.99 to $29.99, Premium ~EUR 59.99/yr | Web (planner) | Yes | No | No training features | Cloud |
| Garmin Connect | Device dashboard | Free with device, Connect+ $6.99/mo | Web (viewer) | Yes, device | In separate apps | Garmin Coach | Cloud |

Cross-cutting findings, from the primary-source research:

1. Every major platform requires an account and a native install. None of the big
   five (Zwift, TrainerRoad, Wahoo, MyWhoosh, TrainingPeaks Virtual) runs in a browser
   tab.
2. Coaching and adaptive planning are consistently paywalled: Zwift Plus, TrainerRoad,
   Wahoo Pro, TrainingPeaks Premium, Xert subscription.
3. The free options each trade away something. MyWhoosh needs an account and sells
   gamified engagement. intervals.icu needs an account and the cloud and does not
   control a trainer. Golden Cheetah is local and free but is desktop-only, has no
   coach, and is notoriously hard to learn.
4. Privacy-first positioning is absent across the field. Strava and Rouvy run
   advertising trackers; Komoot is owned by Bending Spoons; none of the training
   platforms markets on-device data.

The unique combination Too Many Watts offers, verified against the app itself:

- Runs in a browser tab over Web Bluetooth (FTMS, FE-C, Wahoo WCPS) and ANT+ FE-C via
  a USB adapter. Zero install; also installs as an offline PWA.
- No account, no subscription, AGPL v3 source. Self-hostable as static files.
- Training data stays in the browser on the device, with explicit local backup and
  restore. Missing data stays missing (`--`), never silently zero.
- A deterministic, rule-based Coach: dated goal, phased plan, session-by-session
  reasoning shown on the ride screen, adaptation to missed sessions, Train Now.
- Full loop: ZWO import and workout editor, ERG/resistance/slope modes, FIT
  recordings, power curve, PMC, Eddington, heatmap, segments, optional
  Intervals.icu upload, offline Strava bulk-archive import.

## Options considered for the README

**Option A: keep the current structure, add a comparison table.** Lowest risk; the
current README already reads well and has screenshots. Cons: the screenshots predate
the page consolidation (the Coach and Activities pages now live on Today and the
Calendar), and the differentiators stay scattered across sections.

**Option B: rewrite in modern app-README style (recommended).** Lead with the ride
cockpit and badges, a "what makes it different" block that names the unique
combination, a screenshot gallery of the current pages, a condensed comparison table
with the well-known apps, then keep the practical sections (first ride, Coach, data,
equipment, self-hosting, docs) that make the project usable. This mirrors how
TrainerRoad sells on a comparison table and how Golden Cheetah leads with a screenshot
banner, while staying factual and human-readable.

**Option C: marketing-style landing page in the README.** Superlatives, testimonial
blocks, pricing anchors. Rejected: the repository voice is plain and verifiable, and
the in-app `/compare` page (Dutch, interactive) already carries the persuasive
comparison role for visitors.

## Trade-offs

- The comparison table in the README is condensed (nine apps, six columns) to stay
  readable; this folder holds the full table and the per-app research.
- Prices change; the README table carries a "checked December 2026" note and this
  proposal keeps the sources.
- Screenshots are re-captured from a local production build with seeded demo data
  (a generated Coach plan and 36 imported rides over nine weeks). They show the
  default Sage Light scheme at 1440x900 and 390x844.
- The stale screenshots (overview, coach, activities, m-overview) are removed with the
  rewrite because their routes were consolidated; git history keeps the record.

## Recommendation

Option B, implemented in `README.md` on this branch. Keep the repo's plain, verifiable
voice; let the comparison table and the differentiator block carry the positioning.

## Revision (2026-12-06, same branch)

After review, the README text was rewritten a second time, borrowing the rhetorical
energy of the field's own landing pages: Strava's three-verb hero ("Plan the season.
Ride the intervals. Keep the data."), Zwift's "everything you need" scope line,
TrainerDay's "training that fits you" framing for the Coach section, and
TrainerRoad's confident comparison-table positioning. The factual content, the
screenshot set and the table stayed as first implemented. The uniqueness claim in
"Where Too Many Watts stands alone" was verified against the scraped dataset: of the
146 tracked apps, the other free, source-available browser trainers (Auuki, BullWatt,
Croissant Ride, Maximum Trainer) stop at ERG workouts in their own descriptions.

## Artifacts

- `scrape-smarttrainerapps.mjs` and `smarttrainerapps.json`: the 146-app landscape.
- `capture-readme-screenshots.mjs`: screenshot capture (run the dev server or serve
  `dist/`, then run the script; PNG output converts to webp).
- `verify-shots.mjs`: dumps the visible text of each captured page.
- Research briefs for Zwift, TrainerRoad, Wahoo SYSTM, MyWhoosh, TrainingPeaks
  Virtual, Xert, TrainerDay, FulGaz, Rouvy, intervals.icu, Golden Cheetah, Strava,
  Komoot and Garmin Connect are summarized in the table above; prices were verified at
  the vendors' own pricing pages on 2026-12-06.
