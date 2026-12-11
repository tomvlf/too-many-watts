# Agent Validation Throughput

Status: accepted

## Context

Too Many Watts uses isolated worktrees and task claims to let agents work in parallel. During a
task, an agent runs focused affected checks, then an integration gate; completion and the
pre-push hook can also validate the same content. CI repeats the uncached integration checks,
and the local pre-push hook additionally builds a Docker image when Docker is available.

The current workflow successfully separates fast development feedback from the merge gate in
principle. In practice, each boundary invokes a different command, has its own failure mode, and
sometimes repeats work:

- `check:affected` plans lint, Jest, links, build, and Playwright checks from all changed paths.
- `check:prepush` runs a content-addressed, stage-cached lint/coverage/build/link chain.
- `agent:task complete` requires a clean committed branch and calls `check:prepush`.
- the pre-push hook calls `check:prepush` and may then build the release container;
- task claims are discovered across local worktrees plus local and remote Git refs.

## Problem

The process spends disproportionate time on validation orchestration, and a timing or session
interruption late in a long command loses useful progress.

Current repository evidence:

- A cached sample of the local integration gate records about 55.6 seconds for the full Jest
  coverage stage, versus 0.5 seconds for lint, 3.8 seconds for build, and less than 0.1 seconds for
  each of the remaining stages. Coverage is therefore roughly 93% of that warm non-cached run.
- The gate cache is at `.cache/gate.json` inside one worktree. Every isolated worktree starts cold,
  so equal content in another worktree does not reuse the completed coverage evidence.
- The cache advances only after a whole stage succeeds. If the coverage stage is interrupted near
  the end, the next invocation reruns every Jest suite in that stage.
- A change to `src/platform/ui.js` currently selects five route areas, 20 Jest targets (including
  a whole `test/storage/` directory), and four Playwright specs for `check:affected`. That result
  does not yet include the later uncached full-coverage integration gate.
- The pre-push hook adds a Docker build after `check:prepush`. That build is not protected by the
  gate receipt and is duplicated by the container-security CI job on pull requests and master.
- At the initial measurement, claim checks failed even though only one discovered claim remained
  unreleased:
  released claims can still be evaluated as candidate claims and collide with the unreleased one.
  The probe found 108 records and 10 distinct released/active collisions. Several historical
  records own `src/platform/ui.js`. Claim discovery also scans branches and worktrees before the
  candidate can be checked.
- `check:affected` classifies every `.js` or `.mjs` file as a test-relationship source. The
  proposal-only probe therefore requires installed Jest dependencies even though proposal files
  are not linted and the route selects only a link check. A clean worktree fails during planning
  before running that relevant check.
- The full Jest coverage command is not CPU-only. `test/platform/sw-build-output.test.js` runs
  the real `npm run build` chain in a temporary workspace, and
  `test/platform/version-build.test.js` launches Parcel directly. Jest workers can therefore
  multiply into Parcel worker processes while coverage is already using multiple workers. The
  later integration build repeats build work again.
- Playwright is serialized, but local worktrees share the fixed port `4174` and
  `reuseExistingServer: !CI`. One worktree can test against a server owned by another worktree.
  If that owner is killed or exits, the dependent journey reports connection refusal rather than
  an application assertion.
- A repository gate cache does not coordinate simultaneous agents. Two worktrees can start the
  same expensive stage before either has written a pass, and neither knows how much memory the
  other browser, Jest, Parcel, or Docker process is using.

These are different costs and should be treated separately:

1. tests that are intrinsically expensive;
2. tests selected more broadly than the change requires;
3. completed work repeated because evidence is not shared or resumable;
4. workflow commands that can fail because unrelated coordination state is stale.
5. independent validators competing for the same CPU, memory, port, and build cache;
6. build validation embedded inside test runners and then repeated by a separate build stage.

The solution should not weaken CI, coverage, browser, security, or release checks. It should make
the development loop faster and make interruption resume from the last trustworthy result.

## Goals

- Most edits receive focused feedback in under one minute on the development machine.
- A cancelled or timed-out command resumes without discarding completed independent checks.
- One branch/content/toolchain combination is validated once locally, even across worktrees.
- Completion and push require evidence; they do not unnecessarily execute the same test again.
- Unrelated stale claims cannot block a task whose owned paths do not conflict.
- CI remains the uncached authority for pull requests and protected branches.

## Non-goals

- Reducing test quality, global coverage, per-file coverage floors, CSP/build checks, or release
  container validation.
