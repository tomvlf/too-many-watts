/*
 * Wahoo trainer command formats. The first byte identifies the operation; later
 * bytes hold settings such as watts, road grade or athlete mass. A byte is a small
 * whole-number storage unit, so decimal or negative measurements need scaling.
 * Encoders return ArrayBuffers to send; decoders read DataViews and return named
 * values. Actual Bluetooth writes and command ordering live in wcps.js.
 */

import { equals, exists, existance, toFixed, Spec, hex, dataviewToArray, print, } from '../../functions.js';

// Wahoo's fixed three-byte unlock request; this is a protocol code, not an account password.
function RequestControl() {
    const opCode = 0x20; // 32
    const length = 3;
    const unlockCode = [0xEE, 0xFC];

    function encode() {
        // [0x20, 0xEE, 0xFC]
        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);
        view.setUint8(0, opCode,        true);
        view.setUint8(1, unlockCode[0], true);
        view.setUint8(2, unlockCode[1], true);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode = dataview.getUint8(0, true);
        const unlockCode = [
            dataview.getUint8(1, true),
            dataview.getUint8(2, true),
        ];
        return { opCode, unlockCode };
    }

    return Object.freeze({
        opCode,
        length,
        encode,
        decode
    });
}

// Encode the requested power in whole watts for constant-power (ERG) mode.
function SetERG() {
    const opCode = 0x42;
    const length = 3;

    const definitions = {
        power: {resolution: 1, unit: 'W', size: 2, min: 0, max: 65534, default: 0},
    };

    const spec = Spec({definitions});

    // {power: Int} -> ArrayBuffer
    function encode(args = {}) {
        const power = spec.encodeField('power', args.power);

        const view = new DataView(new ArrayBuffer(length));

        print.log(`tx: wcps: setERG: ${args.power}`);

        view.setUint8( 0, opCode, true);
        view.setUint16(1, power,  true);

        return view.buffer;
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
    });
}

// Encode/decode percent road grade around a stored midpoint of 32768, which represents a flat road.
function Grade() {
    // set Sim Grade
    const opCode = 0x46; // 70
    const length = 3;

    const definitions = {
        grade: {
            resolution: 1,
            unit: '%',
            size: 2,
            min: applyOffset(-100),
            max: applyOffset(100),
            default: applyOffset(0)
        },
    };

    const spec = Spec({definitions});

    // Shift negative/positive percentages into a nonnegative two-byte number.
    function applyOffset(value) {
        return (value / 100 + 1) * 32768;
    }

    // Recover percent grade and round to one decimal place for callers.
    function removeOffset(prop, value) {
        return toFixed((((value / 32768) - 1) * 100), 1);
    }

    function encode(args = {}) {
        const grade = spec.encodeField('grade', args.grade, applyOffset);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, opCode, true);
        view.setUint16(1, grade,  true);

        print.log(`tx: wcps: grade: ${grade}`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode = dataview.getUint8(0, true);
        const grade  = spec.decodeField(
            'grade',
            dataview.getUint16(1, true),
            removeOffset
        );

        return { grade };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
        decode
    });
}

// Simulation-mode settings: combined mass in kg, unitless rolling resistance and air drag in kg/m.
function SIM() {
    const opCode = 0x43; // 67
    const length = 7;

    const definitions = {
        weight: {
            resolution: 0.01, unit: 'kg', size: 2, min: 0, max: 655.35, default: 75
        },
        crr: {
            resolution: 0.0001, unit: '', size: 2, min: 0, max: 6.5535, default: 0.004
        },
        windResistance: {
            resolution: 0.001, unit: 'kg/m', size: 2, min: 0, max: 65.535, default: 0.51
        },
    };

    const spec = Spec({definitions});

    function encode(args = {}) {
        const weight         = spec.encodeField('weight', args.weight);
        const crr            = spec.encodeField('crr', args.crr);
        const windResistance = spec.encodeField('windResistance', args.windResistance);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, opCode,         true);
        view.setUint16(1, weight,         true);
        view.setUint16(3, crr,            true);
        view.setUint16(5, windResistance, true);

        print.log(`tx: wcps: sim: ${weight}, ${crr}, ${windResistance}`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode         = dataview.getUint8(0, true);
        const weight         = spec.decodeField('weight', dataview.getUint16(1, true));
        const crr            = spec.decodeField('crr', dataview.getUint16(3, true));
        const windResistance = spec.decodeField('windResistance', dataview.getUint16(5, true));

        return { weight, crr, windResistance };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
        decode
    });
}


