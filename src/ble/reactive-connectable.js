/*
 * Bridges Bluetooth connections and Too Many Watts's app events. Connection callbacks
 * update device panels, decoded measurements feed the selected data sources,
 * and training-target changes become trainer commands. While a trainer is connected
 * in ERG mode, a keep-alive re-sends the current power target so the load survives a
 * trainer-side glitch, and a reconnect re-applies the current mode and targets, so
 * resuming does not depend on the trainer firmware remembering them. Most connection
 * details stay in Connectable; this file decides how they affect the running app.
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
    const keepAliveMs = args.keepAliveMs ?? 4000;
    const keepAliveRetryMs = args.keepAliveRetryMs ?? 1000;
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

    // Mirrors of the current db targets, updated by the subscriptions below whether
    // or not a device is connected, so a reconnect can re-apply them. Null means no
    // target has been dispatched yet and there is nothing to re-apply.
    let powerTarget = null;
    let resistanceTarget = null;
    let slopeTarget = null;

    // ERG keep-alive timer chain; see startKeepAlive. The epoch is bumped on stop, so
    // a tick whose write is still in flight when the chain stops cannot reschedule it.
    let keepAliveTimer = null;
    let keepAliveEpoch = 0;
    let keepAliveSent = null;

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
        // The trainer firmware may not retain a target across a dropout: re-apply the
        // current mode and targets so the ride resumes at the right load.
        applyCurrentTargets();
        startKeepAlive();
    }

    // Clear readings only where this connection is the selected source, not another live sensor.
    function onDisconnect() {
        xf.dispatch(`${getIdentifier()}:disconnected`);
        xf.dispatch(`${getIdentifier()}:name`, '--');
        stopKeepAlive();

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
        if(equals(mode, ControlMode.erg)) {
            startKeepAlive();
        } else {
            stopKeepAlive();
        }
    }

    // Reserved subscription: weight updates currently do not send a Bluetooth command.
    function onUserWeight(x) {
        if(!connectable.isConnected()) return;
    }

    // Send watts only in ERG mode, where the trainer holds a requested power.
    function onPowerTarget(x) {
        powerTarget = x;
        if(!connectable.isConnected() ||
           !equals(mode, ControlMode.erg)) return;
        connectable.services.trainer.setPowerTarget({power: powerTarget});
        startKeepAlive();
    }

    // Send a resistance target only when resistance mode, rather than power/slope mode, is active.
    function onResistanceTarget(x) {
        resistanceTarget = x;
        if(!connectable.isConnected() ||
           !equals(mode, ControlMode.resistance)) return;
        connectable.services.trainer.setResistanceTarget({
            resistance: resistanceTarget,
        });
    }

    // Send percent road grade only in simulated-road mode.
    function onSlopeTarget(x) {
        slopeTarget = x;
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

    // Re-apply the mirrored mode and targets after a connect or reconnect.
    function applyCurrentTargets() {
        const trainer = connectable.services?.trainer;
        if(!equals(deviceType, Device.controllable) || !exists(trainer)) return;

        if(equals(mode, ControlMode.erg) && powerTarget != null) {
            trainer.setPowerTarget({power: powerTarget});
        } else if(equals(mode, ControlMode.resistance) && resistanceTarget != null) {
            trainer.setResistanceTarget({resistance: resistanceTarget});
        } else if(equals(mode, ControlMode.sim) && slopeTarget != null) {
            trainer.setSimulation({grade: slopeTarget});
        }
    }

    // ERG keep-alive: between writes the trainer firmware alone holds the requested
    // load, so periodically re-send the current (unchanged) power target. A refused or
    // failed write resets the chain to the short retry window instead of waiting a
    // full period: the command queue holds a refused target and re-sends it once it
    // wins control back, and a transport failure is retried promptly.
    function startKeepAlive() {
        if(keepAliveTimer != null) return;
        if(!equals(deviceType, Device.controllable) || !keepAliveActive()) return;
        keepAliveTimer = setTimeout(keepAliveTick, keepAliveMs);
    }

    function stopKeepAlive() {
        // Bumped first so a tick still awaiting its write cannot reschedule the chain.
        keepAliveEpoch += 1;
        if(keepAliveTimer == null) return;
        clearTimeout(keepAliveTimer);
        keepAliveTimer = null;
    }

    async function keepAliveTick() {
        const epoch = keepAliveEpoch;
        keepAliveTimer = null;
        if(!keepAliveActive()) return;

        const trainer = connectable.services?.trainer;
        if(exists(trainer)) {
            const accepted = await trainer.setPowerTarget({power: powerTarget});
            keepAliveSent = accepted ? powerTarget : null;
        }
        // The mode, link or the subscription itself may have changed while the write
        // was in flight; onMode, onDisconnect and stop must be able to end the chain.
        if(epoch !== keepAliveEpoch || !keepAliveActive() || keepAliveTimer != null) return;
        keepAliveTimer = setTimeout(keepAliveTick,
            equals(keepAliveSent, powerTarget) ? keepAliveMs : keepAliveRetryMs);
    }

    function keepAliveActive() {
        return !abortController?.signal.aborted &&
               connectable.isConnected() &&
               equals(mode, ControlMode.erg) &&
               powerTarget != null;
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
        stopKeepAlive();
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

