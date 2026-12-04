# Security and Hardening Audit — December 2026 (rev. 2)

## Context

Full security review of the Too Many Watts codebase using the `security-and-hardening`,
`diagnosing-bugs`, `web-design-guidelines`, and `accessibility` skills, plus the project's own
`.github/instructions/too-many-watts-security.instructions.md`. The app is browser-only: no
backend, no accounts, no server-side data. All training data, Coach plans, and Intervals.icu
credentials live in the browser. This proposal records findings only — no code was changed.

Skills applied:
- **security-and-hardening**: STRIDE threat model, three-tier boundary system, OWASP Top 10 (2025),
  dependency audit triage, secrets management, input validation, SSRF, XSS, supply chain
- **diagnosing-bugs**: feedback-loop approach — ran the existing security contract tests as the
  verification loop (html-sinks, security-headers, sw, imported-workout-xss, interactive-map,
  version-build — all pass)
- **web-design-guidelines**: reviewed UI code for injection-adjacent patterns
- **accessibility**: cross-checked that security controls (focus management, aria-live, dialog)
  don't create security gaps

## Threat Model (STRIDE)

Trust boundaries identified:

| # | Boundary | Untrusted source | Asset at risk |
|---|---|---|---|
| 1 | Imported ZWO workout files | User-selected XML files | UI integrity, memory (DoS) |
| 2 | Imported FIT files | User-selected binary files | Memory, parsing crashes |
| 3 | Backup JSON restore | User-selected backup files | All local data, memory |
| 4 | Intervals.icu API responses | External provider over HTTPS | Local data injection, DoS |
| 5 | Intervals.icu API key | User-entered credential | Provider account access |
| 6 | BLE/ANT device packets | Bluetooth/serial device bytes | Ride data integrity, crashes |
| 7 | Map tile URL (stored setting) | User-configured URL | SSRF-like tile requests, token leak |
| 8 | URL hash routing | Browser URL bar | Route confusion (minor) |
| 9 | GPX from provider | Intervals.icu GPX download | XXE, memory |
| 10 | Service worker cache | Own-origin assets | Cache poisoning (limited) |

STRIDE summary per boundary:
- **Spoofing**: No auth system exists. Provider requests use API key in Authorization header
  only. No spoofing surface beyond browser origin isolation.
- **Tampering**: All external data is HTTPS. Provider responses are validated before use.
  Backup restore validates structure. No integrity tokens needed for browser-only data.
- **Repudiation**: N/A — no multi-user actions. Local audit trail exists for Coach microcycles.
- **Information disclosure**: API key in localStorage (documented tradeoff). No secrets in
  backups. No secrets in logs (verified). Source maps stripped from build. Error messages
  are user-facing but don't leak internals.
- **Denial of service**: All untrusted inputs are size-capped (ZWO attrs bounded, FIT 25MB,
  backup 250MB total, streams 200k samples, route 50k points, GPX 20MB). BLE decoders check
  byteLength before reading fields.
- **Elevation of privilege**: N/A — no privilege levels. CSP + Trusted Types prevent any
  script injection from escalating.

## Findings

### A. Verified strengths (no action needed)

