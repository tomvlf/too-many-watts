/*
 * Bridges Bluetooth connections and Too Many Watts's app events. Connection callbacks
 * update device panels, decoded measurements feed the selected data sources,
 * and training-target changes become trainer commands. Most connection details
 * stay in Connectable; this file decides how they affect the running app.
 */

import { equals, exists, isArray, xf, print, } from '../functions.js';
import { models } from '../models/models.js';
import Connectable from './connectable.js';
import { webBle } from './web-ble.js';
import { Device, ControlMode, } from './enums.js';
import { DB_EVENTS, MODEL_EVENTS, UI_EVENTS } from '../state/events.js';

/**
 * Create one device-category connection and immediately subscribe to its UI events.
 * start/stop manage subscriptions, not the physical Bluetooth link. Identity and
 * connection methods are forwarded from the underlying Connectable.
 */
function ReactiveConnectable(args = {}) {
    // config
    const deviceType = args.deviceType ?? Device.generic;
    const filter = args.filter ?? webBle.filters.generic();
    const identifier = `ble:${deviceType}`;

    const connectable = Connectable({
        filter,
        onData,
        onConnecting,
        onConnected,
        onDisconnect,
        onConnectFail,
    });
    // end config

    // state
    let mode = ControlMode.erg;

    let abortController;
    let signal;
    // end state

    function getIdentifier() {
        return identifier;
    }

    // Connection callbacks publish category-specific status and device-name updates.
    function onConnecting() {
        xf.dispatch(`${getIdentifier()}:connecting`);
    }

    function onConnected() {
        xf.dispatch(`${getIdentifier()}:connected`);
        xf.dispatch(`${getIdentifier()}:name`, connectable.getName());
    }

    // Clear readings only where this connection is the selected source, not another live sensor.
    function onDisconnect() {
        xf.dispatch(`${getIdentifier()}:disconnected`);
        xf.dispatch(`${getIdentifier()}:name`, '--');

        if(models.sources.isSource('power', getIdentifier())) {
            xf.dispatch(MODEL_EVENTS.power, 0);
        }
        if(models.sources.isSource('cadence', getIdentifier())) {
            xf.dispatch(MODEL_EVENTS.cadence, 0);
        }
        if(models.sources.isSource('speed', getIdentifier())) {
            xf.dispatch(MODEL_EVENTS.speed, 0);
        }
        if(models.sources.isSource('heartRate', getIdentifier())) {
            xf.dispatch(MODEL_EVENTS.heartRate, 0);
        }
        if(models.sources.isSource('smo2', getIdentifier())) {
            xf.dispatch(MODEL_EVENTS.smo2, 0);
        }
        if(models.sources.isSource('thb', getIdentifier())) {
            xf.dispatch(MODEL_EVENTS.thb, 0);
        }
        if(models.sources.isSource('coreBodyTemperature', getIdentifier())) {
            xf.dispatch(MODEL_EVENTS.coreBodyTemperature, 0);
            xf.dispatch(MODEL_EVENTS.skinTemperature, 0);
        }
    }

    function onConnectFail() {
        xf.dispatch(`${getIdentifier()}:disconnected`);
    }

    // Route decoded fields; selected speed arrives in km/h and becomes metres/second for the app.
    // Button arrays and device-specific temperature/oxygen readings have their own event names.
    function onData(data) {
        if('power' in data && models.sources.isSource('power', identifier)) {
            xf.dispatch(MODEL_EVENTS.power, data.power);
        }

        if('cadence' in data && models.sources.isSource('cadence', identifier)) {
            xf.dispatch(MODEL_EVENTS.cadence, data.cadence);
        }

        if('speed' in data && models.sources.isSource('speed', identifier)) {
            xf.dispatch(MODEL_EVENTS.speed, models.speed.kmhToMps(data.speed));
        }

        if('heartRate' in data && models.sources.isSource('heartRate', identifier)) {
            xf.dispatch(MODEL_EVENTS.heartRate, data.heartRate);

            if('rrInterval' in data) {
                xf.dispatch(MODEL_EVENTS.rrInterval, data.rrInterval);
            }
        }

        if('batteryLevel' in data) {
            xf.dispatch(`${getIdentifier()}:batteryLevel`, data.batteryLevel);
            print.log(`:ble :device ${connectable.getName()} ${getIdentifier()} :battery-level ${data.batteryLevel}`);
        }

        if('currentSaturatedHemoglobin' in data) {
            xf.dispatch(MODEL_EVENTS.smo2, data.currentSaturatedHemoglobin);
        }

        if('totalHemoglobinSaturation' in data) {
            xf.dispatch(MODEL_EVENTS.thb, data.totalHemoglobinSaturation);
        }

        if('coreBodyTemperature' in data) {
            xf.dispatch(MODEL_EVENTS.coreBodyTemperature, data.coreBodyTemperature);
        }

        if('skinTemperature' in data) {
            xf.dispatch(MODEL_EVENTS.skinTemperature, data.skinTemperature);
        }

        if(isArray(data) && data.length > 0) {
            xf.dispatch(`${getIdentifier()}:buttonState`, data);
        }
    }

    // A UI switch disconnects the current device or asks the browser to choose a new one.
    async function onSwitch() {
        if(connectable.isConnected()) {
            connectable.disconnect();
        } else {
            connectable.connect({requesting: true});
        }
    }

    function onMode(x) {
        mode = x;
    }

    // Reserved subscription: weight updates currently do not send a Bluetooth command.
    function onUserWeight(x) {
        if(!connectable.isConnected()) return;
    }

    // Send watts only in ERG mode, where the trainer holds a requested power.
    function onPowerTarget(powerTarget) {
        if(!connectable.isConnected() ||
           !equals(mode, ControlMode.erg)) return;
        connectable.services.trainer.setPowerTarget({power: powerTarget});
    }

    // Send a resistance target only when resistance mode, rather than power/slope mode, is active.
    function onResistanceTarget(resistanceTarget) {
        if(!connectable.isConnected() ||
           !equals(mode, ControlMode.resistance)) return;
        connectable.services.trainer.setResistanceTarget({
            resistance: resistanceTarget,
        });
    }

    // Send percent road grade only in simulated-road mode.
    function onSlopeTarget(slopeTarget) {
        if(!connectable.isConnected() ||
           !equals(mode, ControlMode.sim)) return;
        connectable.services.trainer.setSimulation({grade: slopeTarget});
    }

    // Request a reset only from connected trainer services that implement it.
    function onTrainerReset() {
        if(!connectable.isConnected() ||
           !exists(connectable.services?.trainer?.reset)) return;
        connectable.services.trainer.reset();
    }

    function start() {
        abortController = new AbortController();
        signal = { signal: abortController.signal };

        xf.sub(`ui:${getIdentifier()}:switch`, onSwitch, signal);

        if(equals(deviceType, Device.controllable)) {
            xf.sub(DB_EVENTS.field('mode'),             onMode, signal);
            xf.sub(DB_EVENTS.field('weight'),           onUserWeight, signal);
            xf.sub(DB_EVENTS.field('powerTarget'),      onPowerTarget, signal);
            xf.sub(DB_EVENTS.field('resistanceTarget'), onResistanceTarget, signal);
            xf.sub(DB_EVENTS.field('slopeTarget'),      onSlopeTarget, signal);
            xf.sub(UI_EVENTS.trainerReset,    onTrainerReset, signal);
        }
    }

    function stop() {
        abortController.abort();
    }

    start();

    return Object.freeze({
        getIdentifier,
        start,
        stop,
        ...connectable
    });
}

export default ReactiveConnectable;

