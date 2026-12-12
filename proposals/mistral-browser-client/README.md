# Mistral Browser Client Reference Patterns

Status: proposed

## Context

The approved Too Many Watts plan keeps the app browser-only and uses a bring-your-own-Mistral-key
design. It requires a fixed Mistral endpoint, explicit per-request review of provider context,
bounded local chat storage, untrusted-model-output handling, a remembered-key warning, and an
explicit Coach preview/approval path. It does not add a backend or server-side shared key.

This proposal compares public browser chat implementations supplied for the implementation
research. It records patterns that are useful to adapt and patterns that must not be copied.
No source code was imported into Too Many Watts.

## Sources checked

| Source | Availability | License metadata | Most relevant implementation detail |
|---|---|---|---|
| [ES-SR/MistralWebAPI](https://github.com/ES-SR/MistralWebAPI) | GitHub returned 404 on 2026-12-11 | Not available | No source could be inspected; no pattern or code is considered verified |
| [farkh2023-art/agents_monitisations](https://github.com/farkh2023-art/agents_monitisations) | Public | No LICENSE or GitHub license metadata detected | Single-file browser UI, direct Mistral fetch, IndexedDB stores, local memory, agent presets |
| [samrylanjamesharris/ChatAPI](https://github.com/samrylanjamesharris/ChatAPI) | GitHub returned 404 on 2026-12-11; stale web search metadata remained | Not available | No source could be inspected; no pattern or code is considered verified |
| [jvazquezcupich/sistema-de-cotizaci-n PR #8](https://github.com/jvazquezcupich/sistema-de-cotizaci-n/pull/8) | Public, merged 2026-11-23 | No LICENSE or GitHub license metadata detected | Single-file direct-browser chat plus a separately merged Node/TypeScript server proxy example |

The Mistral browser preflight was also checked with no credentials. It returned HTTP 200 and allowed
`Authorization` and `Content-Type` for `POST` with `Origin: https://too-many-watts.com`.
This proves a CORS preflight today, not guaranteed support or a successful authenticated POST.

## Problem

The app needs a small, reviewable provider boundary. Public examples optimize for a standalone
demo or broad configurable chat, so they tend to overstore secrets, accept unbounded history,
use permissive CSP patterns, render model output as HTML, or use fixed demo model aliases.
Too Many Watts also cannot treat provider output or browser context as trusted application state.

## Options

### 1. Direct-browser client based on the PR's simple HTML pattern

Use a fixed Mistral origin and `POST /v1/chat/completions` with a user-supplied Bearer key.
Reuse only its small browser patterns: `textContent` for chat text, password input, explicit
remember choice, fixed model selection, disabled send during a request, and bounded message input.

Benefits:

- No application backend or deployment model change.
- Easy to isolate behind `src/models/` and a provider-neutral small interface.
- The public PR explicitly demonstrates browser CORS and key-at-runtime behavior.

Costs and required changes:

- localStorage is readable by scripts running in the same origin and is not a secret store.
- The PR sample stores the key immediately before any context consent and keeps in-memory history
  indefinitely.
- It has no timeout, AbortController, response-size limit, shape validation or provider-error mapping.
- It uses `mistral-small-latest`, which can change behavior and is not pinned.
- It uses inline scripts and a demo-origin CSP style incompatible with this app's generated CSP.

Recommendation: **adapt the small direct-fetch patterns only**. Do not copy the PR HTML verbatim.
Implement with the existing ES modules, `xf` events, `html`/`textContent`, generated CSP, checked
storage, per-request consent and typed provider failures.

### 2. IndexedDB/agent-heavy browser pattern

Reuse the public agents/monitisations pattern for IndexedDB conversations, agents and global memory.

Benefits:

- Demonstrates local persistence and a sizeable chat UI without a backend.
- Shows that browser-only conversation history is feasible.

Costs and reasons to reject:

- Stores the API key in a 365-day cookie and localStorage fallback.
- Uses `innerHTML` for provider/user-derived content and external CDN dependencies.
- CSP uses `unsafe-inline`, `unsafe-eval`-adjacent code patterns and external fonts/scripts.
- It has no equivalent per-send training-data consent or Coach proposal approval boundary.
- The repository has no detected reusable software license, and the UI is too large for the
  low-power startup and memory constraints in this app.
- Replacing Too Many Watts chat with its agent/memory model would add broad prompt and data surfaces
  that are outside the approved plan.

Recommendation: **reject as an implementation base**. Extract only the idea of separate bounded
IndexedDB stores, and implement repository-native checked writes instead.

### 3. Optional server proxy

Keep the browser UI but move Mistral calls behind a local or hosted backend that owns the key.

Benefits:

- A deployed shared key is not exposed to browser DevTools.
- Central rate limits and provider credentials are possible.

Costs:

- Conflicts with the approved browser-only/no-backend architecture.
- Introduces authentication, multi-tenant privacy, server retention, deployment, logs and abuse
  controls that the repository deliberately does not contain.
- The PR server example is TypeScript with no framework, but it has no auth, request timeout,
  provider stream handling, origin/CORS policy or provider-error contract beyond generic 502.

Recommendation: **reject for the approved Mistral integration**. Reconsider only under a separate
backend decision with threat modeling and hosting approval.

## Recommended implementation pattern

Implement a small Mistral provider module behind a provider-neutral interface:

1. Send `model`, `messages`, `max_tokens`, and optionally a fixed non-streaming response format.
2. Use `fetch` with `AbortController`, a 60-second timeout, a 128 KiB response limit and no
   automatic retry of paid POST requests.
3. Verify status and parse only bounded string or text-content shapes; reject or label malformed,
   mixed, empty or truncated replies. Map 401, 402, 429, 5xx and network/CORS failures explicitly.
4. Read a user key from session or local storage only after a settings UI confirms retention.
5. Build reviewed context as a copied allowlist containing plan/goal, recent activity summaries and
   athlete/profile metrics. Rebuild and re-review if context or history changes.
6. Store bounded chat records in a separate versioned IndexedDB database with checked writes and
   explicit erase. Exclude chats and keys from backups.
7. Render every provider/user string with `html`/`textOf` or `textContent`; never `innerHTML`,
   Markdown HTML injection, `eval`, shell/file paths or direct DOM sinks.
8. Bridge only allowlisted goal/profile suggestions through existing validated preview/acceptance.
   Strengthen source-state checks before acceptance.

SSE streaming is not a verified requirement for the first version. Neither the PR browser sample
nor the public agents sample supplies a robust declarative SSE pattern; the unavailable
ES-SR/MistralWebAPI repository cannot establish it. Start with bounded non-streaming responses,
then evaluate streaming only if latency evidence justifies the added parser and cancellation state.

## Security conclusions

- The direct-browser design is compatible with Mistral CORS in the current preflight, but the API
  key remains visible to scripts with origin access and browser-profile tools.
- The app CSP must add one exact Mistral origin to `connect-src` without weakening script or inline
  policy. Use the existing generated CSP and Trusted Types checks.
- Never add a cookie-based key, a long-lived public key or arbitrary provider URL.
- Never trust provider output as markup or as Coach mutations.
- No detected license for the usable public sources should block pattern research, but any copied
  implementation text or substantial expression will require a separate license review. Prefer
  independently implemented interfaces from repository contracts.

## Re-runnable evidence

Run from the repository root:

```sh
node proposals/mistral-browser-client/probe-mistral-cors.mjs
```

The probe sends no API key or application data. It prints the preflight status and relevant
access-control headers.

## Status

Status: proposed
