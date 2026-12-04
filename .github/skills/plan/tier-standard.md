# Tier 2: Standard / Feature Playbook

Use for multi-file features and moderate refactors (roughly 3–8 files) with
multiple callers or real edge cases. Balances speed with strong contract
clarity, adversarial edge-case thinking, and vertical-slice execution.

## Phase 1: Clean-Context Research (Read-Only)
1. Spawn 1–2 read-only `explore` subagents (or parallel `read_file`/`grep`) to
   map:
   - Target modules, existing conventions, and error-handling patterns.
   - All affected callers, types/schemas, configs, and existing tests.
2. Verify any non-trivial third-party library method, option, or CLI flag
   against installed definitions or `web_search`/`web_fetch` — never rely on
   memory.
3. Trace the full data/control flow (input -> validation -> state mutation ->
   side effects -> callers -> error/retry path) and note any confusing or
   conflicting code.

## Phase 2: Structured Interview Gate (STOP & ASK)
**STOP before drafting the final plan.**

1. Give a **2–4 sentence discovery recap** naming exact files and constraints
   you found.
2. Ask all blocking decisions and assumption checks in one `ask_user_question`
   call (or numbered chat questions):
   - **Scope & non-goals** (including backwards compatibility).
   - **Concrete design tradeoffs** grounded in the repo, with your
     **recommended option** and a 1-line rationale.
   - **Edge-case policies** (failures, empty/invalid state, partial writes,
     existing data).
   - **Direct confusion callouts** for anything ambiguous or contradictory.

### Question Quality Reference
- **Bad (generic / answerable by code):** *"How should we handle errors and what
  file should this go in?"*
- **Good (grounded / self-contained):** *"In `src/sync/runner.ts:84`, failed
  uploads currently throw and abort the whole batch. For the new retry flow,
  should a permanently failing item (a) skip and report in a summary [Recommended
  — matches `importer.ts:112`], or (b) abort the batch immediately?"*

If the user's answers open a new subsystem or ambiguity, do a quick read-only
follow-up pass and ask one short follow-up round before Phase 3.

## Phase 3: Contract-First Plan + In-Context Red-Team Audit
Before writing your reply, run a quick **hostile reviewer pass** on your own
design: *"Pretend I am reviewing a buggy PR of this plan — what are the top
3–5 concrete ways this breaks in production?"* Check:
- **Inputs & boundaries:** null/empty/missing, zero/negative/huge, duplicates,
  malformed types, encoding/escaping.
- **State & ordering:** race conditions, duplicate triggers/idempotency, partial
  failure mid-flow, stale cache/state.
- **Dependencies & environment:** timeouts, rate limits, missing config/files,
  permissions, platform quirks.
- **Compatibility & blast radius:** existing persisted data, downstream callers,
  auth/permission boundaries, rollback path.

### Required Plan Format
1. **Goal & Non-Goals**
2. **Confirmed Decisions & Assumptions**
3. **Verified Contracts & Callers** — exact `file:line` for affected callers,
   interfaces/signatures, and verified external APIs.
4. **Vertical-Slice Implementation Plan** — small, ordered milestones where each
   slice lists exact files/symbols, concrete logic, and an immediate check
   command to run after that slice.
5. **Edge Cases & Failure Modes** — Markdown table:
   `| Scenario | Expected Behavior | Handled In (file:symbol) | Test Case (input -> expected) |`
   *(Bad row: `Invalid input | Handle gracefully | handler.ts | Unit test`.*
   *Good row: `Empty payload on POST /jobs | Return 400 with field error, do not enqueue | jobs.ts:createJob | test_create_job_empty_payload -> 400 & queue len 0`.)*
6. **Verification Plan** — exact commands for tests, lint, typecheck, and manual
   checks.

Ask the user to approve or adjust the plan before editing.

## Phase 4: Vertical-Slice Execution
1. Track slices with `todo`.
2. Implement one vertical slice at a time, adding the planned edge-case tests
   alongside the code and running the slice's check command before starting the
   next slice.
3. If reality contradicts the plan (unexpected caller, broken assumption, or
   missing dependency), **stop and ask the user** instead of silently
   improvising.
4. Run the full Verification Plan and report exact observed outputs.
