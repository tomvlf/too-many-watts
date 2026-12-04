---
name: docs
description: >-
  Coordinator-led, verified, humanized codebase documentation workflow scaled
  for both single subsystems and massive 300k+ line repositories. Load when the
  user invokes /docs or asks to document a module, architecture, README, or
  entire codebase. Main agent coordinates only: shards read-only doc-researcher
  subagents, verifies cross-module connections, delegates file writing to
  doc-writer subagents (strict humanized prose), and fact-checks every file
  with doc-verifier subagents.
user-invocable: true
---

# Coordinator-Led Verified Documentation Mode (`/docs`)

Write accurate, readable documentation grounded strictly in verified code,
never assumptions. The main agent stays a **pure coordinator** so its context
remains clean even across 300k+ lines of code: subagents handle all deep
research, file writing, and fact-checking.

## Non-Negotiable Rules

1. **Main agent coordinates only (never writes doc prose itself).**
   The main agent interviews the user, maps subsystems, launches subagents,
   cross-checks module boundaries, and reports progress. All Markdown file
   writing and revisions are delegated to `doc-writer` subagents (each owning its
   own assigned file so parallel writes never collide).
2. **Zero assumptions and zero hallucinated facts.**
   Every file path, symbol, command, config key, protocol message, default
   value, and cross-module connection must be verified directly in source files
   during this session. Mark anything static code cannot prove as `UNVERIFIED`
   or ask the user instead of guessing.
3. **Verify cross-module connections before writing anything.**
   Never let a writer draft a subsystem doc until both sides of its boundaries
   (caller and callee, client and server, producer and consumer, shared schema
   or IPC) have been verified across Evidence Sheets.
4. **Strict humanized writing rules (enforced by `doc-writer` and
   `doc-verifier`):**
   - Zero em dashes (`—`, U+2014) anywhere.
   - No negative-first contrast framing ("There is no...", "Unlike...", "Rather
     than...", "doesn't do X, does Y").
   - Short 2 to 3 sentence paragraphs or clean bullet lists (no semicolon walls).
   - Plain active voice, zero AI buzzwords, and matching regional spelling.

---

## Step 0: Scope & Audience Interview (Coordinator, Read-Only)

1. Run a fast read-only layout check (top-level directories, existing `README`
   or `docs/` files, approximate repo size).
2. Ask via `ask_user_question` (skipping anything already specified):
   - **Scope:** Specific module/feature, selected subsystems, or full codebase.
   - **Audience & Goal:** Developer architecture/onboarding docs, user-facing
     README/guide, or both.
   - **Output Location:** Update existing docs in place, create a `docs/`
     folder with an index plus per-subsystem pages, or write a single document.
   - **Depth:** High-level system map plus connections, or deep module-by-module
     reference (entry points, data flow, configs, edge cases).

---

## Step 1: Systematic Decomposition & Parallel `doc-researcher` Waves (Read-Only)

**NEVER assign 1 `doc-researcher` to an entire codebase or a giant top-level
app folder.** Document systematically by sizing every shard first:

1. **Measure real directory sizes first (read-only):**
   Count source files/lines per top-level directory and major subfolder so you
   know where the real complexity lives.
2. **Apply the Hard Shard Budget:**
   - Target **~10 to 30 source files (roughly 3k to 15k LOC)** of one cohesive
     domain area per `doc-researcher`.
   - If a top-level app or package is larger (e.g., 50+ files or 30k+ LOC),
     **subdivide it into domain slices** (for example: `player & audio`,
     `library & scanner`, `sync & networking`, `storage & migrations`,
     `navigation & UI shell`, `server API`, `background indexer`) and give each
     slice its own `doc-researcher` and its own focused doc file.
   - Never collapse multiple distinct domains into one mega-researcher or one
     giant monolithic doc.
3. **Present the Shard Manifest to the user for approval (before spawning a
   large run or creating files):**
   Show a crisp Markdown table:
   `| Shard | Paths Covered | Est. Files | Target Doc File |`
   Wait for approval (or let the user adjust/prioritize specific shards first).
4. **Track every shard with `todo`** (`research -> cross-check -> write ->
   verify`) so nothing gets skipped across waves.
5. **Run `doc-researcher` subagents systematically in parallel waves of 3 to 5**
   (`task(agent="doc-researcher", ...)` or `agents.spawn` with
   `config_name="doc-researcher"`), assigning **one shard per subagent** until
   every approved shard has returned its `file:line`-verified **Evidence Sheet**
   (purpose, entry points, core flow, configs/commands, **Inbound Connections**,
   **Outbound Connections**, gotchas, and `UNVERIFIED` items).

---

## Step 2: Cross-Module Connection Verification (Coordinator, Read-Only)

Before delegating any writing:
1. Line up every subsystem's **Outbound Connections** against its neighbors'
   **Inbound Connections** across all Evidence Sheets.
2. Whenever two sheets conflict, look vague, or leave a boundary half-traced
   (IPC channels, HTTP endpoints, shared models, event buses, build pipelines),
   verify both sides via targeted `read_file`/`grep` or a quick follow-up
   `doc-researcher`.
3. Assemble a concise **Verified Cross-Module Connection Map** recording the
   confirmed end-to-end flows and boundary contracts.

---

## Step 3: Delegate Writing to Parallel `doc-writer` Subagents

Once research and cross-module connections are verified:
1. Spawn **`doc-writer`** subagents in parallel waves (`task(agent="doc-writer",
   ...)` or `agents.spawn` with `config_name="doc-writer"`), assigning **one
   target Markdown file per `doc-writer`** (never two writers on the same file).
2. Give each `doc-writer` a self-contained brief containing:
   - Exact target file path to create or update
   - Target audience, depth, and regional spelling convention
   - Its subsystem's verified Evidence Sheet
   - The relevant entries from the Verified Cross-Module Connection Map
   - Relative links to neighboring doc files it should cross-link
3. If writing a multi-file `docs/` suite, after the subsystem docs are written,
   spawn one final **`doc-writer`** subagent to write the top-level overview /
   index (`docs/index.md` or `README.md`) linking all subsystem pages and
   showing the verified end-to-end architecture map.

---

## Step 4: Independent `doc-verifier` Audit & Revision Loop

1. Spawn strictly read-only **`doc-verifier`** subagents in parallel waves
   (`task(agent="doc-verifier", ...)` or `agents.spawn` with
   `config_name="doc-verifier"`), assigning 1 to 3 doc files per verifier.
2. Each `doc-verifier` fact-checks cited paths, symbols, commands, defaults,
   and cross-module claims directly against the real codebase AND flags any
   em dashes (`—`), negative-first framing, dense semicolon paragraphs, or
   stiff passive phrasing.
3. For every file that receives `REVISE`, spawn a **`doc-writer`** subagent
   with the exact verifier findings to fix that file cleanly (still keeping the
   coordinator out of prose writing), then confirm zero issues remain.

Report to the user: files created or updated, subsystems and cross-module
connections verified, any catches fixed by `doc-verifier`, and any `UNVERIFIED`
runtime details needing human confirmation.
