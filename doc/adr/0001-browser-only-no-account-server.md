# 0001: Browser-only application, no account server

Status: Accepted (retroactive record of an already-settled decision)

## Context

Too Many Watts began with an optional self-hosted account backend: login and
registration, server-side Coach plans, and an API-key activity sync service
(commits `95f9157` and `c3bccb8` added it). That path was retired. Today the
application is Parcel-bundled ES-module JavaScript that a static web host
delivers as files; training logic, Coach plans, rides, IndexedDB data and
settings all execute in the browser. `doc/backend.md` documents the data
ownership model, and `AGENTS.md` makes "preserve browser-only and local-data
behavior" an execution rule.

The retirement was not cosmetic: the account database naming survives in
`src/storage/account.js` as scoping prefixes that are still readable but no
longer loaded or merged, and `test/server/` still exercises browser-only
behaviour that used to have a server counterpart.

## Decision

Too Many Watts is a browser-only application. A web host serves static files
and receives no application training-state uploads. There is no account
backend, login, registration, server-side Coach, or server backup API. Athlete
data lives in per-origin browser storage (IndexedDB `store`,
IndexedDB `too-many-watts-coaching`, and local storage), and the downloaded
backup file is the portable copy that survives browser storage being cleared.
Intervals.icu is an optional integration called directly from the browser.

## Consequences

- Athlete training data stays on the athlete's device by default; there is no
  account to protect, breach, or delete.
- Hosting stays a static file server; the Docker/Nginx/Caddy work is asset
  delivery, not application state.
- Cross-device and cross-origin movement of data happens through the
  backup/restore file, not synchronisation; storage is origin- and
  profile-bound and changing the address can make data look absent.
- The browser storage can be evicted by the browser itself, so the backup file
  is the only guaranteed long-term copy.
- Optional provider integrations must keep their credentials client-side and
  are excluded from backups by design.
- Every agent execution rule and app-engineer restriction that forbids
  "introducing a server/account backend" guards this decision.

## Alternatives considered

- **Keep the optional self-hosted accounts and server-side Coach.** Rejected:
  an account system makes the operator a steward of athlete data, adds
  authentication and GDPR surface, and moves training decisions off-device.
  The browser had enough power to run everything; the server duplicated it.
- **A synchronising backend without accounts (device-pairing or sync tokens).**
  Rejected for now: it reintroduces server-side training state and its backup
  duties. The versioned backup file already covers deliberate migration, so
  silent sync would add the risk without adding a capability athletes asked for.
- **A desktop application with a local database (for example Electron with
  SQLite).** Rejected: larger install surface, a second platform to maintain,
  and no reach in a browser link; the browser already provides the storage
  primitives the app needs. The Cyclotron code-comparison proposal (pending
  merge under `proposals/`) documents the relational substrate this choice
  forgoes.
