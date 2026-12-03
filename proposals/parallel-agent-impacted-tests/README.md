# Parallel agent work with impacted test selection

**Status: proposed**

## Context

The repository already has two useful foundations:

- Agents are expected to use one task branch and register their area in the
  [In-Flight Work Registry](../../doc/repository-ai-audit.md).
- The routing manifest in `.github/agents/routing.json` maps most product areas to
  implementation paths, recommended tests, instructions and a specialist role.

Jest also supports `--findRelatedTests`, and the testing standards already recommend running the
nearest test before a related area or the full suite. The full `check:prepush` and CI gates should
remain comprehensive because they protect coverage, builds, browser journeys and release
behavior.

The missing layer is an automated fast-loop command for an individual agent task. Today an agent
must interpret the routing table, choose a test file manually, and avoid editing the same checkout
as another agent by convention.

## Problem

1. Small changes lack one predictable command that identifies the minimum meaningful validation.
2. `--findRelatedTests` alone is conservative but too broad for some changes. A change to
   `src/views/segments.js` currently selects 13 test suites because the module is reachable
   through shared platform imports.
3. Route-based selection is a better first pass, but the current manifest is incomplete for this
   purpose. It maps 156 of 190 non-vendored source JavaScript files; 34 files need an explicit
   route or a documented dependency fallback. `src/views/segments.js` is one of the missing files.
4. The tracked In-Flight Work Registry requires several agents to edit the same Markdown file.
   That creates avoidable merge contention and does not show each worktree's actual uncommitted
   paths.
5. Branch isolation is not enough when agents share one working directory. Any agent can observe
   or overwrite another agent's uncommitted state.

The goal is to make local feedback fast without making integration less strict. A fast local test is
not a substitute for the full pre-push or CI gate.

## Options

### A. Keep the current manual discipline

- Pros: no tooling change; role routing and nearest-test guidance already exist.
- Cons: selection varies by agent, conservative agents still run the full suite, and shared-checkout
  collisions remain possible.
- Decision: retain as a fallback, not as the primary workflow.

### B. Use Jest `--findRelatedTests` for every change

Run Jest with the files changed on the task branch.

- Pros: automatic, uses the real ES-module dependency graph, and requires little maintenance.
- Cons: test files are easy to select correctly, but widely imported modules over-select unrelated
  suites; it cannot express that a CSS, service-worker, build or browser change needs a build/E2E
  check instead of only Jest.
- Decision: use as the fallback for source files without an explicit route mapping.

### C. Add route-aware impact selection and worktree-aware agent commands

Reuse `.github/agents/routing.json` as the machine-readable route map, with a small impact policy
for shared files and non-Jest checks. Add commands that select validation and manage isolated
worktrees.

- Pros: narrow by default, explainable, extensible to build/E2E checks, and compatible with the
  existing agent roles; it also removes same-checkout editing from the agent workflow.
- Cons: route metadata needs contract tests and deliberate updates when modules move.
- Decision: recommended.

### D. Introduce Jest projects or a monorepo task runner

Split the test suite into independently cached projects or introduce a general task graph.

- Pros: potentially stronger caching and parallelism at a much larger scale.
- Cons: unnecessary for this browser-only application; it adds configuration, cache behavior and a
  new tool while the existing route map already expresses most product boundaries.
- Decision: reject for now; reconsider only if the impact runner still cannot keep feedback bounded.

## Recommendation

### 1. Add one route-aware impact command

Add:

```sh
npm run test:impacted
npm run test:impacted -- --base origin/master
npm run test:impacted -- src/views/segments.js test/views/segments.test.js
```

The command should support committed, staged and unstaged work:

1. If explicit paths are supplied, use only them.
2. Otherwise collect the union of:
   - the three-dot diff from the merge base to `HEAD`;
   - staged files;
   - unstaged files, including untracked test/source files.
3. Match every changed path to route metadata.
4. If a changed file is itself a Jest test, run that test file directly.
5. If a changed source file has one or more route matches, run the union of those routes' declared
   tests.
6. If a source file has no route match, use `jest --findRelatedTests` for that path.
7. If a path is classified as shared/high blast radius, escalate to its declared suite or the full
   Jest suite. Never return a misleading zero-test success for changed runtime code.
8. Print the reason for every selected check: direct test, route match, dependency fallback,
   build/E2E contract, or full-suite escalation.
9. Invoke Jest once with the deduplicated test list so the output is one coherent run.

This should be a selection layer, not a replacement for Jest. `npm run check:prepush`, `npm run
check`, and CI continue to run the full quality gates.

### 2. Extend the existing routing manifest into an impact contract

Keep `.github/agents/routing.json` as the single route inventory. Add missing implementation paths
and testable impact metadata rather than creating a second directory map. For example:

```json
{
  "impact": {
    "mode": "route",
    "tests": ["test/analysis/", "test/views/segments.test.js"],
    "commands": []
  }
}
```

The initial metadata should cover three classes:

| Class | Selection |
|---|---|
| Area-local source | Route-declared Jest suites |
| Unmapped source | Jest dependency fallback |
| Shared or release-sensitive files | Explicit suite, full Jest, build, E2E, or a documented combination |

Representative shared escalations:

