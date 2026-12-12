# GPS implementation improvements

Status: accepted

Implementation: `fix/gps-implementation-hardening` hardens the browser wrapper in
`src/gps.js`, with timeout and weak-fix status rendering in the ride cockpit.

## Context

Too Many Watts is a browser-only training application. It already captures browser
geolocation fixes for outdoor runs and bikes, combines the live state with ride timing, writes
GPS samples into FIT recordings, and renders a bounded local SVG route sketch in the ride cockpit.
The implementation is in [src/gps.js](../../src/gps.js), with pure-math coverage in
[test/gps/gps.test.js](../../test/gps/gps.test.js). It uses `navigator.geolocation.watchPosition`
rather than a Node.js tracking server.

The browser provides a latitude, longitude, accuracy, altitude, altitude accuracy, speed and
timestamp. The browser may also report fixes from GPS, Wi-Fi or IP positioning. A weak or cached
fix is not the same as a measured zero.

## Problem

TMW has a good browser-side foundation, but the current wrapper can be improved in four areas:

1. Fix timing is not tied to the browser fix timestamp. `applyFix` calculates elapsed time with
   `Date.now()`, so throttling, queued callbacks, clock changes or a cached fix can distort
   fallback speed and split timing.
2. Weak fixes remain usable for distance and route state even though the UI marks the signal weak.
   The code has a jitter gate, but no explicit policy for whether low-confidence fixes may advance
   distance or be considered valid FIT samples.
3. Errors are not distinguished beyond denied versus unavailable. A timeout, unavailable
   positioning service and permission denial currently produce similar user-visible states.
4. The `watchPosition` options are fixed. The app always requests high accuracy with a one-second
   maximum age and 20-second timeout, even though battery use, cold-start latency and position
   cadence differ by session stage and device.

The existing implementation also has no real-browser geolocation test. The unit test explicitly
leaves the wrapper untested, so secure-context, permission and callback lifecycle behavior are
only inferred.

## External resources checked

| Resource | Useful result for TMW |
|---|---|
| [MDN: Geolocation API](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API) | Confirms the standard browser entry point, `watchPosition`, `clearWatch`, permission and secure-context behavior. |
| [MDN: Using the Geolocation API](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API/Using_the_Geolocation_API) | Confirms high-accuracy and cache options, coordinates, timestamp, altitude, speed and error codes. |
| [Chrome: geolocation secure contexts](https://developer.chrome.com/blog/geolocation-on-secure-contexts-only) | HTTPS or localhost is required; denial may also represent a host/policy restriction. |
| [Chrome: Permissions Policy](https://developer.chrome.com/docs/privacy-security/permissions-policy) | Relevant only for embedded or cross-origin use; TMW top-level HTTPS use needs no iframe policy change. |
| [realtime-geolocation-demo](https://github.com/voronianski/realtime-geolocation-demo) | Demonstrates the classic browser-to-Socket.io-to-map pattern. It does not fit TMW's browser-only, local-recording model. |
| [realtime-location-tracker](https://github.com/vishalxtyagi/realtime-location-tracker) | Node/Express/Socket.io/Leaflet live-sharing example. It adds server transport and multi-client broadcast that TMW does not need. |
| [Real_time_tracking_system](https://github.com/nitin864/Real_time_tracking_system) | Vehicle/asset live-tracking pattern. It is not authoritative evidence for cycling/running distance or FIT recording. |
| [realtime-tracker](https://github.com/prashsainidev/realtime-tracker) | React/Express-style live map example. It has no useful data-quality or activity-recording model beyond the browser API. |
| [Leaflet API](https://leafletjs.com/reference.html) | Useful if TMW later chooses tile maps or geofenced overlays, but unnecessary for the current bounded SVG route. |

## Options

### A. Keep the local browser watch and harden the existing wrapper

Preserve the current architecture. Add timestamp-based elapsed time, stale-fix rejection,
explicit error-code mapping, a confidence policy for weak fixes, and lifecycle tests.

Trade-offs:

- Lowest complexity and no server, account or new dependency.
- Fits TMW's browser-only, offline and privacy model.
- Requires a careful product decision about weak-fix distance and FIT validity.
- Real-device accuracy still depends on OS/browser positioning quality.

### B. Add a Node.js or WebSocket live-tracking backend

Send fixes to Express/Socket.io, broadcast through Redis and optionally render a Leaflet map.

Trade-offs:

- Supports spectators and fleet-style multi-device tracking.
- Contradicts the browser-only architecture and exposes a privacy-sensitive location stream.
- Requires authentication, retention, transport, scaling and deletion policies.
- Adds no benefit for one athlete recording a local activity.

### C. Replace the local route sketch with Leaflet and third-party tiles

Use an interactive map with pan, zoom and live markers for the cockpit.

Trade-offs:

- Familiar map navigation and richer route context.
- Requires network tile access, attribution, privacy consideration and bundle/runtime complexity.
- The repository already carries a patched vendor boundary for Leaflet, but it should not be
  expanded casually for a live map.
- Less suitable for low-power or offline recording than the current SVG.

### D. Add a native bridge or separate GPS library

Use an app/native bridge, worker or third-party positioning package.

Trade-offs:

- Could improve background tracking and OS sensor access.
- Changes TMW from a browser PWA to a platform-specific application model.
- Unnecessary without evidence that the browser API and OS cannot supply the needed fixes.
- Adds package/device compatibility and test burden.

## Testable proposal

The recommended implementation should start with tests for:

- Browser timestamp is used when available and `Date.now()` is only a fallback.
- Stale or future-dated fixes do not change distance or fallback speed.
- Weak fixes are explicitly accepted, withheld or downgraded according to one stated policy.
- `POSITION_UNAVAILABLE` and `TIMEOUT` have distinct status text from permission denial.
- `clearWatch` is called on stop and the next watch starts with clean session state.
- Missing/invalid latitude or longitude remains unavailable, never a zero position.
- Cycling retains GPS route/altitude state without replacing trainer-authoritative speed/distance.
- The browser wrapper is exercised in a real HTTPS/mobile browser journey, not only Jest.

The browser artifact
[geolocation-readiness.html](./geolocation-readiness.html) can be served locally or over HTTPS
and reports secure-context, API, permission and live-fix behavior without recording or uploading
coordinates.

## Recommendation

Implement **A**, the local browser hardening. It matches TMW's current architecture and directly
addresses the observable weaknesses without introducing a backend or map dependency.

Keep the existing `watchPosition` approach and bounded route sketch. Make a small first change:

1. Capture `position.timestamp` and pass it into pure `applyFix` as a separate fix timestamp.
2. Reject stale or invalid timestamps before elapsed-time fallback or movement calculations.
3. Separate permission denied, timeout and position unavailable states.
4. Define weak-signal behavior explicitly: weak fixes may update the status and route for review,
   but distance and FIT validity require the agreed accuracy threshold.
5. Add real-browser HTTPS/mobile verification for cold start, lock-screen/throttling and stop/start
   behavior.

The Node.js, Redis, Socket.io and Leaflet examples are useful patterns for multi-user live
tracking, but not for TMW's local activity-recorder use case. Leaflet remains a later
visualization option, not a GPS improvement prerequisite.
