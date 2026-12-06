/*
 * Direct tests for the connection owner: role assignment from the discovered
 * service UUIDs (FTMS preferred, then FEC, then WCPS), the dropout recovery
 * path preferring watchAdvertisements, and the abort-controller generation
 * swap that keeps a reconnect from stacking stale listeners. Devices are
 * fakes; trainer protocols run for real, so fake timers drive their
 * one-second protocol gaps without waiting.
 */

import Connectable from '../../src/ble/connectable.js';
import { Device } from '../../src/ble/enums.js';
import { uuids } from '../../src/ble/web-ble.js';
import {
    FakeBluetooth,
    FakeBluetoothDevice,
    FakeGattService,
    FakeCharacteristic,
    installBluetooth,
} from './fake-bluetooth.js';

global.console = {
    log: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
};

// One service made of the characteristics the trainer protocol expects.
function service(uuid, characteristics) {
    return FakeGattService({uuid, characteristics});
}

function characteristic(uuid) {
    return FakeCharacteristic({uuid});
}

// An FTMS trainer: fitness machine service with measurement and control point. The
// control point answers each command with a success response, like a real trainer.
function ftmsDevice(args = {}) {
    const ibd = characteristic(uuids.indoorBikeData);
    const control = FakeCharacteristic({uuid: uuids.fitnessMachineControlPoint, replyToCommands: true});
    const ftms = service(uuids.fitnessMachine, [ibd, control]);

    const device = FakeBluetoothDevice({
        id: args.id ?? 'ftms-trainer',
        name: args.name ?? 'FTMS Trainer',
        services: [ftms],
        watchAdvertisements: args.watchAdvertisements,
        failConnect: args.failConnect,
    });

    return {device, ibd, control};
}

// An FE-C trainer: the vendor service carrying the fec2/fec3 characteristics.
function fecDevice(args = {}) {
    const fec2 = characteristic(uuids.fec2);
    const fec3 = characteristic(uuids.fec3);
    const fec = service(uuids.fec, [fec2, fec3]);

    const device = FakeBluetoothDevice({
        id: args.id ?? 'fec-trainer',
        name: args.name ?? 'FEC Trainer',
        services: [fec],
    });

    return {device, fec2, fec3};
}

// A Wahoo trainer: the vendor service UUID plus the cycling power service its
// protocol reads and controls.
function wcpsDevice(args = {}) {
    const measurement = characteristic(uuids.cyclingPowerMeasurement);
    const wahooControl = characteristic(uuids.wahooTrainer);
    const wcps = service(uuids.wahooFitnessMachine, []);
    const cps = service(uuids.cyclingPower, [measurement, wahooControl]);

    const device = FakeBluetoothDevice({
        id: args.id ?? 'wcps-trainer',
        name: args.name ?? 'WCPS Trainer',
        services: [wcps, cps],
    });

    return {device, measurement, wahooControl};
}

// Let already-resolved promises settle, like a browser turn of the event loop.
async function settle() {
    await new Promise(resolve => setTimeout(resolve, 0));
}

