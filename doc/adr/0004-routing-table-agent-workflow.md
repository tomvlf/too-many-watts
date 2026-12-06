# 0004: Routing-table agent workflow with claim-scoped worktrees

Status: Accepted (retroactive record of an already-settled decision)

## Context

Too Many Watts is developed by multiple specialised agents (dispatcher,
architect, app-engineer, security, devops, reviewer) that may work in
parallel on the same repository. Two failure modes shaped the current
machinery: agents picking inconsistent roles or instructions for similar
tasks, and parallel agents editing the same files (shared routes,
configuration, contract files) and destroying each other's work. The
repository therefore keeps a machine-readable routing manifest
(`.github/agents/routing.json`), a task-claim system
(`scripts/agent-task.mjs`, claims under `.github/agent-work/claims/`), a
scope guard (`scripts/agent-guard.mjs`) wired into pre-commit, and
`AGENTS.md` as the entry point that documents the workflow hygiene.

## Decision

Task routing is table-driven. Every task is scored against the signals,
paths and tests of `.github/agents/routing.json` by `npm run route`
(`scripts/agent-route.mjs`), which picks the role agent, skills,
instruction files and nearest tests deterministically. The manifest is a
contract: `test/agentic/routing.test.js` fails when a referenced agent,
skill, instruction, doc, test or path does not exist, so the table cannot
drift from disk.

Every task works on its own branch and isolated Git worktree, created with
`npm run agent:task -- create` and recorded as a claim JSON with literal
owned paths. The pre-commit guard blocks direct commits to `master`/`main`
and any staged file outside the active claim's owned paths; shared route,
configuration and contract files are serialized through one coordinator
instead of being claimed ad hoc. Completion (`npm run agent:task --
complete`) requires a clean committed worktree, a branch based on current
`master`, and a successful `npm run check:prepush` integration gate.
`doc/repository-ai-audit.md` keeps the human-readable in-flight registry.

## Consequences

- Agent and skill selection is reproducible: the same task text routes the
  same way every time, and the manifest can only change through a commit
  that the contract test validates.
- Parallel work is safe by construction: owned paths are literal files or
  directories, overlap is checked before editing (`npm run agent:task --
  check`), and the guard makes scope violations fail at commit time
  instead of at merge time.
- The full integration gate runs per completed claim, so finished branches
  carry their own verification evidence, not just the frequent focused
  `npm run check:affected` loop.
- Claim discipline has real cost: worktrees must be rebased when `master`
  moves before completion, and the registry in
  `doc/repository-ai-audit.md` must be maintained by hand as the audit
  layer.
- AGENTS.md is load-bearing documentation: agents that skip it pick the
  wrong role or claim the wrong scope, so `AGENTS.md` itself stays under
  required reading and the agentic tests pin its references.

## Alternatives considered

- **Free-form prompting with the whole repository as context.** Rejected:
  role selection would vary run to run, agents would re-read everything
  per task, and nothing would keep instructions and skills consistent
  between tasks.
- **A single coordinator agent serializing all tasks.** Rejected: it turns
  parallel development into a queue and makes the coordinator a
  bottleneck and single point of failure; the claim system lets agents
  coordinate through files instead of through one another.
- **Convention-only ownership ("stay in your area") without tooling.**
  Rejected: unenforceable conventions drift under pressure; the guard and
  the claim JSON make scope a machine check, not a promise.
- **Shared-checkout feature branches without worktrees.** Rejected: a
  dirty `master` or a checkout shared with another agent invites lost
  work, and `npm ci`/build state cannot be trusted across tasks; isolated
  worktrees give each claim its own dependency and build state.
- **Self-reported scope (agents declaring what they touched).** Rejected:
  unverifiable. The staged-file guard compares what is committed against
  the claim, so the record and the reality cannot diverge silently.
