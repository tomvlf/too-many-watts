/*
 * Builds an exportable FIT activity from Too Many Watts's samples, laps and timer events.
 * First it creates an ordered FITjs record list with layouts and ride summaries;
 * then the binary encoder turns that list into bytes. Input timestamps are
 * JavaScript milliseconds, while elapsed/riding totals are seconds. Timer time
 * excludes pauses; elapsed time includes them. This file does not save/download.
 */

//
// Local Activity Encoder
//

import { print,  first, last, empty, expect, } from '../functions.js';
import { profiles } from './profiles/profiles.js';
import productMessageDefinitions from './profiles/product-message-definitions.js';
import { CRC } from './crc.js';
import { fileHeader } from './file-header.js';
import { definitionRecord } from './definition-record.js';
import { dataRecord } from './data-record.js';
import { type } from './common.js';
import { FITjs } from './fitjs.js';
import { EventType } from '../activity/enums.js';

// Prepare the app's export layouts once and expose record-list construction plus binary encoding.
function LocalActivity(args = {}) {
    const definitions = productMessageDefinitions
          .reduce(function(acc, x) {
              const d = definitionRecord.toFITjs(x);
              acc[d.name] = d;
              return acc;
          }, {});

    // Sum byte lengths for allocation and for the header's data-only length (excluding header/final CRC).
    function getSize(fitjs) {
        // byteLength of the whole file start to end
        // this is needed for the DataView size
        const fileSize = fitjs.reduce(
            (acc, x) => acc += (x?.length ?? 0), 0
        );

        // byteLength of the file minus the File Header and the CRC
        // this is needed for the dataSize field in the file header
        const header = first(fitjs);
        const dataSize = fileSize - (header.length + CRC.size);

        return {
            fileSize,
            dataSize,
        };
    }

    // Find the first timestamped ride sample, skipping beat-interval-only records.
    function findFirstRecord(records = []) {
        for(let i = 0; i < records.length; i+=1) {
            if(records[i].timestamp !== undefined) {
                return records[i];
            }
        }
        console.error(`:fit :records 'has no valid records'`);
        return records[0];
    }

    // Find the last timestamped ride sample; log and fall back to the first item if none has a timestamp.
    function findLastRecord(records = []) {
        for(let i = records.length-1; i >= 0 ; i-=1) {
            if(records[i].timestamp !== undefined) {
                return records[i];
            }
        }
        console.error(`:fit :records 'has no valid records'`);
        return records[0];
    }

    // Sum adjacent start/stop event pairs in seconds. Without events, use sample endpoints,
    // or zero when fewer than two samples exist; malformed event ordering is logged and skipped.
    function calcTotalTimerTime(args) {
        const records = args.records ?? [];
        const events = args.events ?? [];

        // fallbacks
        if(empty(events)) {
            if(records.length > 1) {
                // if no events are recorded fallback to first and last record
                return type.timestamp.elapsed(
                    // TODO: handle record is not guaranteed to be a Record
                    findFirstRecord(records)?.timestamp,
                    findLastRecord(records)?.timestamp
                );
            } else {
                // if no events are recorded and no more than one record return 0
                console.warn(`fit: calcTotalTimerTime: 'not enough records'`);
                return 0;
            }
        }

        // sum the difference between start and stop event pairs
        return events.reduce(function(acc, event, i) {
            if(event.type === EventType.stop) {
                const startEvent = events[i-1] ?? undefined;
                if(startEvent?.type === EventType.start) {
                    // all good
                    acc += type.timestamp.elapsed(
                        startEvent?.timestamp, event?.timestamp,
                    );
                } else {
                    // we are at a stop event, but the prev event is not start
                    console.warn(`fit: calcTotalTimerTime: 'invalid event order'`);
                }
                return acc;
            }
            return acc;
        }, 0);
    }

    // Count wall-clock seconds, preferring the first event and last lap over sample endpoints.
    function calcTotalElapsedTime(args) {
        const records = args.records ?? [];
        const laps = args.laps ?? [];
        const events = args.events ?? [];

        if(records.length < 2) {
            console.warn(`fit: calcTotalElapsedTime: 'not enough records'`);
            return 0;
        }

        const start_time = first(events)?.timestamp ?? findFirstRecord(records)?.timestamp;
        const timestamp = last(laps)?.timestamp ?? findLastRecord(records)?.timestamp;

        return type.timestamp.elapsed(start_time, timestamp);
    }



    // {
    //     timestamp: Int,
    //     start_time: Int,
    //     totalElapsedTime: Int,
    //     avgPower: Int,
    //     maxPower: Int,
    //     avgCadence: Double,
    //     avgHeartRate: Double,
    //     saturated_hemoglobin_percent: Double,
    //     total_hemoglobin_conc: Double,
    //     core_temperature: Double,
    //     skin_temperature: Double
    // },
    // [{ timestamp: Int, type: EventType, }]
    // ->
    // Int
    // Subtract pauses that begin inside this lap, clipping their end to the lap boundary.
    // Bound the pause deduction so the resulting riding time cannot be negative.
    function calcLapTotalTimerTime(lap, events) {
        const _lap = expect(lap, `calcLapTotalTimerTime needs lap: Lap.`);
        const _events = events ?? [];

        const pausedTime = _events.reduce(function(acc, event, i) {
            if(event.timestamp >= _lap.start_time &&
               event.timestamp <= _lap.timestamp &&
               event.type === EventType.stop) {
                // continue only if the event overlaps with the lap
                const startEvent = _events[i+1] ?? {timestamp: _lap.timestamp};
                const stopEvent = event;

                let startTime = stopEvent.timestamp;
                let endTime = startEvent.timestamp;

                if(endTime > _lap.timestamp) {
                    // clamp to lap start and end times
                    endTime = _lap.timestamp;
                }

                acc += type.timestamp.elapsed(startTime, endTime);
            }

            return acc;
        }, 0);

        const elapsedTime = calcLapTotalElapsedTime(lap);

        return elapsedTime - Math.max(0, Math.min(pausedTime, elapsedTime));
    }


    // {
    //     timestamp: Int,
    //     start_time: Int,
    //     totalElapsedTime: Int,
    //     avgPower: Int,
    //     maxPower: Int,
    //     avgCadence: Double,
    //     avgHeartRate: Double,
    //     saturated_hemoglobin_percent: Double,
    //     total_hemoglobin_conc: Double,
    //     core_temperature: Double,
    //     skin_temperature: Double
    // },
    // ->
    // Int
    // Whole seconds from this lap's start to finish, including any pauses.
    function calcLapTotalElapsedTime(lap) {
        return type.timestamp.elapsed(lap.start_time, lap.timestamp);
    }

    // {records: [Record], total_timer_time: Int}
    // ->
    // Stats
    // Average timestamped samples equally, collect maxima and take the last distance.
    // total_calories uses the existing estimate average watts × riding seconds / 1000.
    function calcStats(args = {}) {
        const records = expect(
            args.records,
            `fit: calcStats: needs records: []`
        );
        const total_timer_time = expect(
            args.total_timer_time,
            `fit: calcStats: needs total_timer_tim: Int`
        );

        const defaultStats = {
            avg_power: 0,
            avg_cadence: 0,
            avg_speed: 0,
            avg_heart_rate: 0,
            max_power: 0,
            max_cadence: 0,
            max_speed: 0,
            max_heart_rate: 0,
            total_distance: findLastRecord(records)?.distance ?? 0,
            total_calories: 0,
        };

        const stats = records
              .filter(record => record.timestamp !== undefined)
              .reduce(function(acc, record, _, { length }) {
            acc.avg_power      += record.power / length;
            acc.avg_cadence    += record.cadence / length;
            acc.avg_speed      += record.speed / length;
            acc.avg_heart_rate += record.heart_rate / length;
            if(record.power      > acc.max_power)      acc.max_power      = record.power;
            if(record.cadence    > acc.max_cadence)    acc.max_cadence    = record.cadence;
            if(record.speed      > acc.max_speed)      acc.max_speed      = record.speed;
            if(record.heart_rate > acc.max_heart_rate) acc.max_heart_rate = record.heart_rate;
            return acc;
        }, defaultStats);

        stats.total_calories = Math.floor(stats.avg_power * total_timer_time * 0.001);
        stats.avg_power = Math.floor(stats.avg_power);
        stats.avg_cadence = Math.floor(stats.avg_cadence);
        stats.avg_heart_rate = Math.floor(stats.avg_heart_rate);

        return stats;
    }

    // Mutate diagnostic copies so selected millisecond timestamps print as readable dates.
    function timestampToDate(x) {
        const timeKeys = ['time_created', 'start_time', 'timestamp'];
        for(let timeKey of timeKeys) {
            if(x[timeKey]) {
                x[timeKey] = new Date(x[timeKey]);
            }
        }
        return x;
    }

    // Log cloned input records with readable dates, without changing the real recorded activity.
    function printAppData(records, laps, events) {
        const _records = window.structuredClone(records);
        const _laps = window.structuredClone(laps);
        const _events = window.structuredClone(events);
        print.log('----');
        print.log('records');
        print.log(_records.map(timestampToDate));
        // print.log(records);
        print.log('laps');
        print.log(_laps.map(timestampToDate));
        // print.log(laps);
        print.log('events');
        print.log(_events.map(timestampToDate));
        // print.log(events);
        print.log('----');
    }

    // Log a cloned subset of useful data records, hiding definition/header detail for debugging.
    function printFITjs(structure) {
        const select = ['record', 'event', 'lap', 'session', 'activity'];

        print.log('----');
        const _structure = window.structuredClone(structure);
        const _filtered = [];
        for(let record of _structure) {
            if(record.type === "data") {
                if(record.fields) {
                    timestampToDate(record.fields);
                }
                if(select.includes(record.name)) {
                    _filtered.push(record);
                }
            }
        }
        print.log(_filtered);
        print.log('----');
    }

    // {records: [{<field>: Any}], laps: [{<field>: Any}]}
    // ->
    // [FITjs]
    // Assemble layouts before values, include beat-interval records, compute summaries,
    // and update header size. ftp is the rider's threshold power in watts.
    function toFITjs(args = {}) {
        const records = args.records ?? [];
        const laps = args.laps ?? [];
        const events = args.events ?? [];
        const ftp = args.ftp ?? 200;
        const sport = args.sport ?? 'cycling';
        const subSport = args.subSport ?? 'virtual_activity';

        // printAppData(records, laps, events);

        const activity_start_time = first(events)?.start_time ?? findFirstRecord(records).timestamp;
        const time_created = last(laps)?.timestamp ?? findLastRecord(records)?.timestamp;
        const timestamp    = time_created;
        const total_elapsed_time = calcTotalElapsedTime({records, laps, events});
        const total_timer_time = calcTotalTimerTime({records, events});
        const stats = calcStats({records, total_timer_time});

        // structure: FITjs
        const structure = [
            // file header
            FileHeader(),

            // definition file_id
            definitions.file_id,
            // data file_id
            dataRecord.toFITjs(
                definitions.file_id,
                FileId({
                    time_created,
                    manufacturer:  1,    // garmin
                    product:       3570, // edge 1030
                    serial_number: 3313379353,
                })
            ),

            // definition file_creator
            definitions.file_creator,
            // data file_creator
            dataRecord.toFITjs(
                definitions.file_creator,
                FileCreator({
                    software_version: 29, // edge 1030
                })
            ),

            // definition record
            definitions.record,
            // definition hrv
            definitions.hrv,
            // data record messages
            ...records.map((record) =>
                dataRecord.toFITjs(
                    record.time === undefined ? definitions.record : definitions.hrv,
                    record
                )
            ),

            // definition events
            definitions.event,
            // data event messages
            ...events.map((event) =>
                dataRecord.toFITjs(
                    definitions.event,
                    Event(event)
                )
            ),

            // definition lap
            definitions.lap,
            // data lap messages
            ...laps.map((lap, message_index) =>
                dataRecord.toFITjs(
                    definitions.lap,
                    Lap({
                        total_elapsed_time: calcLapTotalElapsedTime(lap),
                        total_timer_time: calcLapTotalTimerTime(lap, events),
                        message_index,
                        ...lap,
                    })),
            ),

            // definition session
            definitions.session,
            // data session
            dataRecord.toFITjs(
                definitions.session,
                Session({
                    records,
                    laps,
                    events,
                    definition: definitions.session,
                    start_time: activity_start_time,
                    timestamp,
                    total_elapsed_time,
                    total_timer_time,
                    stats,
                    threshold_power: ftp,
                    sport,
                    sub_sport: subSport,
                })
            ),

            // definition activity
            definitions.activity,
            // data activity
            dataRecord.toFITjs(
                definitions.activity,
                Activity({
                    timestamp,
                    activity_start_time,
                    total_elapsed_time,
                    total_timer_time,
                })
            ),
            // crc, needs to be computed last evetytime when encoding to binary
            CRC.toFITjs(),
        ];

        const header = first(structure);
        header.dataSize = getSize(structure).dataSize;

        // printFITjs(structure);

        return structure;
    }

    // {records: [{<field>: Any}], laps: [{<field>: Any}]}
    // -> Dataview
    // Build the activity record list and return its binary DataView, ready for the file/download layer.
    function encode(args = {}) {
        const fitjs = toFITjs(args);
        return FITjs.encode(fitjs);
    }

    return Object.freeze({
        toFITjs,
        encode,
    });
}

