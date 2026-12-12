# AI-friendly modular monolith

**Status: proposed**

## Context

Too Many Watts already has useful domain boundaries. Coach logic, workouts, ride
recording, activity analysis, device protocols, FIT handling and provider
integration are separate areas with focused tests. The repository also has
centralized event names, documented routing areas and an affected-check planner
that help a coding agent find relevant files.

The current boundaries are still mostly conventions rather than enforceable
architecture:

- Domain behavior, browser persistence and UI-facing models are mixed in large
  files such as `src/models/models.js` and `src/platform/ui.js`.
- `src/db.js` holds one global live-state object for several domains.
- A feature's files are grouped by technical role (`platform`, `views`, `models`,
  `storage`) rather than by bounded context.
- Cross-context dependencies are discovered by reading imports and event handlers.
  They are not declared by a context contract or blocked by a boundary check.
- The global `xf` bus is traceable and useful, but it currently coordinates
  operations as well as announcements between UI and domain areas.
- Coach planning has a domain module and service, but storage, provider updates
  and application workflows are still part of the same service area.
- The module map currently lists 216 source JavaScript modules and 179 test files.
  That is large enough that an agent should not need to infer ownership from the
  entire tree.

The product is not live. Backward compatibility with existing IndexedDB
databases, local-storage keys, backup JSON, or internal module paths is not a
requirement for this redesign. A clean browser install and database reset are
acceptable at cutover.

This changes the trade-off: preserving the current shape and old data schemas is
not a reason to retain accidental coupling. The redesign can replace internal
contracts and persistent structures, but it should still preserve the browser-
only product, training rules, units, missing-data semantics and low-power-device
constraints.

## Problem

AI-assisted development is most reliable when an agent can answer these
questions from a small, explicit area of the repository:

1. Which context owns the behavior?
2. Which public operation performs the change?
3. Which invariants must remain true?
4. Which adapter persists or translates the data?
5. Which tests verify the operation?
6. Which contexts are allowed to depend on it?

The current repository answers many of these questions through documentation
and experience, but not through the module structure itself. The desired
architecture should reduce inferred coupling, limit the files an agent must
inspect, and make invalid dependency directions fail automatically.

## Goals

- Use a feature-oriented modular monolith, not microservices or a multi-package
  application.
- Give each business capability a bounded context with an explicit public API.
- Keep domain calculations testable without a DOM, IndexedDB or sensor hardware.
- Keep browser, storage and provider concerns behind adapters.
- Make ownership and allowed dependencies machine-checkable.
- Keep one browser application and one production bundle model.
- Preserve lightweight Parcel ES modules and lazy loading for heavy features.
- Keep the global event bus for integration announcements, not as a substitute
  for commands and queries inside one context.
- Let each context own its state instead of mutating one application-wide `db`.
- Allow a clean IndexedDB and backup-format redesign because the product is
  pre-launch.
- Preserve scientific/domain behavior deliberately rather than rewriting it
  incidentally during file moves.

## Non-goals

- Adding an account server or moving Coach, ride, or analysis logic off the
  browser.
- Splitting the application into deployable microservices.
- Introducing a framework or TypeScript as part of this proposal.
- Rewriting training science, device protocols, FIT encoding, or units.
- Requiring DDD classes, repositories and aggregates in every module.
- Treating all dependencies as forbidden or all direct function calls as bad.
- Changing unrelated visual design.

## Options

### Option A: Harden the current structure

Keep the current technical directories, but add ownership metadata, more
contract tests, smaller modules and clearer documentation.

Trade-offs:

- Lowest implementation risk and smallest initial diff.
- Keeps existing storage and event architecture largely unchanged.
- Does not solve cross-context state and technical-role coupling at the root.
- Agents still need to inspect `models`, `platform`, `storage`, `views` and
  `db.js` for a single feature.
- Ownership remains advisory unless additional lint rules forbid deep imports.

### Option B: Feature-oriented modular monolith with vertical slices

Organize the code by bounded context. Each context exposes commands, queries and
domain contracts while owning its domain, application logic, adapters and UI.
Context relationships are explicit and checked.

