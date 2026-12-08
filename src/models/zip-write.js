/*
 * Minimal client-side ZIP writer for export containers the platform requires — the
 * COROS Training Hub, for one, only accepts manual imports as ZIP files. Entries
 * are stored uncompressed (method 0), which every reader must support and which
 * keeps the writer free of a compression dependency; FIT payloads do not compress
 * much anyway. The CRC-32 table is shared with the reader in models/zip.js, so a
 * file written here passes that reader's integrity check.
 */

import {crc32} from './zip.js';

// A fixed, valid MS-DOS timestamp (2026-01-01 00:00): export containers carry no
// meaningful modification time, and 1980-01-01 is the ZIP epoch's first legal date.
const MOD_TIME = 0;
const MOD_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

// One local file header followed by the stored bytes.
function localHeader(nameBytes, crc, size) {
    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0,  0x04034b50, true); // local file header signature
    view.setUint16(4,  20, true);          // version needed to extract
    view.setUint16(6,  0x0800, true);     // flags: file name is UTF-8
    view.setUint16(8,  0, true);          // method: stored
    view.setUint16(10, MOD_TIME, true);
    view.setUint16(12, MOD_DATE, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);       // compressed size
    view.setUint32(22, size, true);       // uncompressed size
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true);          // extra field length
    header.set(nameBytes, 30);
    return header;
}

// One central-directory record pointing back at a local header offset.
function centralRecord(nameBytes, crc, size, localOffset) {
    const record = new Uint8Array(46 + nameBytes.length);
    const view = new DataView(record.buffer);
    view.setUint32(0,  0x02014b50, true); // central directory signature
    view.setUint16(4,  20, true);         // version made by
    view.setUint16(6,  20, true);         // version needed to extract
    view.setUint16(8,  0x0800, true);     // flags: file name is UTF-8
    view.setUint16(10, 0, true);          // method: stored
    view.setUint16(12, MOD_TIME, true);
    view.setUint16(14, MOD_DATE, true);
    view.setUint32(16, crc, true);
    view.setUint32(20, size, true);
    view.setUint32(24, size, true);
    view.setUint16(28, nameBytes.length, true);
    view.setUint16(30, 0, true);          // extra field length
    view.setUint16(32, 0, true);          // file comment length
    view.setUint16(34, 0, true);          // disk number start
    view.setUint16(36, 0, true);          // internal attributes
    view.setUint32(38, 0, true);          // external attributes
    view.setUint32(42, localOffset, true);
    record.set(nameBytes, 46);
    return record;
}

function endRecord(entryCount, directorySize, directoryOffset) {
    const record = new Uint8Array(22);
    const view = new DataView(record.buffer);
    view.setUint32(0,  0x06054b50, true); // end of central directory signature
    view.setUint16(4,  0, true);          // disk number
    view.setUint16(6,  0, true);          // disk with the directory
    view.setUint16(8,  entryCount, true);
    view.setUint16(10, entryCount, true);
    view.setUint32(12, directorySize, true);
    view.setUint32(16, directoryOffset, true);
    view.setUint16(20, 0, true);          // comment length
    return record;
}

/**
 * Build a ZIP archive around the given files.
 *
 * @param {Array<{name: string, bytes: Uint8Array}>} entries files to store;
 *   an empty list is rejected, because an export without its file is no export
 * @returns {Uint8Array} the complete archive bytes
 */
export function zipBytes(entries) {
    if(!Array.isArray(entries) || entries.length === 0) {
        throw new Error('A ZIP export needs at least one file.');
    }

    const encoder = new TextEncoder();
    const locals = [];
    const centrals = [];
    let offset = 0;

    for(const entry of entries) {
        const bytes = entry.bytes;
        if(!(bytes instanceof Uint8Array) || bytes.length === 0) {
            throw new Error(`"${entry.name}" has no bytes to export.`);
        }
        const nameBytes = encoder.encode(entry.name);
        const crc = crc32(bytes);
        locals.push(localHeader(nameBytes, crc, bytes.length), bytes);
        centrals.push(centralRecord(nameBytes, crc, bytes.length, offset));
        offset += 30 + nameBytes.length + bytes.length;
    }

    const directoryOffset = offset;
    const parts = [...locals, ...centrals];
    let directorySize = 0;
    for(let i = locals.length; i < parts.length; i++) directorySize += parts[i].length;
    parts.push(endRecord(entries.length, directorySize, directoryOffset));

    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const archive = new Uint8Array(total);
    let cursor = 0;
    for(const part of parts) {
        archive.set(part, cursor);
        cursor += part.length;
    }
    return archive;
}