- Replacing repository claims with an external coordination service.
- Hiding failed or unavailable checks behind an optimistic pass.
- Treating a unit test as proof of real Bluetooth, provider, browser, or mobile behavior.

## Options

### 1. Tune the current commands only

Reduce route test expansion, switch selected Jest commands to a bounded worker count, increase
timeouts, and add clearer elapsed-time messages.

Benefits:

- Small implementation.
- No new cache or receipt format.
- Useful immediately for a few over-broad selections.

Costs and risks:

- Work becomes faster only when the planner happens to select less work.
- A per-worktree cold gate still repeats all coverage.
- An interruption still loses the full coverage-stage progress.
- Pre-push Docker remains outside the normal cache.
- Claim discovery remains a separate source of stale-state failures.

Verdict: useful as a first patch, but insufficient as the architecture.

### 2. Move expensive validation to CI

Keep local lint and focused tests, then rely on pull-request jobs for full coverage, build,
browser, and container checks. Remove full pre-push and completion gates.

Benefits:

- Fastest interactive edit loop.
- No long local coverage or container process to interrupt.
- CI provides isolated, repeatable runners.

Costs and risks:

- Agents can push or hand over a branch that would fail quickly in CI, increasing wait cycles.
- CI feedback arrives later and is less convenient to reproduce.
- This conflicts with the existing local evidence expected at task handoff.

Verdict: reject as the default. It is appropriate only as an explicit low-risk mode for
documentation-only work or while a local runner is unavailable; CI remains authoritative in all
cases.

### 3. Resumable, content-addressed validation ledger

Keep the current three risk levels, but give them one durable result model:

- Every command stores a signed-off result keyed by command version, Node/npm version, relevant
  file-content hashes, test partition, and required environment inputs.
- The result ledger and immutable artifacts are shared through the common Git directory so
  worktrees can reuse evidence for identical content.
- The Jest coverage stage is split into deterministic partitions. Each partition stores its test
  result and coverage data when it succeeds; a resumed invocation runs only missing or invalid
  partitions, then merges coverage before enforcing the global and per-file thresholds.
- Lint, important-CSS inventory, build, links, Playwright, and container validation remain explicit
  stages in the same ledger rather than ad hoc commands.
- `check:affected`, completion, and pre-push request a policy level from the ledger. They do not
  each define their own validation chain.
- A pass can be reused only with matching inputs, tool versions, environment, and present artifacts.
  A missing artifact, changed command, or failed stage forces a rerun.

Benefits:

- Coverage is the expensive unit today, so resumable partitions address the observed bottleneck.
- Identical work across worktrees reuses a pass instead of starting from a cold cache.
- Completion and push become fast receipt checks when the requested evidence already exists.
- Interrupted commands preserve trustworthy progress without claiming the entire gate passed.

Costs and risks:

- More implementation and tests than tuning the existing scripts.
- Partitioned coverage must be merged deterministically and checked against a fresh uncached
  full run in CI.
- Shared artifacts need explicit hashing, bounded retention, and no cross-repository reuse.
- Parallel partitions must be capped to avoid contention on shared machines.
- A ledger alone does not serialize concurrent work. A cache lock plus a shared heavy-job lease
  is required so two misses cannot start the same expensive process at once.

Verdict: recommended target architecture, introduced in small increments.

### 4. Single global agent-validation daemon

Run a long-lived local process that owns tests, claim state, caching, and scheduling for all
worktrees.

Benefits:

- One process can queue work and maximize hardware use.
- A user-facing UI or log can show progress consistently.

Costs and risks:

- Adds a persistent service, lifecycle management, stale sockets, version skew, and failure
  recovery that the repository does not need.
- It changes the browser project's lightweight developer tooling into an infrastructure product.

Verdict: reject. A command-line ledger can provide resumability without a daemon.

## Recommendation

Adopt option 3, but roll it out behind a narrow policy model rather than rebuilding all tooling
at once.

### Validation policy

Define one validation request with four explicit levels:

| Level | Trigger | Required evidence |
|---|---|---|
| `focus` | Active edit or small bug reproduction | changed-file lint plus nearest/direct tests |
| `affected` | Before a task handoff or commit | related Jest tests, registered contracts, build or focused browser checks for declared risk paths |
| `integration` | Branch completion or push | full Jest coverage, ratchet, build, links, and current required security checks |
| `release` | PR merge, release, or manual container verification | uncached CI gate plus container/browser checks |

Documentation-only proposals use `focus` and link validation. Claim metadata is not a source
input to `integration`, so marking a claim complete must not invalidate code evidence.

