# Research: home screens of similar training apps (2026-12)

Goal: redesign the Too Many Watts home screen (`#/dashboard`, "Overview"). This file records
what at least 10 comparable apps show on their home/dashboard, with sources, and the design
principles that survive across all of them. Findings feed the options in
[README.md](README.md). Reference implementation studied in depth:
[dreeveapp/dreeve](https://github.com/dreeveapp/dreeve) (self-hosted stats dashboard, formerly
"Statistics for Strava"; live demo inspected at <https://demo.dreeve.app/>, docs at
<https://docs.dreeve.app/>).

## App-by-app findings

| # | App | Type | What the home screen shows | Source |
|---|-----|------|----------------------------|--------|
| 1 | **Dreeve** (dreeveapp/dreeve) | Self-hosted stats dashboard (PHP/Symfony, PWA) | Dashboard = "Most recent activities" table on top, all-time fun summary (km, elevation vs Everest, calories vs pizza), **training goals with weekly/monthly progress bars**, weekly stats, **activity heatmap** (load / moving time / calories toggle), **streaks** (days/weeks/months + longest), **athlete profile radar** (volume, consistency, intensity, duration, density, sport variety), Eddington number, peak power outputs table, HR zones, monthly stats, milestones timeline, **CTL/ATL/TSB training-load analysis with trend lines**. Sidebar nav to every analysis page. | github.com/dreeveapp/dreeve, demo.dreeve.app, docs.dreeve.app |
| 2 | **Zwift** | Virtual world indoor cycling | Tile-based home (2022 overhaul): workout/plan tiles, events, garage; Sept 2026 (v1.122) adds **Theater Card and Progress Card** directly on home so relevant activities are one tap away | zwift.fandom.com/wiki/Home_Screen, forums.zwift.com (v1.122), zwiftinsider.com |
| 3 | **TrainerRoad** | Structured indoor training | New mobile app centers a **full calendar with today's workout**; TrainNow AI picks "the right workout every time"; coach-style check-ins ("closest I've had to a coach checking in every day") | trainerroad.com/blog "Introducing the All-New TrainerRoad Mobile App" |
| 4 | **Wahoo SYSTM / X** | Coaching plans + workouts | Home shows the active plan with upcoming sessions and individual workouts | wahoo app reviews / trainingpeaks-style comparisons |
| 5 | **Intervals.icu** | Analytics platform | Configurable **dashboard of widgets**: Fitness/Form (CTL/ATL/TSB) chart, 7-day trend lines, HRV trend, best-efforts spider chart, wellness | apps.apple.com "Intervals.icu Companion", intervals.icu |
| 6 | **TrainingPeaks (app)** | Coaching platform | Home tab: performance metrics derived from TSS, **upcoming events, daily training, weekly snapshot** | makeuseof.com TrainingPeaks app guide |
| 7 | **TrainingPeaks Virtual** (ex-indieVelo) | Virtual riding | Workout-first home: sync TrainingPeaks workouts to the trainer | bikeradar.com guide, virtual.trainingpeaks.com |
| 8 | **Strava** | Social network | Home = activity feed of cards; July 2025 redesign put a **new UI layout on top of the feed**, pushing older features down (user backlash noted in forums) | communityhub.strava.com, the5krunner.com 2025-07-16 |
| 9 | **WHOOP** | Recovery/strain wearable | Home = **single color-coded morning grade** (green/yellow/red recovery, blue strain, grey-blue sleep) readable in half a second, journal toggles, and an AI coach that writes the day up like a text ("Voice of WHOOP") | support.whoop.com "The All-New Home Screen", eidosdesign.substack.com WHOOP teardown |
| 10 | **Peloton** | Class-based training | Homescreen = **personalized rows of classes** ("knows what you like"), ability to schedule classes ahead; 2024 redesign cut recommendation rows to surface relevance | onepeloton.com press/blog, fueled.com teardown |
| 11 | **Garmin Connect** | Device ecosystem | 2024 overhaul: **home dashboard with HRV graph, training status, and active coach plans / races directly on home**; home page is user-customizable | wareable.com 2024 hands-on, support.garmin.com "Customizing the Home Page" |
| 12 | **Rouvy** | Video-route indoor cycling | Home = route cards with video thumbnails, weekly challenges, events, group rides, "Ride Later" list | support.rouvy.com, apps.apple.com |
| 13 | **MyWhoosh** | Free Zwift alternative | Zwift-like home: worlds, free-roam, **races with prize money**, structured workouts | cyclingnews.com, bikeradar.com free-apps guide |
| 14 | **Wahoo RGT** | Real-route simulator | Route library + structured workouts (TrainingPeaks coaches); desktop app as screen, phone as companion | bikeradar.com RGT guide |
| 15 | **Runna** | AI running coach | Plan home: **"Week 1/6" header, 7-cell week strip, "Today's workouts" gradient card with a lime Go button**, fixed run-type colors, warm-up/cooldown structure bar; post-workout AI insights adapt the plan | runna.com, screensdesign.com Runna breakdown, spectr.to "Runna UI blueprint", uiland.design Runna screens |
| 16 | **Freeletics** | AI bodyweight/gym coach | Home feed + "Training Journeys" with personalized AI workouts; challenges tab; stark high-contrast dark UI | etechshout.com 2026 review, screensdesign.com, designrush.com |
| 17 | **Nike Run Club** | Running coach (80M users) | Home with training plans, guided runs, wellness tips, community challenges | apps.apple.com, mobbin.com NRC home screen |
| 18 | **Komoot** | Outdoor route planning | Home = **big-photo smart tour recommendations** ("Find routes and inspiration"), collections | newsroom.komoot.com 2025 redesign, komoot.com |

Cross-cutting pattern sources: Fogg Behavior Model applied to fitness home screens
(thepivotpointnewsletter.substack.com "The Psychology of Fitness App Home Screens" — a start
prompt must coincide with motivation and ability); 2025/2026 fitness-app UX best practices
(dataconomy.com, zfort.com, stormotion.io — personalization, streaks via loss aversion,
compare-to-past not to others); dashboard design taxonomy (browserlondon.com 2026 —
glanceable vs granular dashboards); dark sports UI card/ring patterns (freebies.fluxes.com).

## Principles that survive across the apps

1. **One primary action, top and obvious.** Zwift progress card, TrainerRoad today workout,
   Runna lime Go button, WHOOP's single grade: the home's job is to make the next session
   startable in one glance/tap (Fogg: prompt + motivation + ability at the same moment).
2. **Glanceable status above the fold.** A week strip (Runna), streak counters (Dreeve),
   color-coded readiness grade (WHOOP), today tile (Garmin/TrainerRoad). Numbers you can read
   in half a second, not charts you must interpret.
3. **Progress made visible near the top.** Goal progress bars (Dreeve), progress card (Zwift),
   plan adherence, "Week 1/6" (Runna). Compare to past self, not to others.
4. **Personalized content rows below.** Peloton rows, Zwift tiles, Komoot photos, Strava feed:
   secondary discovery lives under the primary action, never above it.
5. **A coach/human note is a differentiator.** TrainerRoad daily check-in, Runna post-workout
   AI insight, WHOOP Voice text — fits TMW's local Coach.
6. **Recent activity anchors the self.** Dreeve's recent-activities table, Strava feed cards.
7. **Don't bury the start action under data.** Strava's 2025 home-top redesign drew exactly
   this criticism; analytics should be one tap away (TMW already has `#/progress`).
8. **Customizable dashboards are table stakes for analytics-heavy users** (Garmin Connect,
   Intervals.icu widgets, Dreeve "arranged the way you like") — but a good fixed default
   beats configurability for a ride-first app; optional later.
9. **Dark, high-contrast sport UI with cards/rings/strips reads as "training app"** and TMW
   already ships multiple dark color schemes, so dark-first mockups are on-brand.

## What this means for Too Many Watts

TMW is ride-first (browser-only indoor trainer): the home must get the athlete into the
cockpit fastest. Data already computed in `src/platform/ui.js` `dashboard()` and
`src/coaching/` can fill the slots without new data plumbing:

- `todayRecommendation()` -> today hero (title, reason, session, start action)
- `trainingSummary()` -> week minutes, rides, adherence, 7-day chart
- `state` (coaching state) -> weekly/chronic/acute load, load source + confidence
- `recommendation(data)` -> coach note
- upcoming plan sessions + calendar entries -> "Coming next"
- `db.elapsed` -> ride-recovery banner

See [README.md](README.md) for the three concrete layout options built from these.
