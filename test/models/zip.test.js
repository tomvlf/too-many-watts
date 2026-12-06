/**
 * Exercises the in-browser ZIP reader with archives assembled byte-by-byte in the test: stored
 * and deflate entries, directories, Zip64 records, and refusal of damaged or non-ZIP data. The
 * deflate path runs through an injected inflate (Node zlib), because jsdom has no
 * DecompressionStream; the reader's contract is identical either way.
 */

/** @jest-environment node */

import { deflateRawSync, gunzipSync, gzipSync, inflateRawSync } from 'node:zlib';
import { gunzip as gunzipEntry } from '../../src/models/zip.js';
import { crc32, openZip } from '../../src/models/zip.js';

const encoder = new TextEncoder();
const notAnArchive = 'This file is not a ZIP archive. Download the export again and choose the complete ZIP file.';

const put16 = (bytes, offset, value) => {
    bytes[offset] = value & 0xFF;
    bytes[offset + 1] = (value >>> 8) & 0xFF;
};
const put32 = (bytes, offset, value) => {
    value = value >>> 0;
    bytes[offset] = value & 0xFF;
    bytes[offset + 1] = (value >>> 8) & 0xFF;
    bytes[offset + 2] = (value >>> 16) & 0xFF;
    bytes[offset + 3] = (value >>> 24) & 0xFF;
};

/**
 * Assemble a ZIP from {name → string} files with per-file method and honest central-directory
 * metadata. Zip64 mode writes 0xFFFFFFFF placeholder sizes/offsets, the matching extra field, and
 * the EOCD64 + locator chain, the way large Strava exports do.
 */
function buildZip(files, {zip64 = false} = {}) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    const entries = Object.entries(files).map(([name, value]) => {
        const spec = typeof value === 'string' ? {data: value} : value;
        const raw = encoder.encode(spec.data);
        const method = spec.method ?? 0;
        const data = method === 8 ? deflateRawSync(raw) : raw;
        const crc = crc32(raw);
        const nameBytes = encoder.encode(name);
        const extra = zip64 ? 28 : 0; // Zip64 extra block: 4 header bytes + 24 data bytes.
        const local = new Uint8Array(30 + nameBytes.length + extra + data.length);
        put32(local, 0, 0x04034b50);
        put16(local, 8, method);
        put32(local, 14, crc);
        put32(local, 18, zip64 ? 0xFFFFFFFF : data.length);
        put32(local, 22, zip64 ? 0xFFFFFFFF : raw.length);
        put16(local, 26, nameBytes.length);
        put16(local, 28, extra);
        local.set(nameBytes, 30);
        if(zip64) {
            // Local-header Zip64 extra: uncompressed, compressed (offset stays a real 32-bit value).
            put16(local, 30 + nameBytes.length, 0x0001);
            put16(local, 32 + nameBytes.length, 24);
            const view = new DataView(local.buffer, 34 + nameBytes.length, 24);
            view.setBigUint64(0, BigInt(raw.length));
            view.setBigUint64(8, BigInt(data.length));
        }
        local.set(data, 30 + nameBytes.length + extra);
        const central = new Uint8Array(46 + nameBytes.length + extra);
        put32(central, 0, 0x02014b50);
        put16(central, 10, method);
        put32(central, 16, crc);
        put32(central, 20, zip64 ? 0xFFFFFFFF : data.length);
        put32(central, 24, zip64 ? 0xFFFFFFFF : raw.length);
        put16(central, 28, nameBytes.length);
        put16(central, 30, extra);
        put32(central, 42, zip64 ? 0xFFFFFFFF : offset);
        central.set(nameBytes, 46);
        if(zip64) {
            put16(central, 46 + nameBytes.length, 0x0001);
            put16(central, 48 + nameBytes.length, 24);
            const view = new DataView(central.buffer, 50 + nameBytes.length, 24);
            view.setBigUint64(0, BigInt(raw.length));
            view.setBigUint64(8, BigInt(data.length));
            view.setBigUint64(16, BigInt(offset));
        }
        locals.push(local);
        centrals.push(central);
        offset += local.length;
        return name;
    });
    const directoryOffset = offset;
    const directorySize = centrals.reduce((sum, central) => sum + central.length, 0);
    const tail = zip64
        ? (() => {
            const eocd64 = new Uint8Array(56);
            put32(eocd64, 0, 0x06064b50);
            const e64 = new DataView(eocd64.buffer);
            e64.setBigUint64(32, BigInt(entries.length));
            e64.setBigUint64(40, BigInt(directorySize));
            e64.setBigUint64(48, BigInt(directoryOffset));
            const locator = new Uint8Array(20);
            put32(locator, 0, 0x07064b50);
            new DataView(locator.buffer).setBigUint64(8, BigInt(directoryOffset + directorySize));
            return [eocd64, locator];
        })()
        : [];
    const eocd = new Uint8Array(22);
    put32(eocd, 0, 0x06054b50);
    put16(eocd, 8, 8);
    put16(eocd, 10, zip64 ? 0xFFFF : entries.length);
    put32(eocd, 12, zip64 ? 0xFFFFFFFF : directorySize);
    put32(eocd, 16, zip64 ? 0xFFFFFFFF : directoryOffset);
    const parts = [...locals, ...centrals, ...tail, eocd];
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const archive = new Uint8Array(total);
    let position = 0;
    for(const part of parts) { archive.set(part, position); position += part.length; }
    return archive;
}

