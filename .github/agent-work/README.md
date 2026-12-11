# Agent Work Claims

This directory contains branch-local claims used by `npm run agent:task`.

Each task claim:

- names one task branch and one isolated Git worktree;
- declares literal owned and read-only repository paths;
- records route IDs, dependencies, acceptance criteria and development checks;
- becomes non-conflicting only after `npm run agent:task -- complete --id <task-id>`.

Use `plan` before `create` to inspect the generated claim. The pre-commit hook rejects direct
commits on `master`/`main`, staged files outside `ownedPaths`, and visual snapshot updates
without a staged `src/` UI change.

```sh
npm run agent:task -- plan \
  --id analysis-eddington-unavailable \
  --title "Preserve unavailable Eddington input" \
  --route analysis-reports \
  --owned src/analysis/eddington.js test/analysis/eddington.test.js
```

Then create the branch/worktree or inspect active claims:

```sh
npm run agent:task -- create --id ... --title ... --route ... --owned ...
npm run agent:task -- list
npm run agent:task -- check
```

Owned paths are intentionally restricted to literal files or directories in claim version 1.
Globs are not accepted because overlap must be deterministic. A completed claim remains as a
branch-local audit record and no longer blocks another task. Completion is a hard gate: the worktree must be clean, contain a commit after the recorded base,
include the current `master`, and have a valid `npm run check:prepush` receipt for the current
inputs and toolchain. The command restores matching shared artifacts or reruns only missing
stages. The final completion commit may change only the claim file.

Use `npm run agent:task -- doctor` to inspect active, completed, released and overlapping claims.
Released claims are diagnostic records and never participate as active conflict candidates.

Install the repository hooks after cloning:

```sh
npm run hooks:install
```
