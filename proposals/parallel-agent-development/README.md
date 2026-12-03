# Parallel Agent Development

**Status: proposed**

**Implementation: Phase 1 is implemented on the proposal branch; Phase 0 can be followed
immediately, and worktree/claim creation is available as part of Phase 2.**

## Context

The repository already has useful building blocks for parallel work:

- `npm run route` maps a task to a role agent, domain instructions, owned module areas and
  nearest tests.
- The routing table in [AGENTS.md](../../AGENTS.md) identifies the normal owner of most
  source and test areas.
- The In-Flight Work Registry in
  [repository-ai-audit.md](../../doc/repository-ai-audit.md) exposes active work.
- The repository requires task branches and distinguishes focused tests from the full
  validation command.
- `src/`, test files and documentation are organized around the same vertical feature areas.

The remaining interference comes from agents sharing one checkout, discovering ownership
after editing, and running the same broad validation loop for every small change. The current
registry is also one shared Markdown table, so concurrent agents can create a conflict while
trying to declare non-conflicting work.

## Problem

The development workflow should allow several agents to work on different parts of the
repository at the same time without:

1. editing the same working tree;
2. overlapping on files whose changes are not safely mergeable;
3. waiting for the full Jest, coverage, build and browser suite after every edit;
4. weakening the quality gates that protect `master`;
5. relying on an agent to reconstruct repository conventions from previous chat context.

The solution must preserve the current browser-only architecture and must not turn the main
checkout into shared agent scratch space.

## Goals

- Give each implementation agent a reproducible task contract and isolated filesystem.
- Divide work by vertical feature ownership rather than by arbitrary files.
- Detect overlapping write scopes before implementation starts.
- Run a small, explainable test plan during development.
- Run the full repository gate once, at integration, instead of once per agent edit.
- Keep a human-readable audit after work is merged.

## Non-goals

- Removing the full merge gate, coverage floors, build check or critical browser checks.
- Allowing parallel agents to change shared architecture contracts independently.
- Treating a passing unit test as proof of Bluetooth, ANT+, provider or real-browser behavior.
- Introducing a backend service only to coordinate local agents.

## Options

### Option A: Continue using branches and a shared checkout

Agents use different branches, but continue switching branches in one working tree and
coordinate through the Markdown registry.

- Pros: no tooling work; familiar Git workflow.
- Cons: branch switching disturbs another agent, uncommitted state can block the tree, path
  ownership is discovered late, and every registry update shares one editable file.
- Decision: reject. Branch isolation without filesystem isolation does not satisfy the
  parallel-work requirement.

### Option B: One Git worktree per agent, with manual scope coordination

Each agent receives a branch and worktree. The coordinator manually assigns routes and tells
agents which files they may edit.

- Pros: simple, strong checkout isolation, compatible with the current repository.
- Cons: ownership can drift, test selection is inconsistent, and repeated manual setup remains
  slow.
- Decision: useful first step, but incomplete as the long-term process.

### Option C: A shared "fast test" script that selects tests from changed paths

Agents run only Jest tests related to modified files plus a small set of explicit contracts.

- Pros: reduces feedback time significantly and uses existing route-to-test information.
- Cons: path inference can miss dynamic integrations; using this for the final gate would be a
  regression risk. It does not solve checkout or ownership interference.
- Decision: adopt as the development loop, not as the only merge validation.

### Option D: Orchestrated worktrees with task contracts and affected-check planning

Combine Options B and C. A coordinator creates independent task branches/worktrees, assigns
non-overlapping owned paths and dependencies, and produces an inspectable affected-check
plan. Agents run that plan while implementing. The integration stage runs the existing full
gate once on the combined result.

- Pros: solves filesystem interference, ownership conflicts and repeated broad testing as one
  workflow; preserves the existing final safety net.
- Cons: requires modest automation around route selection, claims and affected tests; an
  integration agent must handle explicitly dependent or overlapping work.
- Decision: recommended.

## Recommendation

### 1. Use a coordinator, workers and an integrator

Use the existing dispatcher and architect roles for planning, but keep implementation
workers on narrow role/domain routes.

The coordinator:

1. decomposes a request into independent vertical slices;
2. routes each slice with `npm run route`;
3. assigns owned paths, read-only paths, dependencies and acceptance criteria;
4. rejects overlapping write scopes or orders them as a dependency;
5. creates one branch and one worktree per slice;
6. records the selected commands and expected handoff.

Implementation workers:

- edit only their owned paths;
- may read any declared context path;
- stop and request scope expansion before editing a hot or undeclared file;
- run the affected-check plan, not the full gate, during normal iteration;
- hand back a branch, diff summary, test commands/results and unresolved risks.

