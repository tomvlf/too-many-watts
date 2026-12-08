/*
 * The export ZIP writer: archives built for the COROS Training Hub must open in
 * the same reader the Strava import uses, so every test round-trips through
 * openZip, which enforces the CRC-32 integrity check on read.
 */

/**
 * @jest-environment node
 */

import {zipBytes} from '../../src/models/zip-write.js';
import {openZip} from '../../src/models/zip.js';

// Bytes a FIT file contains: structured headers, zero runs and high bytes.
function fitLikeBytes(length = 512) {
    const bytes = new Uint8Array(length);
    for(let i = 0; i < length; i++) bytes[i] = (i * 31 + 7) & 0xFF;
    return bytes;
}

test('a written archive opens in the import reader with identical bytes', async () => {
    const bytes = fitLikeBytes();
    const archive = zipBytes([{name: 'workout-2026-12-08-12-00-00.fit', bytes}]);

    const zip = await openZip(archive);
    expect(zip.names).toEqual(['workout-2026-12-08-12-00-00.fit']);
    // read() CRC-checks the entry; a mismatch throws instead of returning wrong bytes.
    const read = await zip.read('workout-2026-12-08-12-00-00.fit');
    expect(read).toEqual(bytes);
});

test('several files keep their names, order-independent of the directory', async () => {
    const first = fitLikeBytes(64);
    const second = fitLikeBytes(96);
    const archive = zipBytes([
        {name: 'a.fit', bytes: first},
        {name: 'ride/b.fit', bytes: second},
    ]);

    const zip = await openZip(archive);
    expect(zip.names).toEqual(['a.fit', 'ride/b.fit']);
    expect(await zip.read('a.fit')).toEqual(first);
    expect(await zip.read('ride/b.fit')).toEqual(second);
});

test('a UTF-8 file name survives the round trip', async () => {
    const bytes = fitLikeBytes(16);
    const archive = zipBytes([{name: 'fahrt-öl.fit', bytes}]);

    const zip = await openZip(archive);
    expect(await zip.readText('fahrt-öl.fit')).toHaveLength(16);
});

test('refuses to build an export without files or without bytes', () => {
    expect(() => zipBytes([])).toThrow('at least one file');
    expect(() => zipBytes([{name: 'empty.fit', bytes: new Uint8Array(0)}])).toThrow('no bytes');
    expect(() => zipBytes([{name: 'not-bytes.fit', bytes: 'text'}])).toThrow('no bytes');
});
