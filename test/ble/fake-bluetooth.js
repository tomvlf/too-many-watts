/*
 * A Jest-native fake of the Web Bluetooth surface used by src/ble/. It models
 * only the browser behaviour the connection layer depends on: EventTarget
 * listener semantics (registration dedupe, once, AbortSignal removal), GATT
 * operations that reject while another one is in flight, and device/service
 * discovery. Failure hooks let tests drive retry ladders, dropped links and
 * flaky browsers without hardware; hooks accept true (always fail) or a
 * positive count (fail the first N calls), matching Chrome's flaky first
 * connect. Test-only: no part of this file ships to athletes.
 */

// Chrome rejects overlapped GATT operations with this error; src/ble turns it
// into a retry, so the fake reproduces the exact name and message.
function gattBusyError() {
    const error = new Error('GATT operation already in progress');
    error.name = 'NetworkError';
    return error;
}

// Convert test byte lists into the DataView a real characteristic exposes.
function dataView(bytes) {
    if(bytes instanceof DataView) return bytes;
    if(bytes instanceof ArrayBuffer) return new DataView(bytes);
    if(ArrayBuffer.isView(bytes)) return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return new DataView(Uint8Array.from(bytes).buffer);
}

// A failure latch: true fails every call, a positive number fails that many
// leading calls, anything else never fails.
function FailureLatch(initial = false) {
    let remaining = initial;

    function trip() {
        if(remaining === true) return true;
        if(typeof remaining === 'number' && remaining > 0) {
            remaining -= 1;
            return true;
        }
        return false;
    }

    return Object.freeze({trip});
}

// EventTarget-like listener registry. The real API ignores a second
// registration with the same type, callback and capture flag, drops listeners
// whose AbortSignal is already aborted, removes a listener when its signal
// later fires, and removes a once-listener before invoking it. src/ble relies
// on all four (startNotifications re-subscribes after stop, and connect aborts
// a previous generation's device listeners on reconnect).
function ListenerRegistry(owner) {
    const listeners = [];

    function optionsOf(options) {
        return typeof options === 'boolean' ? {capture: options} : (options ?? {});
    }

    function addEventListener(type, callback, options = {}) {
        const {capture, once, signal} = optionsOf(options);

        // An aborted signal means the browser never registers the listener.
        if(signal?.aborted) return;

        const duplicate = listeners.some(listener =>
            listener.type === type &&
            listener.callback === callback &&
            listener.capture === capture);
        if(duplicate) return;

        const entry = {type, callback, capture, once: !!(once)};
        listeners.push(entry);

        if(signal) {
            signal.addEventListener('abort', function onAbort() {
                const index = listeners.indexOf(entry);
                if(index !== -1) listeners.splice(index, 1);
            });
        }
    }

    function removeEventListener(type, callback, options = {}) {
        const {capture} = optionsOf(options);
        const index = listeners.findIndex(listener =>
            listener.type === type &&
            listener.callback === callback &&
            listener.capture === capture);
        if(index !== -1) listeners.splice(index, 1);
    }

    // Synchronous dispatch: listeners see the owning object as target, like a
    // browser event, and extra fields ride along on the event object.
    function dispatchEvent(type, extra = {}) {
        const event = Object.assign({type, target: owner}, extra);

        for(const listener of listeners.filter(listener => listener.type === type)) {
            if(listener.once) removeEventListener(listener.type, listener.callback, listener.capture);
            listener.callback(event);
        }
    }

    function listenerCount(type) {
        return listeners.filter(listener => listener.type === type).length;
    }

    return Object.freeze({
        addEventListener,
        removeEventListener,
        dispatchEvent,
        listenerCount,
    });
}