// Wind speed in metres/second, shifted by 32.768 before storage so ordinary negative winds fit.
function WindSpeed() {
    // set Wind Speed
    const opCode = 0x47; // 71
    const length = 3;

    const definitions = {
        windSpeed: {
            resolution: 1,
            unit: 'mps',
            size: 2,
            min: applyOffset(-35.56),
            max: applyOffset(35.56),
            default: applyOffset(0)
        },
    };

    const spec = Spec({definitions});

    // Convert m/s to a shifted whole-number value with thousandth-m/s steps.
    function applyOffset(value) {
        return (value + 32.768) * 1000;
    }

    // Undo the shift and return m/s rounded to hundredths.
    function removeOffset(prop, value) {
        return toFixed(((value / 1000) - 32.768), 2);
    }

    function encode(args = {}) {
        const windSpeed = spec.encodeField('windSpeed', args.windSpeed, applyOffset);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, opCode, true);
        view.setUint16(1, windSpeed, true);

        print.log(`tx: wcps: windSpeed: ${windSpeed}`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode = dataview.getUint8(0, true);
        const windSpeed = spec.decodeField(
            'windSpeed',
            dataview.getUint16(1, true),
            removeOffset
        );

        return { windSpeed };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
        decode
    });
}

// Wheel travel per turn, supplied in millimetres and stored in tenths of a millimetre.
function WheelCircumference() {
    // set Wheel Circumference
    const opCode = 0x48; // 72
    const length = 3;

    const definitions = {
        circumference: {
            resolution: 0.1,
            unit: 'mm',
            size: 2,
            min: 0,
            max: 6553.4,
            default: 2136,
        },
    };

    const spec = Spec({definitions});

    function encode(args = {}) {
        const circumference = spec.encodeField('circumference', args.circumference);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, opCode, true);
        view.setUint16(1, circumference, true);

        print.log(`tx: wcps: circumference: ${circumference}`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode = dataview.getUint8(0, true);
        const circumference = spec.decodeField('circumference', dataview.getUint16(1, true));

        return { circumference };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
        decode
    });
}

// Continuous resistance intensity, supplied as a fraction from 0 (none) to 1 (maximum).
function LoadIntensity() {
    // set Load Intensity
    const opCode = 0x40; // 64
    const length = 3;

    const definitions = {
        intensity: {
            resolution: 1,
            unit: '',
            size: 2,
            min: applyOffset(1), // it flips the value
            max: applyOffset(0),
            default: applyOffset(0)
        },
    };

    const spec = Spec({definitions});

    // Wahoo's stored scale runs backwards: higher requested intensity produces a smaller number.
    function applyOffset(value) {
        return Math.round((1 - value) * 16383);
    }

    // Reverse that scale and round the 0–1 intensity to hundredths.
    function removeOffset(prop, value) {
        return toFixed((1 - (value / 16383)), 2);
    }

    function encode(args = {}) {
        const intensity = spec.encodeField('intensity', args.intensity, applyOffset);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, opCode, true);
        view.setUint16(1, intensity, true);

        print.log(`tx: wcps: loadIntensity: ${args.intensity}`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode = dataview.getUint8(0, true);
        const intensity = spec.decodeField('intensity', dataview.getUint16(1, true), removeOffset);

        return { intensity };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
        decode
    });
}

// Discrete resistance mode: one of the trainer's numbered levels, from 0 through 9.
function LoadLevel() {
    // set Load Level
    const opCode = 0x41; // 65
    const length = 2;

    const definitions = {
        level: {
            resolution: 1,
            unit: '',
            size: 1,
            min: 0,
            max: 9,
            default: 0,
        },
    };

    const spec = Spec({definitions});

    function encode(args = {}) {
        const level = spec.encodeField('level', args.level);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, opCode, true);
        view.setUint8(1, level, true);

        print.log(`tx: wcps: loadLevel: ${args.level}`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode = dataview.getUint8(0, true);
        const level = spec.decodeField('level', dataview.getUint8(1, true));

        return { level };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
        decode
    });
}

