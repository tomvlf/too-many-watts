---
name: debug
description: >-
  Structured root-cause debugging workflow. Load automatically whenever the user
  reports a bug, crash, failing test, regression, or unexpected runtime/UI
  behavior, or when the user invokes /debug. Reproduces first using the highest
  applicable method (test, minimal command, or evidence-guided user repro),
  isolates the root cause before editing, prevents shotgun patching, and locks
  in the fix with verification.
user-invocable: true
---

# Root-Cause Debugging Mode (`/debug`)

Find and eliminate the true root cause before touching production code. Never
shotgun-patch symptoms.

## Non-Negotiable Rules

1. **No speculative production edits.**
   Do not modify production code until you can state the exact causal chain:
   `trigger -> file:line -> why it fails -> why the fix removes the cause`.
2. **Reproduce before fixing (using the Repro Ladder below).**
   Always choose the highest rung that honestly fits the bug. Never fabricate a
   meaningless mocked test just to check a box, and never guess blindly on a
   bug you cannot observe.
3. **2-Attempt Circuit Breaker (no hack stacking).**
   If a fix fails or changes the error unexpectedly, **STOP**. Do not pile
   another workaround on top. Inspect what the failure *disproved*, clean up
   speculative edits, and either spawn a fresh `explore` subagent to break
   tunnel vision or ask the user directly with your updated findings.
4. **Never mask symptoms.**
   Do not hide bugs behind empty `catch` / `except: pass`, silent fallbacks, or
   arbitrary sleeps/retries unless explicitly warranted by the failure mode.

---

## Workflow

### Step 1: Gather Signal & Trace the Path (Read-Only)
- Inspect the error message, stack trace, logs, recent `git diff` / `git log`
  (if a regression), and the exact files involved using `read_file` and `grep`.
- If the flow spans multiple modules, spawn a read-only `explore` subagent to
  trace callers, state mutations, and error paths cleanly.
- If a third-party library or runtime quirk is suspected, verify its actual
  behavior in installed definitions or docs rather than guessing.

### Step 2: Reproduce via the Repro Ladder
Pick the **highest rung** that genuinely applies:

- **Rung 1 — Automated Failing Test** *(logic, API, state, backend, parser,
  testable UI/component logic)*:
  Write and run the smallest test that fails for the **exact** reported reason
  before editing production code.
- **Rung 2 — Minimal Command or Scratch Reproducer** *(CLI, build, DB query,
  race condition, external integration)*:
  Run a targeted command or throwaway script (in `/tmp` or session scratchpad,
  never left in the repo) that reliably reproduces the failure.
- **Rung 3 — Evidence & User-Assisted Repro** *(visual/UI glitches, CSS/layout,
  browser-only, intermittent, or environment-specific bugs)*:
  - Do **not** fake a unit test or guess a fix.
  - State **2–3 ranked hypotheses** grounded in exact `file:line` evidence.
  - Ask the user directly (via `ask_user_question` or concise numbered
    questions) for the specific missing signal — e.g., screenshot, console or
    network error, exact repro steps, viewport/OS/browser details — or offer
    minimal temporary diagnostic logging to pinpoint which hypothesis fires.

### Step 3: Isolate & State Root Cause
Before editing, verify the causal chain and check:
- Why does this exact failure happen here?
- Are there sibling call sites or related code paths with the same flaw?
- Could fixing this break existing callers, stored state, or edge cases?

### Step 4: Minimal Hardened Fix & Regression Lock
1. Apply the cleanest fix that removes the root cause (not just the symptom).
2. Fix any sibling occurrences if clearly part of the same bug (or flag them if
   out of scope).
3. Remove any temporary diagnostic logs or scratch scripts.
4. Keep or add a targeted **regression test** whenever the underlying logic or
   state is testable, asserting the real failure condition (not mocked away).

### Step 5: Verify & Report
- Re-run the exact repro (confirming it now passes) plus the relevant test,
  typecheck, and lint suite.
- Report concisely:
  - **Root cause** (`file:line` and why it happened)
  - **Fix** (what changed and why it eliminates the cause)
  - **Verification** (exact before/after command results, or exact manual UI
    check for the user if Rung 3)
