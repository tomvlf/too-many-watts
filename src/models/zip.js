/*
 * zip.js: reads entries out of a ZIP archive in this browser, without a dependency and without
 * any network request. This exists for files the athlete already downloaded, such as the Strava
 * bulk export. It supports the two methods those archives use (stored and raw deflate, the
 * latter through DecompressionStream), tolerates Zip64 sizes and offsets, and verifies every
 * entry's CRC-32 so a truncated or damaged archive fails loudly instead of importing half
 * silently. A File source is read lazily through Blob slices: only the central directory and
 * one decompressed entry are in memory at a time.
 */

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_EXTRA_ID = 0x0001;
const EOCD_BYTES = 22;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP64_EOCD_BYTES = 56;
const MAX_ARCHIVE_COMMENT_BYTES = 65535;
const MAX_ENTRIES = 100000;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;

const decoder = new TextDecoder('utf-8');
const notAnArchive = 'This file is not a ZIP archive. Download the export again and choose the complete ZIP file.';
const damagedArchive = 'The archive is damaged. Download the export again and retry.';

/** Table-driven CRC-32 (IEEE 802.3 polynomial); exported so callers and tests share one truth. */
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for(let n = 0; n < 256; n++) {
        let c = n;
        for(let k = 0; k < 8; k++) c = (c & 1) ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

export function crc32(bytes, previous = 0) {
    let crc = (previous ^ -1) >>> 0;
    for(let index = 0; index < bytes.length; index++) {
        crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[index]) & 0xFF];
    }
    return (crc ^ -1) >>> 0;
}