// Counts failed setSimMode replies so the service can give up: a trainer that keeps
// rejecting the mode command must not be retried forever.
function SimModeRetry(args = {}) {
    const maxRetries = existance(args.maxRetries, 2);

    let retries = 0;

    // Whether one more attempt is allowed; consumes one when it is.
    function tryAgain() {
        if(retries >= maxRetries) return false;
        retries += 1;
        return true;
    }

    // A success returns the counter to its starting state.
    function succeeded() {
        retries = 0;
    }

    function attempts() {
        return retries;
    }

    return Object.freeze({
        tryAgain,
        succeeded,
        attempts,
    });
}

// Read command replies for mode sequencing; encode is an empty, unsupported placeholder.
function Response() {
    // Format:
    //
    // Example 1:
    // msg:      [66, 50, 0],
    // response: [1, 66, 1, 0, 50, 0]
    //
    // status - op code - ? - value
    // 1        66        1   50
    //
    // 0b01 status === success
    //
    // Example 2:
    // msg:      [32],
    // response: [1, 32, 2]
    //
    // status - op code - ?
    // 1        32        2
    //
    // Responses:
    // [   1,   67,    1,    0], setSimMode success
    // [0x01, 0x43, 0x01, 0x00],
    //
    // [   1,   70,    1,    0,    0,  128], setSlopeTarget success
    // [0x01, 0x46, 0x01, 0x00, 0x00, 0x80],
    //

    const results = {
        '1': {definition: 'success', msg: 'success'},
        '0': {definition: 'fail',    msg: 'fail'},    // maybe just a guess
    };

    const requests = {
        '0x20': {definition: 'unlock', msg: 'unlock'},                           // 32
        '0x40': {definition: 'setResistanceTarget', msg: 'setResistanceTarget'}, // 64
        '0x41': {definition: 'setStandardMode', msg: 'setStandardMode'},         // 65
        '0x42': {definition: 'setPowerTarget', msg: 'setPowerTarget'},           // 66
        '0x43': {definition: 'setSimMode', msg: 'setSimMode'},                   // 67
        '0x44': {definition: 'setCrr', msg: 'setCrr'},                           // 68
        '0x45': {definition: 'setWindResistance', msg: 'setWindResistance'},     // 69
        '0x46': {definition: 'setSlopeTarget', msg: 'setSlopeTarget'},           // 70
        '0x47': {definition: 'setWindSpeed', msg: 'setWindSpeed'},               // 71
        '0x48': {definition: 'setWheelCircumference', msg: 'setWheelCircumference'}, // 72
    };

    // Recognize the known success/failure bytes and keep other statuses explicitly unknown.
    function decodeStatus(value) {
        if(equals(value, 0)) return 'fail';
        if(equals(value, 1)) return 'success';
        return ':unknown';
    }
    // Convert a command's numeric operation code into the name used by the service's reply handler.
    function decodeRequest(value) {
        const hexValue = hex(value);
        if(exists(requests[hexValue])) {
            return requests[hexValue]?.msg ?? '';
        }
        return ':unknown';
    }

    function encode(value) {
    }

    // Read status/request and, on longer replies, an unscaled two-byte echoed value.
    function decode(dataview) {
        const raw = dataviewToArray(dataview).slice(dataview.byteOffset);
        const res = {};

        // Status and request each need one byte; a shorter reply decodes to no fields.
        if(dataview.byteLength < 2) return res;

        res.status  = decodeStatus(dataview.getUint8(0, true));
        res.request = decodeRequest(dataview.getUint8(1, true));

        if(dataview.byteLength > 5) {
            res.value = dataview.getUint16(4, true);
        }

        print.log(`rx: wcps: status: ${res.status} request: ${res.request} ${raw}`);

        return res;
    }

    return Object.freeze({
        results,
        requests,
        encode,
        decode,
    });
}

const control = {
    grade:              Grade(),
    windSpeed:          WindSpeed(),
    sim:                SIM(),
    wheelCircumference: WheelCircumference(),
    setERG:             SetERG(),
    loadIntensity:      LoadIntensity(),
    loadLevel:          LoadLevel(),
    requestControl:     RequestControl(),
    response:           Response(),
};

export {
    control,
    SimModeRetry,
};

