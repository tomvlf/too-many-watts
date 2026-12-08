# Apex Velo Lab Comparison

Status: proposed (investigation record, no code change proposed)

## Context

[Apex Velo Lab](https://github.com/dacronje-quant/Apex-Velo-Lab)
(MIT, JavaScript, 22 stars, first commit 2026-09-26) is a free indoor-cycling
cockpit, AI workout builder and training-analytics dashboard that runs on
your own PC: a single-page app (`index.html` + `js/`, ~3.3 MB JavaScript,
Chart.js vendored) served by a small local Node server (`server.js`), with
rides in SQLite, an AI coach backed by Claude / ChatGPT / Gemini keys held in
`.env`, read-only Strava API sync, a phone remote over home Wi-Fi
(`live.html`), and an Android proof-of-concept APK (`mobile/`, Kotlin).

Reviewed at the head of `master` (2026-12-08) in two passes: a product-level
pass through the GitHub API, `README.md` and `docs/FEATURES.md` (sections
above), and a code-level pass over a shallow clone (`js/` client code and the
storage parts of `server.js`). The four area reports are in `reports/`
(ble-erg, workouts, coach-planning, storage-analysis) and the prioritized
adoption list is `improvements.md`; this file is the product-level synthesis.
All previously recorded TMW defects (Cyclotron/OpenRadlr comparisons) were
re-checked: all four are fixed at master; the ramp-step truncation survives in
one place the fix missed — the workout editor (`reports/workouts.md`).

## Problem

Position Apex Velo Lab against TMW's product territory (browser-local
indoor trainer, planning, analysis, data ownership), identify where each is
stronger, and record what is worth copying. Like Cyclotron, it is a close
neighbour; unlike Cyclotron it is web-tech but server-backed and LLM-coached,
which makes the architectural contrast the main story.

## Head-to-head

| | Too Many Watts | Apex Velo Lab |
|---|---|---|
| Runtime | Pure browser, static files, no server at all | Local Node server (`server.js`) on the PC; browser is the UI |
| Data store | IndexedDB in the browser, one-file JSON backup | SQLite on the PC (`apex.sqlite`), shared across PC browsers, verified automatic backups with daily/weekly/monthly retention |
| Coach | Deterministic rules engine; every pick has a stored, checkable reason | Offline engine plus optional LLM coach (Claude / ChatGPT / Gemini) with a curated, graded evidence base; single chat for questions, workouts and plans |
| Trainer protocols | FTMS, BLE FE-C, WCPS, ANT+ FE-C (USB), HR, speed/cadence, Moxy SmO2 | FTMS only (no ANT+), HR, Bluetooth power meter with PowerMatch, Wahoo KICKR HEADWIND fan |
| Ride modes | ERG, resistance, slope | ERG (ramp, free ride), PowerMatch trim to power pedals |
| Workouts | `.zwo` import/export, `.FIT` courses, workout editor, running plans | AI workout builder, library, editor; TCX/FIT/CSV import of history |
| History import | Strava bulk-export ZIP read entirely offline in the browser | Strava API sync (needs a Strava subscription and your own API app), FIT/TCX/CSV/GPX/ZIP drop, Garmin exports |
| Integrations | Intervals.icu optional upload; Strava archive import | Strava read-only sync; Apple Health (HRV, resting HR, sleep) via Health Auto Export |
| Analytics | PMC, power curve, Eddington, heatmap, segment records, milestones, RPE feedback | PMC, power curve, CP model, readiness, FTP history, strength-session load |
| Phone | Responsive PWA; install to home screen, works offline | Responsive UI plus a phone remote that follows and controls a PC ride over Wi-Fi; Android APK POC |
| Deployment | Any static host; Docker images with provenance, cosign, SBOM | Run from folder; Windows `.bat` launcher with portable runtime; explicitly not for hosting/internet |
| License | AGPL-3.0 | MIT |
| Test suite | 170 test files, ~32k lines, coverage ratchet, E2E, CI gate | `tests/` (63 files) plus browser suites (`test:storage`, `test:browser`, `test:suite`), secret scan before release |
| Repo metrics | 210 src files, ~77k LOC, created 2026-11-03 | ~3.3 MB JS + 0.5 MB HTML, created 2026-09-26 |

