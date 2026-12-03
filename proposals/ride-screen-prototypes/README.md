# Ride screen prototypes (10 concepts, conservative to wild)

Status: proposed

Branch: `proposal/ride-screen-prototypes` (proposals only; nothing is wired into `src/`)

## Context

The ride screen (`#/ride`, rendered by `player()` in `src/platform/ui.js`) is the full-screen
cockpit a rider stares at for 30–90 minutes while their heart rate is high and their attention is
fragmented. Today it is a functional layout: top bar, workout power profile, one row of four
metrics (live power + target, interval countdown, cadence, heart rate), a "workout left" line and
Skip/Finish actions. It works, but it does not differentiate and it was not designed around
glanceability under physical load.

Fields available to any redesign (all already live in `db:` and rendered by
`src/views/data-views.js`): current power, power target (W and %FTP), power zone, cadence
(actual/target/avg/lap), heart rate (current/lap/avg/max), elapsed, lap, distance, speed, workout
profile with "now" cursor and next interval, time-in-zone, instant power history.

## Research / inspiration

- **Zwift** — configurable workout HUD (4 user-choosable central fields; configurable per HUD
  mode), big white watts + cadence in the default view. Lesson: configurability beats a fixed
  layout for a diverse audience.
- **TrainerRoad** — deliberately minimal: "sometimes it's enough to watch the seconds tick away
  across a line showing the intervals". Lesson: the profile graph itself can carry the countdown.
- **Wahoo SYSTM** — minimal, distraction-free, can be minimised over video. Lesson: offer a
  low-stimulation mode.
- **Garmin / Wahoo ELEMNT head units** — interval screens put huge power + interval countdown
  front and centre; other fields are small. Lesson: one dominant readout per glance.
- **Glanceability research** (peripheral-display and mHealth studies) — under cognitive load,
  high-glanceability displays (one big number, high contrast, stable position) outperform dense
  readouts; avoid cognitive overload. Lesson: hierarchy and stability beat information density.
- Design-skill guidance applied: dark OLED base with 4.5:1+ contrast, tabular numerals for live
  values, SVG icons only, visible focus, `prefers-reduced-motion` respected, 44px touch targets,
  no colour-only meaning (zone is always paired with a text label).

## The 10 prototypes

Open `index.html` in this folder (or any file directly from disk; each is self-contained with a
shared simulated-live-data script in `assets/ride-mock.js`, no server needed). Mock workout:
"Over-Under Threshold", FTP 250 W.

| # | File | Concept | Inspiration | Trade-offs |
|---|---|---|---|---|
| 01 | `01-refined-cockpit.html` | Current layout refined: hierarchy, type scale, zone-accented primary card | In-house baseline | Lowest risk, smallest gain; still four equal-ish metrics |
| 02 | `02-classic-tiles.html` | Flat configurable tile grid, one hero power tile | Zwift HUD | Familiar, easy to make fields configurable; tile grids can feel generic |
| 03 | `03-profile-hero.html` | Profile graph is the hero; giant countdown overlaid; metrics in a slim strip | TrainerRoad | Maximum focus on the plan; less room for secondary data |
| 04 | `04-single-focus.html` | One giant watts number + target marker bar; vitals pinned to corners | Garmin/Wahoo interval screen | Best glanceability; wastes screen space on desktop |
| 05 | `05-radial-gauges.html` | Circular gauges: power vs target, cadence, HR, central countdown | Cockpit instruments | Strong "am I on target" reading; gauges cost more pixels per bit of info |
| 06 | `06-pro-dashboard.html` | Data-dense grid with avg/lap context + time-in-zone bar | Pro head units, analytics tools | Great for data lovers; worst under cognitive load; busy |
| 07 | `07-split-focus.html` | Two-tone split: giant power + signed delta left, plan right | Editorial split layouts | Strong separation of effort vs plan; halves the profile width |
| 08 | `08-zone-atmosphere.html` | Background glows in the current power zone; glass metric chips | Ambient/light apps | Emotional feedback for free; colour-only zone cue must stay paired with text (it is); backdrop-filter costs battery/GPU |
| 09 | `09-neon-arcade.html` | Cyberpunk arcade HUD: clipped panels, glowing digits, sheen animation | Arcade cabinets, gaming HUDs | Memorable and on-brand for a "volt" theme; risks reading as gimmick; animation must respect reduced-motion (it does) |
| 10 | `10-cinematic-wild.html` | Full-bleed canvas particle/gradient field driven by live watts; profile as glowing skyline; huge display type | Generative art, music visualisers | Most immersive; heaviest (canvas + gradients), motion-heavy, hardest to read precisely; keep as an opt-in "immersion" mode |

## Cross-cutting notes

- All prototypes keep every number paired with a text label and unit, use tabular numerals, and
  keep controls at comfortable touch sizes. Zone colours are the app's existing palette from
  `src/platform/ride.js`, so nothing new needs theming.
