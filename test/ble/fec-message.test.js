/*
 * FE-C message framing: encode builds the 13-byte packet with its checksum, and
 * decode drops full-length packets whose checksum does not XOR to zero, while
 * short packets keep their existing lenient handling.
 */

import { message } from '../../src/ble/fec/message.js';
import { xor } from '../../src/functions.js';

global.console = {
    log: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
};

// A whole packet XORs to zero including its checksum byte.
const packetWithValidChecksum = (view) => {
    return xor(view, 0, view.byteLength) === 0;
};

describe('fec message', () => {
    test('encode frames a basic-resistance page with a valid checksum', () => {
        const view = message.encode({dataPage: 48, payload: {resistance: 15}});

        expect(view.byteLength).toBe(13);
        expect(view.getUint8(0)).toBe(164); // sync
        expect(view.getUint8(1)).toBe(9);   // length
        expect(view.getUint8(2)).toBe(79);  // id
        expect(view.getUint8(3)).toBe(5);   // channel
        expect(view.getUint8(4)).toBe(48);  // data page
        expect(view.getUint8(11)).toBe(30); // 15 % at half-percent steps
        expect(packetWithValidChecksum(view)).toBe(true);
    });

    test('decode returns the page number of an intact packet', () => {
        const view = message.encode({dataPage: 48, payload: {resistance: 15}});

        // dataPage48 is send-only, so an intact packet reports just its number.
        expect(message.decode(view)).toEqual({dataPage: 48});
    });

    test('decode decodes a general-fe-data page of an intact packet', () => {
        const view = message.encode({dataPage: 48, payload: {resistance: 15}});
        view.setUint8(4, 25); // swap in the readable General FE Data page
        view.setUint8(12, xor(view, 0, 12)); // repair the checksum after the edit

        const res = message.decode(view);

        expect(res.dataPage).toBe(25);
        expect(res.cadence).toBe(0);
        expect(res.power).toBe(0);
    });

    test('decode drops a corrupted packet', () => {
        const view = message.encode({dataPage: 48, payload: {resistance: 15}});
        view.setUint8(7, 255); // flip a payload byte without repairing the checksum

        expect(message.decode(view)).toEqual({});
    });

    test('decode drops a packet too short to hold a page byte', () => {
        const view = new DataView(new Uint8Array([164, 9, 79]).buffer);

        expect(message.decode(view)).toEqual({});
    });

    test('decode keeps reading a partial packet without a checksum byte', () => {
        const view = new DataView(new Uint8Array([164, 9, 79, 5, 71]).buffer);

        // A short packet carries no checksum to check; the page byte is still read.
        expect(message.decode(view)).toEqual({dataPage: 71});
    });
});
