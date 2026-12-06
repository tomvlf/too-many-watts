/**
 * Round-trip oracle against the official Garmin FIT SDK (@garmin/fitsdk): activities
 * encoded by Too Many Watts's own local-activity encoder must be accepted by the
 * official decoder with valid header and file CRCs, no read errors, and every
 * exported field — timestamps, power, cadence, heart rate, laps, sessions, events
 * and beat-interval records — must come back out unchanged. This guards the
 * hand-rolled profile definitions in src/fit/profiles/ against silent drift from
 * the official profile. Everything runs locally and deterministically; no network.
 *
 * The official SDK ships native ES modules, which Jest's CommonJS runtime cannot
 * load without experimental VM flags, so the decode step runs in a short-lived
 * Node process: the encoded bytes go to a temporary file, and the SDK's decoded
 * messages return as JSON on stdout. The same pattern is used by
 * test/platform/version-build.test.js for tooling Jest cannot load in-process.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fit } from '../../src/fit/fit.js';
import { appData } from './data.js';
import { EventType } from '../../src/activity/enums.js';

// The SDK renders FIT timestamps as ISO strings; the app uses milliseconds.
function fitTime(milliseconds) {
    return new Date(milliseconds).toISOString();
}

function toBytes(dataview) {
    return new Uint8Array(dataview.buffer, dataview.byteOffset, dataview.byteLength);
}

// Decode a TMW-encoded file with the official SDK inside a plain Node process.
// Each reader gets a fresh stream because decoding advances the stream position.
function readOfficial(dataview) {
    const workspace = mkdtempSync(path.join(tmpdir(), 'too-many-watts-fit-oracle-'));
    try {
        const fitPath = path.join(workspace, 'activity.fit');
        writeFileSync(fitPath, toBytes(dataview));

        const script = `
            import { readFileSync } from 'node:fs';
            import { Decoder, Stream } from '@garmin/fitsdk';
            const bytes = new Uint8Array(readFileSync(process.argv[1]));
            const integrity = new Decoder(Stream.fromBuffer(bytes)).checkIntegrity();
            const { messages, errors } = new Decoder(Stream.fromBuffer(bytes)).read();
            process.stdout.write(JSON.stringify({
                integrity,
                errors: errors.map((error) => error.message),
                messages,
            }));
        `;
        const json = execFileSync(process.execPath,
            ['--input-type=module', '--eval', script, '--', fitPath],
            { cwd: process.cwd(), encoding: 'utf8' });

        return JSON.parse(json);
    } finally {
        rmSync(workspace, { recursive: true, force: true });
    }
}

describe('Official FIT SDK oracle', () => {
    // The shared four-sample, one-lap fixture also pinned by test/fit/fit.test.js.
    const encoded = fit.localActivity.encode({ ...appData, ftp: 250 });

    test('accepts the exported file: valid header, valid CRCs, no read errors', () => {
        const { integrity, errors, messages } = readOfficial(encoded);

        expect(integrity).toBe(true);
        expect(errors).toEqual([]);
        expect(messages.fileIdMesgs).toHaveLength(1);
        expect(messages.recordMesgs).toHaveLength(appData.records.length);
        expect(messages.lapMesgs).toHaveLength(appData.laps.length);
        expect(messages.sessionMesgs).toHaveLength(1);
    });

    test('preserves every sample timestamp, power, cadence, heart rate and position', () => {
        const { messages } = readOfficial(encoded);

        messages.recordMesgs.forEach((record, index) => {
            const expected = appData.records[index];

            expect(record.timestamp).toBe(fitTime(expected.timestamp));
            expect(record.power).toBe(expected.power);
            expect(record.cadence).toBe(expected.cadence);
            expect(record.heartRate).toBe(expected.heart_rate);
            expect(record.distance).toBe(expected.distance);
            expect(record.speed).toBe(expected.speed);
            expect(record.grade).toBe(expected.grade);
            expect(record.altitude).toBe(expected.altitude);
            expect(record.positionLat).toBe(expected.position_lat);
            expect(record.positionLong).toBe(expected.position_long);
            // device_index 0 is the SDK's "creator" enum value.
            expect(record.deviceIndex).toBe('creator');
        });
    });

    test('preserves lap structure, session statistics and file identity', () => {
        const { messages } = readOfficial(encoded);

        const [lap] = messages.lapMesgs;
        expect(lap.startTime).toBe(fitTime(appData.laps[0].start_time));
        expect(lap.timestamp).toBe(fitTime(appData.laps[0].timestamp));
        expect(lap.totalElapsedTime).toBe(3);
        expect(lap.totalTimerTime).toBe(3);
        expect(lap.messageIndex).toBe(0);
        expect(lap.event).toBe('lap');
        expect(lap.eventType).toBe('stop');

        // The same aggregate values test/fit/fit.test.js expects from the encoder.
        const [session] = messages.sessionMesgs;
        expect(session.startTime).toBe(fitTime(1669140869000));
        expect(session.timestamp).toBe(fitTime(1669140872000));
        expect(session.totalElapsedTime).toBe(3);
        expect(session.totalTimerTime).toBe(3);
        expect(session.sport).toBe('cycling');
        expect(session.subSport).toBe('virtualActivity');
        expect(session.totalDistance).toBe(28.56);
        expect(session.totalCalories).toBe(0);
        expect(session.avgSpeed).toBe(7.019);
        expect(session.maxSpeed).toBe(7.498);
        expect(session.avgHeartRate).toBe(91);
        expect(session.maxHeartRate).toBe(93);
        expect(session.avgCadence).toBe(71);
        expect(session.maxCadence).toBe(73);
        expect(session.avgPower).toBe(161);
        expect(session.maxPower).toBe(163);
        expect(session.firstLapIndex).toBe(0);
        expect(session.numLaps).toBe(1);
        expect(session.thresholdPower).toBe(250);

        const [activity] = messages.activityMesgs;
        expect(activity.numSessions).toBe(1);
        expect(activity.totalTimerTime).toBe(3);
        expect(activity.event).toBe('activity');
        expect(activity.eventType).toBe('stop');

        const [fileId] = messages.fileIdMesgs;
        expect(fileId.timeCreated).toBe(fitTime(1669140872000));
        expect(fileId.type).toBe('activity');
        expect(fileId.manufacturer).toBe('garmin');
        expect(fileId.product).toBe(3570);
        expect(fileId.serialNumber).toBe(3313379353);
    });

    test('agrees with the local decoder on every sample field', () => {
        // Both decoders read the same bytes: any divergence between the hand-rolled
        // profile and the official one shows up here as a field mismatch.
        const { messages } = readOfficial(encoded);
        const local = fit.FITjs.decode(encoded)
            .filter((record) => record.type === 'data' && record.name === 'record');

        local.forEach((record, index) => {
            const official = messages.recordMesgs[index];

            expect(fitTime(record.fields.timestamp)).toBe(official.timestamp);
            expect(record.fields.power).toBe(official.power);
            expect(record.fields.cadence).toBe(official.cadence);
            expect(record.fields.heart_rate).toBe(official.heartRate);
            expect(record.fields.distance).toBe(official.distance);
            expect(record.fields.speed).toBe(official.speed);
            expect(record.fields.grade).toBe(official.grade);
            expect(record.fields.altitude).toBe(official.altitude);
            expect(record.fields.position_lat).toBe(official.positionLat);
            expect(record.fields.position_long).toBe(official.positionLong);
        });
    });

    test('preserves timer events and beat-interval records', () => {
        // A one-second ride slice between start/stop events inside a three-second
        // lap, plus one HRV record: two real beat intervals and three missing
        // slots marked with FIT's 0xFFFF invalid value.
        const events = [
            { timestamp: 1669140869000, type: EventType.start },
            { timestamp: 1669140870000, type: EventType.stop },
        ];
        const withEvents = {
            records: [...appData.records, { time: [0.882, 0.906, 0xFFFF, 0xFFFF, 0xFFFF] }],
            laps:    appData.laps,
            events,
            ftp:     250,
        };

        const { integrity, errors, messages } = readOfficial(fit.localActivity.encode(withEvents));

        expect(integrity).toBe(true);
        expect(errors).toEqual([]);

        expect(messages.eventMesgs).toEqual([
            { timestamp: fitTime(events[0].timestamp), event: 'timer',
              eventType: 'start', eventGroup: 0 },
            { timestamp: fitTime(events[1].timestamp), event: 'timer',
              eventType: 'stop', eventGroup: 0 },
        ]);

        // The pause is excluded from riding time but kept in elapsed time.
        const [lap] = messages.lapMesgs;
        expect(lap.totalElapsedTime).toBe(3);
        expect(lap.totalTimerTime).toBe(1);

        const [session] = messages.sessionMesgs;
        expect(session.totalElapsedTime).toBe(3);
        expect(session.totalTimerTime).toBe(1);

        // Both decoders treat 0xFFFF as "no interval"; the official SDK reports
        // those slots as null while the local decoder keeps the raw marker value.
        const [hrv] = messages.hrvMesgs;
        expect(hrv.time.slice(0, 2)).toEqual([0.882, 0.906]);
        expect(hrv.time.slice(2)).toEqual([null, null, null]);
    });
});
