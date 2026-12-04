# Tier 3: Deep / Complex Feature Playbook

Use for hard features, architectural shifts, tricky state/concurrency,
migrations, high blast radius, or whenever you want zero blind spots and
independent fresh-context verification.

## Phase 1: Parallel Clean-Context Discovery (Read-Only)
Keep the main conversation context clean by delegating raw exploration to
parallel read-only `explore` subagents:
1. **Explorer A (Architecture & Patterns):** Target modules, conventions,
   error-handling idioms, state lifecycle, and entry points.
2. **Explorer B (Blast Radius & Callers):** Every caller, consumer, type/schema,
   config, migration, and test impacted by the change.
3. **Explorer C (Docs & External APIs — when applicable):** Verify exact
   installed package versions, flags, and behaviors via installed definitions,
   `context7`, or `web_search`/`web_fetch`.

Synthesize the explorers' findings yourself and read the most critical
`file:line` sections directly before interviewing the user.

## Phase 2: Deep Interactive Interview Gate (STOP & ASK)
**STOP before drafting the final plan.**

1. Give a concise **3–5 sentence synthesis** of what discovery revealed (key
   files, blast radius, and any contradictions or hidden constraints).
2. Interview the user via `ask_user_question` (or numbered chat questions)
   covering every unresolved point:
   - **Scope, non-goals & invariants** (what must never break).
   - **Architectural & UX/API tradeoffs** with concrete codebase-grounded
     options, your **recommended option**, and a 1-line rationale.
   - **Edge-case & failure policies** (partial failures, retries/idempotency,
     concurrency, migrations/existing data, rollback expectations).
   - **Direct confusion callouts:** Explicitly name anything ambiguous in the
     request or contradictory in the repo.
   - **Assumptions check:** Confirm every non-trivial assumption explicitly.
3. **Multi-round allowance:** If the user's answers open a new subsystem or
   change the design surface, run a targeted read-only follow-up research pass
   and ask a concise Round 2 before moving to Phase 3. Never guess.

## Phase 3: Contract-First Plan + Independent `plan-critic` Audit
1. **Draft the complete plan** with these exact sections:
   - **Goal, Non-Goals & Invariants**
   - **Confirmed Decisions & Assumptions**
   - **Verified Contracts, Callers & APIs** (exact `file:line` for every
     affected caller/interface and verified library APIs)
   - **Architecture & Tradeoffs** (chosen design + why alternatives were
     rejected)
   - **Vertical-Slice Implementation Plan** (small, independently verifiable
     slices with exact files, signatures/data shapes, concrete logic, and a
     per-slice verification command)
   - **Edge Cases & Failure Modes Table:**
     `| Scenario | Expected Behavior | Handled In (file:symbol) | Test Case (input -> expected) |`
     Audit all relevant categories: inputs/boundaries, state/ordering/
     concurrency, partial failures/idempotency, dependencies/timeouts/env,
     backwards compatibility/migrations/rollback, security/auth/blast radius.
   - **Verification Plan** (exact automated suites, typecheck/lint/build, and
     targeted edge-case checks)
2. **Persist the plan** to a temporary/scratch file (e.g.
   `/tmp/vibe-plan-<slug>.md`, or a repo plan path if the user asks) so it
   serves as the single source of truth across compaction and subagents.
3. **Spawn the independent `plan-critic` subagent** (fresh context, read-only):
   - Invoke custom subagent type **`plan-critic`** (`task(agent="plan-critic", ...)`
     or `agents.spawn` with `config_name="plan-critic"`).
   - Pass the plan file path + list of key repo files it touches, and ask it to
     adversarially audit the plan for missed edge cases, unverified callers,
     hallucinated APIs, partial-failure bugs, and over-engineering.
4. **Address the critic's findings:**
   - Incorporate every valid catch directly into the plan file.
   - If the critic uncovered a genuine product/behavior tradeoff, surface it to
     the user clearly.
5. **Present the hardened plan** to the user (including a brief 2–3 bullet note
   on the top catches `plan-critic` found and fixed) and ask for approval.

## Phase 4: Strict Vertical-Slice Execution
Once approved:
1. Track slices with `todo`.
2. Execute **one vertical slice at a time**:
   - Implement the slice + its planned edge-case tests.
   - Run the slice's check command and inspect full output before starting the
     next slice.
   - Never accumulate edits across many files without running checks.
3. **Stop-on-surprise rule:** If reality contradicts the plan (unexpected caller,
   failing invariant, library mismatch), pause and check in with the user
   instead of silently improvising.

## Phase 5: Independent `code-reviewer` Audit on the Diff
After all slices are implemented and local tests pass:
1. Capture the complete diff to a temp file (e.g.
   `git diff > /tmp/vibe-diff-<slug>.patch`, plus `git status --short` and any
   new untracked file paths).
2. **Spawn the independent `code-reviewer` subagent** (fresh context,
   read-only):
   - Invoke custom subagent type **`code-reviewer`**
     (`task(agent="code-reviewer", ...)` or `agents.spawn` with
     `config_name="code-reviewer"`).
   - Pass the saved plan file path, the diff file path, and any newly created
     file paths.
   - Ask it to verify every planned edge case was actually implemented and
     tested (not mocked away), and hunt for subtle bugs, races, swallowed
     errors, missed callers, and security issues.
3. **Fix legitimate findings** (skip stylistic nitpicks outside scope) and
   re-run affected tests.

## Phase 6: Final Verification & Handoff
1. Run the full Verification Plan (tests, typechecks, linters, builds) and read
   the full outputs.
2. Clean up temporary `/tmp/vibe-*` files if no longer needed.
3. Report: what changed, exact verification results, any key issues caught by
   `plan-critic` / `code-reviewer`, and any remaining manual checks.