The integrator:

- rebases or merges slices in dependency order;
- owns shared hotspot files and conflict resolution;
- reruns the final gate on the combined tree;
- invokes the reviewer only after the combined diff and validation results exist.

### 2. Treat shared files as explicit coordination points

Parallel ownership should be normal inside distinct domain areas. The following files and
groups are shared and should be assigned to the coordinator or serialized:

- `src/platform/ui.js`, `src/platform/router.js`, `src/platform/start.js`;
- `src/db.js`, `src/state/events.js` and shared persistence contracts;
- `package.json`, `package-lock.json`, build/test configuration and workflows;
- `AGENTS.md`, the routing manifest, agent definitions, instructions and `CODEOWNERS`;
- generated maps or registries that must represent the whole repository;
- module boundaries or storage schemas crossing more than one route.

If two useful slices need one shared file, split the request further: first land the shared
contract as a prerequisite branch, then fan out the independent consumers. Do not give two
workers both ownership of `ui.js` and hope Git resolves it.

### 3. Replace the active-row bottleneck with task claim files

Keep the In-Flight Work Registry as a readable merged-work audit, but do not make it the
primary per-agent lock.

The implemented coordinator command writes one machine-readable claim file per branch, for
example
`.github/agent-work/claims/<task-id>.json`. A branch adds only its own file. A coordinator
enumerates active claim files from local worktrees plus local and remote branch refs and checks
for overlapping `ownedPaths`. The merged registry can later be generated or updated by the
integrator. Use:

```sh
npm run agent:task -- plan --id <task-id> --title "<title>" \
  --route <route-id> --owned <file-or-directory>...
npm run agent:task -- create --id <task-id> --title "<title>" \
  --route <route-id> --owned <file-or-directory>...
npm run agent:task -- check
npm run agent:task -- complete --id <task-id>
```

See [task-contract.example.json](./task-contract.example.json) for the proposed shape. The
contract carries:

- task identity, route and status;
- base ref, branch and worktree;
- owned and read-only paths;
- task dependencies;
- the concrete affected-check commands;
- required evidence at handoff.

Claims should use ownership glob precedence and report a conflict rather than silently
choosing the first match. Deleting or retiring a claim is part of task completion, not
untracked agent memory.

### 4. Add an inspectable affected-check planner

The implemented command is:

```sh
npm run check:affected -- --base origin/master --dry-run
npm run check:affected -- --base origin/master
```

The planner prints the changed-file inputs, why every command was selected, and the
resulting commands before execution. It should combine, rather than replace, these signals:

1. same-area tests from `.github/agents/routing.json`;
2. Jest's reverse dependency analysis for changed source files;
3. same-named and directly adjacent tests;
4. explicit contract tests for cross-cutting behavior;
5. escalation rules for shared or high-risk files.

The selected test set is a union with duplicates removed. A missing or uncertain dependency
signal escalates to the enclosing area test; it never silently drops coverage.

Suggested command tiers:

| Change tier | Development validation |
|---|---|
| Proposal or ordinary documentation | targeted Markdown/link checks; no Jest |
| Pure leaf logic and its test | changed-file ESLint plus nearest Jest files without coverage |
| Route/view integration | nearest route and adjacent integration tests |
| Storage, backup, state/event, security sink or shared domain contract | whole relevant area plus explicit contract tests |
| PWA, service worker, Parcel entry, dependency/configuration or CI | area tests plus production build or runtime smoke |
| Real-browser journey or responsive behavior | focused Playwright file or named project in addition to Jest |

During iterative development:

- run Jest with explicit test paths, not the complete suite by default;
- run ESLint only on edited JavaScript and configuration files;
- skip coverage collection while iterating because a partial run cannot meaningfully enforce
  global thresholds;
- run a build only when the changed paths can affect bundling, PWA assets, CSP or runtime
  configuration;
- run E2E only for the affected journey or viewport.

### 5. Keep full validation at the integration boundary

Affected checks accelerate agent work; they do not authorize weakening or bypassing the
final gate.

The integration branch runs the existing complete pre-push sequence:

```sh
npm run check:prepush
```

Relevant browser or hardware evidence is added when affected behavior cannot be proved by
Jest. CI continues to run the full quality, E2E, security and container jobs for the pull
request or merge candidate. A merge queue or protected `master` should reject a candidate
whose combined integration gate has not passed.

This gives the desired split:

- workers: fast, narrow, frequent feedback;
- integration: one complete, broad, slower proof;
- CI: independent confirmation on the final candidate.

