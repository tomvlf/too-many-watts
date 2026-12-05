# E2E visual matrix: cross-distribution pixel tolerance

Status: accepted (implemented on branch `feat/e2e-visual-tolerance`)

## Context

The `browser-e2e` CI job failed on every push to `master` since the visual matrix landed
(run #227, merge of PR #57). PR #57 committed Linux baselines generated on a Fedora
workstation, and 22 of 78 tests still failed on `ubuntu-latest` with
`toHaveScreenshot` pixel mismatches.

## Problem

The visual matrix compares screenshots pixel-exactly, but the app ships no webfonts
(no `@font-face`, no Google Fonts). Text renders through fontconfig fallback chains,
which differ per Linux distribution:

- Different default sans font versions (FreeType hinting and antialiasing vary).
- Different emoji and icon font availability.

Measurements of the same tests across environments:

| Environment | Result vs committed baselines |
|---|---|
| Fedora workstation (baseline origin) | 78/78 pass |
| GitHub `ubuntu-latest` runner (CI run #227) | 22 fail; known diffs 252-2515 px = 0.03%-0.32% of image pixels |
| Plain `ubuntu:24.04` + Playwright deps (podman) | 14 fail; mostly small diffs, but `dashboard-mobile` diffs 12% (missing font the runner has) |

The failure sets differ between environments: `calendar`/`progress` fail on CI but
pass in the plain Ubuntu container, and `dashboard-mobile` renders a large diff only
in the container. No single environment can produce baselines that pass on all others:
per-environment regeneration (the approach PR #57 took) just moves the failures.

## Options

1. **Regenerate Linux baselines per environment** — rejected. The runner image cannot
   be reproduced exactly from any local machine (font package sets differ), and the
   mismatch sets above prove regenerated baselines would break other environments.
2. **Pin the rendering environment in CI** (fixed container, pinned font packages) —
   rejected for now. Larger workflow change, still requires baselines generated in that
   exact environment, and the runner image drifts underneath the pin over time.
3. **Tolerate small pixel ratios** (`maxDiffPixelRatio`) — accepted. Font antialiasing
   noise is bounded (worst observed: 0.32% on CI), while real CSS regressions (layout
   shift, color change, wrong font metrics) alter far more pixels.

## Recommendation

`maxDiffPixelRatio: 0.02` on every `toHaveScreenshot` call in
`test/e2e/visual-matrix.spec.js`. This is about 6x the worst observed CI noise and
an order of magnitude below real regressions:

- Verified in the Ubuntu container: all sub-2% noise passes, a 5% diff (baseline
  replaced with another route's screenshot) still fails, and the container's own
  12% font-fallback artifact still fails.
- Existing win32/Linux baselines stay valid; no snapshot churn when someone regenerates
  on a different distro.

## Known limitations

- A regression that changes fewer than 2% of pixels would pass. Such a change is
  invisible to font-noise-tolerant comparison on any non-identical environment.
- If the runner's font stack changes enough to push noise past 2%, the suite will
  fail again with fresh mismatch lists in the check-run annotations; the fix then is
  to regenerate baselines on CI or raise the ratio, recording the measurements here.
