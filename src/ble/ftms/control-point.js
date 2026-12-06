/*
 * Encodes FTMS trainer commands and reads their responses. A protocol is an
 * agreed message format: here the first byte (a small whole-number storage unit)
 * is an operation code identifying the command, followed by its settings.
 * Command encode methods return ArrayBuffers ready to write; decode methods
 * accept DataViews for reading those byte positions. No Bluetooth writes occur here.
 */

//
// FTMS spec
// 4.16 Fitness Machine Control Point (characteristic)
//

import { Spec, hex, print, } from '../../functions.js';

/**
 * Road simulation settings: wind in m/s, grade in percent, rolling resistance
 * (crr, a unitless tyre/road factor) and wind resistance in kg/m.
 * Encoding applies defaults/bounds and stores negative wind/grade as signed numbers.
 */
function SimulationParameters(args) {
    const opCode = 0x11;
    const length = 7;

    // 2 m/s -> 7.20 km/h, 4 -> 14.4, 6 -> 21.6, 8 -> 28.8, 10 -> 36
    const definitions = {
        windSpeed:      {resolution: 0.001,  unit: 'mps',  size: 2, min: -35.56, max: 35.56,  default: 0.1}, // 2,
        grade:          {resolution: 0.01,   unit: '%',    size: 2, min: -40,    max: 40,     default: 0},
        crr:            {resolution: 0.0001, unit: '',     size: 1, min: 0,      max: 0.0254, default: 0.004},
        windResistance: {resolution: 0.01,   unit: 'kg/m', size: 1, min: 0,      max: 1.86,   default: 0.51},
    };

    const spec = Spec({definitions});

    function encode(args = {}) {
        const windSpeed      = spec.encodeField('windSpeed', args.windSpeed);
        const grade          = spec.encodeField('grade', args.grade);
        const crr            = spec.encodeField('crr', args.crr);
        const windResistance = spec.encodeField('windResistance', args.windResistance);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);
        view.setUint8(0, opCode, true);
        view.setInt16(1, windSpeed, true);
        view.setInt16(3, grade, true);
        view.setUint8(5, crr, true);
        view.setUint8(6, windResistance, true);

        print.log(`tx: ftms: simulation: grade: ${grade}`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode         = dataview.getUint8(0);
        const windSpeed      = spec.decodeField('windSpeed', dataview.getUint16(1, true));
        const grade          = spec.decodeField('grade', dataview.getInt16(3, true));
        const crr            = spec.decodeField('crr', dataview.getInt8(5, true));
        const windResistance = spec.decodeField('windResistance', dataview.getUint8(6, true));

        return {
            windSpeed,
            grade,
            crr,
            windResistance
        };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
        decode
    });
}

// Resistance level is one whole-number byte (FTMS spec 4.16: uint8, unitless).
// App targets below 0 or above 100 clamp to that wire range.
function ResistanceTarget() {
    const opCode = 0x04;
    const length = 2;

    const definitions = {
        resistance: {resolution: 1, unit: '', size: 1, min: 0, max: 100, default: 0},
    };

    const spec = Spec({definitions});

    function encode(args = {}) {
        const resistance = spec.encodeField('resistance', args.resistance);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8(0, opCode, true);
        view.setUint8(1, resistance, true);

        print.log(`:tx :ftms :resistance ${args.resistance} -> ${resistance}`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode     = dataview.getUint8(0);
        const resistance = spec.decodeField('resistance', dataview.getUint8(1, true));

        return {
            resistance,
        };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
        decode
    });
}

// Requested load in whole watts; encode limits it using the field definition before packing two bytes.
function PowerTarget() {
    const opCode = 0x05;
    const length = 3;

    const definitions = {
        power: {resolution: 1, unit: 'W', size: 2, min: 0, max: 65534, default: 0},
    };

    const spec = Spec({definitions});

    // {power: Int} -> ArrayBuffer
    function encode(args = {}) {
        const power = spec.encodeField('power', args.power);

        const view = new DataView(new ArrayBuffer(length));

        view.setUint8( 0, opCode, true);
        view.setUint16(1, power,  true);

        print.log(`tx: ftms: powerTarget: ${power}`);

        return view.buffer;
    }

    function decode(dataview) {
        return {
            power: spec.decodeField('power', dataview.getUint16(1, true)),
        };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        encode,
        decode,
    });
}