// Special Data Messages
// Use the shared file-header defaults; the completed record list supplies its data size later.
function FileHeader() {
    return fileHeader.toFITjs();
}

// Identify this as an activity file with creation time and device/product metadata.
function FileId(args = {}) {
    return {
        time_created: args.time_created ?? Date.now(),
        manufacturer: args.manufacturer ?? 255,
        product: args.product ?? 0,
	      serial_number: args.serial_number ?? 0,
        number: 0,
        type: 4,
    };
}

// Software revision metadata for the program/device that created the file.
function FileCreator(args = {}) {
    return {
        software_version: args.software_version ?? 0,
    };
}

// Translate a timestamped app timer event into FIT's numeric event fields.
function Event(args = {}) {
    return {
        timestamp: expect(args.timestamp, 'Event needs timestamp.'),
        event: profiles?.types?.event_type?.values['timer'] ?? 0,
        event_type: profiles?.types?.event_type?.values[args.type] ?? 0,
        event_group: 0,
    };
}

// Build a numbered lap summary from required timestamps and elapsed/riding seconds.
function Lap(args = {}) {
    return {
        timestamp: expect(args.timestamp, 'Lap needs timestamp.'),
        start_time: expect(args.start_time, 'Lap needs start_time.'),
        total_elapsed_time: expect(args.total_elapsed_time, 'Lap needs total_elapsed_time.'),
        total_timer_time: expect(args.total_timer_time, 'Lap needs total_timer_time'),
        message_index: args.message_index ?? 0,
        event: profiles.types?.event?.values?.lap ?? 9,
        event_type: profiles.types?.event_type?.values?.stop ?? 1,
    };
}

