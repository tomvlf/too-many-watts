/*
 * Converts between FIT file bytes and an ordered list of JavaScript record objects.
 * A definition record describes the fields in later data records, so decoding
 * must remember the latest definition for each local message number. File/header
 * checksums are represented as records; reading them is not full-file validation.
 */

//
// FITjs
//

import { print,  equals, first, } from '../functions.js';

import { CRC } from './crc.js';
import { RecordType, type } from './common.js';
import { fileHeader } from './file-header.js';
import { recordHeader } from './record-header.js';
import { definitionRecord } from './definition-record.js';
import { dataRecord } from './data-record.js';

/**
 * Dispatch one record to its specialized encoder/decoder. The is... helpers
 * classify JavaScript record types. Encoding remembers definitions by message
 * name; decoding updates the caller's map by local number, which files may reuse.
 */
function FitRecord() {
    function isHeader(record) {
        return equals(RecordType.header, record.type);
    }
    function isDefinition(record) {
        return equals(RecordType.definition, record.type);
    }
    function isData(record) {
        return equals(RecordType.data, record.type);
    }
    function isCRC(record) {
        return equals(RecordType.crc, record.type);
    }

    const definitions = {};

    // Write one record at byte i. Definitions must precede their data; the final CRC is calculated last.
    function encode(recordJS, view, i = 0) {
        if(isHeader(recordJS)) {
            return fileHeader.encode(recordJS, view, i);
        }
        if(isDefinition(recordJS)) {
            definitions[recordJS.name] = recordJS;
            return definitionRecord.encode(recordJS, view, i);
        }
        if(isData(recordJS)) {
            const definition = definitions[recordJS.name];
            return dataRecord.encode(definition, recordJS, view, i);
        }
        if(isCRC(recordJS)) {
            const crc = CRC.calculateCRC(view, 0, i-1);
            return CRC.encode(crc, view, i);
        }

        console.warn(`Unknown RecordType ${recordJS.type}`, recordJS);
        return view;
    }

    // Read one record and its byte length, updating definitions when necessary.
    // The timestamp reference tracks the last decoded timestamp in FIT seconds; it
    // anchors the compressed-header time offsets. The unfinished-file flag is
    // currently only a placeholder, not recovery logic.
    function decode(view, i = 0, definitions = new Map(), unfinished = false, timestampReference = {fitSeconds: 0}) {
        const header = recordHeader.decode(view.getUint8(i, true));

        if(i > view.byteLength) {
            return {};
        }

        if(unfinished) {
            // TODO: handle unfinished files
        }

        if(CRC.isCRC(view, i)) {
            return CRC.decode(view, i);
        }

        if(fileHeader.isFileHeader(view, i)) {
            const fileHeaderJS = fileHeader.decode(view, i);
            const byteLength = view.byteLength;
            const dataSize = fileHeaderJS.dataSize;
            const headerLength = fileHeaderJS.length;
            unfinished = byteLength !== (dataSize + headerLength + CRC.size);

            print.log(`:fit :decode :headerLength ${headerLength} :dataSize ${dataSize} :byteLength ${byteLength} :unfinished ${unfinished}`);

            return fileHeaderJS;
        }

        if(recordHeader.isCompressedTimestamp(header)) {
            const definition = definitions.get(header.localMessageType);
            if(!definition) {
                return {};
            }
            // The five-bit time offset counts from the low five bits of the last
            // timestamp. When it is smaller than those bits, it names a second in
            // the next 32-second block, so the reference rolls one block forward
            // (FIT spec compressed timestamp header; matches the Apex importer).
            const reference = timestampReference.fitSeconds;
            let fitSeconds = (reference & ~0b11111) + header.timeOffset;
            if(header.timeOffset < (reference & 0b11111)) fitSeconds += 0b100000;
            timestampReference.fitSeconds = fitSeconds;
            const record = dataRecord.decode(definition, view, i);
            // The header-resolved time replaces whatever the content bytes hold.
            record.fields.timestamp = type.timestamp.remove(fitSeconds);
            return record;
        }

        if(recordHeader.isDefinition(header)) {
            const definition = definitionRecord.decode(view, i);
            definitions.set(header.localMessageType, definition);
            return definition;
        }

        if(recordHeader.isData(header)) {
            const definition = definitions.get(header.localMessageType);
            const record = dataRecord.decode(definition, view, i);
            if(record?.fields?.timestamp !== undefined) {
                timestampReference.fitSeconds = type.timestamp.apply(record.fields.timestamp);
            }
            return record;
        }

        return {};
    }

    return Object.freeze({
        encode,
        decode,
    });
}

// Process an ordered file-sized record list using the shared single-record dispatcher.
function FITjsParser() {
    
    // Allocate from the header's declared sizes and write records in order, skipping ones that exceed it.
    function encode(fitJS) {
        const header = first(fitJS);
        const dataSize = header.dataSize;
        const viewSize = header.dataSize + header.length + CRC.size;

        const view = new DataView(new Uint8Array(viewSize).buffer);

        fitJS.reduce(function(acc, recordJS) {
            if((acc.i + recordJS.length) > viewSize) {
                // A record that does not fit would be silently dropped, leaving a CRC-valid
                // but incomplete file; fail loudly instead.
                throw new Error(
                    `LocalActivity encode view size error: ${viewSize}/${acc.i}, ${recordJS.name}:${recordJS.length}`);
            }

            fitRecord.encode(recordJS, acc.view, acc.i);

            acc.i += recordJS.length;
            return acc;
        }, {view, i: 0});

        return view;
    }

    // Advance by each record's declared length. A thrown read error stops decoding
    // and returns the records already read; it does not reject the whole import.
    function decode(dataview) {
        // Note:
        // - RGT uses the same local_number 0 for all definitions
        // - Zwift often produces unfinished files with broken file headers

        const architecture = true;

        const byteLength = dataview.byteLength;

        let i = 0;
        let records = [];
        let record;
        let definitions = new Map();
        let timestampReference = {fitSeconds: 0};

        // A crafted file must not create an unbounded record list or stall on a zero-length record.
        const maxRecords = 1000000;
        while(i < byteLength && records.length < maxRecords) {
            try {
                record = fitRecord.decode(dataview, i, definitions, false, timestampReference);
                records.push(record);
                const length = record?.length ?? 0;
                if(!(length > 0)) break;
                i += length;
            } catch(e) {
                console.error(`:fit :decode :at ${i}/${byteLength} `, e);
                break;
            }
        }

        return records;
    }

    return Object.freeze({
        encode,
        decode,
    });
}

const fitRecord = FitRecord();
const FITjs = FITjsParser();

export {
    FITjs,
    fitRecord,
};