### 6. Reuse dependencies without sharing mutable installs

Task worktrees should use the same lockfile whenever possible. A setup helper can:

1. hash `package-lock.json`;
2. reuse an existing install only when the lockfile hash matches;
3. otherwise run `npm ci` in that worktree;
4. never let one agent modify another agent's `node_modules`.

Jest and Parcel caches may also be keyed by Node version, lockfile hash and operating system.
Shared cache reuse is an optimization after worktree isolation is working; mutable installs
must never be treated as a valid coordination mechanism.

### 7. Improve the router for multi-area tasks

The current route manifest is the right source of ownership and test metadata, but it should
eventually support:

- explicit priority for proposal, security, review and migration intent;
- multiple ranked routes, not only one winning route;
- `exclusivePaths` or `sharedPaths` metadata;
- contract tests in addition to nearest tests;
- risk tier, build/E2E triggers and merge evidence;
- generated task contracts with the selected route metadata.

An explicit user intent such as "proposal" should not lose to an incidental word such as
"workflow" merely because only the latter currently scores. Route selection for coordination
should therefore be tested with multi-area examples, not just one-route phrases.

## Example flow

For a change that adjusts Coach plan export and the calendar display:

1. The coordinator creates a prerequisite contract task for any shared data shape.
2. It creates one Coach-export branch under `test/coaching` and one calendar branch under the
   calendar route.
3. The two task contracts declare disjoint owned paths and shared read-only types.
4. Each worker runs only lint plus its selected Jest tests while iterating.
5. The contract task lands first.
6. The integrator combines both branches, resolves only the shared route wiring if needed,
   and runs `npm run check:prepush`.
7. The merged registry records the final task and links the implementing pull request.

## Implementation phases

### Phase 0: Process only

- Use one worktree per worker.
- Require owned paths, dependencies and acceptance criteria in every handoff.
- Run focused nearest tests during development and one full check at integration.
- Continue updating the In-Flight Work Registry manually until claim automation exists.

### Phase 1: Claims and planning — implemented

- Branch-local task claims and overlap validation are available through
  `npm run agent:task`.
- The routing manifest carries shared paths, build/E2E escalation and explicit contracts.
- `npm run check:affected -- --dry-run` prints a plan before execution.
- Contract tests cover route metadata, affected command selection and claim overlap.

### Phase 2: Worktree setup and integration — creation implemented

- `npm run agent:task -- create` creates a branch, isolated worktree and task contract.
- Dependency-cache reuse keyed by lockfile hash remains optional follow-up work.
- Add one integration command that verifies dependencies, combines branches in order and
  records the final checks.
- Keep rollback and conflict repair manual; automation should stop at uncertain conflicts.

### Phase 3: CI scheduling

- Run cheap affected checks on ordinary branch pushes.
- Run the complete gate on pull requests or merge-queue candidates.
- Retain scheduled full security, dependency, browser and container validation.
- Record affected-plan misses as defects in test routing and add a regression contract.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| A planner misses a transitive Jest test | Union reverse dependencies, route-area tests and explicit contracts; missing signals escalate; full integration remains mandatory. |
| Two branches still edit a hot file | Coordinator-owned/serialized path list and automated claim overlap rejection. |
| Worktrees consume disk and setup time | Reuse immutable dependency caches keyed by lockfile; prune completed worktrees. |
| An agent behaves as if targeted tests are the merge gate | The task contract labels development versus final evidence; only the integrator can mark complete. |
| Claims become stale | Add lease metadata and show expired/stale claims as blocking until the coordinator reconciles them. |
| Integration becomes a new bottleneck | Keep task slices vertical and small; serialize only shared contracts and hotspots. |
| Router overfits keyword scoring | Add intent priority, multi-route output and contract tests for ambiguous tasks. |

## Acceptance criteria

- Two disjoint tasks cannot edit the same checkout.
- A task cannot begin when its owned paths overlap an active claim.
- Every affected check is explainable from changed paths and route metadata.
- A pure module or isolated documentation task no longer needs a full local suite on every
  edit.
- The final combined branch still runs `npm run check:prepush` without skipped requirements.
- The selected tests include the nearest route test and any explicit cross-cutting contracts.
- The integration handoff reports exact commands and results, not only "tests passed."
- Deleting, completing or expiring a claim does not erase the merged history in the audit
  registry.

## Initial decision

Adopt Option D in phases. Phase 0 can be used immediately with the repository's existing
branch/worktree support and focused Jest commands. Phase 1 is the smallest implementation
that turns the process into an enforceable workflow; full CI behavior should remain unchanged
until the planner has demonstrated that its misses escalate safely.
