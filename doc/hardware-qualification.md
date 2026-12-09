# Hardware and provider qualification

Automated Web Bluetooth, Web Serial and provider tests use simulated devices or intercepted
requests. They prove browser-state and protocol logic, not that a physical trainer, sensor, ANT+
adapter or live account works.

## Qualification boundary

Record a hardware result only after exercising the real device on the listed browser, operating
system and secure origin. Do not copy results from Jest, Playwright mocks or protocol fixtures into
this matrix.

For a release that claims device compatibility, test at least:

| Area | Required paths |
|---|---|
| FTMS trainer | Pair, receive power/cadence, control ERG target, change target, pause/resume, disconnect/reconnect |
| FE-C trainer | Pair, receive power/speed/cadence, command target, calibration or mode transition where supported |
| WCPS trainer | Pair, unlock, set target, receive replies, disconnect/reconnect |
| Heart-rate sensor | Pair, receive a real reading, disconnect/reconnect |
| ANT+ USB adapter | Select port, open, receive a trainer or heart-rate packet, unplug/replug |
| GPS run | Grant location, receive movement, auto-pause/resume, finish and save |
| Intervals.icu | Test key, import one range, upload one FIT, retry an intercepted or real transient failure |

## Record format

Keep each qualification run as a row in the release evidence:

| Date | Tester | Browser / OS | Origin | Device / adapter / firmware | Area | Result | Notes |
|---|---|---|---|---|---|---|---|

At minimum, capture:

- exact browser and operating-system version;
- app version and commit;
- device model and firmware;
- USB adapter, Bluetooth controller and driver where relevant;
- secure URL used for Web Bluetooth/Web Serial;
- observed power/HR target and tolerance;
- reconnect and disconnect behavior;
- any page error, rejected permission or protocol warning;
- whether the saved FIT and Coach hand-off completed.

## Procedure

1. Build and serve the release artifact over HTTPS. Localhost is suitable only for engineering
   qualification; it does not prove the production TLS host.
2. Start with a fresh browser profile and one device at a time.
3. Grant only the permission requested for the device under test.
4. Complete the relevant rows above while keeping browser developer tools open for console and
   network errors.
5. Finish and save a short ride; verify the recording, checkpoint clearing and Coach hand-off.
6. Reload and repeat the critical disconnect/reconnect path.
7. Attach screenshots or logs only when they contain no API key, training-data secret or personal
   identifier.

## Automated supporting evidence

These commands remain useful before hardware testing:

```sh
npm test -- --runInBand test/ble test/ant
npm run test:e2e
npm run test:e2e:pwa
npm run build
```

A green result above is prerequisite evidence, not a substitute for a completed device row.

