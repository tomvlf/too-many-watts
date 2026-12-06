# Too Many Watts

**Plan the season. Ride the intervals. Keep the data.**

Too Many Watts is a complete indoor cycling trainer that lives in a browser tab.
Structured workouts drive your smart trainer, a built-in Coach lays out the weeks
around the schedule you actually have, and every ride is recorded, analysed and kept
on your own device. Free, open source, account-free.

![The ride cockpit during the Dijon session: interval 1 of 45, a 2:00 countdown, the next interval at 98 W, an 80 W target and the position marker on the workout profile](doc/images/screenshots/ride.webp)

<p>
  <img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue">
  <img alt="No account required" src="https://img.shields.io/badge/account-not%20required-2ea44f">
  <img alt="Training data stays on this device" src="https://img.shields.io/badge/data-on%20this%20device-123653">
</p>

## Everything a training day needs, in one tab

**Ride: the effort is the interface.** The cockpit is built around one number: the gap
between target and actual power. Around it sit the interval countdown, the cadence the
session asks for, the next-interval preview and a marker walking the workout profile,
so you always know where you are and what comes next. ERG, resistance and slope modes
drive the trainer; phone and desktop layouts switch automatically; an interrupted
ride is recovered where you left it.

**Plan: a coach with a paper trail.** Give the Coach a goal and a date. It paves the
weeks between today and the start line in phases, picks every session for a stated
reason, and shows that reason on the ride screen while you ride it. Life gets in the
way? Missed sessions are reviewed, upcoming training eases off, and nothing is
silently stacked onto later days. **Train Now** picks an ad-hoc session that fits the
moment without touching the plan.

**Review: every watt, kept.** Finished sessions become FIT files on your device,
alongside weekly and monthly totals, fitness, fatigue and form, your observed power
curve, Eddington numbers, a route heatmap and your own segment records. Upload to
Intervals.icu when you want a second opinion, or import your Strava history by reading
the bulk-export ZIP entirely in this browser.

## Where Too Many Watts stands alone

- **Open a tab and ride.** Chrome, Edge, Opera, Brave and Samsung Internet connect to
  your trainer straight from the page over Web Bluetooth, or through a USB ANT+
  adapter. Install it to your home screen and it reopens offline as a progressive web
  app. Every well-known platform asks for an installer and an account first.
- **Free, open source, self-hostable.** AGPL v3 source and a static build you can
  host yourself: drop the folder on any web server and it runs.
- **Your training data lives on your device.** Workouts, recordings, plans and
  settings stay in this browser's storage. A one-file JSON backup from *Settings*
  carries everything to your next machine. The app runs entirely in your browser; the
  only network traffic is the optional Intervals.icu upload.
- **A coach you can audit.** The Coach is a deterministic rules engine. Every session
  pick, phase and adaptation follows written rules you can check, and the reasoning
  is stored with the ride it produced.
- **Bring your data with you.** Import `.zwo` workouts and `.FIT` courses, build your
  own sessions in the workout editor, read your Strava archive offline, and start or
  end your season with a full local backup.