// Wheel travel per revolution, supplied in millimetres and stored in tenths of a millimetre.
function WheelCircumference(args) {
    const opCode = 0x12;
    const length = 3;

    const definitions = {
        circumference: {resolution: 0.1, unit: 'mm', min: 0, max: 6553.4, default: 2105}
    };

    const values = {
        2080: '700x19C', 2086: '700x20C', 2096: '700x23C', 2105: '700x25C', 2136: '700x28C', // 20s
	      2146: '700x30C', 2155: '700x32C', 2168: '700x35C', 2180: '700x38C',                  // 30s
        2200: '700x40C', 2242: '700x45C', 2268: '700x47C',                                   // 40s
        2281: `29"x2.25"`, 2326: `29"x2.3"`, 2750: 'tractor',                                // MTBs
    };

    // 700x25C -> 2105 -> [0x12, 0x3A, 0x52] -> [18, 58, 82]
    // 700x40C -> 2200 -> [0x12, 0xF0, 0x55] -> [18, 240, 85]
    // 700x47C -> 2268 -> [0x12, 0x98, 0x58] -> [18, 152, 88]
    // Max     -> 2750 -> [0x12, 0x6C, 0x6B] -> [18, 108, 107]

    const spec = Spec({definitions});

    function encode(args = {}) {
        const circumference = spec.encodeField('circumference', args.circumference);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);
        view.setUint8( 0, opCode, true);
        view.setUint16(1, circumference, true);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode        = dataview.getUint8(0);
        const circumference = spec.decodeField('circumference', dataview.getUint16(1, true));

        return {
            circumference,
        };
    }

    return Object.freeze({
        opCode,
        length,
        definitions,
        values,
        encode,
        decode,
    });
}

// One-byte request for permission to change trainer settings; no setting values follow it.
function RequestControl() {
    const opCode = 0x00;
    const length = 1;

    function encode() {
        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);
        view.setUint8(0, opCode, true);

        print.log(`rx: ftms: request-control:`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode = dataview.getUint8(0);
        return { opCode };
    }

    return Object.freeze({
        opCode,
        length,
        encode,
        decode
    });
}

// One-byte reset command; resetting the trainer itself happens only after a caller sends these bytes.
function Reset() {
    const opCode = 0x01;
    const length = 1;

    function encode() {
        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);
        view.setUint8(0, opCode, true);

        print.log(`rx: ftms: reset:`);

        return view.buffer;
    }

    function decode(dataview) {
        const opCode = dataview.getUint8(0);
        return { opCode };
    }

    return Object.freeze({
        opCode,
        length,
        encode,
        decode
    });
}

// Decode a three-byte command outcome; response encoding deliberately throws because it is unsupported.
function Response() {
    const opCode = 0x80;

    // Format:
    // response code - request code - result code
    // 128-0-1
    // 128-5-3
    // 128-5-1
    //
    // 128 (0x80) | request control  | success
    // 128 (0x80) | set target power | invalid parameter
    // 128 (0x80) | set target power | success

    const results = {
        '0x01': {definition: 'success',          msg: 'success'},
        '0x02': {definition: 'notSupported',     msg: 'not supported'},
        '0x03': {definition: 'invalidParameter', msg: 'invalid parameter'},
        '0x04': {definition: 'operationFail',    msg: 'operation fail'},
        '0x05': {definition: 'notPermitted',     msg: 'not permitted'},
        '0xFF': {definition: 'unknownError',     msg: 'unknown error'},
    };

    const requests = {
        '0x00': {definition: 'requestControl', msg: 'request control'},
        '0x01': {definition: 'reset', msg: 'reset'},
        '0x04': {definition: 'setTargetResistanceLevel', msg: 'set target resistance'},
        '0x05': {definition: 'setTargetPower', msg: 'set target power'},
        '0x11': {definition: 'setIndoorBikeSimulationParameters', msg: 'set indoor bike simulation'},
        '0x13': {definition: 'spinDownControl', msg: 'Spin Down Control'},
        '0xFF': {definition: 'unknown', msg: 'unknown request'}
    };

    function encode(value) {
        throw 'Not implemented!';
    }

    // Return numeric request/result codes and log their known labels for diagnostics.
    function decode(dataview) {
        const opCode      = dataview.getUint8(0, true) ?? opCode;
        const requestCode = dataview.getUint8(1, true) ?? 0xFF;
        const resultCode  = dataview.getUint8(2, true) ?? 0xFF;

        const request = requests[hex(requestCode)]?.definition ?? '';
        const result = results[hex(resultCode)]?.msg ?? '';

        print.log(`rx: ftms: status: ${result} request: ${request}`);

        return {
            opCode,
            requestCode,
            resultCode,
        };
    }

    return Object.freeze({
        opCode,
        results,
        requests,
        encode,
        decode,
    });
}

const control = {
    simulationParameters: SimulationParameters(),
    resistanceTarget:     ResistanceTarget(),
    powerTarget:          PowerTarget(),
    wheelCircumference:   WheelCircumference(),
    requestControl:       RequestControl(),
    reset:                Reset(),
    response:             Response(),
};

export {
    control,
};
