---
name: Too Many Watts
description: A local-first indoor training cockpit — structured workouts, live targets and an on-device Coach, running entirely in the browser.
colors:
  deep-navy: "#071827"
  navy-soft: "#0b1f33"
  electric-blue: "#1265ff"
  signal-cyan: "#00c8f8"
  ride-paper: "#f4f7fa"
  panel-white: "#ffffff"
  panel-surface: "#edf3f7"
  slate: "#53687a"
  muted: "#617083"
  line: "#d7e1e9"
  tint-blue: "#edf5ff"
  tint-cyan: "#edfafe"
  error-text: "#7a271a"
  warn-text: "#8a4b08"
  danger: "#b42318"
typography:
  display:
    fontFamily: "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "clamp(34px, 4.8vw, 58px)"
    fontWeight: 850
    lineHeight: 0.98
    letterSpacing: "-0.055em"
  headline:
    fontFamily: "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "clamp(26px, 3vw, 40px)"
    fontWeight: 850
    lineHeight: 1.05
    letterSpacing: "-0.05em"
  title:
    fontFamily: "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "21px"
    fontWeight: 780
    lineHeight: 1.18
    letterSpacing: "-0.035em"
  body:
    fontFamily: "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.65
  label:
    fontFamily: "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "11px"
    fontWeight: 800
    lineHeight: 1.4
    letterSpacing: "0.13em"
rounded:
  sm: "10px"
  md: "12px"
  lg: "18px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "18px"
components:
  button-primary:
    backgroundColor: "{colors.deep-navy}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    padding: "11px 18px"
    height: "46px"
  button-secondary:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.navy-soft}"
    rounded: "{rounded.sm}"
    padding: "11px 18px"
    height: "46px"
  card:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.navy-soft}"
    rounded: "{rounded.lg}"
    padding: "16px 18px"
---

# Design System: Too Many Watts

## Overview

**Creative North Star: "The Cleared Road Ahead"**

Too Many Watts is a calm, light workspace where only live data gets color. The athlete's training life — plan, library, calendar, history, settings — sits on quiet white and paper surfaces with hairline borders, while the ride itself becomes the loudest thing on screen: big tabular numbers, the workout profile, and zone color marking the current interval. The system feels like a precise instrument rather than a toy, and it is built to be read mid-effort, on a phone or a desktop, without breaking stride. Confirmed anti-reference: never a saturated marketing page — color is earned by state and progress, not decoration.

**Key Characteristics:**
- Light surfaces throughout; deep navy reserved for navigation chrome and primary actions.
- Electric blue marks selection, hover and primary action; cyan marks progress and motion only.
- The blue-to-cyan gradient is the single brand gradient, used sparingly for selection, progress and brand accents.
- Flat surfaces at rest; shadow appears only as a response to state.
- Motion is limited to transform and opacity, disabled for reduced-motion users.

## Colors

The palette is a small set of brand tokens plus tonal tints; training-zone colors are domain data, not brand, and must never be retinted to match the logo.

