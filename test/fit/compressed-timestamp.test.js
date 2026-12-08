/*
 * Compressed timestamp headers (highest bit set) let a file repeat data records
 * without storing a full four-byte timestamp: bits 6-5 select the local message
 * type and bits 4-0 hold a time offset counted from the last timestamp seen in
 * the file. These tests check the header layout, the offset math including its
 * 32-second rollover, and that a compressed file decodes to exactly the same
 * data records as the equivalent normal-header encoding.
 */

import { fit } from '../../src/fit/fit.js';
import { type } from '../../src/fit/common.js';

// Give explicit byte lists the same readable-buffer shape used by the FIT parser.
function view(bytes) {
    return new DataView(Uint8Array.from(bytes).buffer);
}

function uint32LE(value) {
    return [value & 0xFF, (value >> 8) & 0xFF, (value >> 16) & 0xFF, (value >> 24) & 0xFF];
}

// Assemble a complete minimal file: legacy 12-byte header, data bytes, checksum.
// The checksum is calculated, not hand-picked, so the fixtures stay valid FIT files.
function file(dataBytes) {
    const dataSize = dataBytes.length;
    const headerBytes = [
        12, 16, 100, 0,
        dataSize & 0xFF, (dataSize >> 8) & 0xFF, (dataSize >> 16) & 0xFF, (dataSize >> 24) & 0xFF,
        46, 70, 73, 84,
    ];
    const body = [...headerBytes, ...dataBytes];
    const crc = fit.CRC.calculateCRC(view(body), 0, body.length - 1);

    return [...body, crc & 0xFF, (crc >> 8) & 0xFF];
}

// A record message (global 20) definition at local message type 2: timestamp, power, heart rate.
const recordDefinition = [
    66, 0, 0, 20, 0, 3,  253, 4, 134,  7, 2, 132,  3, 1, 2,
];

// One record's content bytes. The stored timestamp of a compressed record is
// ignored, so the fixtures keep it at zero to prove the header time wins.
function content(power, heartRate) {
    return [0, 0, 0, 0, power & 0xFF, (power >> 8) & 0xFF, heartRate];
}

// FIT seconds with the low five bits at zero, so offsets stay readable by hand.
const T0 = 1000000000;

const compressedFile = file([
    ...recordDefinition,
    // normal record: full timestamp, its low five bits are zero
    2, ...uint32LE(T0), 200, 0, 100,
    // compressed records: bits 6-5 select local message type 2, bits 4-0 hold the offset
    0xC0 | 3,  ...content(210, 101),  // T0 + 3
    0xC0 | 10, ...content(220, 102),  // T0 + 10
    0xC0 | 5,  ...content(230, 103),  // offset 5 < 10 rolls into the next block: T0 + 37
    0xC0 | 30, ...content(240, 104),  // offset 30 names the block after T0 + 37: T0 + 62
]);

const normalFile = file([
    ...recordDefinition,
    2, ...uint32LE(T0),      200, 0, 100,
    2, ...uint32LE(T0 + 3),  210, 0, 101,
    2, ...uint32LE(T0 + 10), 220, 0, 102,
    2, ...uint32LE(T0 + 37), 230, 0, 103,
    2, ...uint32LE(T0 + 62), 240, 0, 104,
]);

describe('compressed timestamp headers', () => {
    test.each([
        [0xC0 | 3, 3], [0xC0 | 10, 10], [0xC0 | 31, 31],
    ])('decodes byte %i as a compressed data header with time offset %i', (byte, timeOffset) => {
        const decoded = fit.recordHeader.decode(byte);
        expect(decoded).toEqual({
            headerType: 'timestamp', messageType: 'data', messageTypeSpecific: 'reserved',
            localMessageType: 2, timeOffset,
        });
        expect(fit.recordHeader.isCompressedTimestamp(byte)).toBe(true);
        expect(fit.recordHeader.isCompressedTimestamp(decoded)).toBe(true);
        expect(fit.recordHeader.isData(decoded)).toBe(true);
        expect(fit.recordHeader.isDefinition(decoded)).toBe(false);
    });

    test('normal headers stay uncompressed', () => {
        for(const byte of [0x00, 0x02, 0x40, 0x42, 0x60]) {
            expect(fit.recordHeader.isCompressedTimestamp(byte)).toBe(false);
        }
    });
});

describe('FITjs decoding of compressed-timestamp records', () => {
    const decoded = fit.FITjs.decode(view(compressedFile));
    const dataRecords = decoded.filter(record => record.type === 'data');
    const timestamps = dataRecords.map(record => record.fields.timestamp);

    test('resolves each offset against the running timestamp reference', () => {
        expect(timestamps).toEqual([
            T0, T0 + 3, T0 + 10, T0 + 37, T0 + 62,
        ].map(type.timestamp.remove));
        expect(dataRecords.map(record => record.fields.power)).toEqual([200, 210, 220, 230, 240]);
        expect(dataRecords.map(record => record.fields.heart_rate)).toEqual([100, 101, 102, 103, 104]);
    });

    test('rolls forward one 32-second block when the offset is behind the reference', () => {
        // After T0 + 10 the reference's low five bits are 10; offset 5 must mean
        // the next block, so the record lands on T0 + 37, not T0 + 15.
        expect(timestamps[3]).toBe(type.timestamp.remove(T0 + 37));
    });

    test('matches the equivalent normal-header encoding record for record', () => {
        const normalRecords = fit.FITjs.decode(view(normalFile))
            .filter(record => record.type === 'data');
        expect(dataRecords).toEqual(normalRecords);
    });

    test('keeps the local message type and length of its definition', () => {
        for(const record of dataRecords.slice(1)) {
            expect(record).toEqual({
                type: 'data', name: 'record', local_number: 2, length: 8,
                fields: {
                    timestamp: record.fields.timestamp,
                    power: record.fields.power,
                    heart_rate: record.fields.heart_rate,
                },
            });
        }
    });

    test('anchors offsets to the last timestamp of any message type', () => {
        // An event message (global 21) at local type 1 carries the last full
        // timestamp; the compressed record message after it counts from that.
        const eventFile = file([
            65, 0, 0, 21, 0, 3,  253, 4, 134,  0, 1, 0,  1, 1, 0,
            1, ...uint32LE(2000000010), 0, 0,
            ...recordDefinition,
            0xC0 | 20, ...content(250, 105),
        ]);
        const records = fit.FITjs.decode(view(eventFile)).filter(record => record.type === 'data');
        expect(records[0].name).toBe('event');
        expect(records[1].fields.timestamp).toBe(type.timestamp.remove(2000000020));
    });

    test('a compressed header without a definition stops instead of throwing', () => {
        const bytes = file([
            ...recordDefinition,
            0xE0 | 3, ...content(210, 101),  // local message type 3 was never defined
        ]);
        const records = fit.FITjs.decode(view(bytes));
        expect(records.length).toBeLessThanOrEqual(4);
        expect(records.every(record => record.type !== 'definition' || record.local_number === 2)).toBe(true);
    });
});