Trade-offs:

- Makes ownership visible in the folder structure.
- Lets an agent work within a small, testable slice.
- Supports DDD concepts selectively without requiring tactical DDD ceremony.
- Requires a significant move and a new composition root.
- Requires replacing or deleting the global live-state and storage ownership
  model.
- Boundary rules must be maintained or the structure will drift.

### Option C: Strict tactical DDD and layered architecture

Introduce domain entities, value objects, aggregate roots, repositories, domain
services and separate ports/adapters for every capability.

Trade-offs:

- Produces very explicit domain concepts and dependency inversion.
- Maximizes new abstractions, mapping code and constructor wiring.
- Encourages architecture work that may not match the browser application's
  practical needs.
- Adds object and serialization complexity on low-power devices.
- Offers limited extra value over Option B for simple settings, formatting and
  protocol code.

### Option D: Micro-frontends or deployable packages

Split routes and domains into separately built and deployed applications or
packages.

Trade-offs:

- Strong physical isolation and independently versioned contracts.
- Adds bundle, authentication, deployment, cache and cross-application state
  coordination that the browser-only product does not currently need.
- Makes offline behavior, PWA updates and shared device control more complex.
- Poor fit for a single athlete using one live ride state.

## Recommendation

Adopt **Option B** as a DDD-aligned modular monolith.

The design should use bounded contexts and vertical slices, but only the
tactical DDD concepts justified by each domain. Plain data records and pure
functions remain the default. Classes are appropriate for resources with a real
lifecycle, such as a device connection or worker client; they are not required
for profiles, goals or plan DTOs.

### Target contexts

| Context | Owns | Current inputs |
|---|---|---|
| `athlete` | Profile, units, thresholds, preferences, goals at an athlete level | Settings model logic and related storage |
| `workouts` | Workout recipes, ZWO import/export, library and editor operations | `src/workouts/`, editor and workout model slices |
| `coaching` | Normalized history, state snapshots, plans, revisions, adaptation and daily recommendations | `src/coaching/` |
| `ride` | Workout playback, timer, live readings, laps and recoverable in-progress session | `src/watch.js`, `src/timer.js`, `src/gps.js`, ride platform logic |
| `activities` | Completed recordings, FIT/course codecs, save/discard, activity details and imported history | `src/activity/`, `src/fit/`, activity storage and model slices |
| `analysis` | Power curve, load, best efforts, segments, heatmaps and derived caches | `src/analysis/` and analysis views |
| `devices` | Bluetooth, ANT+, sensor decoding, connection state and trainer commands | `src/ble/`, `src/ant/` and connection UI |
| `integrations` | Intervals.icu and archive import/export integrations | `src/models/intervals*.js`, Strava import modules |
| `shell` | Startup, routes, navigation, page composition and theme application | `src/platform/start.js`, router and route composition |

Some transport and codec modules may sit in an infrastructure adapter rather
than a business context. The ownership decision is based on who defines the
meaning of the data: for example, BLE byte decoding belongs to `devices`, while
convert-to-activity semantics belong to `activities`.

### Proposed source shape

```text
src/
  app/
    bootstrap.js
    composition-root.js
    router.js
    routes/
    public-events.js
  contexts/
    athlete/
      domain/
      application/
      adapters/
      ui/
      index.js
      README.md
      tests.js
    workouts/
    coaching/
    ride/
    activities/
    analysis/
    devices/
    integrations/
  infrastructure/
    indexeddb/
    local-files/
    workers/
    pwa/
  shared/
    dates/
    units/
    validation/
    ui/
  index.html
  index.js
```

`domain/` contains vocabulary, pure rules and invariants. `application/`
contains commands and queries that coordinate domain rules. `adapters/`
implements browser storage, providers, devices, files and workers. `ui/`
contains context-owned view components and presentation models.

The shown `tests.js` is a manifest, not a single test file. A context's tests
remain mirrored under `test/contexts/<context>/` and are referenced from its
manifest.

### Public context contract

