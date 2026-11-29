# Revert Guide: HTTPS/HSTS + Source-Map Stripping

This document records the security-hardening changes made in response to a penetration test of
`https://toomanywatts.eu`, and exactly how to undo them. A coding agent can follow this to restore
the previous state.

**Scope of this guide:** only the changes made for the two HIGH-severity findings
(1) force HTTPS + add HSTS, and (2) strip source maps from the production build.
It does not cover any other work in the repository.

---

## Summary of changes

| File | Change | Status |
|------|--------|--------|
| `scripts/strip-source-maps.mjs` | **New** script that deletes `.map` files and strips `sourceMappingURL` comments | untracked |
| `test/platform/source-maps.test.js` | **New** test for the stripper | untracked |
| `package.json` | Added `node scripts/strip-source-maps.mjs` to the `build` script | modified |
| `scripts/write-security-headers.mjs` | Added an HSTS `add_header` line | modified |
| `Caddyfile` | Added an explicit `http://... redir https://...` block | modified |
| `.github/workflows/publish-image.yml` | Two smoke tests now assert HSTS header + `ui.js.map` returns 404 | modified |
| `test/platform/security-headers.test.js` | Added an HSTS assertion | modified |
| `.github/instructions/too-many-watts-devops.instructions.md` | Documented source-map stripping + transport security | modified |
| `.github/instructions/too-many-watts-security.instructions.md` | Documented source-map stripping + transport security | modified |

---

## How to revert

### 1. Remove the two new files

```bash
rm scripts/strip-source-maps.mjs
rm test/platform/source-maps.test.js
```

### 2. Restore `package.json`

Revert the `build` script to its previous value (remove the `strip-source-maps` step):

```bash
# Before (current):
#   "build": "node scripts/clean-build-output.mjs && parcel build && node scripts/rename-build-output.mjs && node scripts/strip-source-maps.mjs && node scripts/write-offline-manifest.mjs"
# After (original):
#   "build": "node scripts/clean-build-output.mjs && parcel build && node scripts/rename-build-output.mjs && node scripts/write-offline-manifest.mjs"
```

Edit `package.json` so the `build` line reads:

```
"build": "node scripts/clean-build-output.mjs && parcel build && node scripts/rename-build-output.mjs && node scripts/write-offline-manifest.mjs"
```

### 3. Restore `scripts/write-security-headers.mjs`

Remove the HSTS line added to the generated headers. In the `writeFileSync(destination, [...])`
array, delete this line:

```js
// Tell browsers to keep using HTTPS for this host and its subdomains. The
// origin is always reached over TLS through the edge, so this is safe to
// send on every response. Add "preload" only when every subdomain is
// HTTPS-only as well.
'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;',
```

### 4. Restore `Caddyfile`

Remove the trailing HTTP→HTTPS redirect block (the last 6 lines):

```
# Force plaintext HTTP to HTTPS. Caddy already redirects when it manages the
# site's TLS, but this makes the redirect explicit so no page is ever served
# over an unencrypted connection.
http://app.example.com {
    redir https://app.example.com{uri} permanent
}
```

The file should end after the `app.example.com { ... }` site block.

### 5. Restore `.github/workflows/publish-image.yml`

In **both** smoke-test steps (the `validate` job and the `publish` job), remove:

- The line asserting source maps are gone:
  ```bash
  # Source maps must not be published: they reconstruct the original source.
  test "$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/ui.js.map)" = "404"
  ```
  (and the `18081` variant in the `publish` job)
- The HSTS assertion:
  ```bash
  grep -qi '^Strict-Transport-Security:' <<<"$headers"
  ```

### 6. Restore `test/platform/security-headers.test.js`

Remove the HSTS assertion added to the first test:

```js
expect(result).toContain('add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;');
```

### 7. Restore the two instruction documents

- `.github/instructions/too-many-watts-devops.instructions.md` — remove the new `## Transport Security`
  section and the "Strip source maps from the production build" bullet under `## Containers`.
- `.github/instructions/too-many-watts-security.instructions.md` — remove the new `## Transport Security`
  section and the "Never publish source maps" bullet under `## Browser Security`.

---

## Verification after reverting

Run the checks to confirm the revert is clean:

```bash
npm run lint
npm test -- --runInBand
npm run build
```

After the revert:
- The build will **not** print `Stripped N source map files from dist.`
- `dist/` will contain `.map` files again.
- The generated `security-headers.conf` will **not** contain a `Strict-Transport-Security` line.

---

## Notes

- **Live-site caveat:** the HTTP→HTTPS redirect and HSTS on the live `toomanywatts.eu` domain are
  controlled by the Cloudflare edge, not by this repository. Reverting the repo changes does **not**
  change any Cloudflare dashboard settings. If Cloudflare "Always Use HTTPS" / HSTS was enabled
  separately, that must be disabled in the Cloudflare dashboard to fully restore the prior behavior.
- These changes were never committed or pushed; they exist only as working-tree edits. `git checkout`
  on the modified tracked files (or `git restore`) is an equivalent alternative to the manual edits
  above for the tracked files, but the two new untracked files must be deleted explicitly.