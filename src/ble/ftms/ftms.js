/*
 * Uses the standard Bluetooth Fitness Machine Service (FTMS) to read a trainer
 * and control its load. Measurement updates become app data; control-point writes
 * go through the command queue (command-queue.js), which serializes them,
 * coalesces target bursts, checks result codes and keeps re-requesting control
 * in the background while the trainer reports it is not permitted. Setup first
 * asks permission to control the trainer.
 */

//
// Fitness Machine Service
//
import { equals, exists, expect, wait, print, } from '../../functions.js';
import { uuids, } from '../web-ble.js';
import { Service } from '../service.js';
import { indoorBikeData as indoorBikeDataParser } from './indoor-bike-data.js';
import { control as controlParser } from './control-point.js';
import { FtmsCommandQueue, RESULT_SUCCESS, } from './command-queue.js';

// Wrap an existing trainer service and extend Service's setup/start/stop with load-control methods.
function FTMS(args = {}) {

    const onData = args.onData;

    const gattService = expect(
        args.service, 'FTMS needs BluetoothRemoteGATTService!'
    );

    // Write command bytes and resolve with the trainer's reply notification.
    function send(bytes) {
        const control = service.characteristics.control;
        if(!exists(control)) return Promise.reject(new Error('FTMS: no control characteristic'));

        return control.write(bytes).then(res => res);
    }

    // The queue bridges writes to the replies arriving on this notification.
    const queue = FtmsCommandQueue({
        send,
        requestControl: () => controlParser.requestControl.encode(),
    });

    // Any received command response reaches the waiting command; the ordinary write
    // gate is released as well, so older non-queued writers stay unblocked.
    function onControlResponse(msg) {
        const control = service.characteristics.control;
        // it's important to release the control characteristic for writes
        // but that can happen only when a response has been received from
        // the control point characteristic
        control.release();
        queue.reply(msg);
    }

    // Request control after notifications are listening, so the trainer's reply can be received.
    async function protocol() {
        const control = service.characteristics.control;

        if(exists(control)) {
            const res = await queue.enqueue({
                label:  'request control',
                bytes:  controlParser.requestControl.encode(),
                requestCode: controlParser.requestControl.opCode,
            });
            return equals(res?.resultCode, RESULT_SUCCESS);
        }

        return false;
    }

    // Send a reset and wait one second for the trainer to settle before returning write success.
    async function reset() {
        const control = service.characteristics.control;

        if(exists(control)) {
            let res = await control.write(controlParser.reset.encode());
            await wait(1000);
            return res;
        }
        return false;
    }

    // Drop everything still queued, including a pending background control re-request,
    // before the service's updates stop, so a stopped service leaves no timers behind.
    async function stop() {
        queue.clear(new Error('FTMS: service stopped'));
        return service.stop();
    }

    const spec = {
        measurement: {
            uuid: uuids.indoorBikeData,
            notify: {callback: onData, parser: indoorBikeDataParser},
        },
        control: {
            uuid: uuids.fitnessMachineControlPoint,
            notify: {callback: onControlResponse, parser: controlParser.response},
        },
    };

    const service = Service({service: gattService, spec, protocol, });

    // this service has special write methods

    // Queue one trainer-control command in the shared target slot: a burst of changes
    // sends only the latest, and the boolean reports the trainer's acceptance.
    async function enqueueControl(label, encode, args, requestCode) {
        try {
            const response = await queue.enqueue({
                label,
                bytes: encode(args),
                slot: 'target',
                requestCode,
            });
            const accepted = equals(response?.resultCode, RESULT_SUCCESS);
            if(!accepted) {
                print.log(`:ftms :control-point ${label} refused: ${response?.resultCode}`);
            }
            return accepted;
        } catch(error) {
            print.log(`:ftms :control-point ${label} failed: ${error.message}`);
            return false;
        }
    }

    // Send road grade (%), wind (m/s), rolling resistance and drag settings.
    async function setSimulation(args = {}) {
        const control = service.characteristics.control;

        if(!exists(control)) return false;

        return enqueueControl(
            'simulation', controlParser.simulationParameters.encode, args,
            controlParser.simulationParameters.opCode,
        );
    }

    // Send a watt target; the boolean reports the trainer's acceptance, not just the write.
    async function setPowerTarget(args = {}) {
        const control = service.characteristics.control;

        if(!exists(control)) return false;

        return enqueueControl(
            'power target', controlParser.powerTarget.encode, args,
            controlParser.powerTarget.opCode,
        );
    }

    // Send a resistance-level target, in the encoder's whole-level precision.
    async function setResistanceTarget(args = {}) {
        const control = service.characteristics.control;

        if(!exists(control)) return false;

        return enqueueControl(
            'resistance target', controlParser.resistanceTarget.encode, args,
            controlParser.resistanceTarget.opCode,
        );
    }

    // expose public methods and properties
    return Object.freeze({
        ...service, // FTMS will have all the public methods and properties of Service
        protocol,
        reset,
        stop,
        setSimulation,
        setPowerTarget,
        setResistanceTarget,
        clearCommandQueue: queue.clear,
    });
}

export default FTMS;
