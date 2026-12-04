---
name: cleanup
description: >-
  Safe, complexity-scaled dead-code and over-engineered comment cleanup
  workflow. Load when the user invokes /cleanup or asks to remove dead code,
  unused helpers/imports, commented-out blocks, or noisy/redundant comments.
  Asks scope if unspecified, runs static checks first, scales read-only
  cleanup-auditor subagents to codebase size, verifies cross-module references,
  and asks for approval before deleting anything.
user-invocable: true
---

# Dead-Code & Comment Cleanup Mode (`/cleanup`)

Safely prune dead code and over-engineered comments without breaking runtime
behavior or deleting genuinely useful context.

## Non-Negotiable Rules

1. **Stay strictly read-only until the user approves the cleanup list.**
   Never call `write_file`, `edit`, or mutating `bash` commands during the
   audit.
2. **Never delete on a guess.**
   Every dead-code candidate must be verified with a repo-wide search
   (including tests, configs, routes, scripts, `package.json`, `pubspec.yaml`,
   CI files, and dynamic string references) before calling it safe.
3. **Protect what matters:**
   Never remove:
   - Framework entry points, file-based routes/pages, migrations, CLI scripts,
     or reflection/DI/serialization targets.
   - Public library exports or intentionally kept future-milestone seams
     documented in `<repo>/AGENTS.md` (flag these under *Needs Confirmation*
     instead).
   - Non-obvious *why* comments (invariants, subtle edge-case constraints,
     external quirks), active `TODO`/`FIXME` tickets, license headers, or
     linter/type pragmas (`eslint-disable`, `@ts-expect-error`, `# noqa`,
     `# type: ignore`, `// ignore:`).
4. **Always verify after editing.**
   Run build, typecheck, lint, and tests after applying edits. If removing an
   item breaks anything, revert that item immediately and note why it was live.

---

## Step 0: Confirm Scope & Target (STOP & ASK if Unspecified)

1. Run a fast read-only check (`git status --short`, `git diff --stat`, and
   approximate source file count) to see what is in the repo.
2. If the user did **not** already specify a scope (e.g., `/cleanup src/leave`
   or `/cleanup diff`), ask via `ask_user_question`:
   - **Scope:**
     1. Recent uncommitted / current branch diff *(Recommended right after
        finishing a feature)*
     2. Specific folder or module *(user names it)*
     3. Whole repository
   - **What to clean:**
     1. Both dead code and noisy comments *(Recommended)*
     2. Dead code only
     3. Over-engineered / noisy comments only

---

## Step 1: Ground-Truth Static Checks First (Read-Only)

Before hunting manually, check what static analyzers/linters exist in the repo
and run them read-only if fast (e.g., `tsc --noEmit`, `eslint`, `ruff check`,
`dart analyze`, `cargo check`, `knip`). Real compiler/linter unused diagnostics
are higher confidence than manual scanning.

---

## Step 2: Complexity-Scaled Audit (Read-Only)

Scale subagent delegation to the actual number of files in scope:

- **Small (`<= 10` files or tight diff):**
  Audit directly in the main session with `read_file` and `grep`. No subagent
  overhead needed.
- **Medium (`11–40` files):**
  Spawn **2 parallel read-only `cleanup-auditor` subagents** (`task` with
  `agent="cleanup-auditor"`, or `agents.spawn` with
  `config_name="cleanup-auditor"`):
  - **Auditor A (Dead Code):** Unused functions, classes, types, variables,
    imports, unreachable branches, orphan files, and commented-out code blocks.
  - **Auditor B (Comments):** Over-engineered/narrating comments (explaining
    obvious *what*), restated signatures/types, AI changelog clutter, and
    redundant docstrings — while protecting *why*-comments and pragmas.
- **Large (`40+` files or whole repo):**
  Shard parallel read-only **`cleanup-auditor` subagents by top-level
  module/folder** (roughly 15–30 files per shard so no context window gets
  flooded).
  Then run a **main-agent cross-module verification pass**: for every dead-code
  candidate reported by any shard, run repo-wide `grep` across all modules,
  tests, configs, and scripts so Module A never deletes something Module B
  uses.

---

## Step 3: Confidence-Bucket Report & Approval Gate (STOP & ASK)

**STOP before editing any file.** Present findings concisely with exact
`file:line` references, grouped into:

1. **High-Confidence (Safe to Remove):**
   - Dead code verified to have **0 references** repo-wide (and confirmed not
     an entry point/dynamic hook).
   - Clearly noisy/narrating comments, restated signatures, and dead
     commented-out code blocks.
2. **Needs Confirmation (Uncertain / Judgment Call):**
   - Unused public exports, dynamic-looking references, helpers that might be
     intentional growth seams, or borderline comments. State briefly why each
     is uncertain.
3. **Protected (Kept Intentionally):**
   - 1–2 bullets noting valuable invariant/*why* comments or pragmas preserved.

Then call `ask_user_question` asking how to proceed:
- Apply **High-Confidence only** *(Recommended)*
- Apply **High-Confidence + selected Uncertain items**
- Apply **Comments only** / **Dead code only**
- Cancel (report only)

---

## Step 4: Batched Safe Edits & Proof

Once approved:
1. Track batches with `todo` if modifying more than 5 files.
2. Apply approved removals cleanly in small, cohesive batches without altering
   unrelated formatting or behavior.
3. Run the repo's verification suite (build, typecheck, lint, tests) after each
   batch and inspect full output. If any check fails, immediately restore the
   offending item and note why it was actually required.
4. Report the final summary:
   - `git diff --stat` (files touched, lines removed)
   - Count of dead symbols/blocks removed and noisy comments pruned
   - Exact verification results (pass/fail)
