/*
 * Six-byte minimum/maximum/step-size descriptions advertised by FTMS trainers.
 * Each number occupies two bytes. encode returns an ArrayBuffer; decode returns
 * {min, max, inc}, where inc is the smallest supported step. Values remain raw:
 * power is in watts, while resistance scaling is left to the caller.
 */

//
// 4.13 Supported Resistance Level Range (characteristic)
// 4.14 Supported Power Range (characteristic)
//

import { existance }  from '../../functions.js';

// Pack/read the trainer's power limits and increment without enforcing them on later commands.
function PowerRange() {
    const length = 6;

    function encode(args = {}) {
        const min = existance(args.min);
        const max = existance(args.max);
        const inc = existance(args.inc);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint16(0, min, true);
        view.setUint16(2, max, true);
        view.setUint16(4, inc, true);

        return view.buffer;
    }

    function decode(dataview) {
        // (0x) 00-00-20-03-01-00
        // (10) [0, 0, 32, 3, 1, 0]
        // 0, 800, 1
        const min = dataview.getUint16(0, true);
        const max = dataview.getUint16(2, true);
        const inc = dataview.getUint16(4, true);

        return { min, max, inc };
    }

    return Object.freeze({
        length,
        encode,
        decode
    });
}

// Pack/read raw resistance limits; unlike the target encoder, this does not divide by ten.
function ResistanceRange() {
    const length = 6;

    function encode(args = {}) {
        const min = existance(args.min);
        const max = existance(args.max);
        const inc = existance(args.inc);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint16(0, min, true);
        view.setUint16(2, max, true);
        view.setUint16(4, inc, true);

        return view.buffer;
    }

    function decode(dataview) {
        // (0x) 00-00-E8-03-01-00
        // (10) [0, 0, 232, 3, 1, 0]
        // 0, 1000, 1
        const min = dataview.getUint16(0, true);
        const max = dataview.getUint16(2, true);
        const inc = dataview.getUint16(4, true);

        return { min, max, inc };
    }

    return Object.freeze({
        length,
        encode,
        decode
    });
}

const supported = {
    powerRange:      PowerRange(),
    resistanceRange: ResistanceRange(),
};

/**
 * Clamp a watt target into the trainer's advertised power range so a control
 * command is never rejected for falling outside it. A missing or implausible
 * range leaves the target unchanged; the trainer stays the final authority.
 *
 * @param {number} power the requested target in watts
 * @param {{min?: number, max?: number}|null} range decoded supported power range
 * @returns {number} the target to send
 */
function clampPower(power, range) {
    if(!Number.isFinite(power)) return power;
    const min = range?.min;
    const max = range?.max;
    if(Number.isFinite(min) && Number.isFinite(max) && min >= 0 && max >= min) {
        return Math.min(max, Math.max(min, power));
    }
    return power;
}

export {
    supported,
    clampPower,
};
