/*
 * Wraps FE-C trainer pages in the 13-byte ANT-shaped packets carried over Bluetooth.
 * A packet is one complete message: four introductory bytes, an eight-byte page
 * and a checksum used to detect corruption. The checksum covers every earlier
 * byte, so a packet that also XORs it to zero is intact; decoding drops the
 * page when a full-length packet fails that test.
 */

import { xor, print, } from '../../functions.js';
import messages from './messages.js';

// Create the fixed channel-5 message format used by this Bluetooth FE-C connection.
function AcknowledgedData() {
    const sync = 164;
    const length = 13;
    const id = 79;
    const channel = 5;
    const architecture = true;

    const fields = {
        sync:    {size: 1, type: 'Uint8',    default: 164,},
        length:  {size: 1, type: 'Uint8',    default: 9,},
        id:      {size: 1, type: 'Uint8',    default: 79,},
        channel: {size: 1, type: 'Uint8',    default: 5,},
        payload: {size: 8, type: 'DataPage',},
        check:   {size: 1, type: 'Uint8',},
    };

    const order = [
        'sync',
        'length',
        'id',
        'channel',
        'payload',
        'check',
    ];

    // Build framing, let the chosen page write its payload, then combine bytes into the final checksum.
    function encode(args = {}) {
        const dataPage = args.dataPage;
        const payload = args.payload;

        const buffer = new ArrayBuffer(length);
        const view = new DataView(buffer);

        view.setUint8(0, fields.sync.default, architecture);
        view.setUint8(1, fields.length.default, architecture);
        view.setUint8(2, id, architecture);
        view.setUint8(3, fields.channel.default, architecture);

        encodeDataPage(view, 4, dataPage, payload);

        const check = xor(view, 0, length);
        view.setUint8(12, check, architecture);

        return view;
    }

    // The page encoder writes into this existing view at byte i; an unknown page has no encoder call.
    function encodeDataPage(dataview, i, dataPage, payload) {
        return messages[`dataPage${dataPage}`]?.encode(dataview, i, payload);
    }

    // Locate the page inside the packet and return its decoded fields plus the page number.
    function decode(dataview) {
        // A packet too short to hold the page byte decodes to no fields.
        if(dataview.byteLength < 5) return {};

        // A full packet XORs to zero including its checksum; anything else is corruption.
        if(dataview.byteLength >= length && xor(dataview, 0, length) !== 0) {
            print.log(`rx: fec: checksum mismatch: dropping page`);
            return {};
        }

        return order.reduce(function(acc, fieldName) {
            const field = fields[fieldName];
            if(field.type === 'DataPage') {
                const dataPage = getView('Uint8', acc.i, dataview);
                acc.data = decodeDataPage(dataview, dataPage);
                acc.data.dataPage = dataPage;
            }
            acc.i += field.size;
            return acc;
        }, {i:0, data: {}}).data;
    }

    // Read a number at byte i, using the least-significant byte first for multi-byte types.
    function getView(type, i, dataview) {
        return dataview[`get${type}`](i, architecture);
    }

    // Dispatch the page body at byte 4; unrecognized or truncated pages contribute no decoded fields.
    function decodeDataPage(dataview, dataPage) {
        if(dataview.byteLength < 5) return {};
        return messages[`dataPage${dataPage}`]?.decode?.(dataview, 4, 12) ?? {};
    }

    return Object.freeze({
        encode,
        decode,
    });
}

const message = AcknowledgedData();

export {
    AcknowledgedData,
    message,
};