// Top-level completion summary for the single-session activity, including total riding seconds.
function Activity(args = {}) {
    return {
        timestamp: expect(args.timestamp, 'Activity needs timestamp.'),
        total_timer_time: expect(args.total_timer_time, 'Activity needs total_timer_time'),
        num_sessions: 1,
        type: profiles.types.activity.values.manual,
        event: profiles.types.event.values.activity,
        event_type: profiles.types.event_type.values.stop,
        // local_timestamp: args.timestamp,
    };
}

// Combine virtual-cycling identity, ride statistics, lap count and threshold watts into the session summary.
function Session(args = {}) {
    return {
        timestamp: expect(args.timestamp, 'Session needs timestamp.'),
        start_time: expect(args.start_time, 'Session needs start_time.'),
        total_elapsed_time: expect(
            args.total_elapsed_time,
            'Session needs total_elapsed_time.'
        ),
        total_timer_time: expect(
            args.total_timer_time,
            'Session needs total_timer_time'
        ),
        message_index:      args.message_index ?? 0,
        sport:              profiles.types.sport.values[args.sport] ?? profiles.types.sport.values.cycling,
        sub_sport:          profiles.types.sub_sport.values[args.sub_sport] ?? profiles.types.sub_sport.values.virtual_activity,
        ...args.stats,
        first_lap_index:    0,
        num_laps:           args.laps?.length ?? 1,
        threshold_power:    args.threshold_power,
    };
}
// END Special Data Messages

const localActivity = LocalActivity();

export {
    localActivity,
    FileId,
    Event,
    Lap,
    Session,
    Activity,
};

