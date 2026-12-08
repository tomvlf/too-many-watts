/*
 * Direct tests for the app-event bridge over one Bluetooth connection:
 * decoded fields are routed onto the xf bus only when this connection is the
 * selected source, trainer targets are written only in the matching control
 * mode, and a disconnect zeroes readings only for the selected source. The
 * real xf event system and the real FTMS trainer protocol run against a fake
 * Web Bluetooth device, so routing is exercised exactly as the app drives it.
 */

/**
 * @jest-environment jsdom
 */

import { xf } from '../../src/functions.js';
import { models } from '../../src/models/models.js';
import ReactiveConnectable from '../../src/ble/reactive-connectable.js';
import { Device, ControlMode } from '../../src/ble/enums.js';
import { uuids } from '../../src/ble/web-ble.js';
import { DB_EVENTS, MODEL_EVENTS } from '../../src/state/events.js';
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

// Record every payload sent to an app event; subscriptions are removed after
// each test, like test/platform/db-state.test.js does.
const record = event => {
    const seen = [];
    const wrapper = xf.sub(event, value => seen.push(value));
    subscriptions.push([event, wrapper]);
    return seen;
};

let subscriptions = [];

afterEach(() => {
    for(const [event, wrapper] of subscriptions) xf.unsub(event, wrapper);
    subscriptions = [];
});

// Let already-resolved promises settle, like a browser turn of the event loop.
async function settle() {
    await new Promise(resolve => setTimeout(resolve, 0));
}

// The selected-source map announced through the app event bus.
function announceSources(overrides = {}) {
    xf.dispatch(DB_EVENTS.field('sources'), {
        sources: Object.assign({}, models.sources.default, overrides),
    });
}

// An FTMS trainer with measurement and control point, plus a battery service.
function makeReactiveTrainer() {
    const ibd = FakeCharacteristic({uuid: uuids.indoorBikeData});
    const control = FakeCharacteristic({uuid: uuids.fitnessMachineControlPoint, replyToCommands: true});
    const battery = FakeCharacteristic({uuid: uuids.batteryLevel});

    const device = FakeBluetoothDevice({
        id: 'trainer',
        name: 'Fake Trainer',
        services: [
            FakeGattService({uuid: uuids.fitnessMachine, characteristics: [ibd, control]}),
            FakeGattService({uuid: uuids.battery, characteristics: [battery]}),
        ],
    });
    installBluetooth(FakeBluetooth({devices: [device]}));

    const reactive = ReactiveConnectable({
        deviceType: Device.controllable,
        filter: {filters: []},
    });

    return {reactive, ibd, control, battery, device};
}

// Connect through the same UI switch event the app uses.
async function connectViaSwitch(reactive) {
    xf.dispatch(`ui:${reactive.getIdentifier()}:switch`);
    await settle();
}

// An indoor-bike-data frame with instantaneous speed, power and heart rate.
function ibdFrame({speed = 0, power = 0, heartRate = 0} = {}) {
    return [
        0x40, 0x02,
        (speed * 100) & 0xff, (speed * 100) >> 8,
        power & 0xff, power >> 8,
        heartRate,
    ];
}

// An FTMS trainer whose control point answers from a scripted result-code list, so a
// test can make it refuse control. Pushes the connection into the shared cleanup.
function trainerWithReplyResults(replyResults) {
    const ibd = FakeCharacteristic({uuid: uuids.indoorBikeData});
    const control = FakeCharacteristic({
        uuid: uuids.fitnessMachineControlPoint,
        replyToCommands: true,
        replyResults,
    });
    const battery = FakeCharacteristic({uuid: uuids.batteryLevel});

    const device = FakeBluetoothDevice({
        id: 'trainer',
        name: 'Fake Trainer',
        services: [
            FakeGattService({uuid: uuids.fitnessMachine, characteristics: [ibd, control]}),
            FakeGattService({uuid: uuids.battery, characteristics: [battery]}),
        ],
    });
    installBluetooth(FakeBluetooth({devices: [device]}));

    const reactive = ReactiveConnectable({
        deviceType: Device.controllable,
        filter: {filters: []},
    });
    instances.push(reactive);
    announceSources();

    return {reactive, control, device};
}