Every context exposes one small public entry point:

```js
export const coaching = {
    commands: {
        createPlan,
        importActivities,
        recordFeedback,
        adaptPlan,
    },
    queries: {
        getPlan,
        getTodayRecommendation,
        getStateSummary,
    },
    events: COACH_EVENTS,
};
```

Only `src/contexts/coaching/index.js` may be imported by another context or by
the app composition root. A deep import such as
`src/contexts/coaching/domain/planner.js` is rejected outside `coaching`.

Commands return explicit results. They throw or return typed failure objects for
domain and adapter failures; persistence failures are never converted into an
empty successful result. Queries return a stable read model and never perform
writes.

### Dependency rules

```mermaid
flowchart LR
    UI[App and context UI] --> Commands[Application commands and queries]
    Commands --> Domain[Context domain]
    Commands --> Ports[Context ports]
    Adapters[Browser and protocol adapters] --> Ports
    Root[Composition root] --> Adapters
    Root --> Commands
```

The enforceable rules are:

1. `domain` may import only the shared kernel and other files in its own
   context.
2. `application` may depend on its own domain, its own ports and another
   context's public contract.
3. `adapters` may depend on infrastructure, application ports and the owning
   context's domain, but not on another context's adapters.
4. `ui` may use its context's commands and queries plus shared presentation
   helpers. It may not write IndexedDB or contact a provider directly.
5. `shared` and `infrastructure` may not import a business context.
6. One context may publish integration events; another context may react to
   them only through its application layer.
7. The composition root is the one place that wires concrete adapters to
   commands.

The `xf` event bus remains the browser integration mechanism. Its events become
facts such as `ride:finished` or `activity:saved`; calls inside one context use
direct command functions so that the main business path remains visible in
source.

### State ownership

Delete the idea that `src/db.js` is the shared owner of all live application
state. Each stateful context exposes a small store with:

- a read-only snapshot;
- explicit mutation commands;
- named change notifications;
- disposal for subscriptions, timers and workers;
- an adapter boundary for persistence.

The shell may keep route and layout state. The ride context owns live readings,
timer status and session state. Coaching owns plan and recommendation state.
Activities own completed-record lists and save status.

This does not require Redux-style reducers or a new reactivity library. The
existing `xf` mechanism can publish each context's change event, but a screen
must subscribe to that context instead of observing unrelated top-level `db`
fields.

### Storage and backup redesign

Because existing data does not need to survive, use the restructuring to make
ownership explicit rather than preserving the current two-database split and
historical names.

Recommended durable layout:

```text
IndexedDB: too-many-watts
  athlete
  workouts
  activities
  coaching
  analysis-cache
  ride-recovery
  segments
  integration-state
  backup-snapshots
```

Every object store has one owning context. A context adapter exposes checked
read/write operations; no UI component opens IndexedDB directly. Transactions
that span stores are declared by an application workflow in the composition
layer rather than by unrelated event handlers.

The initial implementation may start database version 1 and backup version 3.
It deletes or ignores legacy names instead of migration. This explicitly
supersedes the old-database and version-2-backup assumptions if this proposal
is accepted; no dual-read or dual-write period is required.

Backup remains a versioned, validated JSON document. Its top-level sections
match public context snapshots, not internal object-store details. Derived
caches remain excluded or rebuildable. Restore still reports partial
per-context results and never silently converts a failure to empty data.

### Machine-readable ownership

Add one context manifest per bounded context. It should include:

- public entry point;
- owned source paths;
- owned test paths;
- allowed context dependencies;
- published events;
- persisted stores;
- startup mode (`eager` or `lazy`);
- hot-path or memory notes;
- nearest validation commands.

The current routing manifest and agent instructions should be generated or
validated from these manifests where practical. A script and Jest contract test
should enforce:

- no missing public entry point;
- no cross-context deep imports;
- no cycles between contexts;
- no undeclared event names;
- no undeclared object-store ownership;
- no orphaned tests for removed modules;
- no context marked lazy and eagerly imported by the shell.

