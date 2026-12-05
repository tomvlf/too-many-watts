# Agent Gate Overhead

Status: accepted (implemented on `chore/agent-gate-overhead`)

## Context

A small agent change costs a minute of implementation and then a long fixed verification
block: `npm run check:prepush` ran full lint, the `!important` inventory, the whole Jest
suite under coverage with `--runInBand`, the coverage ratchet, the Parcel build, and the
internal link check, on every commit request. Any late failure re-ran the entire block.

## Problem

The gate cost is fixed, not proportional to the change: a one-line fix pays the same as a
feature branch, and a single lint error found at the end costs a second full run. With no
per-stage memory, retries dominate wall-clock time.

## Measurements

Measured in the task worktree on a 20-core Linux machine (see `measure.sh`):

| Stage | Before (in-band coverage, cold Jest cache) | After (parallel, fresh gate) |
|---|---|---|
| lint | 2.0s | 2.3s (first run, then served by the eslint cache) |
| check:important | <0.1s | 0.1s |
| test:coverage | 106s | 60.8s (bounded by the slowest suite, ~40s) |
| check:ratchet | <0.1s | 0.1s |
| build | 5s | 4.3s (warm `.parcel-cache` in both) |
| check:links | <0.1s | 0.1s |
| **Total** | **~113s** | **~68s** |

A second fresh run with warm eslint/parcel caches measured lint 0.3s, coverage 53.5s,
build 2.0s, total ~56s. A retry after a failed stage (only the failed stage's inputs
changed) measured 0.6s for the whole gate.

Retry behavior after a failed stage is the larger win: with the stage cache, only stages
whose inputs changed re-run. A re-run after fixing one lint error costs seconds, not the
full gate. On machines with fewer cores the in-band-to-parallel coverage gap grows.

## Options Considered

1. **Parallel coverage** (accepted): drop `--runInBand` from the coverage stage. CI already
   ran `npm run test:coverage` without it, so parallel coverage was proven. Trade-off:
   higher peak memory on small machines; acceptable because CI does the same.
2. **Stage-cached gate** (accepted): `scripts/gate.mjs` runs the same six npm stages but
   caches each pass against the SHA-256 of everything the stage consumes (plus existence of
   the artifacts it produces). Unchanged inputs cannot produce a different result, so a
   cached pass is valid. `check:prepush:fresh` forces a full run. Trade-off: a cached pass
   reflects the machine that produced it; environment-dependent flakes are not re-detected
   until inputs change. The cache is per-worktree, git-ignored, and CI never uses it.
3. **eslint cache** (accepted): `--cache --cache-strategy content` with the cache under
   `.cache/eslint.cache`. Content strategy stays correct across git checkouts and worktree
   switches where mtimes change.
4. **Tiered commit policy** (accepted): commits gate on the fast, claim-scoped
   `npm run check:affected`; the full gate stays at push and completion time (pre-push
   hook, `npm run agent:task -- complete`) and CI repeats it uncached on pull requests and
   `master`. Trade-off: a commit can land locally that the full gate would have rejected;
   the rejection arrives at push time instead. Accepted because CI runs the identical
   quality job (`.github/workflows/publish-image.yml`, `quality` job) on PRs and `master`.
5. **New CI workflow** (rejected): the existing `quality` job in
   `publish-image.yml` already runs lint, coverage, the ratchet, the build, and the link
   check on `pull_request` (to `master`) and `push` (to `master`). A second workflow would
   only duplicate it.

## Recommendation

Implemented: options 1-4. `npm run check:prepush` is now the stage-cached gate; a full
uncached run remains available as `npm run check:prepush:fresh`.

## Known Limitations

- The gate cache trusts content-identical inputs; it does not re-detect environment
  flakiness (dependency installs are covered because `package-lock.json` is a stage input).
- `check:important` inventories `base.css`, `platform.css`, and `cyberpunk.css` only;
  `schemes.css` still carries one `!important` outside that ratchet. Pre-existing; not
  changed here.
- The pre-push hook's local Docker build is unchanged and remains the slowest pre-push
  step where Docker is available.
