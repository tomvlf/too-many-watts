---
applyTo: "**/{test/**/*.js,*.spec.js,*.test.js,playwright.config.js,jest.config.js}"
description: Too Many Watts test strategy and assertion standards
---

# Too Many Watts Testing Standards

## Test Layers

- Unit and pure behavior tests: Jest/jsdom or Node for model, Coach, protocol, parser, and utility logic.
- Integration tests: fake IndexedDB and controlled browser state for storage, UI, provider, and service interactions.
- Component and route tests: jsdom for existing platform/rendering behavior.
- End-to-end tests: Playwright only for critical real-browser journeys and responsive behavior.
- Hardware tests: separate evidence for real Bluetooth/ANT+/trainer compatibility; mocks are not device proof.

## Assertions

- Assert observable outcomes and state transitions, not implementation-only calls.
- Use fake timers and fake IndexedDB instead of real waits or a athlete's browser profile.
- Explicitly test unavailable versus zero values.
- Test save failure, partial restore, retry, discard, and provider-sync consequences.
- Preserve transaction and recovery semantics.

## Running Tests

- A worker's normal loop is `npm run check:affected -- --dry-run` followed by
  `npm run check:affected`.
- Nearest test: `npm test -- --runInBand test/platform/ride.test.js`
- Name filter: `npm test -- --runInBand test/platform/ride.test.js -t "test name"`
- Related area: `npm test -- --runInBand test/coaching test/platform`
- Full suite: `npm test -- --runInBand` (diagnostic only; not a task-completion step)
- Focused tests, full coverage, build integration tests, Parcel builds and Playwright run through a
  common heavy-validation lease. Concurrent worktrees wait instead of multiplying memory use.
- Coverage: `npm run test:coverage` runs ordinary suites serially.
- Build integration: `npm run test:build` runs the build-emitting Jest suites separately and
  serially, before the normal Parcel build.
- Integration gate: `npm run check:prepush` (stage-cached; `npm run check:prepush:fresh` forces a
  full run). This is the standard task-completion check: it combines ordinary coverage, serialized
  build tests, the coverage ratchet, build and links. Receipts are stored in the common Git
  directory and reused across worktrees only when inputs, toolchain and output artifacts match.
- Browser: `npm run test:e2e` uses one worker and a worktree-specific port.
- Build: `npm run build`
- Optional container validation: `npm run check:container` (CI remains the uncached release gate).

## Quality Gates

- Coverage thresholds are global and must not fall below statements 68%, branches 68%, functions 65%, or lines 69%.
- The affected-check planner accelerates development; it is not a coverage or release gate.
- Skipped tests are documented limitations, not passing coverage.
- Security, CSP, PWA, backup, Docker, and service-worker changes require a build or runtime smoke check.
- A browser-only unit test is not sufficient for real Bluetooth, provider, mobile viewport, or HTTPS behavior.

