# Background art proposals: sport motifs linked to the color schemes

- Date: 2026-11-29
- Status: retired — 2026-11-29: removed from the active proposal set (commit `deb57eb`);
  the folder is restored and kept as the record per [proposals/README.md](../README.md)
- Scope: the fixed background layer of `body.platform-app` on all platform routes except
  the ride cockpit (`data-route="player"`), on desktop and mobile

## Context

The only background decoration today is the logo watermark: `body.platform-app::before`
in `src/css/cyberpunk.css:78` (navy `too-many-watts-mark.png` at opacity .035, swapped to
the white mark at .05 for the six dark schemes in `src/css/schemes.css`). It is hidden on
the ride cockpit and in forced-colors mode. The request was a sportier background
(mountains, running, motion) that follows the active color scheme.

## Mechanism shared by all options

One additional fixed layer (`body.platform-app::after`, `z-index: -1`,
`pointer-events: none`) painted with a scheme token through a CSS `mask-image` SVG:

- tint: `linear-gradient(90deg, var(--tmw-blue), var(--tmw-cyan))` (the only brand-legal
  gradient) or flat `var(--platform-accent)`;
- because every scheme in `src/css/schemes.css` redefines `--tmw-blue` / `--tmw-cyan` /
  `--platform-accent`, the motif recolors itself per scheme with zero per-scheme art;
- per-scheme strength via a `--tmw-bg-art-opacity` token (light schemes ~.5, dark ~.85);
- inherits the watermark's exclusions: hidden on `data-route="player"` and in
  `@media (forced-colors: active)`, smaller under the 700px mobile boundary.

The mockup (`mockup.html`) loads the real `src/css/*.css` and applies `proposals.css`,
so the sheets below render with production tokens, not approximations.

## Options

Screenshots: `screenshots/sheet-<option>.png` is a 3x3 grid over all nine schemes
(brand, slate, charcoal, dusk, paper, sage, volt, graphite, plum); `sheet-baseline.png`
is the current watermark-only state (no art, for comparison); `sheet-sparse.png` shows
the art on a sparse page (brand vs volt), where it is most visible; `preview-svgs.png`
shows the raw SVGs themselves on dark and light backdrops. Note the SVGs are
white-on-transparent by design (they are consumed as `mask-image`, which reads only
alpha), so opening e.g. `ridge.svg` directly in a browser looks blank — open
`preview.html` instead. `mockup.html` opened without query params shows the default
proposal (`ridge`, brand scheme); `?proposal=baseline` shows the current state.

### A — Alpine ridge (`ridge.svg`, `sheet-ridge.png`)

Three layered angular mountain silhouettes along the bottom edge (54vh), tinted with
the blue-to-cyan gradient. Reads as climbing/high mountains; strongest on dark schemes
(volt shows orange peaks, slate mint peaks) and in the empty space below content.

- Pros: clearly sporty, sits where pages have empty space, boldest on dark schemes.
- Cons: peaks can visually collide with the hero watermark on the overview route.

### B — Topo contours (`topo.svg`, `sheet-topo.png`)

Nested angular survey rings in the top-right corner, flat `--platform-accent` tint.
The most "technical" option, matching the monogram's non-illustrative geometry.

- Pros: quiet, brand-consistent, works on light and dark schemes alike.
- Cons: subtle; partly overlaps the logo watermark zone on the overview hero.

### C — Climb profile (`profile.svg`, `sheet-profile.png`)

A stepped workout elevation profile with a soft area fill sweeping the lower page
(72vh), tinted with the blue-to-cyan gradient. The most app-native motif: the page
background literally looks like the workout profile shown in the cockpit.

- Pros: unique to a training app; reuses the brand gradient meaningfully.
- Cons: on content-heavy routes the opaque panels hide most of it; visible mainly on
  sparse routes (settings, empty calendar, auth screen) and in panel gaps.

### D — Volt streaks (`streaks.svg`, `sheet-streaks.png`)

Forward-slanted speed lines from the top-right, echoing the monogram's slant.
Reads as running/speed.

- Pros: strong sense of motion; cheap to render.
- Cons: competes with the logo watermark in the same corner; can look busy behind the
  hero text.

## Per-scheme behavior

All options recolor automatically; only opacity differs per scheme group:

| Scheme | Accent used by the art | Art opacity |
|---|---|---|
| brand (default light) | #1265FF blue to #00C8F8 cyan | ~.5 |
| slate / charcoal / dusk | mint / sage / powder-blue accents | ~.85 |
| paper / sage | terracotta #C4704F / moss #5F7D5C | ~.48 |
| volt | #FC4C02 orange | ~.85 |
| graphite | near-white #D6D9DF (zone colors stay the only chroma) | ~.85 |
| plum | lavender #C0A6D9 | ~.85 |

## Recommendation

Ship **A (alpine ridge)** as the default background art, with **B (topo contours)** as the
alternative for a quieter look. C is the most distinctive but only shows on sparse routes,
so it fits better as a per-route accent (e.g. auth screen, empty calendar) than as the
global background. Drop D or move it lower-right to avoid the watermark corner.

If accepted, the implementation lands as: SVGs in `src/images/backgrounds/`, one
`body.platform-app::after` rule in `src/css/cyberpunk.css`, and `--tmw-bg-art-opacity`
overrides in `src/css/schemes.css` next to the existing watermark-swap rules — with the
same `:not([data-route="player"])`, forced-colors and 700px selectors. Brand rules are
respected: no logo rotation/cropping, blue-to-cyan as the only gradient, training-zone
colors untouched, ride cockpit unchanged.

## Reproduce

```bash
node proposals/backgrounds/shots.mjs
```

Regenerates the raw captures in `shots/` (gitignored) and the contact sheets plus
`preview-svgs.png` in `screenshots/`. Open `mockup.html` directly in a browser to see
the default (ridge on brand); use `?proposal=topo&scheme=volt` style query params to
inspect single combinations, and `preview.html` to see the raw SVG motifs.
