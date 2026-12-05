# Brand Kit Athlima Remnant Removal

Status: accepted (option 1 executed in the working tree on 2026-12-05:
`brand-kit-production/`, `brand-kit-reference/`,
`scripts/generate-brand-kits.mjs` and the eslint ignore entries removed;
not yet committed)

Date: 2026-12-05

## Context

The application was originally branded **Athlima**, renamed to **Too Many Watts**
(`1941d5d`, 2026-11-26), and then fully redesigned one day later
(`e425d91 full TMW redesign.`, 2026-11-27) with the current sharp "W" monogram.
The redesign made `src/images/logo/` (the `tmw-*-exact.svg` set) the brand
source of truth, per the root `brand-guidelines.md`.

The committed brand kits predate the redesign and were never regenerated, so
**both `brand-kit-production/` and `brand-kit-reference/` are 100 % Athlima-era
design**, not just partially:

- Their mark is the old "forward-leaning rider and partial wheels" logo
  (`<g id="rider">`, `<g id="a-and-rear-wheel">` — the old Athlima "A"), not the
  current TMW monogram.
- Their gradient uses the old brand colors `#1479f6` / `#27c9e8` / `#42e89b`;
  the current palette is deep navy `#071827`, electric blue `#1265FF`, cyan
  `#00C8F8`.
- The kit copies of `brand-guidelines.md` still document the rider design
  ("one rider-head diameter of clear space") and contradict the current root
  `brand-guidelines.md`, which describes the monogram.
- `scripts/generate-brand-kits.mjs` is the generator that produced them; its
  `shapes` object and color constants are the old design, and it is a manual
  tool (no npm script, CI step, Docker step or doc invokes it).

## Evidence (re-runnable)

```sh
# The kits were born as Athlima assets:
git show 44e9ce0:brand-kit-production/svg/logo-stacked.svg | grep -c Athlima   # > 0
git show 44e9ce0:brand-kit-production/svg/icon.svg | grep -o 'aria-label="[^"]*"'

# The rename only swapped the wordmark, the mark shapes stayed Athlima:
git show 1941d5d:scripts/generate-brand-kits.mjs | grep -c 'id="rider"'

# The redesign replaced the shipped design; the kits never followed:
git log --oneline -- src/images/logo/tmw-app-icon-exact.svg   # added in e425d91
git log --oneline -- brand-kit-production/svg/icon.svg        # last real change 1941d5d

# Nothing depends on the kits or the generator (only the eslint ignore lists them):
grep -rn "brand-kit\|generate-brand" package.json .github/workflows Dockerfile doc/ README.md llms.txt
```

## Options

1. **Remove all Athlima remnants (recommended)**: delete
   `brand-kit-production/` (82 files, ~3.8 MB) and `brand-kit-reference/`
   (77 files, ~3.7 MB), delete `scripts/generate-brand-kits.mjs`, and drop the
   two `brand-kit-*/**` ignore entries in `eslint.config.js`.
2. **Remove the kits, keep the script**: delete the two kit folders and the
   eslint entries but keep `generate-brand-kits.mjs` as a starting point for a
   future kit generator. Downside: the script only knows the old mark and
   colors, needs `pango-view` and `magick`, and the new `tmw-*-exact.svg`
   sources are already outlined, so little of it would survive a rewrite.
3. **Regenerate instead of remove**: rewrite the generator for the TMW
   monogram and regenerate both kits. Only worth it if the kits are actually
   distributed somewhere (app stores, socials); nothing in the repo uses them.

## Trade-offs

- All deletions are recoverable from Git history; the Athlima design remains
  available at `44e9ce0`/`1941d5d` if ever needed as a reference.
- Keeping the kits (option 3 or no action) risks someone using the outdated
  logos/colors for a real store or social asset — the two `brand-guidelines.md`
  copies actively contradict the current one.
- `LATO-OFL.txt` inside the kits is a font license record, but the same license
  is already tracked at `src/images/logo/LATO-OFL.txt`, so nothing is lost.

## Recommendation

Option 1: remove both kit folders, the generator script, and the eslint ignore
entries. The current brand source of truth (`src/images/logo/` + root
`brand-guidelines.md`) covers every shipped asset (PWA manifest icons,
favicons, CSS marks all come from there). If store/social kits are ever
needed, build a new generator from the `tmw-*-exact.svg` sources.

Related: `proposals/repo-file-cleanup/` previously classified the brand kits as
"generated deliverables, keep" — this investigation supersedes that row.
