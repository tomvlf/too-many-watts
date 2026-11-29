# Timezone-stable tests and CI

Status: accepted (implemented on branch `fix/tz-stable-ci`: TZ pinned to UTC in `test/jest-global-setup.js` unless already set, a date-boundary Jest leg under `Pacific/Kiritimati` and `America/New_York` in the `quality` job, and a `today()` boundary contract test in `test/platform/format.test.js`)

## Context

Two CI failures on 2026-11-29 had different root causes, both worth preventing:

1. Dependabot's semver-major bump of `@babel/core` 7 -> 8 broke Parcel and the Jest gate
   (fixed by `fix/pin-babel-7`, PR #37: pin `@babel/*` to `^7` and ignore `@babel/*` majors
   in `.github/dependabot.yml`).
2. `test/platform/dashboard-home.test.js` failed only on UTC runners (fixed by
   `fix/dashboard-home-test-tz`): the profile-less scenario built its plan week from
   `today({profile})` (Europe/Paris) while the app falls back to the system timezone for
   `today` when there is no profile. Between 23:00 and 00:00 UTC the Paris date is already
   the next day, so the plan week never contained the app's "today" and zero goal bars
   rendered. Local runs in Europe/Brussels passed, which is why it slipped through.

The general class: tests that depend on "today" are only as deterministic as the process
timezone and wall clock of the machine running them.

## Options

| Option | What | Trade-offs |
|---|---|---|
| A. Multi-TZ CI leg | Run the Jest suite a second time in the `quality` job with an extreme timezone, e.g. `TZ=Pacific/Kiritimati npx jest --silent` (UTC+14) next to the default UTC run | Catches date-boundary bugs at any hour; ~30 s extra per run; no code changes. Needs `npm ci` already done in the job, which it is |
| B. Pin the clock in tests | Set `process.env.TZ = 'UTC'` in `test/jest-setup.js` and use `jest.useFakeTimers().setSystemTime(...)` in tests that exercise "today", instead of relying on the real clock | Makes local runs match CI; tests become hour-independent. Requires discipline: every "today" test must pin the time, and `today({profile})` vs `today({})` must not be mixed within one scenario (the actual bug) |
| C. Single clock gateway + contract test | All production code already funnels through `today(data)` in `src/platform/format.js`; add a unit test that pins `today()` behavior at a 23:30 UTC boundary for both the profile-timezone path and the system-timezone fallback | Documents the contract; does not by itself catch future tests that mix the two paths |
| D. Require green CI before merge | Branch protection on `master` requiring the `quality`/`browser-e2e` checks, applied to dependabot PRs too | Process-level backstop for both failure classes; no runner cost. The Babel 8 bump merged while its PR was red |

## Recommendation

A + B + D, with C as documentation:

- **A** is the highest-value, lowest-cost guard: one extra line in the `quality` job
  (`TZ=Pacific/Kiritimati npx jest --silent --coverage=false`) catches the whole class of
  timezone-dependent tests no matter when CI runs.
- **B** makes individual tests reproducible locally at any hour; add the boundary unit test
  from **C** to `test/platform/format.test.js` so the fallback contract is explicit.
- **D** prevents merging known-red dependency bumps; the `@babel/*` major ignore rule stays
  as the targeted mitigation.

## Status

Proposed. Not implemented; nothing here is wired into `src/` or CI yet.
