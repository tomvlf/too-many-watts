# Tier 1: Quick / Patch Playbook

Use for localized bugfixes, small tweaks, and 1–3 file patches with clear
boundaries. Stay fast and crisp — no heavy subagent fan-out, no over-engineering
— while still never guessing or skipping edge cases.

## Phase 1: Focused Scout (Read-Only)
- Directly inspect the target file(s), immediate callers, and the nearest test
  file with `read_file` and `grep`.
- If an external library API or CLI flag is involved and you aren't 100% sure of
  its exact signature in the installed version, check the installed definition
  or docs before proceeding.
- **Escalation check:** If this touches >3 files, changes a shared public
  interface, or involves tricky state/migrations, flag it and recommend bumping
  to **Tier 2 (Standard)** or **Tier 3 (Deep)** in Phase 2.

## Phase 2: Quick Clarification Gate (STOP & ASK)
**STOP before presenting the final plan.**

1. Summarize what you inspected in **2 sentences** (exact `file:line`).
2. Ask **1–3 high-signal questions** via `ask_user_question` (or numbered chat
   questions):
   - Confirm your key assumption(s) and expected behavior on the 1–2 most
     important edge cases.
   - Call out anything confusing or contradictory you saw in the code.
   - Offer a **recommended default** for each choice.

## Phase 3: Compact Plan
Once answered, present a tight, actionable plan:
1. **Goal & Exact Changes:** Exact `file:line` and concrete logic for each edit
   (no vague placeholders).
2. **Edge Cases (3–5 concrete items):** Specific boundary/failure cases relevant
   to this patch and exactly how each behaves.
3. **Verification:** Exact test/lint/typecheck command(s) to run after editing.

Ask for approval to proceed.

## Phase 4: Execute & Verify
1. Apply the approved edits cleanly without touching unrelated code.
2. Add or update targeted test(s) covering the fix and key edge case(s).
3. Run the verification command(s) and report exact observed results. If you hit
   an unexpected conflict or broken assumption mid-edit, stop and ask instead of
   improvising.
