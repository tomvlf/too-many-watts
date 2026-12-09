# Agent Gate Cache Warmup

Status: accepted (adopted in the workflow instructions on `docs/agent-gate-warmup-adoption`)

Follow-up to `proposals/agent-gate-overhead/` (accepted, implemented), which made the
integration gate stage-cached. This proposal is about the *order* of the agent
verification steps, not the gate mechanism.

## Context

The agent workflow layers verification as intended:

- Dev loop: `npm run check:affected` (focused selection via the routing manifest).
- Commit: pre-commit runs only `npm run check:commit` (claim-scope guard, no tests);
  the standards instructions additionally require one `npm run check:affected`
  immediately before staging.
- Push / completion: pre-push hook and `npm run agent:task -- complete` run
  `npm run check:prepush`, the stage-cached gate (`scripts/gate.mjs`). A stage is
  skipped when its previous run passed and its inputs (SHA-256 over everything the
  stage consumes) are unchanged. The cache lives in `.cache/gate.json`, per worktree.
- CI repeats the gate stages uncached on pull requests and `master`, by design.

The gate cache is written only by the gate itself (`writeGateCache` in
`scripts/gate.js` is called solely from the gate loop). No other command populates it.

## Problem

An agent that "finishes its work until all tests are green" using the documented full
suite (`npm test -- --runInBand`, listed as the full-suite step in
`.github/instructions/too-many-watts-testing.instructions.md`) produces a green result
that the gate cannot reuse:

1. The gate cache records only stages the gate executed. A bare `npm test` run leaves
   `.cache/gate.json` untouched, so the first push-time gate run executes the full
   coverage stage from scratch.
2. The coverage stage runs `npm run test:coverage`, not `npm test`, because the
   coverage ratchet consumes `coverage/lcov.info`. Even the test result is not the
   artifact the gate needs.

The agent therefore pays the full Jest suite twice for one content state: once as the
"final green" run and once inside the first gate invocation (measurements in
`proposals/agent-gate-overhead/README.md`: ~53-61s per full coverage run). After that
first gate run the cache works as designed: a second gate over unchanged inputs
measured ~0.6s, so push and completion do not repeat anything.

A second, smaller duplication: the pre-commit `check:affected` re-runs even when the
worktree is byte-identical to the last `check:affected` run. This is focused (seconds),
not a full-suite cost.

## Options Considered

1. **End the task with one gate run** (recommended): change the workflow instructions
   (`AGENTS.md` "Agent Workflow Hygiene" and the standards/testing instruction files)
   so the final verification step of a task is a single `npm run check:prepush`,
   replacing the bare full-suite run. The commit-time `check:affected`, the pre-push
   gate, and the `agent:task -- complete` gate then all hit the cache for unchanged
   inputs. Cost profile: the gate runs once per content state (~56-68s warm,
   per the overhead proposal) instead of full-suite (~106s in-band) plus a full gate
   run. Trade-off: the gate includes lint, build, and link stages, so a task that
   would have "finished green" on tests alone now discovers lint or build failures at
   task end instead of at push time. That is earlier, not extra, work.
2. **Accept externally-produced stage passes**: let `npm run test:coverage` executed
   outside the gate record a pass in `.cache/gate.json` under the matching stage key.
   Rejected: the gate would have to trust invocations it did not control (flags,
   environment, working tree state at run time), weakening the "a cached pass
   reflects a run the gate made" invariant for marginal savings over option 1.
3. **Cache the pre-commit `check:affected`** with an input hash like the gate.
   Rejected: a second cache layer for a step that already costs seconds and selects
   only affected tests; complexity outweighs the saving.
4. **Deduplicate CI against the local gate**: rejected outright; CI verifies the
   merged result in a clean environment and must stay uncached.

## Recommendation

Adopt option 1. Concretely:

- In `.github/instructions/too-many-watts-standards.instructions.md`, add to the change
  discipline section: the final verification of a task is one
  `npm run check:prepush`; the bare full suite (`npm test -- --runInBand`) remains a
  debugging tool, not a completion step.
- In `.github/instructions/too-many-watts-testing.instructions.md`, label
  `npm run check:prepush` as the standard task-completion check and the full suite as
  diagnostic.
- In `AGENTS.md` ("Agent Workflow Hygiene"), state that agents conclude a task with
  `npm run check:prepush` so the push and completion gates reuse the cache, and that
  `npm run check:affected` before a requested commit is sufficient when the gate
  already passed over the same content.

Net effect: one full verification per content state, at task end, instead of a full
test suite plus a full gate; push and completion become cache hits.

## Known Limitations

- The gate cache is per-worktree and machine-local; a second machine or worktree pays
  the gate once again. Pre-existing behavior, unchanged.
- The pre-push hook's local Docker build (where Docker is available) remains outside
  the stage cache and is unaffected by this proposal.
- This proposal changes instructions only; it touches no gate, hook, or script code.