// One readable/writable device value with notification support. notify()
// delivers an update exactly like the browser: the value lands on the
// characteristic and characteristicvaluechanged reaches the listeners. writes
// records every accepted write so tests can assert command bytes.
function FakeCharacteristic(args = {}) {
    const uuid = args.uuid;

    const startLatch = FailureLatch(args.failStartNotifications);
    const stopLatch = FailureLatch(args.failStopNotifications);
    const writeLatch = FailureLatch(args.failWrite);
    const readLatch = FailureLatch(args.failRead);

    let notifying = false;
    let busy = false;
    let value = args.value ? dataView(args.value) : null;

    // A real trainer answers each control-point command with a response notification;
    // the fake answers success so a command queue waiting for the reply can proceed.
    // replyResults scripts other result codes (e.g. 0x05 control not permitted), one
    // per command reply in order; when the script runs dry it answers success again.
    const replyToCommands = args.replyToCommands === true;
    const replyResults = [...(args.replyResults ?? [])];
    function replyToCommand(request) {
        if(!replyToCommands || !notifying) return;
        const opCode = new Uint8Array(request.buffer, request.byteOffset, request.byteLength)[0];
        const result = replyResults.length > 0 ? replyResults.shift() : 0x01;
        value = dataView([0x80, opCode, result]);
        registry.dispatchEvent('characteristicvaluechanged');
    }

    const writes = [];

    const api = {};
    const registry = ListenerRegistry(api);

    async function startNotifications() {
        if(busy) throw gattBusyError();
        if(startLatch.trip()) throw new Error('startNotifications failed');

        notifying = true;
    }

    async function stopNotifications() {
        if(busy) throw gattBusyError();
        if(stopLatch.trip()) throw new Error('stopNotifications failed');

        notifying = false;
    }

    async function readValue() {
        if(busy) throw gattBusyError();
        if(readLatch.trip()) throw new Error('readValue failed');

        return value;
    }

    async function writeValueWithResponse(input) {
        if(busy) throw gattBusyError();
        if(writeLatch.trip()) throw new Error('writeValueWithResponse failed');

        value = dataView(input);
        writes.push({method: 'writeValueWithResponse', value: Array.from(new Uint8Array(value.buffer))});
        replyToCommand(value);
    }

    // Some browsers only ship the deprecated writeValue; the connection layer
    // falls back to it, so the fake offers the same pair of methods.
    async function writeValue(input) {
        if(busy) throw gattBusyError();
        if(writeLatch.trip()) throw new Error('writeValue failed');

        value = dataView(input);
        writes.push({method: 'writeValue', value: Array.from(new Uint8Array(value.buffer))});
        replyToCommand(value);
    }

    // Object.assign would flatten getters into plain values, so state
    // observers are installed as real accessor properties.
    Object.defineProperties(api, {
        notifying: {
            get() { return notifying; },
        },
        value: {
            get() { return value; },
        },
    });

    Object.assign(api, {
        uuid,

        // Test hook: simulate a GATT operation already in flight on the radio.
        setBusy(next) { busy = next; },

        startNotifications,
        stopNotifications,
        readValue,
        addEventListener: registry.addEventListener,
        removeEventListener: registry.removeEventListener,

        // Test hooks: deliver an update, inspect registered listeners.
        notify(input) {
            value = dataView(input);
            registry.dispatchEvent('characteristicvaluechanged');
        },
        listenerCount: registry.listenerCount,
        writes,
    });

    // Browsers without writeValueWithResponse expose only writeValue; the
    // characteristic layer detects its absence, so the fake can omit it.
    if(args.legacyWritesOnly !== true) {
        api.writeValueWithResponse = writeValueWithResponse;
    }
    api.writeValue = writeValue;

    return Object.freeze(api);
}

// A discovered GATT service: characteristics are looked up by UUID, and
// getCharacteristics returns the raw list so duplicates stay visible.
function FakeGattService(args = {}) {
    const characteristics = args.characteristics ?? [];

    return Object.freeze({
        uuid: args.uuid,
        isPrimary: args.isPrimary ?? true,
        device: args.device,

        async getCharacteristic(uuid) {
            return characteristics.find(characteristic => characteristic.uuid === uuid) ?? null;
        },
        async getCharacteristics() {
            return [...characteristics];
        },
    });
}