const inflate = async bytes => new Uint8Array(inflateRawSync(Buffer.from(bytes)));
const gunzip = async bytes => new Uint8Array(gunzipSync(Buffer.from(bytes)));

test('reads stored entries, lists names sorted and skips directories', async () => {
    const zip = await openZip(buildZip({
        'activities/7000001 Morning Ride.gpx': '<gpx><trk/></gpx>',
        'activities/': '',
        'activities.csv': 'Activity ID\n7000001\n',
    }));
    expect(zip.names).toEqual(['activities.csv', 'activities/7000001 Morning Ride.gpx']);
    expect(zip.entry('activities.csv').size).toBe('Activity ID\n7000001\n'.length);
    expect(zip.entry('missing.csv')).toBeNull();
    expect(await zip.readText('activities.csv')).toBe('Activity ID\n7000001\n');
});

test('reads deflate entries through the injected inflate', async () => {
    const text = 'Activity ID,Activity Name\n7000001,Morning Ride\n';
    const zip = await openZip(buildZip({'activities.csv': {data: text, method: 8}}), {inflate});
    const bytes = await zip.read('activities.csv');
    expect(new TextDecoder().decode(bytes)).toBe(text);
});

test('reads Zip64 entries with placeholder sizes, extra fields and the EOCD64 chain', async () => {
    const archive = buildZip({'activities.csv': 'Activity ID\n7000001\n'}, {zip64: true});
    const zip = await openZip(archive);
    expect(await zip.readText('activities.csv')).toBe('Activity ID\n7000001\n');
});

test('rejects non-ZIP data with the archive message instead of a TypeError', async () => {
    await expect(openZip(encoder.encode('not a zip at all, just text'))).rejects.toThrow(notAnArchive);
    await expect(openZip(new Uint8Array(4))).rejects.toThrow(notAnArchive);
    await expect(openZip(42)).rejects.toThrow(notAnArchive);
});

test('rejects a stored entry whose bytes do not match the central-directory CRC', async () => {
    const archive = buildZip({'activities.csv': 'Activity ID\n7000001\n'});
    archive[45] ^= 0xFF; // Corrupt one byte of the stored data; the CRC must catch it.
    const zip = await openZip(archive);
    await expect(zip.read('activities.csv')).rejects.toThrow('failed its integrity check');
});

test('rejects unsupported compression methods explicitly', async () => {
    const nameBytes = encoder.encode('activities.csv');
    const data = encoder.encode('x');
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    put32(local, 0, 0x04034b50);
    put16(local, 8, 12); // bzip2, which the reader does not support.
    put32(local, 14, crc32(data));
    put32(local, 18, data.length);
    put32(local, 22, data.length);
    put16(local, 26, nameBytes.length);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    put32(central, 0, 0x02014b50);
    put16(central, 10, 12);
    put32(central, 16, crc32(data));
    put32(central, 20, data.length);
    put32(central, 24, data.length);
    put16(central, 28, nameBytes.length);
    put32(central, 42, 0);
    central.set(nameBytes, 46);
    const eocd = new Uint8Array(22);
    put32(eocd, 0, 0x06054b50);
    put16(eocd, 10, 1);
    put32(eocd, 12, central.length);
    put32(eocd, 16, local.length);
    const zip = await openZip(new Uint8Array([...local, ...central, ...eocd]));
    await expect(zip.read('activities.csv')).rejects.toThrow('unsupported archive compression');
});

test('gunzip decompresses gzip members through the injected decompression', async () => {
    const text = 'Activity ID\n7000001\n';
    const bytes = await gunzipEntry(gzipSync(encoder.encode(text)), {decompress: gunzip});
    expect(new TextDecoder().decode(bytes)).toBe(text);
});
