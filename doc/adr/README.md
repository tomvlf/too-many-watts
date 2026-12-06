# Architecture Decision Records

Status: active (format adopted 2026-12-06; records below are retroactive)

Too Many Watts kept the *why* of its irreversible decisions in scattered
comments, guide prose and the `proposals/` change record, but not in a durable,
linkable form. The OpenRadlr code comparison
(`proposals/openradlr-code-comparison/`, once merged) recommended adopting the
ADR format TMW's peers already use. This folder is that record.

An ADR here is a short document for one decision that is expensive to reverse:
architecture, data ownership, storage layout, or process machinery. Each
record uses four sections, in this order:

1. **Context** — the forces and constraints that made a decision necessary.
2. **Decision** — what was decided, in the present tense.
3. **Consequences** — what the decision costs and buys, including downsides.
4. **Alternatives considered** — what was rejected, and why.

Records are numbered `0001` upward and never rewritten once accepted; a
reversal gets a new record that supersedes the old one. New decisions enter as
new files, referenced from the index below.

## Index

| Number | Decision | Status |
|---|---|---|
| [0001](0001-browser-only-no-account-server.md) | Browser-only application, no account server | Accepted |
| [0002](0002-xf-event-bus.md) | One `xf` event bus for application reactivity | Accepted |
| [0003](0003-indexeddb-storage-and-backup.md) | IndexedDB layout and versioned-JSON backup invariants | Accepted |
| [0004](0004-routing-table-agent-workflow.md) | Routing-table agent workflow with claim-scoped worktrees | Accepted |
