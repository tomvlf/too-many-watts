# Comparison: dreeveapp/dreeve vs Too Many Watts

Status: investigation record (no code change proposed)

Date: 2026-11-30. Sources: `https://github.com/dreeveapp/dreeve` (repo page, README,
`composer.json`, `docker-compose.yml` on `master`, latest commit 497abf1, v5.9.3) and
this repository's `README.md` / `AGENTS.md` / `package.json`.

## Context

User asked to check https://github.com/dreeveapp/dreeve and compare it with this app.
Both are open-source cycling/fitness apps under AGPL-3.0 that handle FIT files, but
they sit at opposite ends of the "where does the data live" spectrum.

## What Dreeve is

Dreeve (formerly "Statistics for Strava") is a **self-hosted server application**: a
Symfony 8.1 / PHP 8.6 backend with Doctrine ORM over SQLite (`storage/database/dreeve.db`),
Flysystem file storage, a long-running daemon container, Twig server-rendered templates
plus a webpack JS bundle, deployed via Docker Compose (app + php-cli + daemon services)
or the `robiningelbrecht/dreeve` Docker Hub image. ~2.2k stars, 245 releases, 56
contributors, 4,973 commits. It ingests activities from external platforms — Strava,
Garmin, Polar, Wahoo, Apple Health, raw FIT/TCX/GPX files dropped in a watch folder —
and analyzes them: dashboard, activity list, monthly calendar, Eddington number,
segments/efforts, heatmap, gear stats + maintenance, milestones, yearly "Rewind",
challenges, photos, collections. Extras: admin panel with OIDC SSO, automation rules,
nightly backups, AI workout assistant (cloud providers or local Ollama) plus an MCP
server, shareable badges, PWA. Testing: PHPUnit/Paratest + PHPStan + php-cs-fixer +
Codecov.

## What Too Many Watts is

A **browser-only PWA** (this repo): Parcel-bundled ES modules, no backend, no account.
All data (profile, activities, Coach plan, settings) lives in IndexedDB on the device;
static hosting only (Docker image is just nginx/Caddy serving `dist/`). It records rides
live from BLE/ANT+ trainers and sensors (FTMS/WCPS, ERG control), runs structured
workouts (46 built-in + ZWO import + editor + FIT courses), records FIT files, has a
deterministic rule-based Coach that plans and adapts weeks, weekly/monthly stats with
fitness/fatigue/form and power profiles, and optional upload to Intervals.icu.
Testing: Jest + Playwright + ESLint + a per-file coverage ratchet.

## Side-by-side

| Axis | dreeveapp/dreeve | Too Many Watts (this repo) |
|---|---|---|
| Architecture | Server app: Symfony 8.1 / PHP 8.6, Doctrine ORM, SQLite, daemon, Twig + webpack | Browser-only PWA: Parcel ES modules, no server, static hosting |
| Data ownership | On your own server (self-hosted), multi-source synced history | On the device only (IndexedDB); no account, no cloud |
| Data sources | Imports/syncs Strava, Garmin, Polar, Wahoo, Apple Health, FIT/TCX/GPX files | Records live via Web Bluetooth / ANT+ (FTMS/WCPS); optional Intervals.icu upload |
| Core use case | Looking back: analytics dashboard over imported activities | Riding now: live cockpit, ERG control, structured workouts, planning ahead |
| Planning/AI | Server-side AI workout assistant (Ollama or cloud LLM) + MCP server | Rule-based deterministic Coach (phases, adaptation); explicitly no chatbot, no server |
| Auth | Admin login with OIDC SSO (Authentik/Authelia/Pocket ID) | None — nothing to log into |
| Deployment | Docker Compose multi-container with DB/file/watch/backup volumes | Single static container (nginx/Caddy) + service worker offline cache |
| Feature overlap | Activity history, calendar, stats/charts, FIT files, PWA | Same overlap: FIT record/playback, calendar, weekly/monthly stats |
| Dreeve-only | Gear + maintenance, Eddington, segments, heatmap, milestones/Rewind, photos, badges, backups, automation rules | — |
| TMW-only | Live ride cockpit + ERG, workout library/editor (ZWO), Coach microcycles, BLE/ANT+ device support, Intervals.icu upload | — |
| Testing/CI | PHPUnit/Paratest, PHPStan, php-cs-fixer, Codecov | Jest, Playwright e2e, ESLint, coverage ratchet |
| Community | ~2.2k stars, 245 releases, 56 contributors | Small repo (PRs in the #30s) |
| License | AGPL-3.0 | AGPL-3.0 |

## Takeaways

- They are complementary, not competitors: Dreeve answers "what did I do across all my
  platforms over time" on a server you run; Too Many Watts answers "ride this session
  right now, privately, on this device". A rider could record with TMW, upload to
  Intervals.icu (TMW) and/or sync into Dreeve (which has an Intervals.icu connector) and
  get the long-term analytics there.
- The architectural rule in this repo's AGENTS.md ("browser-only, no account server,
  no server-side Coach") is exactly the line Dreeve does not draw: Dreeve's AI
  assistant, MCP server, SSO admin and backups all require its server. If this app ever
  wanted server-side AI or multi-device sync, Dreeve is the reference shape — and the
  thing this repo deliberately avoids.
- Shared ground worth watching: both parse/write FIT, both target cyclists, both ship
  PWAs and both integrate with Intervals.icu (opposite directions: TMW uploads, Dreeve
  syncs in).