// The per-device GATT server. connect can fail (flaky first connect) or hang
// (a radio that never answers); disconnect fires gattserverdisconnected on the
// device for both deliberate disconnects and dropped links, like Chrome.
function FakeGattServer(args = {}) {
    let connected = false;
    let connectCount = 0;

    const connectLatch = FailureLatch(args.failConnect);

    const server = {};

    async function connect() {
        connectCount += 1;

        // Never settles, so a caller without its own timeout would wait forever.
        if(args.hangConnect) return new Promise(() => {});

        if(connectLatch.trip()) throw new Error('connect failed');

        connected = true;
        return server;
    }

    async function disconnect() {
        connected = false;
        args.onDisconnected?.();
    }

    // Object.assign would flatten getters into plain values, so the state
    // observers are installed as real accessor properties.
    Object.defineProperties(server, {
        connected: {
            get() { return connected; },
        },
        connectCount: {
            get() { return connectCount; },
        },
    });

    Object.assign(server, {
        device: args.device,
        connect,
        disconnect,
        async getPrimaryServices() { return [...(args.services ?? [])]; },
    });

    return Object.freeze(server);
}

// A browser Bluetooth device. The object stays intentionally unfrozen so tests
// can override methods with spies; watchAdvertisements is omitted when
// watchAdvertisements is false, matching browsers without that API.
function FakeBluetoothDevice(args = {}) {
    const device = {};
    const registry = ListenerRegistry(device);

    const gatt = FakeGattServer({
        device,
        services: args.services ?? [],
        failConnect: args.failConnect,
        hangConnect: args.hangConnect,
        onDisconnected: () => registry.dispatchEvent('gattserverdisconnected'),
    });

    Object.assign(device, {
        id: args.id ?? 'fake-device-id',
        name: args.name ?? 'Fake Device',
        gatt,
        addEventListener: registry.addEventListener,
        removeEventListener: registry.removeEventListener,

        // Test hook: the link drops without the app asking, like stepping away
        // from the trainer; Chrome still fires gattserverdisconnected.
        dropConnection() { gatt.disconnect(); },

        // Test hook: broadcast the device's "I am nearby" advertisement, which
        // resolves a pending watch() reconnection.
        advertise() {
            registry.dispatchEvent('advertisementreceived', {device});
        },

        listenerCount: registry.listenerCount,
    });

    if(args.watchAdvertisements !== false) {
        device.watchAdvertisements = async function watchAdvertisements() {
            return true;
        };
    }

    return device;
}

// A stand-in for navigator.bluetooth: requestDevice picks from the granted
// devices (default: the first one, or a custom picker for filter-sensitive
// tests) and getDevices returns the browser's permission cache. The call
// counters let tests assert which discovery path the app took.
function FakeBluetooth(args = {}) {
    const devices = args.devices ?? [];
    const picker = args.picker ?? ((known) => known[0]);

    let requestDeviceCount = 0;
    let getDevicesCount = 0;

    const api = {};

    // Object.assign would flatten getters into plain values, so the call
    // counters are installed as real accessor properties.
    Object.defineProperties(api, {
        requestDeviceCount: {
            get() { return requestDeviceCount; },
        },
        getDevicesCount: {
            get() { return getDevicesCount; },
        },
    });

    Object.assign(api, {
        async requestDevice(options = {}) {
            requestDeviceCount += 1;

            const device = picker(devices, options);
            if(!device) throw new Error('requestDevice: no device matched the filter');

            return device;
        },
        async getDevices() {
            getDevicesCount += 1;
            return [...devices];
        },
    });

    return Object.freeze(api);
}

// Install a fake as the page's navigator.bluetooth; jsdom allows the write.
function installBluetooth(fake) {
    navigator.bluetooth = fake;
}

export {
    FakeCharacteristic,
    FakeGattService,
    FakeGattServer,
    FakeBluetoothDevice,
    FakeBluetooth,
    FailureLatch,
    ListenerRegistry,
    installBluetooth,
    dataView,
    gattBusyError,
};