const getUint16 = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);
const getUint32 = (bytes, offset) =>
    (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
const getBigUint64 = (bytes, offset) => Number(new DataView(bytes.buffer, bytes.byteOffset + offset, 8).getBigUint64(0));

/**
 * Wrap the source in lazy slice reads. A Blob/File is read on demand; an in-memory buffer is
 * sliced without copying. Unknown sources fail with the archive message, not a TypeError.
 */
function createReader(source) {
    if(typeof source?.slice === 'function' && typeof source?.arrayBuffer === 'function' && Number.isFinite(source.size)) {
        return {size: source.size,
            read: async (offset, length) => new Uint8Array(await source.slice(offset, offset + length).arrayBuffer())};
    }
    const buffer = source instanceof ArrayBuffer ? new Uint8Array(source) : source;
    if(!(buffer instanceof Uint8Array)) throw new Error(notAnArchive);
    return {size: buffer.length, read: async (offset, length) => buffer.subarray(offset, offset + length)};
}

/**
 * Decompress raw-deflate bytes with the platform stream API. Unsupported browsers fail with an
 * explicit message; tests inject their own inflate so jsdom never needs this path.
 */
async function defaultInflate(bytes) {
    if(typeof DecompressionStream !== 'function') {
        throw new Error('This browser cannot decompress the archive. Update your browser and retry.');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Read the Zip64 extended-information extra field. The 8-byte fields appear in a fixed order and
 * only those the 32-bit central-directory values could not hold are present.
 */
function readZip64Extra(extra, uncompressedSize, compressedSize, localOffset) {
    let result = {uncompressedSize, compressedSize, localOffset};
    let offset = 0;
    while(offset + 4 <= extra.length) {
        const id = getUint16(extra, offset);
        const size = getUint16(extra, offset + 2);
        if(id !== ZIP64_EXTRA_ID) { offset += 4 + size; continue; }
        let field = 0;
        const fields = [];
        while(field < size && field < 24) { fields.push(getBigUint64(extra, offset + 4 + field)); field += 8; }
        let index = 0;
        if(uncompressedSize === 0xFFFFFFFF && index < fields.length) result.uncompressedSize = fields[index++];
        if(compressedSize === 0xFFFFFFFF && index < fields.length) result.compressedSize = fields[index++];
        if(localOffset === 0xFFFFFFFF && index < fields.length) result.localOffset = fields[index++];
        return result;
    }
    return result;
}

/**
 * Decompress gzip data (the member format Strava wraps individual .fit.gz/.tcx.gz files in)
 * with the platform stream API. As with inflate, tests inject their own decompression so jsdom
 * never needs this path.
 */
export async function gunzip(bytes, {decompress = defaultGunzip} = {}) {
    return decompress(bytes);
}

async function defaultGunzip(bytes) {
    if(typeof DecompressionStream !== 'function') {
        throw new Error('This browser cannot decompress the archive. Update your browser and retry.');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Open an archive without extracting it. Returns {size, names, entry(name), read(name),
 * readText(name)}: names lists file entries (directories excluded), entry exposes each entry's
 * byte size so callers can refuse oversized files before reading them, and read decompresses
 * and CRC-checks one entry at a time.
 */
export async function openZip(source, {inflate = defaultInflate} = {}) {
    const reader = createReader(source);
    if(reader.size < EOCD_BYTES) throw new Error(notAnArchive);

    const tailStart = Math.max(0, reader.size - (EOCD_BYTES + MAX_ARCHIVE_COMMENT_BYTES));
    const tail = await reader.read(tailStart, reader.size - tailStart);
    let eocd = -1;
    for(let offset = tail.length - EOCD_BYTES; offset >= 0; offset--) {
        if(getUint32(tail, offset) === EOCD_SIGNATURE) { eocd = offset; break; }
    }
    if(eocd < 0) throw new Error(notAnArchive);

    let entryCount = getUint16(tail, eocd + 10);
    let directorySize = getUint32(tail, eocd + 12);
    let directoryOffset = getUint32(tail, eocd + 16);
    if(entryCount === 0xFFFF || directorySize === 0xFFFFFFFF || directoryOffset === 0xFFFFFFFF) {
        const locator = eocd - ZIP64_LOCATOR_BYTES;
        if(locator >= 0 && getUint32(tail, locator) === ZIP64_LOCATOR_SIGNATURE) {
            const zip64Offset = getBigUint64(tail, locator + 8);
            const eocd64 = await reader.read(zip64Offset, ZIP64_EOCD_BYTES);
            if(getUint32(eocd64, 0) !== ZIP64_EOCD_SIGNATURE || eocd64.length < ZIP64_EOCD_BYTES) throw new Error(damagedArchive);
            entryCount = getBigUint64(eocd64, 32);
            directorySize = getBigUint64(eocd64, 40);
            directoryOffset = getBigUint64(eocd64, 48);
        }
    }
    if(!Number.isInteger(entryCount) || !Number.isInteger(directorySize) || !Number.isInteger(directoryOffset) ||
        entryCount > MAX_ENTRIES || directorySize < 0 || directoryOffset < 0 ||
        directoryOffset + directorySize > reader.size) {
        throw new Error(damagedArchive);
    }

    const directory = await reader.read(directoryOffset, directorySize);
    const entries = new Map();
    let offset = 0;
    for(let count = 0; count < entryCount; count++) {
        if(offset + 46 > directory.length || getUint32(directory, offset) !== CENTRAL_SIGNATURE) {
            throw new Error(damagedArchive);
        }
        const method = getUint16(directory, offset + 10);
        const crc = getUint32(directory, offset + 16);
        let compressedSize = getUint32(directory, offset + 20);
        let uncompressedSize = getUint32(directory, offset + 24);
        const nameLength = getUint16(directory, offset + 28);
        const extraLength = getUint16(directory, offset + 30);
        const commentLength = getUint16(directory, offset + 32);
        let localOffset = getUint32(directory, offset + 42);
        if(offset + 46 + nameLength + extraLength + commentLength > directory.length) throw new Error(damagedArchive);
        const name = decoder.decode(directory.subarray(offset + 46, offset + 46 + nameLength));
        ({uncompressedSize, compressedSize, localOffset} =
            readZip64Extra(directory.subarray(offset + 46 + nameLength, offset + 46 + nameLength + extraLength),
                uncompressedSize, compressedSize, localOffset));
        if(!name.endsWith('/')) {
            if(!entries.has(name)) entries.set(name, {name, method, crc, compressedSize, size: uncompressedSize, localOffset});
        }
        offset += 46 + nameLength + extraLength + commentLength;
    }
    if(offset !== directory.length) throw new Error(damagedArchive);

    const entry = name => entries.get(name) ?? null;
    const read = async name => {
        const record = entry(name);
        if(!record) throw new Error(`The archive has no file named "${name}".`);
        if(record.localOffset < 0 || record.localOffset + 30 > reader.size) throw new Error(damagedArchive);
        const header = await reader.read(record.localOffset, 30);
        if(getUint32(header, 0) !== LOCAL_SIGNATURE) throw new Error(damagedArchive);
        const dataOffset = record.localOffset + 30 + getUint16(header, 26) + getUint16(header, 28);
        if(dataOffset + record.compressedSize > reader.size) throw new Error(damagedArchive);
        const data = await reader.read(dataOffset, record.compressedSize);
        let bytes;
        if(record.method === METHOD_STORED) bytes = data;
        else if(record.method === METHOD_DEFLATE) bytes = await inflate(data);
        else throw new Error(`"${name}" uses unsupported archive compression. Download the export again.`);
        if(bytes.length !== record.size || crc32(bytes) !== record.crc) {
            throw new Error(`"${name}" failed its integrity check. Download the export again and retry.`);
        }
        return bytes;
    };
    return {size: reader.size, names: [...entries.keys()].sort(), entry, read,
        readText: async name => decoder.decode(await read(name))};
}