| Changed path | Required local impact checks |
|---|---|
| `src/platform/ui.js`, `src/index.js` or `src/db.js` | Full Jest suite or explicit broad platform contract |
| `src/sw.js`, PWA or security-header inputs | Related Jest tests plus production build |
| `src/css/` or mobile route/layout behavior | Related Jest tests plus Playwright responsive check |
| `jest.config.js`, coverage ratchet, package scripts or dependencies | Full Jest/quality command |
| Documentation only | Documentation/link checks when relevant; no Jest by default |

Add a contract test that:

- validates every route test path;
- validates path overlap and explicit shared-file policies;
- reports all non-vendored source files;
- fails when a newly added source file has neither a route match nor an intentional fallback
  policy;
- verifies at least one selection case for direct tests, route tests, dependency fallback, and full
  escalation.

The route manifest currently identifies 156 of 190 non-vendored source JavaScript files. The
remaining files should be classified, not silently ignored.

### 3. Add a workspace command for parallel agents

Agents should not share an uncommitted working directory. Add:

```sh
npm run agent:start -- "<task>"
npm run agent:list
npm run agent:check
```

`agent:start` should:

1. call the existing task router;
2. derive the branch from its recommendation;
3. create a dedicated Git worktree adjacent to the main checkout;
4. print the role, instruction files, route tests and the corresponding
   `npm run test:impacted` command;
5. never commit, push or start tests automatically.

`agent:list` and `agent:check` should inspect `git worktree list --porcelain` rather than editing a
shared tracked registry. They should show:

- branch and worktree path;
- route area inferred from tracked and untracked changes;
- changed paths in each worktree;
- warnings when two active worktrees overlap the same source path or ownership area.

The task branch remains the durable identity. A pull request or issue remains the durable
cross-machine coordination record. After this workflow is accepted, retire the manual
`doc/repository-ai-audit.md` registry or retain only a human summary that is not required before
work starts. A tracked registry in one shared file is the wrong synchronization primitive for
parallel local agents.

### 4. Keep integration gates unchanged

Every accepted change must still pass:

1. focused or impacted local tests during development;
2. `npm run check:prepush` immediately before a requested commit;
3. the complete CI workflow before merge.

Impacted selection optimizes feedback during a branch. It must not change coverage policy, replace
the production build, weaken Playwright requirements, or become the CI merge gate by itself.

## Expected local behavior

- A change only to `test/views/segments.test.js` runs that one Jest suite.
- A change to `src/views/segments.js` runs the mapped analysis/segments suites, not unrelated tests
  reached only through `src/platform/ui.js`.
- A change to a shared platform root runs the explicit broad suite.
- A PWA or security-header change includes a build.
- A documentation-only change skips Jest but still runs the applicable documentation/link check.
- A changed file with no known route falls back to Jest dependency analysis; a source change with
  no resulting tests escalates rather than reporting false success.
- Two agents in separate worktrees can edit, install, test and build independently. `agent:check`
  warns before their branches converge if their active path sets overlap.

## Phased implementation

### Phase 1: Impact-map completeness

- Extend route `paths` where the Fast Repository Routing table already supplies missing ownership.
- Add explicit shared-file and non-Jest impact metadata.
- Add contract tests for manifest completeness and selection rules.

### Phase 2: Impacted test command

- Implement `npm run test:impacted`.
- Support explicit paths, base refs, staged changes and unstaged/untracked files.
- Add dry-run output with selection reasons so agents can review the plan.
- Add focused script tests and update testing documentation.

### Phase 3: Worktree workflow

- Implement `agent:start`, `agent:list` and `agent:check`.
- Update `AGENTS.md` and agent definitions to require a dedicated worktree for parallel tasks.
- Deprecate same-file registry edits after the replacement is validated.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| A route omits an important regression test | Full pre-push/CI remains mandatory; add a selection dry run and contract tests. |
| A shared module appears area-local | Maintain explicit high-blast-radius policies and fail closed to a broad/full run. |
| Route metadata drifts from source structure | Contract test reports unmapped new source files and invalid test paths. |
| Worktrees consume disk space | Agents remove completed worktrees; the application has no large generated dependency tree duplicated unless each worktree installs separately. |
| `node_modules` differs between worktrees | Prefer a consistent `npm ci` workflow and keep the Node engine fixed. |
| Parallel agents still touch identical files | `agent:check` warns, and the task owners split the change before both implement. Tooling does not pretend a merge conflict is safely automatic. |

## Acceptance criteria

1. Running the impacted command for one test-file change executes only that suite.
2. Running it for `src/views/segments.js` selects the segments/analysis route suites in the dry-run
   output and does not select unrelated suites solely because of the shared platform import graph.
3. Running it for a changed source file with no route match uses `--findRelatedTests`.
4. Shared high-blast-radius changes fail closed to a declared broad or full validation set.
5. Documentation-only changes do not run the entire Jest suite.
6. The existing full pre-push and CI commands remain unchanged in validation scope.
7. Two simultaneous task worktrees are listable with their branch, area and changed paths without
   editing a shared Markdown registry.
8. Overlapping active path sets produce a warning before implementation continues.

## Measurement artifact

Run:

```sh
node proposals/parallel-agent-impacted-tests/impact-probe.mjs
```

The probe reports route coverage and the test suites currently selected by Jest dependency
analysis for representative files. It is evidence for the proposal only and is not wired into the
application.