| Area | Evidence |
|---|---|
| CSP + Trusted Types | `require-trusted-types-for 'script'`, `trusted-types too-many-watts`. Enforced by ESLint `no-restricted-syntax` + contract test `test/platform/html-sinks.test.js` (3 tests, all pass). |
| No eval/dynamic code | `no-eval`, `no-new-func`, `no-implied-eval` error-level. Contract test scans all `src/`. Verified: zero hits outside `src/html.js`. |
| HTML escaping | `html` tagged template escapes all interpolations. `raw()` audited at all 7 call sites — all safe (numeric chart geometry, regex-validated tag names, internal `html` fragments). |
| XSS via imported workouts | `test/views/imported-workout-xss.test.js` (2 tests, pass). ZWO names/descriptions escaped through `html` in `workout-list.js`. ZWO attrs bounded (duration 0–86400s, power 0–50, repeat 0–1000, sim ≤10000 entries). |
| XXE via XML | GPX parser rejects `<!DOCTYPE`/`<!ENTITY` (`src/models/gpx.js:14`). ZWO parser rejects `parsererror`. Both use `parseXML` via Trusted Types. |
| CSV injection | `src/coaching/plan-export.js:85` — `csvValue()` prefixes `'` to values starting with `=`, `+`, `-`, `@`. |
| ICS injection | `escapeIcs()` escapes `\`, newline, `,`, `;` in all ICS field values. |
| File upload caps | `src/file.js` — 25 MB max. Backup restore: 50 MB per activity, 250 MB total, 10k records max. |
| BLE packet bounds | All BLE decoders check `(acc.i + field.size) > byteLength` before reading (e.g. `cycling-power-measurement.js:115`, `cscs:74`, `ct:95`). Field values clamped via `clamp(min, max, ...)` in `ble/common.js:29`. |
| ANT checksum | `src/ant/message.js` — XOR checksum validation on incoming packets. |
| Intervals.icu credentials | API key in localStorage/sessionStorage only. Excluded from backups (`SETTINGS` allowlist in `backup.js`). Sent only to hardcoded `https://intervals.icu` with `credentials: 'omit'`, `redirect: 'error'`, `cache: 'no-store'`, `AbortSignal.timeout`. Key in Authorization header, never URL. Never logged (verified by grep). |
| SSRF | Only one external fetch target: hardcoded `API` constant. No user-supplied URLs fetched. Tile URLs validated against same-origin or `*.openstreetmap.org`. |
| Map tile URL safety | `isValidTileLayerUrl()` restricts to same-origin or exact OSM hosts, HTTPS-only (except localhost dev). Backup export strips query/fragment from tile URLs to prevent token leakage (`backup.js:256-270`). CSP `img-src` mirrors allowlist. |
| Security headers | Full set via `scripts/write-security-headers.mjs`: CSP with per-script SHA-256 hashes, HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy no-referrer, COOP, CORP, Permissions-Policy (bluetooth/serial/usb = self only). Test: `test/platform/security-headers.test.js` (2 tests, pass). |
| Service worker | `src/sw.js` — same-origin GET only, `/api/` excluded, protocol-checked (blocks file://). Test: `test/platform/sw.test.js` (17 tests, pass). Worker registered via `trustedScriptURL`. |
| Worker security | `src/timer-worker.js` — `new Worker(trustedScriptURL(...))`. Contract test enforces this pattern. |
| Nginx hardening | Non-root, `server_tokens off`, 405 for non-GET/HEAD, hidden files blocked, read-only FS in compose, temp paths in /tmp. |
| Docker supply chain | Base images pinned by SHA digest. `npm ci --ignore-scripts --no-audit --no-fund`. Tests must pass before build. Source maps stripped (`scripts/strip-source-maps.mjs`). `allowScripts` in package.json blocks native binary scripts. |
| GitHub Actions | All actions pinned to SHAs. Read-only permissions (except publish). Gitleaks, CodeQL, dependency-review, Trivy HIGH/CRITICAL gate with `--exit-code 1`. Image signed with cosign + provenance attestation. |
| Compose hardening | `read_only: true`, `cap_drop: ALL`, `no-new-privileges:true`, `pids_limit`, tmpfs /tmp. |
| Secrets in repo | No `.env` files. `.gitignore` covers `.env`, `.env.*`, `env.js`. Git history scan for `API_KEY` shows only the auth header format string `API_KEY:${connection.apiKey}`, not a real key. No AKIA/ghp_/sk-/xoxb patterns found. |
| Data erasure | `eraseLocalData()` deletes all IndexedDB, clears localStorage/sessionStorage (incl. API key), clears caches. |
| Download safety | `safeDownloadName()` strips path separators, control chars, leading dots. |
| Unhandled errors | `unhandled-rejection.js` uses `textContent` only for error messages. |
| UUID generation | Prefers `crypto.randomUUID()`. Fallback Xuid uses `crypto.getRandomValues` (not Math.random for IDs). `Math.random` only used for non-security purposes (canvas particle effect, `rand()` helper not used for IDs). |
| Activity data bounds | `activity-data.js` — 32 MB per record, 100 MB total budget, 200k stream samples, 50k route points, values clamped (watts 0–3000, HR 0–254, altitude -500..10000, lat ±90, lon ±180). Eviction oldest-first. |
| Provider stream validation | `parseStreams()` in `intervals.js` — stream names regex-validated, arrays ≤200k, all values finite. `parseMap()` — latlngs ≤200k, bounds-checked. |
| GPX validation | 20 MB cap, 200k points max, DOCTYPE/ENTITY rejected, lat/lon bounds checked, altitude validated, ≥95% altitude coverage required. |
| Backup validation | `prepareBackupRestore()` — version check, array bounds, per-record shape validation, segment validation, settings allowlist, base64 format check, per-activity and total size caps. Partial restore reported explicitly. |
| postMessage security | Timer worker messages are same-origin only (worker created from same-origin URL). Service worker messages filtered by type. No cross-origin postMessage. |
| window.open | `models.js:767` — uses `noopener` in features string. Safe. |
| Dynamic imports | All `import()` calls use static string paths (no user-controlled dynamic imports). |

### B. Observations and recommendations

#### B1. `ws` high-severity dev dependency (LOW — dev-only, fails scheduled CI audit)

```
ws 8.0.0 - 8.22.2  Severity: high
Memory exhaustion DoS via unbounded automatic pong responses
GHSA-37g9-w4hg-h9qr — fix available via `npm audit fix`
```

Reachability: transitive dev dependency via `jest-environment-jsdom` → `jsdom` → `ws@8.22.1`.
Not in the browser bundle, not in the Docker runtime image. Only used in Jest's jsdom WebSocket
support during tests.

The `scheduled-audit` CI job runs `npm audit --package-lock-only --audit-level=high` weekly
and will fail on this. The publish pipeline does not depend on `scheduled-audit`.

Options:
- **A. Upgrade** `jest-environment-jsdom`/`jsdom` when a version with patched `ws` is available.
- **B. Document a deferral** with reason (test-only reachability) and review date.
- **C. Pin `ws` via `overrides`** to a patched version if compatible.

Recommendation: A when available, B as interim. Never `npm audit fix --force` automatically.

#### B2. `local-storage.js:67` logs the invalid value to console (LOW — hardening opportunity)

```js
console.warn(`Trying to enter invalid ${key} value in Local Storage: ${typeof value}`, value);
```

If a sensitive value were ever stored through `LocalStorageItem`, the raw value would be logged.
Currently safe because the API key is stored separately under its own key (`too-many-watts-intervals-v1`),
not through this path. Recommendation: log only `typeof value`, not `value`, as defense-in-depth.

#### B3. CSP hash generation covers only `dist/index.html` (INFORMATIONAL — verify in build)

`Dockerfile:26` calls `write-security-headers.mjs dist/index.html ...` — only index.html's inline
scripts get SHA-256 hashes. `package.json` includes `src/compare.html` and `src/privacy.html` as
additional entry points. `compare.html` has a large inline `<script>`.

Parcel typically extracts inline scripts from HTML entry points into external same-origin `.js`
files during build, which `'self'` in `script-src` would allow. If Parcel preserves any inline
script in `dist/compare.html`, that script would be blocked by the CSP. Recommend verifying the
built output: `grep '<script>' dist/compare.html` should show no inline scripts, or the security
headers script should be extended to scan all built HTML files.

#### B4. `style-src 'unsafe-inline'` (INFORMATIONAL)

Required for dynamic ride-screen style updates. Does not enable script injection. No action.

#### B5. `img-src` wildcard for OSM tiles (INFORMATIONAL)

`https://*.tile.openstreetmap.org` — intentional, matched by validator. No action.

#### B6. API key in localStorage (DOCUMENTED TRADEOFF)

Standard for browser-only apps. CSP + Trusted Types make XSS extremely difficult. Privacy page
documents this. No action.

#### B7. No HSTS preload (INTENTIONAL)

Correctly omitted; documented in `write-security-headers.mjs`. No action.

#### B8. Debug logging gated by localStorage flag (INFORMATIONAL — safe)

`src/functions.js:845-850` — debug logging requires `NODE_ENV=development` OR a
`too-many-watts-debug=true` localStorage flag. The old bug where a `var process` fallback kept
debug logging on in production is fixed. No sensitive data is logged through `print.log`.

## Verification performed

Ran existing security contract tests (all pass):
- `test/platform/html-sinks.test.js` — 3/3 pass (no DOM sink bypass, no eval, trustedScriptURL)
- `test/platform/security-headers.test.js` — 2/2 pass (CSP hash precision)
- `test/platform/sw.test.js` — 17/17 pass (service worker cache policy)
- `test/views/imported-workout-xss.test.js` — 2/2 pass (untrusted metadata as inert content)
- `test/views/interactive-map.test.js` — pass (Leaflet patching, tile URL validation)
- `test/platform/version-build.test.js` — pass (build integrity)

Static analysis performed:
- Grep for `innerHTML`/`insertAdjacentHTML`/`outerHTML`/`document.write` outside `html.js` and `vendor/` — zero hits
- Grep for `eval(`/`new Function(` outside `html.js` — zero hits
- Grep for `new Worker`/`serviceWorker.register` without `trustedScriptURL` — zero hits
- Grep for `apiKey` in log/console/print statements — zero hits
- Grep for secret patterns (AKIA, ghp_, sk-, xoxb, BEGIN PRIVATE) — zero hits
- Git history scan for `API_KEY` in src/ — only the auth header format string, no real key
- `npm audit --package-lock-only` — 1 high finding (ws, dev-only, see B1)
- Audited all 7 `raw()` call sites — all safe
- Audited all BLE decoders — byteLength checked before every field read
- Audited all dynamic `import()` calls — all static paths
- Reviewed `compare.html` inline script — hardcoded data only, no user input (but see B3 for CSP coverage)

## Status

Status: proposed

No code changes were made. One actionable finding (B1: `ws` dev dependency), three hardening
opportunities (B2: don't log values, B3: verify CSP covers all built HTML files), and five
informational notes confirming intentional design decisions.