- All motion is disabled under `prefers-reduced-motion` (the shared mock stops ticking; CSS
  animations and the canvas loop stop).
- None of these change data flow: they are alternative renderings of the same `db:` fields and
  the existing `rideProfile()` SVG. A real implementation would swap the markup inside
  `player()` in `src/platform/ui.js` and the `ride-*` CSS in `src/css/platform.css`.

## Round 2 — alternative visualization idioms (11–20)

Round 1 mostly re-skinned the same card/grid idiom. Round 2 keeps the same live mock data but
encodes the ride with different visual idioms and removes the boxes around the data — the data
itself becomes the shape:

| # | File | Visualization idiom | What it encodes | Trade-offs |
|---|---|---|---|---|
| 11 | `11-timeline-ribbon.html` | Workout as a continuous ribbon; rider = travelling dot | Plan + position at a glance | Interval labels get cramped on short steps; wide screens stretch it |
| 12 | `12-workout-clock.html` | Workout mapped to a clock face; interval wedges; sweeping progress arc | Whole-session shape; countdown in centre | Time-on-clock is abstract; small intervals become thin wedges |
| 13 | `13-vertical-gauge.html` | Watts fill a full-height column; target = tick on the scale | Analogue "how full am I" reading | Uses a whole screen edge; vertical fill competes with reading direction |
| 14 | `14-delta-balance.html` | Signed delta as a bar left/right of a centre target line | "Am I over or under?" spatial, no mental math | Delta clamps at ±30 W; loses absolute magnitude feel |
| 15 | `15-power-waveform.html` | Scrolling filled waveform of live power, target dashed across | Effort stability/trend over the last minute | History only; needs a second element for interval context |
| 16 | `16-polar-target-rings.html` | Rings = watts; dot on the white ring = on target | Delta as distance-from-ring, very legible | Angle is unused (dot always at top); wastes the polar canvas |
| 17 | `17-sentence-readout.html` | One large sentence carries the whole state | Maximum glanceability + screen-reader friendly; zero chrome | Numbers update inside prose (tabular-nums mitigate jitter); no trend |
| 18 | `18-terrain-climb.html` | Profile as a climbable skyline; sky tints with zone; marker on the ridge | Emotional "climbing the workout" feel | Decorative; marker position vs watts needs a glance at both |
| 19 | `19-eq-history-bars.html` | Last 60 s as EQ bars, newest highlighted, target dotted line | Rhythm of effort like an audio meter | 60 s window only; bars at 500 ms updates cost a little CPU |
| 20 | `20-ticker-line.html` | One monospace line with everything, teleprompter-style | Ultra-low stimulus; fits any width; trivially accessible | Dense; no shape or trend; long line clips on narrow screens |

## Round 3 — combinations (21+)

Hybrids that merge the strongest elements of earlier rounds:

| # | File | Combines | What it encodes | Trade-offs |
|---|---|---|---|---|
| 21 | `21-cinematic-delta.html` | 10 (cinematic layout) + 14 (delta balance) + the app's mobile ride cockpit | Dark layout with huge gradient watts, the signed delta as a bar left/right of the target line at the centre, and the mobile cockpit structure (interval bar with countdown, next strip, TARGET/REMAINING row, zone chip, profile strip); responsive — phone column on narrow screens, full-width cockpit on desktop; flat, no particles, no glow | Clearest "am I on target?" reading on a bold layout; flatter than 10 so it loses the ambient energy field; delta clamps at ±30 W. **Implemented** as the live cockpit on branch `proposal/ride-screen-combo-21` (`player()`/`updateRide()` in `src/platform/ui.js`, ride CSS in `platform.css`/`cyberpunk.css`); the cockpit follows the active color scheme through the `--platform-*`/`--ride-*` tokens |

## Recommendation

Adopt **04 (single-focus giant readout) as the default ride screen** — it best matches the
glanceability research for a screen watched mid-effort — while borrowing **01's card structure**
for the secondary row and **08's zone-coloured accent** (already present as `--ride-zone`).
Ship **08 (zone atmosphere)** or **10 (cinematic field)** as an opt-in theme in Settings for
riders who want ambience, since they cost GPU/battery and motion sensitivity. Keep **03's
profile-hero** idea as the "minimal" option alongside a future HUD-field configurator (Zwift's
lesson) rather than building all ten.

From round 2, the strongest alternative idioms are **14 (delta balance)** — it answers the
question riders actually ask ("am I on target?") spatially instead of numerically — and
**17 (sentence readout)** as an accessibility-first low-stimulation mode. **15/19 (waveform /
EQ bars)** are the best candidates for a "power history" strip if one is added to the default
screen. **12 (workout clock)** and **18 (terrain)** are memorable but sacrifice some scanability.

## Status

Proposed. Not implemented; no `src/` changes. Re-runnable artifacts: `index.html` +
`01..21-*.html` + `assets/ride-mock.js` in this folder.