describe('Connectable', () => {

    describe('connect and discovery', () => {
        test('connect with a passed device discovers services and reports connected', async () => {
            const {device} = ftmsDevice();
            const connectable = Connectable({device});

            await connectable.connect();
            await settle();

            expect(connectable.isConnected()).toBe(true);
            expect(connectable.getStatus()).toBe('connected');
            expect(connectable.getName()).toBe('FTMS Trainer');
            expect(connectable.getId()).toBe('ftms-trainer');
            expect(connectable.hasService(uuids.fitnessMachine)).toBe(true);
        });

        test('connect with requesting asks the browser for a device', async () => {
            const {device} = ftmsDevice();
            const bluetooth = FakeBluetooth({devices: [device]});
            installBluetooth(bluetooth);

            const connectable = Connectable();
            await connectable.connect({requesting: true});

            expect(bluetooth.requestDeviceCount).toBe(1);
            expect(connectable.getName()).toBe('FTMS Trainer');
            expect(connectable.isConnected()).toBe(true);
        });

        test('a failed gatt connect reports the failure and stays disconnected', async () => {
            const {device} = ftmsDevice({failConnect: true});
            const onConnectFail = jest.fn();
            const connectable = Connectable({device, onConnectFail});

            await connectable.connect();
            await settle();

            expect(connectable.isConnected()).toBe(false);
            expect(connectable.getStatus()).toBe('disconnected');
            expect(onConnectFail).toHaveBeenCalledTimes(1);
        });
    });

    describe('defaultSetup role assignment', () => {
        test('an FTMS trainer becomes the controllable trainer', async () => {
            const {device, control} = ftmsDevice();
            const connectable = Connectable({device});

            await connectable.connect();
            await settle();

            expect(connectable.getDeviceType()).toBe(Device.controllable);
            expect(connectable.services.trainer).toBeDefined();

            // The FTMS handshake unlocked control through its control point.
            expect(control.writes).toHaveLength(1);
            expect(control.writes[0].value[0]).toBe(0x00);
        });

        test('FTMS wins when FEC and WCPS are also present', async () => {
            const ftmsControl = FakeCharacteristic({uuid: uuids.fitnessMachineControlPoint, replyToCommands: true});
            const ibd = characteristic(uuids.indoorBikeData);
            const fec2 = characteristic(uuids.fec2);
            const fec3 = characteristic(uuids.fec3);
            const wahooControl = characteristic(uuids.wahooTrainer);
            const powerMeasurement = characteristic(uuids.cyclingPowerMeasurement);

            const device = FakeBluetoothDevice({
                id: 'multi-protocol',
                name: 'Multi Protocol',
                services: [
                    service(uuids.fitnessMachine, [ibd, ftmsControl]),
                    service(uuids.fec, [fec2, fec3]),
                    service(uuids.wahooFitnessMachine, []),
                    service(uuids.cyclingPower, [powerMeasurement, wahooControl]),
                ],
            });
            const connectable = Connectable({device});

            await connectable.connect();
            await settle();

            expect(connectable.getDeviceType()).toBe(Device.controllable);
            expect(ftmsControl.writes).toHaveLength(1);
            // Losing protocols must stay untouched: two active control
            // services make trainers clash.
            expect(fec3.writes).toHaveLength(0);
            expect(wahooControl.writes).toHaveLength(0);
        });

        test('FEC is chosen over WCPS when FTMS is absent', async () => {
            jest.useFakeTimers();
            try {
                const fec3 = characteristic(uuids.fec3);
                const wahooControl = characteristic(uuids.wahooTrainer);
                const device = FakeBluetoothDevice({
                    id: 'fec-wcps',
                    name: 'FEC Wahoo',
                    services: [
                        service(uuids.fec, [characteristic(uuids.fec2), fec3]),
                        service(uuids.wahooFitnessMachine, []),
                        service(uuids.cyclingPower, [
                            characteristic(uuids.cyclingPowerMeasurement),
                            wahooControl,
                        ]),
                    ],
                });
                const connectable = Connectable({device});

                // The FEC handshake sends user data and wind defaults with
                // one-second gaps between them.
                const pending = connectable.connect();
                await jest.advanceTimersByTimeAsync(2 * 1000);
                await pending;

                expect(connectable.getDeviceType()).toBe(Device.controllable);
                expect(fec3.writes.length).toBeGreaterThan(0);
                expect(wahooControl.writes).toHaveLength(0);
            } finally {
                jest.useRealTimers();
            }
        });

        test('WCPS is chosen when only Wahoo control is present', async () => {
            jest.useFakeTimers();
            try {
                const {device, wahooControl} = wcpsDevice();
                const connectable = Connectable({device});

                // The Wahoo handshake unlocks control and sends settings with
                // one-second gaps between the steps.
                const pending = connectable.connect();
                await jest.advanceTimersByTimeAsync(3 * 1000);
                await pending;

                expect(connectable.getDeviceType()).toBe(Device.controllable);
                expect(wahooControl.writes.length).toBeGreaterThan(0);
            } finally {
                jest.useRealTimers();
            }
        });

        test('a heart rate device becomes a heart rate monitor', async () => {
            const hrm = characteristic(uuids.heartRateMeasurement);
            const device = FakeBluetoothDevice({
                id: 'hrm',
                name: 'Heart Rate Monitor',
                services: [service(uuids.heartRate, [hrm])],
            });
            const connectable = Connectable({device});

            await connectable.connect();
            await settle();

            expect(connectable.getDeviceType()).toBe(Device.heartRateMonitor);
            expect(connectable.services.hrs).toBeDefined();
        });

        test('a power meter without trainer control becomes a power meter', async () => {
            const measurement = characteristic(uuids.cyclingPowerMeasurement);
            const device = FakeBluetoothDevice({
                id: 'power-meter',
                name: 'Power Meter',
                services: [service(uuids.cyclingPower, [measurement])],
            });
            const connectable = Connectable({device});

            await connectable.connect();
            await settle();

            expect(connectable.getDeviceType()).toBe(Device.powerMeter);
            expect(connectable.services.cps).toBeDefined();
        });
    });

    describe('dropout recovery', () => {
        test('a dropout prefers watchAdvertisements and reconnects on discovery', async () => {
            const {device} = ftmsDevice({watchAdvertisements: true});
            const bluetooth = FakeBluetooth({devices: [device]});
            installBluetooth(bluetooth);

            const watchAdvertisements = jest.spyOn(device, 'watchAdvertisements');
            const connectable = Connectable({device});
            await connectable.connect();
            await settle();
            expect(connectable.isConnected()).toBe(true);

            // The radio link drops without the app asking.
            device.dropConnection();
            await settle();

            // Recovery waits for a fresh advertisement from the known device.
            expect(bluetooth.getDevicesCount).toBe(1);
            expect(watchAdvertisements).toHaveBeenCalledTimes(1);

            device.advertise();
            await settle();

            expect(connectable.isConnected()).toBe(true);
            expect(device.gatt.connectCount).toBe(2);
        });

        test('without watchAdvertisements a dropout falls back to a direct reconnect', async () => {
            const {device} = ftmsDevice({watchAdvertisements: false});
            const bluetooth = FakeBluetooth({devices: [device]});
            installBluetooth(bluetooth);

            const connectable = Connectable({device});
            await connectable.connect();
            await settle();
            expect(connectable.isConnected()).toBe(true);

            device.dropConnection();
            await settle();

            expect(connectable.isConnected()).toBe(true);
            expect(device.gatt.connectCount).toBe(2);
            expect(bluetooth.getDevicesCount).toBe(0);
        });

        test('a reconnect swaps to a fresh listener generation', async () => {
            // The fallback path (no watchAdvertisements) reconnects through the
            // retained device; each connect aborts the previous generation's
            // listeners before registering its own.
            const {device} = ftmsDevice({watchAdvertisements: false});
            const onDisconnect = jest.fn();
            const connectable = Connectable({device, onDisconnect});
            await connectable.connect();
            await settle();
            expect(onDisconnect).toHaveBeenCalledTimes(0);

            // Dropout one triggers the fallback reconnect; the new
            // generation registers its own disconnect listener.
            device.dropConnection();
            await settle();
            expect(onDisconnect).toHaveBeenCalledTimes(1);
            expect(device.gatt.connectCount).toBe(2);
            expect(connectable.isConnected()).toBe(true);

            // The reconnected generation still sees a later dropout: its
            // listener only took effect because the stale generation's was
            // aborted first, so listeners never stack.
            device.dropConnection();
            await settle();
            expect(onDisconnect).toHaveBeenCalledTimes(2);
            expect(device.gatt.connectCount).toBe(3);
        });

        test('a deliberate disconnect notifies once and never reconnects', async () => {
            const {device} = ftmsDevice({watchAdvertisements: true});
            const onDisconnect = jest.fn();
            const connectable = Connectable({device, onDisconnect});

            await connectable.connect();
            await settle();

            jest.useFakeTimers();
            try {
                // The trainer reset settles for a second before the link ends.
                const pending = connectable.disconnect();
                await jest.advanceTimersByTimeAsync(1000);
                await pending;
            } finally {
                jest.useRealTimers();
            }
            await settle();

            expect(connectable.isConnected()).toBe(false);
            // The app-level callback ran once; the aborted generation listener
            // did not double it when the browser fired the disconnect event.
            expect(onDisconnect).toHaveBeenCalledTimes(1);
            expect(device.gatt.connectCount).toBe(1);
        });
    });
});