## Findings

### Where TMW is stronger

- **No server is a product feature.** TMW runs from any static host or the
  installed PWA with zero exposure; Apex's design requires a local server
  process to be running, keeps API keys in `.env`, and its own README has to
  warn "do not port-forward it". TMW's browser-only constraint (AGENTS.md)
  is validated by this contrast rather than challenged by it.
- **Hardware breadth.** ANT+ FE-C over USB, BLE FE-C, Wahoo WCPS, slope and
  resistance modes, and Moxy muscle oxygen have no Apex equivalent.
- **Deterministic, auditable coach.** Apex's coach, without an API key, falls
  back to an offline engine; with one, planning is an LLM whose reasoning is
  only as checkable as its citations. TMW's coach is a rules engine whose
  reasoning is stored with the ride. Both apps advertise "evidence-based";
  TMW's claim is verifiable by reading code, Apex's by trusting prompts.
- **Analysis depth.** Eddington, route heatmap, personal segment records,
  milestones, and ride-reason provenance are absent from Apex's analytics.

### Where Apex is stronger (worth copying or watching)

- **Automatic, verified backups with retention.** Compressed copies beside
  the database (recent/daily/weekly/monthly), preview-and-restore UI, and a
  mirror-directory option. TMW's backup story is a manual one-file JSON
  download; an automatic local backup with restore preview is the single
  most user-valuable gap this comparison exposes.
- **LLM coach as an optional layer.** A chat that answers questions about
  your own history, builds a workout, or plans a block, with provider
  choice and cost control, is a differentiator TMW deliberately does not
  have. It is also the one feature that cannot be copied without breaking
  the browser-only constraint (keys must stay off the client); if ever
  considered, it would need the user's own key entered in-browser, like the
  Intervals.icu key today.
- **PowerMatch.** Trimming trainer ERG to a paired power meter is a
  concrete trainer-control feature TMW lacks.
- **Fan control** (KICKR HEADWIND) — small, cheap, rider-visible.
- **Recovery inputs.** HRV, resting HR and sleep (via Apple Health export)
  feed readiness. TMW's coach uses readiness signals from the rides it has;
  an explicit recovery import would widen it.
- **Strength-session tracking** counted into fatigue (ATL) and reflected in
  the day-after session picks; TMW's coach is cycling/running only.
- **Synthetic demo mode.** "Explore a demo" with generated history, kept
  separate from real data — a low-cost answer to "what does this app look
  like with data in it".
- **Multi-browser data.** SQLite on the PC means the same rides in Chrome
  and Firefox; TMW data is per-browser-profile by design.

### Not comparable by design

Apex's phone remote, `.env` key handling, portable Windows runtime, Android
APK and Strava OAuth exchange all depend on the local server; TMW cannot and
should not adopt them without abandoning the browser-only architecture.
Conversely, Apex cannot offer TMW's install-anywhere static hosting or
account-free cloud-free guarantee without giving up its server.

## Recommendation

No code change from this investigation itself. The code-level findings are
prioritized in `improvements.md`; the three that justify task claims of their
own are the live defects it surfaced (editor `toRamp` step math, FIT
compressed-timestamp records, power-curve null poisoning) and the automatic
in-browser backup system, which remains the single most user-valuable gap this
comparison exposes. Apex Velo Lab is the closest neighbour to combine web tech,
local data, ERG riding and planning, and it splits the territory exactly along
TMW's architectural boundary — it buys coach intelligence, sync convenience
and device access with a local server, while TMW buys zero-footprint deployment
and auditable planning by declining both.