### Immediate changes

1. **Remove the Docker build from the default pre-push hook.** Keep it as a `release` command and
   retain the existing CI image build/security job. A local opt-in `check:container` can be used
   when Docker-specific behavior changed.
2. **Make `affected` a true focused loop.** Prefer directly changed/related tests. Add broad route
   suites only when a file is classified as a shared hotspot or the direct test set is empty.
   Keep current broad behavior for `src/platform/ui.js`, but only until route ownership or
   import-level reverse dependencies provide a smaller safe set.
   Discover Jest relationships only for application/test/tooling paths that participate in the
   Jest graph; inert proposal artifacts should not require Jest to be installed.
3. **Separate build-emitting Jest suites from coverage workers.** Run normal coverage as a
   deterministic serial or tightly bounded stage, then run build-output and version-build
   integration tests in a dedicated serialized stage. They still run on every integration gate;
   they do not multiply Parcel underneath a worker pool or repeat an already completed production
   build unless their distinct build inputs require it.
4. **Use memory-safe defaults, not host CPU count.** Integration coverage starts with one worker
   (or a small explicit cap verified by measurement). Focused suites may parallelize when they do
   not own a `build`, browser, or container process. Never infer safety from `os.availableParallelism`
   on a shared host.
5. **Make completion consume a receipt.** `agent:task complete` verifies an integration receipt
   for the current tree and toolchain. It reruns only if the receipt is missing, stale, or invalid.
6. **Report timing and interruptions explicitly.** Each stage prints start, elapsed time, cache
   state, and a distinct `FAILED`, `TIMED OUT`, or `INTERRUPTED` result. A timeout must identify
   the last completed partition. `SIGKILL` caused by resource pressure is reported as
   `RESOURCE-KILLED`, never as an assertion failure.
7. **Give every worktree its own browser server.** Derive a bounded local port from the worktree
   path or allocate a free port, and set local `reuseExistingServer` to false. If reusing is
   intentionally needed, verify the server's recorded repository path and branch content before use.

### Resource scheduling

Add a repository-wide single-flight lease for heavy validation. It is a lock file in the common
Git directory, not a daemon:

- A heavy lease covers Jest coverage, Parcel builds, Playwright, and Docker.
- The command records owner worktree, PID, task, stage, start time, and heartbeat.
- Another agent waits for a bounded period, reports the current owner, and then fails cleanly
  instead of piling another heavy process onto the machine.
- A stale lease is recoverable only after its PID is absent or the heartbeat has expired.
- Cache misses for the same content share one in-flight operation; a second caller waits and then
  consumes its receipt.
- A lost process releases its lease on normal teardown. If the OS kills it, the next invocation
  resumes only the unverified partitions.

Do not automatically retry an identical parallel run after `SIGKILL`. The fallback is one
serialized or narrower execution after acquiring the heavy lease, with completed partitions
preserved. If that also fails, stop and classify the environment rather than retrying until a
session timeout hides the distinction.

### Resumability changes

1. Introduce a gate cache version 2 in the common Git directory, scoped by repository, command,
   toolchain, platform, and input digest. Pair it with the common heavy-job lease.
2. Split Jest coverage into stable path-based partitions no larger than a target duration. Run
   `focus` and `affected` as single unpartitioned commands; partition only integration coverage.
3. Store each partition's exit status, duration, Istanbul coverage JSON digest, and output.
   Reuse only complete, hashed artifacts.
4. Merge partition coverage, then run global and per-file ratchets. CI performs one uncached
   non-partitioned run initially, compares totals, and retires the implementation only if the
   totals or suite membership diverge.
5. Store build smoke output separately from ordinary Jest coverage. A production build receipt is
   consumed by build-output assertions when their inputs match; version-labelled build assertions
   use a separately keyed build receipt.
6. Bound the shared cache by age and byte size, and never cache provider credentials, browser
   profiles, backup files, screenshots with personal activity data, or arbitrary command output.

### Claim changes

Claims should coordinate writes, not become another integration gate.

1. Add `agent:task doctor` for stale branches, completed-but-unreleased claims, duplicate IDs,
   and actual path overlaps. It should be observable and repairable; a hard global failure should
   occur only in `create` for a real conflict with the candidate.
2. Validate the candidate claim against a compact active-claim index instead of loading every
   historical completed claim and scanning every branch tree on every command.
3. Release claims from an explicit merged/abandoned state or an expired active lease. Lease expiry
   must never delete or overwrite a worktree; it only removes the branch from future overlap
   exclusion after a visible warning.
