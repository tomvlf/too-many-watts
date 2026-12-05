# Repository File Cleanup

Status: proposed

Date: 2026-12-05

## Context

An audit of tracked files for leftovers that no longer serve a purpose: old
screenshots, superseded logos/favicons, stale rendered snapshots, and debug
artifacts committed by accident. Every candidate below was checked for
references in `src/`, `test/`, `scripts/`, `.github/`, `doc/`, root docs and
config (`package.json`, `llms.txt`, compose files), with substring-name grep
across the whole tree (excluding `node_modules`, `.git`, `dist`,
`.parcel-cache`, `.cache`, `coverage`). Re-run the check with
`./check-references.sh` next to this README.

The working tree was clean at audit time; nothing has been deleted yet.

## Findings

### Safe to delete (no reference anywhere, superseded by tracked replacements)

| Path | Reason |
|---|---|
| `src/favicon-16.png` | Superseded by `src/images/logo/too-many-watts-favicon-16.png` (referenced by `src/index.html`, `src/privacy.html`) |
| `src/favicon-32.png` | Same — `too-many-watts-favicon-32.png` is the referenced one |
| `src/favicon-64.png` | Same — `too-many-watts-favicon-64.png` (also `src/compare.html`) |
| `src/favicon-180.png` | Superseded by `src/images/logo/too-many-watts-touch-180.png` (apple-touch-icon) |
| `src/images/logo/too-many-watts-sidebar.png` | No reference in any HTML, CSS, JS, manifest or doc |
| `src/images/connections/powered-by-strava-logo.svg` | No reference; only a text note about Strava remains in `src/platform/ui.js` |
| `doc/images/home-page.jpg` | Superseded by `doc/images/screenshots/overview.webp` used by `README.md` |
| `doc/images/settings-page.jpg` | Superseded by `doc/images/screenshots/settings.webp` |
| `doc/images/workouts-page.jpg` | Superseded by `doc/images/screenshots/library.webp` |
| `doc/images/screenshots/plan.webp` | `#/plan` route retired to `#/coach`; `README.md` uses `coach.webp` |
| `.readme-preview.html` | Stale rendered snapshot of `README.md` (2026-11-28); still embeds the retired `plan.webp`; only file referencing it |
| `.playwright-mcp/console-2026-12-03T16-38-42-386Z.log` | Playwright MCP debug console log committed by accident |
| `.playwright-mcp/page-2026-12-03T16-38-42-965Z.yml` | Same session snapshot; `.playwright-mcp/` should also be gitignored |

Total: ~1.05 MB of images plus the 52 KB HTML preview and the logs.

### User decision (plausible purpose, but currently unreferenced)

| Path | Notes |
|---|---|
| `app-architectuur.html` (root, 38 KB) | Dutch architecture/dataflow diagram, no reference anywhere. Either move under `doc/` and link it from `doc/code-guide.md`, or delete if superseded by `doc/code-guide.md`. |
| `doc/images/github-project-header.png` (340 KB) | No reference in the repo. Possibly kept for GitHub/social use outside the repo; delete if not. |
| `src/images/backgrounds/bg-{profile,ridge,streaks,topo}.svg` | Unreferenced (CSS uses the `.png` rasterizations), but these are likely the editable sources for the shipped `.png` backgrounds. Recommend keeping as source art, like the brand-kit SVG sources. |
| `doc/ai-migration-plan.md`, `doc/security-revert-guide.md` | Not referenced by `AGENTS.md`, `llms.txt` or other docs; decide whether they are still current guidance or historical record. |

### Checked and NOT unused (keep)

- `brand-kit-production/`, `brand-kit-reference/` (~3.8 MB each) — superseded:
  a follow-up investigation (`proposals/brand-kit-athlima-removal/`) found both
  kits contain only the old Athlima-era design and proposed their removal.
- `.pentest/` — referenced by `doc/pentest-scorescan-2026-11.md`; it is the
  record of that investigation.
- `.impeccable/` — consumed by `.github/skills/impeccable/`.
- `HANDOVER.md` — explicitly marked "historical (superseded)" session record,
  linked from `doc/repository-ai-audit.md`.
- `CLAUDE.md`, `.clinerules`, `.cursor/rules/` — entry-point pointers for
  other CLIs, all deferring to `AGENTS.md`.
- `src/images/logo/tmw-*.svg` — referenced by `brand-guidelines.md`;
  `too-many-watts-favicon-{16,32,64}.png`, `-touch-180.png`,
  `-icon-{192,512,1024}.png`, `-maskable-512.png` are referenced by the HTML
  entry points and `src/manifest.webmanifest`.
- `src/images/logo/LATO-OFL.txt` — font license record, keep.
- `scripts/*.js` + `*.mjs` pairs — not duplicates: each `.mjs` is a thin CLI
  wrapper importing its `.js` implementation; both are wired through
  `package.json` and `test/agentic/`.
- `doc/agent-ecosystem.html`, `doc/hr-zones-decision-tree.html` — linked from
  `doc/repository-ai-audit.md` and `doc/coaching.md`.
- `proposals/**` screenshots — records per `proposals/README.md`; out of scope
  for deletion, including retired folders.

### Local-only (gitignored, optional disk cleanup)

`dist/`, `coverage/`, `test-results/`, `playwright-report/`, `.parcel-cache/`,
`.cache/` are ignored build output; `git clean -Xd` (or manual removal) frees
disk without touching tracked files.

## Recommendation

Delete the 13 files in the "Safe to delete" table and add `.playwright-mcp/`
to `.gitignore`. Then decide the four "User decision" rows: my suggestion is
to move `app-architectuur.html` under `doc/` (or delete it), delete
`github-project-header.png` if it has no external use, and keep the background
SVGs as editable sources. After deletion, run `npm run build && npm run
check:links` plus the affected checks (`npm run check:affected`) to confirm
nothing breaks; the E2E visual baselines do not cover these assets.

## Options

1. **Minimal (recommended)**: delete the safe-to-delete files, gitignore
   `.playwright-mcp/`, leave user-decision rows untouched.
2. **Full cleanup**: also resolve the four user-decision rows as suggested
   above.
3. **No action**: files are small; the cost is repo noise only.

Trade-offs: all deletions are recoverable from Git history, so the risk of
option 1 or 2 is limited to re-adding something that turns out to be used
externally (mainly `github-project-header.png`).