### Primary
- **Electric Blue** (#1265ff): primary action, selected state, links, focus ring, gradient anchor. The active color of the interface.
- **Deep Navy** (#071827): navigation sidebar, primary button fill, icon surface. Structure, not accent.

### Secondary
- **Signal Cyan** (#00c8f8): progress, motion, gradient endpoint. Large graphics, selected borders or dark-surface accents only — never small text on white (use cyan ink #00677f on light tints).

### Tertiary
- **Tonal Tints** (#edf5ff blue tint, #edfafe cyan tint, #fff9e5 warn tint, #fff3f2 error tint): soft backgrounds for highlights, chips and status panels.

### Neutral
- **Ride Paper** (#f4f7fa): application background, the light workspace.
- **Panel White** (#ffffff): cards, forms, tables.
- **Panel Surface** (#edf3f7): inset/quiet surfaces (chips, wells).
- **Navy Soft** (#0b1f33): primary text — exceeds WCAG AA on the light background.
- **Slate / Muted** (#53687a / #617083): supporting text and metadata.
- **Line** (#d7e1e9): quiet one-pixel separation.
- **Status text** (#7a271a error, #8a4b08 warn): readable alert text on light tints; danger fill #b42318.

### Color Schemes (user-selectable)

The default `brand` scheme above is normative. Athletes can switch to eight alternates via `data-color-scheme` on `body.platform-app`; each remaps the same token family (`--platform-*`, `--tmw-*`) rather than adding new components. Schemes are defined in `src/css/schemes.css`.

| Scheme | Character | Background | Accent |
| --- | --- | --- | --- |
| `brand` (default) | Light workspace, electric blue | #f4f7fa | #1265ff |
| `paper` | Warm cream, espresso ink, light menu | #f6f1e7 | terracotta #c4704f |
| `sage` | Cool-neutral light, light menu | #eef1ec | moss #5f7d5c |
| `slate` | Night, blue-slate darks | #0e151d | mint #65e4be |
| `dusk` | Brand family softened on lifted slate | #1c2531 | powder blue #8fb3d9 |
| `charcoal` | Warm near-black, low contrast | #1a1917 | sage #a8c0a0 |
| `volt` | Near-black at full intensity | #0b0b0d | brand orange #fc4c02 |
| `graphite` | Grayscale only — zone colors stay the sole chroma | #141518 | #d6d9df |
| `plum` | Violet-tinted dark | #17131f | lavender #c0a6d9 |

Scheme invariants that hold across all nine:

- The primary button stays deep navy with white text in every scheme; menu chrome follows the scheme's `--tmw-sidebar` family (light menus in `paper`/`sage` carry the dark logo mark).
- Dark schemes set `color-scheme: dark`, flip the focus ring to cyan (`--tmw-focus-ring: var(--tmw-cyan)`; electric blue stays the light-surface ring), and use lighter status-text variants for readable alerts on dark tints.
- Each scheme links the page backdrop to one sport motif in `src/images/backgrounds/`; `--tmw-bg-art-opacity` is .85 on dark schemes and .45–.48 on light ones.
- Training-zone colors are identical in every scheme — they remain the only chroma in `graphite`.

### Named Rules
**The One Gradient Rule.** The blue-to-cyan gradient (135deg, #1265ff → #00c8f8) is the only brand gradient. It appears on selection, progress and brand accents — nowhere else.
**The Zone Colors Are Data Rule.** Training-zone colors (#FE340B, #FF663A, #F8C73A, #57C057, #44A5AB, #328AFF, #636468) are domain data and must not be changed to match the logo.

## Typography

**Display / Body Font:** Inter, falling back to the native system sans stack (ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif). The root is 10 px, so 1 rem = 10 px.
**Metrics:** tabular numerals with the app's unit formatting helpers.

**Character:** a single neutral grotesque at high weights for headlines with tight negative tracking; quiet at body sizes. No decorative display faces — they would compete with the outlined TMW wordmark.

### Hierarchy
- **Display** (850, clamp(34px, 4.8vw, 58px), line-height .98, tracking -.055em): hero headlines on the ride and overview.
- **Headline** (850, clamp(26px, 3vw, 40px), line-height 1.05, tracking -.05em): section headings.
- **Title** (780, 21px, line-height 1.18, tracking -.035em): card and panel titles.
- **Body** (400, 15px, line-height 1.65): all reading copy; 14–16 px in the app, 16 px inputs on mobile.
- **Label** (800, 11px, tracking .13em, uppercase): kickers, chips, metadata.

### Named Rules
**The Tabular Numbers Rule.** Live metrics always use tabular numerals so values do not jitter as they change mid-ride.

## Layout

A desktop layout pairs a fixed deep-navy sidebar (navigation, brand lockup, version footer) with a scrolling content column on the paper background. Below 700 px the sidebar collapses into a five-item bottom tab bar, cards compact, and ride metrics stay on screen. Additional responsive steps at 1200, 1100, 900 and 850 px adjust density; short landscape phones (max-height 440–740 px) get compact ride layouts. The ride cockpit is flat: the workout profile runs across the width and live numbers sit unboxed, separated by hairlines. Panels use 16–18 px internal padding on a 16 px rhythm (8 px small step). `forced-colors` and print get explicit treatments.

## Elevation & Depth

Flat by default: surfaces sit on the paper background separated by 1 px lines (#d7e1e9), with `box-shadow: none` at rest. Shadow appears only as a response to state — the soft lift `--tmw-shadow` (0 18px 45px rgba(7, 24, 39, .07)) on elevated/hover cards, and the sidebar's structural cast (16px 0 46px rgba(7, 24, 39, .08)). Depth is tonal first, shadow second.

### Named Rules
**The Flat-By-Default Rule.** Surfaces are flat at rest. Shadows appear only as a response to hover, elevation or focus — never as ambient decoration.

## Shapes

Rounded rectangles throughout: panels and cards at 18 px (`--tmw-radius`), buttons and inputs at 10 px, small tiles and icons at 12–14 px, chips at 5–6 px. Borders are quiet 1 px in the line color. The TMW monogram is the only non-rectangular geometry: keep clear space of at least one quarter of its height on every side, never stretch, skew, rotate or crop it, and never retype the wordmark — use the exact SVG lockups in `src/images/logo/`.

## Components

Buttons, cards and inputs feel refined and restrained: minimal chrome, hairline borders, content carries the weight.

### Buttons
- **Shape:** 10 px radius, min-height 46 px, padding 11px 18 px, weight 720, tracking -.01em.
- **Primary:** solid deep navy (#071827) fill, white text.
- **Secondary:** white fill, 1 px platform-border stroke, navy-soft text.
- **Danger:** #b42318 fill with error-text border, white text.
- **Focus:** 3 px solid electric-blue outline, 3 px offset, on `:focus-visible`.
- **Hover/transition:** transform/background/border/color over .18s ease.

### Cards / Panels
- **Corner:** 18 px radius; **Background:** panel white; **Border:** 1 px line; flat at rest, `--tmw-shadow` when elevated.
- **Internal padding:** 16 px 18 px; hero and goal cards use soft white-to-tint gradients with a 1 px hero border.

### Inputs / Fields
- **Style:** white card background, 1 px #c5d1dc input border, 10 px radius, quiet inset highlight; 16 px font size on mobile.
- **Focus:** 3 px blue outline. Placeholder/disabled use muted slate.

### Navigation
- **Desktop:** deep-navy sidebar; links 14 px in #afbecb; active link on #14283a with white text; section dividers in #203447; brand name #eef4fa with slate tagline.
- **Mobile (<700 px):** five-item bottom bar; active item carries the blue-to-cyan gradient underline/pill.

### Ride Cockpit (signature)
- Flat light cockpit: workout profile across the width, unboxed live numbers separated by hairlines, zone colors marking the current interval, and a progress marker walking the session profile. Target-state chips use translucent tints with readable text.

### Data Tiles
- Large tabular value (3.2em on standard tiles) under a small label, on panel white; compact variant for the phone layout.

## Do's and Don'ts

### Do:
- **Do** use deep navy for navigation and primary buttons, electric blue for selection/hover/primary action, cyan for progress and large graphics (18 px+ or dark surfaces).
- **Do** keep surfaces flat with 1 px #d7e1e9 borders; add `--tmw-shadow` only on hover/elevation.
- **Do** keep focus visible: 3 px electric-blue outline with 3 px offset on every interactive element.
- **Do** keep motion to transform and opacity over .15–.18s, disabled under `prefers-reduced-motion: reduce`.
- **Do** show unavailable data as `--`, never as zero.
- **Do** switch to the phone layout below 700 px with a five-item bottom bar and 16 px inputs.

### Don't:
- **Don't** use cyan text on white — reserve cyan for large graphics, selected borders or dark-surface accents.
- **Don't** introduce any gradient other than the blue-to-cyan brand gradient, and don't animate dimensions or layout properties.
- **Don't** retint training-zone colors to match the logo.
- **Don't** stretch, crop, rotate or retype the TMW mark; keep a quarter-height clear space around it.
- **Don't** add decorative display fonts that compete with the monogram.