How unique is that combination? Of the 146 smart-trainer apps tracked by
[smarttrainerapps.com](https://smarttrainerapps.com/), the other free, source-available
browser trainers stop at the workout itself: ERG sessions, maybe a 3D world. Too Many
Watts adds the season around it: the planning Coach, the calendar, fitness tracking,
the power curve, the heatmap and your segment records.

## How it compares

Checked against each vendor's own pricing page in December 2026. The full research
lives in [proposals/competitor-positioning](proposals/competitor-positioning/README.md).

| App | Browser tab | Account | Price | Trainer control | Built-in coach | Data |
|---|---|---|---|---|---|---|
| **Too Many Watts** | Yes | None | Free, AGPL | ERG, resistance, slope | Yes, with explanations | On your device |
| Zwift | No | Required | $19.99/mo | ERG | Paywalled (Plus) | Cloud |
| TrainerRoad | No | Required | $21.99/mo | ERG | Yes | Cloud |
| Wahoo SYSTM | No | Required | $17.99/mo | ERG | Yes | Cloud |
| MyWhoosh | No | Required | Free | ERG | Plans only | Cloud |
| TrainerDay | Web, app login | Required | Free tier, Pro $4.99/mo | ERG, slope, HR | Coach Jack | Cloud |
| intervals.icu | Web | Required | Free, supporter $4/mo | None | Basic | Cloud |
| Golden Cheetah | Desktop | None | Free, GPL | ANT+, Bluetooth | None | Local |
| Strava | Web viewer | Required | $11.99/mo | None | Running, via bundle | Cloud |
| Komoot | Web planner | Required | Regions, Premium ~EUR 60/yr | None | None | Cloud |

## Training that fits your week

The Coach works from the week you describe, in minutes per day, and tells you what it
did with it:

- **Plan from your real week.** Availability per weekday, a long-ride day, typical and
  maximum weekly hours, experience, and a dated goal.
- **Phases to race day.** Baseline, base, build, event-specific and taper, with
  recovery weeks built in. The Today page shows where you are and what comes next.
- **Sessions chosen for the moment.** Recovery is preferred when readiness signals or
  recent load call for it; quality work only when history supports it.
- **Explanations you can check.** "Why this workout?" is shown on the ride screen and
  stored with the activity, together with the plan's current phase and objectives.
- **Honest adaptation.** Missed sessions are reviewed rather than stacked, and
  upcoming training can be made easier without being made up elsewhere.
- **Stated limits.** The Coach needs your FTP and, ideally, some history. With little
  evidence it stays conservative and says so. Running plans provide pace guidance,
  executable run workouts, local plan exports and treadmill-aware FIT recording; they
  do not issue trainer ERG commands. It is guidance, not medical advice.

## A look inside

### Today: know what to do

![Today page with the Coach's recovery recommendation, training load, streak, goal countdown and weekly targets](doc/images/screenshots/dashboard.webp)

One page holds today's session and its reasoning, the goal countdown, weekly targets
against the plan, fitness, fatigue and form, and the full Coach panel.

### Library: pick the shape of the effort

![Workout library with category filters and a power profile on every card](doc/images/screenshots/library.webp)

Every card carries the category, duration, interval count, cadence prescription and a
power profile drawn from the session's own targets. Import `.zwo` files, load `.FIT`
courses, or build cycling and running sessions in the workout editor.

### Details: know the work ahead

![Workout details for the Dijon VO2 max session: 57 minutes, 9 intervals, a target range of 80 to 303 W and the session's power profile](doc/images/screenshots/workout-details.webp)

### Calendar: see the season take shape

![Training calendar in month view with planned and completed sessions and a legend for plan, recording and missed sessions](doc/images/screenshots/calendar.webp)

### Progress: see the work land

![Progress page with the power curve table and the load and form card showing form, AC ratio and rest days](doc/images/screenshots/progress.webp)

### Settings: profile, integrations, backups

![Settings page with the rider profile, Intervals.icu connection, Strava archive import, local backup and storage status](doc/images/screenshots/settings.webp)

## Your pocket cockpit

Below 700 px the same app becomes a touch layout: a five-item bottom bar, compact
cards and ride metrics that stay on screen. Open the HTTPS address in Chrome on
Android and choose **Install app** (or **Add to Home screen**) to run it like a
native app.

<table>
  <tr>
    <td width="33%"><img src="doc/images/screenshots/m-dashboard.webp" alt="Mobile Today page with today's session and goal" width="260"></td>
    <td width="33%"><img src="doc/images/screenshots/m-library.webp" alt="Mobile workout library with session cards" width="260"></td>
    <td width="33%"><img src="doc/images/screenshots/m-ride.webp" alt="Mobile ride cockpit with the big countdown and live readings" width="260"></td>
  </tr>
</table>

## First ride in three steps

1. **Set your reference.** In *Settings*, enter body mass and cycling FTP: the watts
   that scale every workout target.
2. **Connect your gear.** In *Settings → Devices*, pick your trainer or sensor. The
   browser asks for permission before any website can talk to your sensors.
3. **Pick a session and ride.** Choose something in the *Workout library* and press
   **Open ride**. Finish and save before starting another ride, then download a backup
   from *Settings → Local backup*.

A few words you will see on screen:

| Word | Meaning |
|---|---|
| FTP | Functional threshold power: the reference, in watts, that workout targets are a fraction of. |
| Target | The effort the workout asks for. `--` in an actual reading means unavailable, not zero. |
| ERG | Trainer mode that holds a requested power by adjusting resistance. |
| ZWO / FIT | A text workout file / a compact activity recording you can download or upload. |
| RPE | Your own effort rating on a 0–10 scale, used as session feedback. |

## Your data, on your device

- **Backups are yours to keep.** *Settings → Local backup* downloads one JSON file with
  your coaching history, plans, workouts, recent FIT recordings, settings and calendar.
  It leaves integration API keys out.
- **Clearing site data deletes training data.** Browser eviction can do the same.
  Download a backup before switching devices or clearing storage.
- **Intervals.icu is optional.** Your personal API key is stored in this browser and
  sent only to `https://intervals.icu`; anyone with access to this browser profile can
  use it. Disconnecting keeps imported history. See the
  [Intervals.icu guide](doc/intervals-guide.md).
- **Strava import is offline.** *Settings → Strava* reads the bulk-export ZIP you
  download from your own Strava account (Strava → Settings → Download your data)
  entirely in this browser. Summaries come from the archive's `activities.csv`; GPS
  routes and sensor samples come from the per-activity GPX files. Re-importing an
  archive refreshes the same activities.
- **Missing data stays missing.** Sensor or provider readings that are not available
  show as `--`, never as zero, and incomplete totals are labelled as known values.

## Connect your equipment

Too Many Watts speaks the protocols indoor bikes and sensors already use:

- **FTMS** over Bluetooth: trainers, indoor bikes and controllable resistance
- **FE-C** over Bluetooth: FE-C trainers
- **Wahoo WCPS**: vendor-specific control for Wahoo trainers
- **ANT+ FE-C** over a compatible USB ANT+ adapter
- Heart-rate, speed/cadence and Moxy muscle-oxygen sensors

You choose every device from the browser's own pairing prompt; a website cannot
connect to your sensors without permission.

**Supported browsers:** Chrome, Edge, Opera, Brave and Samsung Internet over HTTPS (or
localhost during development). Firefox and Safari do not provide the Web Bluetooth
path a trainer needs, and the web version is not supported on iOS. On Linux you may
need to enable `chrome://flags/#enable-experimental-web-platform-features` (or the
Edge/Opera equivalent).

## Run your own copy

Host it once and riders only need the address. The app ships as static files: drop
them on any web server and that server is the whole stack. Node.js 22.18.0 or newer
with npm is enough to develop locally.

```sh
npm ci --ignore-scripts --no-audit --no-fund   # install from the lockfile, no install scripts
npm run hooks:install                           # enable the tracked pre-push gate once per clone
npm start        # development server with live reload
npm run build    # browser-ready files in dist/
npm test         # automated checks
```

The pre-push gate runs the full `npm run check` sequence. When Docker is available, it
also builds the release image locally; Trivy policy scanning remains authoritative in
GitHub Actions.

Serve `dist/` over HTTPS (or localhost). Web Bluetooth requires a secure context. For
an encrypted development server, `npm run starttls` expects local certificates at
`dev_cert/cert.pem` and `dev_cert/key.pem`. Storage, hosting and migration details are
in [browser-only deployment](doc/backend.md); focused test commands are in the
[code guide](doc/code-guide.md#reading-and-running-tests).

The desktop app shows the frontend build label at the bottom of the sidebar; published
images display the GitHub Actions build number and attempt, with the full revision on
hover.

### Docker Compose

```sh
docker compose up -d            # published frontend on http://localhost:8080
docker compose down
```

Build from your checkout instead of the published image:

```sh
docker compose -f compose.yaml -f compose.server.yaml up --build -d
```

Public HTTPS hosting with automatic certificates. Replace `app.example.com` in the
[Caddyfile](Caddyfile) with a hostname you control:

```sh
docker compose -f compose.https.yaml up -d
```

The frontend container runs unprivileged on port 8080 with a read-only filesystem, no
Linux capabilities and a health check; Caddy handles TLS and HSTS. For the existing
Dockhand `bike_trainer` stack, use [compose.dockhand.yaml](compose.dockhand.yaml),
which keeps host port 1111 for your existing proxy. Images are published to
`ghcr.io/tomvlf/too-many-watts` with build provenance and a software bill of materials.

To deploy exactly one reviewed build, pin its digest:

```sh
docker buildx imagetools inspect ghcr.io/tomvlf/too-many-watts:latest
# image: ghcr.io/tomvlf/too-many-watts@sha256:<digest>
```

With [cosign](https://docs.sigstore.dev/cosign/overview/) installed, verify the
signature before pulling:

```sh
cosign verify ghcr.io/tomvlf/too-many-watts:latest \
  --certificate-identity-regexp 'https://github.com/tomvlf/Too Many Watts/.github/workflows/publish-image.yml@refs/(heads/master|tags/v.*)' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

The build derives a Content Security Policy from the exact HTML it ships, so scripts
are limited to hashed inline blocks and this origin plus Intervals.icu. Rebuild the
policy with the app; do not loosen it to silence a browser warning. Other static hosts
must configure equivalent headers themselves, and offline loading is best-effort, so
do not rely on it as a backup.

## Documentation

| I want to... | Read |
|---|---|
| Understand the code without a programming background | [Beginner's code guide](doc/code-guide.md) |
| Know where data lives, back it up, or host it | [Deployment, storage and migration](doc/backend.md) |
| Connect Intervals.icu | [Intervals.icu guide](doc/intervals-guide.md) |
| Understand planning, feedback and its limits | [Coach guide](doc/coaching.md) |
| See the full competitor research | [Competitor positioning](proposals/competitor-positioning/README.md) |
| Work in this repository with an AI coding agent | [Agent repository guide](AGENTS.md) |

## Credits and license

Too Many Watts grew out of [Auuki](https://github.com/dvmarinoff/Auuki) by Dimitar
Marinov, and continues here with a rebuilt interface and an adaptive Coach.

Licensed under the [GNU AGPL v3](LICENSE.txt).
