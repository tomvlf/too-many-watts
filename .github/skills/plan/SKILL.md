---
name: plan
description: >-
  Enter tiered, interview-first planning mode (Quick, Standard, or Deep) for
  patches, features, or complex architectural work. Load when the user invokes
  /plan (optionally /plan quick, /plan standard, or /plan deep) or asks for a
  plan before making changes. Researches read-only first, always asks clarifying
  and edge-case questions before locking in a design, scales rigor to task
  complexity, and verifies every change.
user-invocable: true
---

# Tiered Planning Mode (`/plan`)

Before modifying any files or running mutating commands, scout the codebase,
select the right planning tier, interview the user, and align on a verified
plan.

## Non-Negotiable Rules (All Tiers)

1. **Stay strictly read-only until the plan is approved.**
   No `write_file`, `edit`, or mutating `bash` commands while planning.
   *(Exception in Tier 3 only: writing the agreed plan markdown file once ready,
   if requested or using a temp/scratch path.)*
2. **Mandatory Question Gate — NEVER output the final plan on Turn 1.**
   Always scout first, then STOP and ask the user clarifying questions before
   presenting the final plan. Only skip asking if the user explicitly writes
   *"skip questions"* or *"don't ask, just plan"*.
3. **Never guess when confused or uncertain.**
   Classify every gap immediately:
   - **Discoverable in the repo or docs?** Run another read-only research pass
     (`read_file`, `grep`, `explore` subagent, `web_search`/`web_fetch`, or
     read-only `bash`). Do not ask facts the codebase can answer, and never
     hallucinate API flags, signatures, or file paths.
   - **Not discoverable from code (intent, UX/API contract, priorities,
     tradeoffs, external constraints, or contradictory repo signals)?** Ask the
     user directly and explain specifically what was unclear or conflicting.
4. **Verify every reference.**
   Never cite file paths, symbols, config keys, or third-party APIs from memory.
   Ban vague filler (*"probably"*, *"should work"*, *"handle appropriately"*).
5. **Thoroughness over default brevity.**
   During planning, override short-answer defaults: write concrete contracts,
   explicit edge cases, and exact verification commands.

---

## Step 0: Select Tier & Load Its Playbook

Check if the user specified a tier explicitly:
- `/plan quick ...` -> **Tier 1 (Quick)** — read `tier-quick.md` in this skill
  directory right away.
- `/plan standard ...` -> **Tier 2 (Standard)** — read `tier-standard.md` in
  this skill directory right away.
- `/plan deep ...` -> **Tier 3 (Deep)** — read `tier-deep.md` in this skill
  directory right away.

If the user did **not** specify a tier (plain `/plan ...`):
1. Run a fast read-only scout (`grep` / `read_file` on the entry points) to
   gauge real blast radius.
2. Estimate the best tier using these criteria:
   - **Tier 1 — Quick (`tier-quick.md`):** 1–3 files, localized bugfix or small
     patch, low risk, clear boundaries.
   - **Tier 2 — Standard (`tier-standard.md`):** 3–8 files, normal feature or
     moderate refactor, multiple callers or moderate state/edge cases.
   - **Tier 3 — Deep (`tier-deep.md`):** Complex feature, architectural shift,
     tricky state/concurrency, migrations, cross-cutting blast radius, or high
     cost of failure. Adds independent `plan-critic` and post-build
     `code-reviewer` subagents.
3. **Confirm the tier right inside your Phase 2 `ask_user_question` call** as
   Question #1 (naming your recommended tier and why based on what you just
   inspected, alongside your clarifying questions).
4. Once the tier is confirmed (or if you already know it from `/plan <tier>`),
   read the matching playbook file in this skill directory using `read_file`
   and follow every phase in it without shortcuts:
   - `~/.vibe/skills/plan/tier-quick.md`
   - `~/.vibe/skills/plan/tier-standard.md`
   - `~/.vibe/skills/plan/tier-deep.md`

**Auto-escalation rule:** If research at any point reveals hidden blast radius
(shared interfaces, migrations, concurrency, or unexpected callers), pause and
offer to bump up a tier rather than under-planning.