Each context also gets a short README with the vocabulary, invariants, public
operations and test entry points. This is a bounded source of truth for an AI
agent, not a second implementation.

## Proposed implementation

The changes should land as a sequence of green branches rather than one
unreviewable rename.

### Phase 0: baseline and architecture decision

- Capture startup, bundle, PWA, ride-update and representative analysis
  performance baselines.
- Inventory cross-module and event dependencies with a generated report.
- Accept an ADR defining contexts, public APIs, dependency rules and the
  pre-launch storage reset.
- Freeze domain behavior with characterization tests for the Coach, ride
  recording, workout conversion, FIT and backup workflows.

Exit gate: current behavior is characterized and performance budgets are
recorded.

### Phase 1: add the boundary without moving behavior

- Add the context manifests and public-context import rule.
- Add a dependency and storage-ownership check.
- Map every existing module to a target context.
- Add the route-to-context handoff to agent routing.
- Keep the application behavior unchanged.

Exit gate: the new checks pass on a complete manifest of the current modules.

### Phase 2: extract the application and pure domain slices

- Create `app/composition-root.js`.
- Move shared date, unit and validation primitives into the shared kernel.
- Split pure domain code first: coaching calculations, workout recipes,
  normalizer and analysis functions.
- Replace direct storage and UI dependencies in those functions with explicit
  inputs and results.
- Keep an adapter facade so the existing UI can run while the move completes.

Exit gate: the pure domains have no DOM, browser-storage or device imports, and
their focused tests run independently.

### Phase 3: establish the first complete contexts

Migrate `workouts`, `coaching`, and `analysis` as complete vertical slices:

- context-owned commands and queries;
- adapters for storage, files or providers;
- context-owned presentation models;
- context integration events;
- a public `index.js`;
- mirrored tests.

These areas provide the best first proof because they already have strong domain
separation and substantial test coverage.

Exit gate: migrated routes work without importing from the old domain locations.

### Phase 4: migrate live state and persistence

- Split `ride`, `activities`, `athlete`, `devices` and `integrations`.
- Retire the application-wide `db` owner.
- Create context stores for live state.
- Add the new IndexedDB database and checked context adapters.
- Introduce backup version 3 from public context snapshots.
- Keep PWA caches independent of training-data storage.

Exit gate: no durable write is issued from UI or platform composition code, and
all context stores have disposal paths for subscriptions, timers and workers.

### Phase 5: cut over and delete

- Reset local data deliberately with a clear development/reset action.
- Switch routes to the new composition root and public context APIs.
- Remove compatibility facades and old module locations.
- Regenerate the module map, routing table, test map and documentation.
- Delete obsolete local-storage, database and backup code.

Exit gate: there is one implementation of each workflow, one persistence model,
and no legacy adapter remains only for compatibility.

### Phase 6: AI workflow hardening

- Make context manifests feed the agent router and affected-check planner.
- Add task claim checks for context ownership, not only literal file paths.
- Add focused context commands for tests and architecture checks.
- Record any context-specific safe refactoring and performance constraints in
  its README and agent skill.

Exit gate: a representative change in each context has a single recommended
source owner, nearest tests and a generated affected check.

## Acceptance criteria

The architecture is complete only when all of the following are true:

1. Every migrated domain operation belongs to one bounded context.
2. No context deep-imports another context.
3. No infrastructure or shared module imports a business context.
4. Each context exposes documented commands, queries, events and persistence
   ownership from one public entry point.
5. The application has no global domain-state owner equivalent to the current
   `db`; global shell state is limited to routes, composition and display mode.
6. UI modules do not open IndexedDB, access provider credentials or decode
   device bytes.
7. Domain calculations required for an operation run in Node-only tests without
   DOM, storage or hardware setup.
8. Every durable store has exactly one owning context in the manifest.
9. The new database and backup format contain validated, explicit errors and
   no silent empty-success fallback.
10. The existing critical flows remain green:
    start, settings, workout selection, ride, pause/resume, finish/save,
    discard, activity details, Coach setup, plan adaptation, backup, offline
    launch, Bluetooth simulation and Intervals.icu simulation.