4. Allow a documented `coordination: none` mode for low-risk paths whose edits cannot overlap,
   such as a new proposal folder. Shared files such as `AGENTS.md`,
   `doc/repository-ai-audit.md`, routing manifests, and gate configuration remain claim-required.
5. Add a registry entry for an active proposal only after ownership is available. The current
   `ai-friendly-modular-monolith` claim owns `doc/repository-ai-audit.md`, so this proposal does
   not overwrite that shared record.

## Proposed implementation sequence

### Phase 1: policy and measurement

- Add elapsed-time fields and final JSON receipts to the existing gate.
- Report selected test suites and estimated scope in `check:affected -- --dry-run`.
- Add `focus`, `affected`, `integration`, and `release` npm entry points.
- Remove the implicit Docker build from pre-push; leave CI and an explicit release command.
- Add a claim index and read-only `doctor` command.
- Tag build-emitting Jest suites and run them after ordinary coverage under the heavy lease.
- Give Playwright a worktree-specific server port with no implicit server reuse.

Acceptance target: a documentation proposal runs only link validation; a representative shared UI
change reports the exact focused/affected/integration sets before execution, and a second
worktree cannot start Parcel, full coverage, Playwright, or Docker while another heavy stage owns
the lease.

### Phase 2: shared receipts

- Store gate receipts and immutable artifacts in the common Git directory.
- Reuse stage passes across worktrees after input and artifact verification.
- Make completion and pre-push validate the receipt first, then run only missing stages.
- Add retention and corruption-recovery tests.
- Reuse build artifacts for dependent build-output assertions without rerunning Parcel.

Acceptance target: two worktrees with identical source inputs reuse the same integration coverage
receipt, and changing one source file invalidates only the expected stages.

### Phase 3: partitioned coverage

- Add deterministic Jest partitions and per-partition coverage output.
- Persist successful partitions and merge only for the threshold checks.
- Compare partitioned and uncached CI totals until the equivalence test is trusted.
- Enable bounded parallelism only inside a heavy lease and only for partitions that do not spawn
  browser, Parcel, or container subprocesses.

Acceptance target: interrupting coverage after one successful partition resumes with that
partition marked cached; a fresh CI run remains equivalent and authoritative.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| A stale receipt masks a real failure | Include command, source, config, lockfile, Node, npm, platform, and artifact hashes; missing or unreadable cache is a miss |
| Partition merge changes coverage totals | Dual-run in CI during migration and compare file membership and raw totals |
| Shared cache consumes too much disk | Content-addressed files, LRU/age cleanup, and a configurable byte cap |
| Parallel tests become flaky | Start integration coverage serially and keep browser, Parcel, and container suites in an exclusive heavy stage |
| Stale heavy-job lease blocks work | Record PID, heartbeat, stage and owner; recover only after a verified stale lease, never by deleting an active lock automatically |
| One worktree tests another worktree's server | Allocate a unique port and verify repository identity before any server reuse |
| Removing local Docker push work hides release breakage | CI remains required; the explicit `check:container` is mandatory for container/runtime changes |
| Claim leases release active work | Lease expiry only affects coordination; it never deletes or modifies the worktree and prints a visible warning |

## Re-runnable evidence

Run from the repository root:

```sh
node proposals/agent-validation-throughput/measure.mjs
```

To inspect a populated per-worktree gate cache from another checkout:

```sh
TMW_GATE_CACHE_REPO=/path/to/checkout \
  node proposals/agent-validation-throughput/measure.mjs
```

The probe is read-only. It reports gate-stage durations, the representative UI affected-check
plan, active-claim overlap counts, Jest suites that launch Parcel, and whether Playwright is
configured to reuse a fixed local port.

## Decision

Approve option 3 with the immediate phase-1 changes first. This proposal addresses the reported
`SIGKILL` and connection-refused events only if the resumable ledger is paired with serialized
heavy stages, a common heavy-job lease, unique browser servers, and reuse of successful build and
coverage receipts. Removing reruns without resource scheduling would leave the actual OOM cause
in place; adding caching without partitioning would still lose completed coverage on interruption.

Implemented on `docs/agent-validation-throughput` as a deliberately small first increment:
ordinary coverage is serial, build-emitting tests use a separate serialized stage, and
cross-worktree receipts restore immutable coverage and build artifacts. Full per-test resumability
remains a follow-up because multiple Jest process startups would increase total duration on the
current suite. `npm run check:prepush:fresh` and CI remain uncached.
