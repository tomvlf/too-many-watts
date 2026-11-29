# Proposals

Design and architecture proposals that are not (yet) implemented. Each proposal lives in
its own folder under `proposals/`:

```
proposals/<topic>/
  README.md        Context, problem, options with trade-offs, recommendation, status
  ...              Supporting artifacts: mockups, screenshots, probe scripts
```

Conventions:

- This convention is anchored in the repository `AGENTS.md` (section "Proposals and
  Investigations") and in the user-level `~/.vibe/AGENTS.md`, so it also applies to
  future sessions.
- Write the README in English, like the rest of the repo docs. No emoji.
- Keep artifacts next to the README so a proposal is self-contained and reviewable
  without running anything; scripts should be re-runnable from the repo root.
- A proposal records a decision path, not a commitment. Mark the status in the README
  (e.g. `Status: proposed`, `Status: accepted`, `Status: rejected`) and link the
  implementing change when one lands.
- Do not wire proposal code into `src/`; proposals stay inert until accepted.

## Retired proposals

Retired folders stay in `proposals/` with `Status: retired` in their README, so the record
survives. Retired on 2026-11-29 (removal committed in `deb57eb`, folders restored from
`78d3db8` as record):

- `proposals/backgrounds/` — background art proposals
- `proposals/hr-zones-settings/` — heart-rate zones in Settings
- `proposals/mobile-menu/` — mobile navigation "More" menu alternatives