// Connect while Jest fake timers are active: the chain of awaits settles while the
// fake clock advances, no real waits needed.
async function connectAdvancing(reactive, ms = 1000) {
    xf.dispatch(`ui:${reactive.getIdentifier()}:switch`);
    await jest.advanceTimersByTimeAsync(ms);
}

// Every ReactiveConnectable made by a helper, stopped after each test.
let instances = [];

describe('ReactiveConnectable', () => {

    afterEach(() => {
        for(const instance of instances) instance.stop();
        instances = [];
        announceSources();
    });

    // Every test builds its own connection and stops its subscriptions after.
    function trainer() {
        const made = makeReactiveTrainer();
        instances.push(made.reactive);
        announceSources();
        return made;
    }

    test('the UI switch connects and dispatches connection status events', async () => {
        const {reactive} = trainer();
        const connecting = record(`${reactive.getIdentifier()}:connecting`);
        const connected = record(`${reactive.getIdentifier()}:connected`);
        const names = record(`${reactive.getIdentifier()}:name`);

        await connectViaSwitch(reactive);

        expect(connecting).toHaveLength(1);
        expect(connected).toHaveLength(1);
        expect(names).toEqual(['Fake Trainer']);
        expect(reactive.isConnected()).toBe(true);
        expect(reactive.getName()).toBe('Fake Trainer');
    });

    test('a failed connect dispatches disconnected', async () => {
        const made = trainer();
        made.device.gatt = Object.create(made.device.gatt);
        Object.defineProperty(made.device.gatt, 'connect', {
            value: async () => { throw new Error('connect failed'); },
        });
        const disconnected = record(`${made.reactive.getIdentifier()}:disconnected`);

        await connectViaSwitch(made.reactive);

        expect(made.reactive.isConnected()).toBe(false);
        expect(disconnected).toHaveLength(1);
    });

    test('decoded fields reach the bus only for the selected source', async () => {
        const {reactive, ibd} = trainer();
        const power = record(MODEL_EVENTS.power);
        const speed = record(MODEL_EVENTS.speed);
        const heartRate = record(MODEL_EVENTS.heartRate);

        await connectViaSwitch(reactive);

        // Default sources select this controllable for power and speed, but
        // a separate heart rate monitor for heart rate.
        ibd.notify(ibdFrame({speed: 30, power: 200, heartRate: 120}));

        expect(power).toEqual([200]);
        expect(speed).toEqual([30 / 3.6]);
        expect(heartRate).toEqual([]);

        // Another connection becomes the selected power source: readings from
        // this device must no longer reach the bus. The frame carries only
        // power, so the still-selected speed is not announced either.
        announceSources({power: 'ble:powerMeter'});
        ibd.notify([0x41, 0x00, 250, 0x00]);

        expect(power).toEqual([200]);
        expect(speed).toEqual([30 / 3.6]);
    });

    test('battery level reaches the bus without source selection', async () => {
        const {reactive, battery} = trainer();
        const batteryLevel = record(`${reactive.getIdentifier()}:batteryLevel`);

        await connectViaSwitch(reactive);

        battery.notify([95]);

        expect(batteryLevel).toEqual([95]);
    });

    test('trainer targets are written only in the matching control mode', async () => {
        const {reactive, control} = trainer();
        await connectViaSwitch(reactive);

        // The FTMS handshake unlocked control during setup.
        expect(control.writes).toHaveLength(1);

        // ERG mode forwards power targets as commands.
        xf.dispatch(DB_EVENTS.field('mode'), {mode: ControlMode.erg});
        xf.dispatch(DB_EVENTS.field('powerTarget'), {powerTarget: 200});
        xf.dispatch(DB_EVENTS.field('slopeTarget'), {slopeTarget: 5});

        expect(control.writes).toHaveLength(2);
        expect(control.writes[1].value).toEqual([0x05, 200, 0x00]);

        // Simulation mode forwards slope targets, not power targets. The command queue
        // serializes writes, so let the previous reply settle before asserting.
        xf.dispatch(DB_EVENTS.field('mode'), {mode: ControlMode.sim});
        xf.dispatch(DB_EVENTS.field('powerTarget'), {powerTarget: 250});
        xf.dispatch(DB_EVENTS.field('slopeTarget'), {slopeTarget: 8});
        await settle();

        expect(control.writes).toHaveLength(3);
        expect(control.writes[2].value[0]).toBe(0x11);

        // Resistance mode forwards resistance targets.
        xf.dispatch(DB_EVENTS.field('mode'), {mode: ControlMode.resistance});
        xf.dispatch(DB_EVENTS.field('powerTarget'), {powerTarget: 260});
        xf.dispatch(DB_EVENTS.field('resistanceTarget'), {resistanceTarget: 30});
        await settle();

        expect(control.writes).toHaveLength(4);
        expect(control.writes[3].value[0]).toBe(0x04);
    });

    test('disconnect zeroes readings only for the selected source', async () => {
        const {reactive, ibd} = trainer();
        const power = record(MODEL_EVENTS.power);
        const disconnected = record(`${reactive.getIdentifier()}:disconnected`);
        const names = record(`${reactive.getIdentifier()}:name`);

        await connectViaSwitch(reactive);
        ibd.notify(ibdFrame({power: 200}));
        expect(power).toEqual([200]);

        // A deliberate disconnect releases the trainer (which settles for a
        // second) and zeroes the selected readings.
        jest.useFakeTimers();
        try {
            const pending = reactive.disconnect();
            await jest.advanceTimersByTimeAsync(1000);
            await pending;
        } finally {
            jest.useRealTimers();
        }

        expect(disconnected).toHaveLength(1);
        expect(names).toContain('--');
        expect(power).toEqual([200, 0]);

        // Reconnect, then hand the power source to another connection.
        await connectViaSwitch(reactive);
        expect(reactive.isConnected()).toBe(true);
        announceSources({power: 'ble:powerMeter'});

        jest.useFakeTimers();
        try {
            const pending = reactive.disconnect();
            await jest.advanceTimersByTimeAsync(1000);
            await pending;
        } finally {
            jest.useRealTimers();
        }

        expect(disconnected).toHaveLength(2);
        // No zero this time: another connection owns the power source.
        expect(power).toEqual([200, 0]);
    });

    test('a reconnect re-applies the current mode and targets', async () => {
        const {reactive, control} = trainer();
        await connectViaSwitch(reactive);

        xf.dispatch(DB_EVENTS.field('mode'), {mode: ControlMode.erg});
        xf.dispatch(DB_EVENTS.field('powerTarget'), {powerTarget: 240});
        await settle();
        expect(control.writes.filter(w => w.value[0] === 0x05)).toHaveLength(1);

        // Deliberate disconnect (the trainer reset settles for a second), then reconnect.
        jest.useFakeTimers();
        try {
            const pending = reactive.disconnect();
            await jest.advanceTimersByTimeAsync(1000);
            await pending;
            // Nothing re-dispatches the target while the link is down.
            expect(control.writes.filter(w => w.value[0] === 0x05)).toHaveLength(1);

            await connectAdvancing(reactive);
        } finally {
            jest.useRealTimers();
        }

        // The reconnect handshake is followed by the current target re-applied from the
        // mirrored db values, without waiting for the next workout step.
        const targets = control.writes.filter(w => w.value[0] === 0x05);
        expect(targets).toHaveLength(2);
        expect(targets[1].value).toEqual([0x05, 240, 0]);
    });

    test('the ERG keep-alive re-sends an unchanged power target and stops outside ERG', async () => {
        const {reactive, control} = trainer();
        const targetWrites = () => control.writes.filter(w => w.value[0] === 0x05);

        jest.useFakeTimers();
        try {
            await connectAdvancing(reactive);

            xf.dispatch(DB_EVENTS.field('mode'), {mode: ControlMode.erg});
            xf.dispatch(DB_EVENTS.field('powerTarget'), {powerTarget: 200});
            await jest.advanceTimersByTimeAsync(1000);
            expect(targetWrites()).toHaveLength(1);

            // The unchanged target is re-sent on every keep-alive period.
            await jest.advanceTimersByTimeAsync(4000);
            expect(targetWrites()).toHaveLength(2);
            expect(targetWrites()[1].value).toEqual([0x05, 200, 0]);
            await jest.advanceTimersByTimeAsync(4000);
            expect(targetWrites()).toHaveLength(3);

            // Leaving ERG mode stops the keep-alive.
            xf.dispatch(DB_EVENTS.field('mode'), {mode: ControlMode.sim});
            await jest.advanceTimersByTimeAsync(8000);
            expect(targetWrites()).toHaveLength(3);
        } finally {
            jest.useRealTimers();
        }
    });

    test('a refused keep-alive write is held and re-sent once control is regained', async () => {
        // The trainer grants the handshake and the first target, then another app takes
        // control: it refuses the keep-alive target, the inline re-request and the first
        // background re-request, then grants control again and accepts the re-sent target.
        const {reactive, control} = trainerWithReplyResults([0x01, 0x01, 0x05, 0x05, 0x05, 0x01, 0x01]);
        const targetWrites = () => control.writes.filter(w => w.value[0] === 0x05);

        jest.useFakeTimers();
        try {
            await connectAdvancing(reactive);

            xf.dispatch(DB_EVENTS.field('mode'), {mode: ControlMode.erg});
            xf.dispatch(DB_EVENTS.field('powerTarget'), {powerTarget: 200});
            await jest.advanceTimersByTimeAsync(1000);
            expect(targetWrites()).toHaveLength(1);

            // The first keep-alive is refused: the queue holds the target and asks for
            // control again in the background.
            await jest.advanceTimersByTimeAsync(4000);
            expect(targetWrites()).toHaveLength(2);

            // The retry window and two throttled background rounds follow; the second
            // wins control and the held target is re-sent.
            await jest.advanceTimersByTimeAsync(7000);
            expect(targetWrites()).toHaveLength(3);
            expect(targetWrites()[2].value).toEqual([0x05, 200, 0]);
            // Handshake, inline re-request and two background re-requests.
            expect(control.writes.filter(w => w.value[0] === 0x00)).toHaveLength(4);
        } finally {
            jest.useRealTimers();
        }
    });

    test('a dropped link stops the background control re-request', async () => {
        // The trainer refuses the keep-alive and the inline re-request, then the link
        // drops while the background loop is waiting to ask again.
        const {reactive, control, device} = trainerWithReplyResults([0x01, 0x01, 0x05, 0x05]);
        const targetWrites = () => control.writes.filter(w => w.value[0] === 0x05);

        jest.useFakeTimers();
        try {
            await connectAdvancing(reactive);

            xf.dispatch(DB_EVENTS.field('mode'), {mode: ControlMode.erg});
            xf.dispatch(DB_EVENTS.field('powerTarget'), {powerTarget: 200});
            await jest.advanceTimersByTimeAsync(1000);
            expect(targetWrites()).toHaveLength(1);

            await jest.advanceTimersByTimeAsync(4000);
            expect(targetWrites()).toHaveLength(2);
            expect(control.writes.filter(w => w.value[0] === 0x00)).toHaveLength(2);

            // The link drops mid-recovery: the queue is cleared, so no further control
            // requests or target re-sends reach the dead device.
            device.dropConnection();
            const writtenOnDrop = control.writes.length;
            await jest.advanceTimersByTimeAsync(10000);
            expect(control.writes.length).toBe(writtenOnDrop);
        } finally {
            jest.useRealTimers();
        }
    });
});
