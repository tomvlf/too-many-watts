---
name: proposal-record
description: Record a Too Many Watts proposal, comparison of alternatives, or investigation with artifacts (mockups, screenshots, probe scripts, measurements) under proposals/<topic>/ per proposals/README.md. Use when a task asks for options, a comparison, a design proposal, or an investigation rather than a direct code change.
---

# Proposal Record

Follow `proposals/README.md`; the convention is anchored in `AGENTS.md` ("Proposals and Investigations").

1. Create `proposals/<topic>/` with a `README.md`: context, problem, options with trade-offs, recommendation, and a `Status:` line (proposed/accepted/rejected/retired).
2. Keep re-runnable artifacts (probe scripts, mockups, measurements) next to the README; scripts run from the repo root.
3. Never wire proposal code into `src/`; proposals stay inert until accepted.
4. Retired proposal folders stay in place with `Status: retired`; never delete them.
5. Register in-flight work in the "In-Flight Work Registry" in `doc/repository-ai-audit.md`.