11. The boundary, event-contract, migration-layout, link, test, build and
    browser-E2E gates pass.
12. Page startup and ride hot paths remain within the Phase 0 performance
    budgets; heavy contexts are lazy-loaded.
13. The module manifest can identify a representative feature's owner and
    nearest tests without a repository-wide search.
14. The old database, backup and module-path compatibility layers are removed
    after cutover; no dual implementation remains.

## AI-development impact

The expected benefit is not that an AI model understands DDD terminology. The
benefit is that the repository supplies smaller, more deterministic tasks:

- a context manifest limits the relevant search space;
- a public API reduces the need to understand internal modules;
- boundary checks prevent a plausible but invalid import;
- pure domain tests provide fast feedback without browser setup;
- storage and protocol adapters isolate nondeterministic behavior;
- context READMEs carry vocabulary and invariants close to the code;
- the agent router and affected checks can choose one context and its tests;
- a final architecture check catches accidental cross-context coupling.

This design should also improve human maintenance, onboarding and review. The
AI benefit is a measurable consequence of clear ownership, not a separate
architecture for automated contributors.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| A large move introduces behavior regressions | Characterization tests, small phases and complete vertical-slice cutovers |
| Contexts split too finely and recreate technical fragmentation | Start with the nine contexts above and split only where ownership or dependency pressure is demonstrated |
| A context becomes a renamed global monolith | Keep public entry points small, enforce dependency direction and split large workflows by use case |
| The new storage model loses data in development | The pre-launch clean reset is explicit; export test fixtures and repeatable seed data, not legacy migration |
| Domain science changes during the move | Move pure calculations unchanged first; compare outputs and prohibit unrelated formula edits |
| Performance regresses from eager imports or mapping layers | Capture baselines, lazy-load heavy contexts, avoid generic mappers and profile low-power startup/ride paths |
| Manifests drift from source | Generate what can be generated and validate the rest in Jest and the integration gate |
| Event boundaries become a second dependency graph | Use events for cross-context facts, direct commands inside a context, and contract-test every event |
| The architecture becomes ceremony | Require an adapter or domain boundary only when a dependency exists; do not mandate classes, repositories or layers for trivial code |

## Rejected scope

- Backward-compatible IndexedDB migration from the current databases.
- Dual read/write for old and new schemas.
- Restoring the existing version-2 backup format in the redesigned build.
- A Clean Architecture folder stack (`entities/usecases/interfaces/frameworks`)
  repeated independently of business ownership.
- A domain event bus and command bus in addition to `xf`.
- Micro-frontends, separately deployed route bundles or package publishing.
- Automatic data-model changes for training calculations.

## Rollback

Until Phase 5, rollback means reverting to the previous green phase branch. The
old and new paths are never both considered authoritative, but temporary
adapters may call the newly moved code.

At Phase 5, there is no data rollback for the new local database because the
product is not live and a clean install is permitted. A code rollback still
returns the deployment to the previous commit and clears site data before
testing.

## Verification work packages

The implementation should include the following dedicated verification work:

- architecture dependency and cycle checker;
- context manifest validation;
- Node-only tests for each context's domain/application entry points;
- IndexedDB repository/adapter contract tests;
- storage ownership and backup schema tests;
- event registry and cross-context event contract tests;
- route-level E2E coverage for critical user journeys;
- production build and service-worker cache checks;
- startup, route-load, bundle and ride-loop performance comparison;
- an agent-routing test that resolves representative changes to the expected
  context and nearest tests.

## Recommendation summary

Move to a bounded-context modular monolith, with vertical slices and explicit
public APIs. Keep plain JavaScript, browser-only operation and `xf` integration
events. Replace the global live-state and storage ownership model, and use the
pre-launch opportunity to define one clean context-owned IndexedDB schema and
a new backup format.

Do not require tactical DDD everywhere. The target is an architecture that is
easy for humans and agents to navigate, verify and change safely: explicit
ownership, direct workflows, pure domain rules and enforced boundaries.
