/*
 * The one-byte label before each FIT record. Its bits (individual yes/no slots)
 * identify definition versus data records, extra developer fields and the local
 * message number used to find a layout. A compressed timestamp header replaces
 * the flags with a two-bit local message number and a five-bit time offset.
 */

import {
    equals, isNumber, isObject, nthBit, setBit,
} from '../functions.js';

import {
    HeaderType, RecordType,
    ValueParser,
} from './common.js';

// Encode/decode ordinary record headers; classification helpers accept either a byte or a decoded object.
function RecordHeader() {
    // NOTE: Encode writes only Normal Header Type.
    // Decode also reads Compressed Timestamp Headers (bit 7 set).
    const size = 1;

    const headerType = ValueParser({
        encode: (type) => equals(type, HeaderType.normal) ? 0 : 1,
        decode: (code) => equals(code, 0) ? HeaderType.normal : HeaderType.timestamp,
    });

    const messageType = ValueParser({
        encode: (type) => equals(type, RecordType.definition) ? 1 : 0,
        decode: (code) => equals(code, 1) ? RecordType.definition : RecordType.data,
    });

    const messageTypeSpecific = ValueParser({
        encode: (byte) => 0,
        decode: (byte) => (
            equals(nthBit(byte, 6), 1) && equals(nthBit(byte, 5), 1)) ?
            'developer' :
            'reserved',
    });

    function encode(definition) {
        let byte = 0b00000000 + (definition.localMessageType ?? 0);
        if(equals(definition.headerType, HeaderType.timestamp)) {
            byte = setBit(7, byte);
        };
        if(equals(definition.messageType, RecordType.definition)) {
            byte = setBit(6, byte);
        }
        if(equals(definition.messageTypeSpecific, 'developer')) {
            byte = setBit(5, byte);
        }
        return byte;
    }

    // Int,
    // ->
    // {headerType: String, messageType: String, messageTypeSpecific: String, localMessageType: Int, timeOffset: Int}
    // Split one byte into named flags and its local number. A compressed timestamp
    // header carries a two-bit local message type and a five-bit time offset
    // instead of the normal flags; it is always a data record.
    function decode(byte) {
        if(isCompressedTimestamp(byte)) {
            return {
                headerType:          HeaderType.timestamp,
                messageType:         RecordType.data,
                messageTypeSpecific: 'reserved',
                localMessageType:    (byte >> 5) & 0b00000011,
                timeOffset:          byte & 0b00011111,
            };
        }
        return {
            headerType:          headerType.decode(nthBit(byte, 7)),
            messageType:         messageType.decode(nthBit(byte, 6)),
            messageTypeSpecific: messageTypeSpecific.decode(byte),
            localMessageType:    byte & 0b00001111,
        };
    }

    // A compressed timestamp header is marked by its highest bit; a decoded header keeps that classification.
    function isCompressedTimestamp(header) {
        if(isNumber(header)) return equals(nthBit(header, 7), 1) ? true : false;
        if(isObject(header)) return equals(header.headerType, HeaderType.timestamp) ? true : false;
        return false;
    }

    // A definition announces the layout of later values; a data record contains those values.
    function isDefinition(header) {
        if(isNumber(header)) return equals(nthBit(header, 6), 1) ? true : false;
        if(isObject(header)) return equals(header.messageType, RecordType.definition) ? true : false;
        return false;
    }

    function isData(header) {
        if(isNumber(header)) return equals(nthBit(header, 6), 0) ? true : false;
        if(isObject(header)) return equals(header.messageType, RecordType.data) ? true : false;
        return false;
    }

    // Extra developer fields are meaningful only on definition records, not ordinary data headers.
    function isDeveloper(header) {
        if(isNumber(header)) return (
            isDefinition(header) &&
            equals(nthBit(header, 5), 1)
        ) ? true : false;
        if(isObject(header)) return (
            equals(header.messageTypeSpecific, 'developer') &&
            equals(header.messageType, RecordType.definition)
        ) ? true : false;

        return false;
    }

    return Object.freeze({
        size,
        isDefinition,
        isData,
        isDeveloper,
        isCompressedTimestamp,
        encode,
        decode,
    });
}

const recordHeader = RecordHeader();

export {
    RecordHeader,
    recordHeader,
};
