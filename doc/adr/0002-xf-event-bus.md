# 0002: One `xf` event bus for application reactivity

Status: Accepted (retroactive record of an already-settled decision)

## Context

The application is one browser page with many cooperating subsystems: ride
cockpit, Coach planning, storage, devices and provider integrations. Screens
must update when shared state changes, and code must stay traceable: given a
button or a reading, an engineer needs to find the code that responds without
understanding every module first. `src/functions.js` implements `XF()`, a
message bus on top of window `CustomEvent`s, and `xf.create(db)` wraps the
shared state object in a `Proxy` so top-level assignments announce
`db:<field>` events. `doc/code-guide.md` describes this as the app's
announcement system, and `src/state/events.js` plus
`test/state/events.test.js` turn event names into a contract: new names must
be registered before use, and unregistered literals in `src/` fail the test.

## Decision

The application has exactly one event system: `xf`. `dispatch` announces,
`reg` registers a handler that receives the live state, and `sub` subscribes
a listener to announcements. The live page state `db` (from `src/db.js`) is
the single shared object, and top-level assignments to it are the only
automatic change announcements. Event names such as `ui:watchStart` and
`db:workouts` are API-like boundaries: they are grouped in
`src/state/events.js`, added to an event group before first use, and guarded
by the `test/state/events.test.js` contract test.

## Consequences

- Subsystems stay loosely coupled: a screen subscribes to named events
  without knowing the producer, and any subsystem can be traced by searching
  for its event name.
- Reactivity is uniform: assigning a top-level `db` field is the sanctioned
  way to notify screens, so nested mutations deliberately stay silent and
  callers follow the existing assignment pattern.
- The data flow is invisible: nothing in a handler's signature says which
  event fired it, which makes cold-start comprehension and isolated testing
  harder than injected-dependency designs. The OpenRadlr code comparison
  records this trade explicitly.
- Event names are load-bearing API: renaming one is a breaking change, and
  the contract test keeps the registry and the source in sync while the
  unregistered-literal debt shrinks.
- Agent rules forbid inventing a second event system, which protects the
  single-bus invariant during parallel work.

## Alternatives considered

- **A UI framework's reactivity (React, Vue, Solid).** Rejected: the codebase
  is deliberately framework-free ES modules; a framework would be a rewrite,
  a bundle-size increase, and a new paradigm for every contributor.
- **Injected dependencies with explicit wiring (constructor-injected
  collaborators, OpenRadlr's style).** Rejected: it buys testability and
  purity at the cost of constructor plumbing in every module and loses the
  search-an-event-name traceability the app relies on; the benefit did not
  justify rewiring a large, working single-page app.
- **Direct function calls between modules.** Rejected: couples producer to
  consumer, so adding a screen that reacts to a change means editing the
  producer — exactly the coupling the bus removes.
- **An observable-stream library (RxJS-style).** Rejected: a new dependency
  and paradigm for a problem the window-event bus already solves, with the
  same invisible-data-flow drawback and none of the existing traceability.
- **Storage events as the notification channel.** Rejected: `storage` events
  fire only on cross-tab writes, would make persistence a prerequisite for
  in-page updates, and would invite treating saved data as live state —
  the distinction `doc/code-guide.md` works to keep clear.
