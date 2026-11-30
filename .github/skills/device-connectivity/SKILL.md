---
name: device-connectivity
description: Work on Too Many Watts trainer and sensor connectivity — BLE services (FTMS, WCPS, CPS, CSCS, HRS, moxy, ...) in src/ble/, ANT+ in src/ant/, and the connection switch UI in src/views/connection-switch.js. Use when a task mentions bluetooth, BLE, FTMS, WCPS, ANT+, USB, serial, power meter, heart rate, or device scanning.
---

# Device Connectivity (BLE / ANT+)

1. Read the smallest protocol module under `src/ble/` (or `src/ant/`) plus `src/ble/devices.js` / `src/ant/devices.js` before editing.
2. Keep connection UI in `src/views/connection-switch.js` and `src/views/ant-device-scan.js` on the `xf` event model.
3. Never turn a missing reading or failed connect into a zero or silent success.
4. Hardware behavior cannot be proven by mocks: say so explicitly and cover parsing/protocol logic in `test/ble/` or `test/ant/`.
5. Run the focused device tests; protocol compatibility uncertainty escalates to the architect.
