/**
 * Property-based fuzzing of the BLE packet decoders: FTMS indoor-bike data,
 * heart-rate measurement, cycling-power measurement and the Wahoo control-point
 * response. Two properties per decoder: arbitrary bytes must either decode to an
 * object or throw nothing except RangeError, and valid packets constructed
 * from known wire values must decode back to exactly those values. No Bluetooth
 * connection is needed.
 *
 * Runs are seeded and reproducible. Set the environment variables:
 *   FUZZ_SEED - PRNG seed for every property (default 48151623).
 *   FUZZ_RUNS - number of generated inputs per property (default 500).
 * A failing property prints its counterexample; rerun with the printed seed
 * (or the same default) to reproduce it. Wire-level constructions keep the
 * round-trip exact: expected values apply the same resolution arithmetic the
 * decoders use, so any drift in field order, sizes or scaling fails here.
 */

import fc from 'fast-check';
import { indoorBikeData } from '../../src/ble/ftms/indoor-bike-data.js';
import { heartRateMeasurement } from '../../src/ble/hrs/heart-rate-measurement.js';
import { CyclingPowerMeasurement } from '../../src/ble/cps/cycling-power-measurement.js';
import { control } from '../../src/ble/wcps/control-point.js';

const seedEnv = Number(process.env.FUZZ_SEED);
const runsEnv = Number(process.env.FUZZ_RUNS);

// A fixed default seed keeps normal test runs deterministic; FUZZ_SEED overrides it.
const fuzzSeed = Number.isFinite(seedEnv) ? seedEnv : 48151623;
const fuzzRuns = Number.isFinite(runsEnv) ? runsEnv : 500;

const fuzz = { numRuns: fuzzRuns, seed: fuzzSeed };

// Wire-range arbitraries keep generated packets inside each field's storage type.
const u8  = fc.integer({ min: 0, max: 0xFF });
const u16 = fc.integer({ min: 0, max: 0xFFFF });
const i16 = fc.integer({ min: -0x8000, max: 0x7FFF });
const u24 = fc.integer({ min: 0, max: 0xFFFFFF });
const u32 = fc.integer({ min: 0, max: 0xFFFFFFFF });

// Optional fields: undefined means the flag bit stays clear and no bytes follow.
const opt = (arb) => fc.option(arb, { nil: undefined });

// Little-endian byte pushes for the unsigned storage widths used below.
function pushU8(bytes, value) {
    bytes.push(value & 0xFF);
}

function pushU16(bytes, value) {
    bytes.push(value & 0xFF, (value >> 8) & 0xFF);
}

function pushU24(bytes, value) {
    bytes.push(value & 0xFF, (value >> 8) & 0xFF, (value >> 16) & 0xFF);
}

// Build a DataView at a random offset inside a larger buffer, the shape a
// notification slice provides; decoders must honour byteOffset and byteLength.
function view(bytes, offset = 0) {
    const padded = Uint8Array.from([...Array(offset).fill(0), ...bytes]);
    return new DataView(padded.buffer, offset, bytes.length);
}

// A decoder must return a plain object or throw only RangeError; anything else
// (TypeError, wrong field access, crashes on unknown bits) is a bug.
function decodesToObjectOrThrowsOnlyRangeError(decode, dataview) {
    try {
        const result = decode(dataview);
        return result !== null && typeof result === 'object';
    } catch (error) {
        if (error instanceof RangeError) return true;
        throw error;
    }
}

describe('BLE decoder fuzzing', () => {

    describe('arbitrary bytes', () => {
        // Cycling power uses a fresh instance per input: its cadence history is
        // per-stream state and must not leak between generated packets.
        test.each([
            { name: 'FTMS indoor bike data', decode: (v) => indoorBikeData.decode(v) },
            { name: 'heart rate measurement', decode: (v) => heartRateMeasurement.decode(v) },
            { name: 'cycling power measurement', decode: (v) => CyclingPowerMeasurement().decode(v) },
            { name: 'WCPS control response', decode: (v) => control.response.decode(v) },
        ])('$name decodes to an object or throws only RangeError', ({ decode }) => {
            const packetArb = fc.record({
                bytes:  fc.array(u8, { maxLength: 40 }),
                offset: fc.integer({ min: 0, max: 4 }),
            });

            fc.assert(fc.property(packetArb, ({ bytes, offset }) => {
                return decodesToObjectOrThrowsOnlyRangeError(decode, view(bytes, offset));
            }), fuzz);
        });
    });

    describe('FTMS indoor bike data round-trip', () => {
        const packetArb = fc.record({
            // Bits 13-15 have no fields yet; unknown set bits must not shift decoding.
            unknownFlags:    fc.integer({ min: 0, max: 0b111 }),
            speed:           opt(u16),
            averageSpeed:    opt(u16),
            cadence:         opt(u16),
            averageCadance:  opt(u16),
            distance:        opt(u24),
            resistance:      opt(u16),
            // FTMS power fields are sint16 on the wire (freewheeling reads negative watts).
            power:           opt(i16),
            averagePower:    opt(i16),
            energy:          opt(fc.record({ total: i16, perHour: i16, perMinute: u8 })),
            heartRate:       opt(u8),
            metabolic:       opt(u8),
            elapsedTime:     opt(u16),
            remainingTime:   opt(u16),
        });

        function build(sample) {
            const present = (value) => value !== undefined;

            let flags = sample.unknownFlags << 13;
            // Unlike the other flags, a clear bit zero means speed is present.
            if (!present(sample.speed)) flags |= 1 << 0;
            if (present(sample.averageSpeed)) flags |= 1 << 1;
            if (present(sample.cadence)) flags |= 1 << 2;
            if (present(sample.averageCadance)) flags |= 1 << 3;
            if (present(sample.distance)) flags |= 1 << 4;
            if (present(sample.resistance)) flags |= 1 << 5;
            if (present(sample.power)) flags |= 1 << 6;
            if (present(sample.averagePower)) flags |= 1 << 7;
            if (present(sample.energy)) flags |= 1 << 8;
            if (present(sample.heartRate)) flags |= 1 << 9;
            if (present(sample.metabolic)) flags |= 1 << 10;
            if (present(sample.elapsedTime)) flags |= 1 << 11;
            if (present(sample.remainingTime)) flags |= 1 << 12;

            const bytes = [];
            const expected = {};

            pushU16(bytes, flags);

            if (present(sample.speed)) {
                pushU16(bytes, sample.speed);
                expected.speed = sample.speed * 0.01;
            }
            if (present(sample.averageSpeed)) {
                pushU16(bytes, sample.averageSpeed);
                expected.AverageSpeed = sample.averageSpeed * 0.01;
            }
            if (present(sample.cadence)) {
                pushU16(bytes, sample.cadence);
                expected.cadence = sample.cadence * 0.5;
            }
            if (present(sample.averageCadance)) {
                pushU16(bytes, sample.averageCadance);
                expected.AverageCadence = sample.averageCadance * 0.5;
            }
            if (present(sample.distance)) {
                pushU24(bytes, sample.distance);
                expected.distance = sample.distance * 1;
            }
            if (present(sample.resistance)) {
                pushU16(bytes, sample.resistance);
                expected.ResistanceLevel = sample.resistance * 1;
            }
            if (present(sample.power)) {
                pushU16(bytes, sample.power);
                expected.power = sample.power * 1;
            }
            if (present(sample.averagePower)) {
                pushU16(bytes, sample.averagePower);
                expected.AveragePower = sample.averagePower * 1;
            }
            if (present(sample.energy)) {
                // The expanded-energy flag gates all three energy fields at once.
                pushU16(bytes, sample.energy.total);
                pushU16(bytes, sample.energy.perHour);
                pushU8(bytes, sample.energy.perMinute);
                expected.TotalEnergy = sample.energy.total * 1;
                expected.EnergyPerHour = sample.energy.perHour * 1;
                expected.EnergyPerMinute = sample.energy.perMinute * 1;
            }
            if (present(sample.heartRate)) {
                pushU8(bytes, sample.heartRate);
                expected.heartRate = sample.heartRate * 1;
            }
            if (present(sample.metabolic)) {
                pushU8(bytes, sample.metabolic);
                expected.MetabolicEquivalent = sample.metabolic * 1;
            }
            if (present(sample.elapsedTime)) {
                pushU16(bytes, sample.elapsedTime);
                expected.ElapsedTime = sample.elapsedTime * 1;
            }
            if (present(sample.remainingTime)) {
                pushU16(bytes, sample.remainingTime);
                expected.RemainingTime = sample.remainingTime * 1;
            }

            return { bytes, expected };
        }

        test('constructs packets that decode back to the same values', () => {
            fc.assert(fc.property(packetArb, (sample) => {
                const { bytes, expected } = build(sample);

                expect(indoorBikeData.decode(view(bytes))).toEqual(expected);
            }), fuzz);
        });
    });

    describe('heart rate measurement round-trip', () => {
        const packetArb = fc.record({
            contactSupported: fc.boolean(),
            contactStatus:    fc.boolean(),
            // A 16-bit reading overrides the 8-bit one when present, as real sensors send one.
            heartRate16:     opt(fc.integer({ min: 256, max: 0xFFFF })),
            heartRate8:      fc.integer({ min: 0, max: 255 }),
            energy:           opt(u16),
            rr:               fc.array(u16, { maxLength: 8 }),
        });

        function build(sample) {
            const sixteenBit = sample.heartRate16 !== undefined;
            const heartRate = sixteenBit ? sample.heartRate16 : sample.heartRate8;

            let flags = 0;
            if (sixteenBit) flags |= 1 << 0;
            if (sample.contactStatus) flags |= 1 << 1;
            if (sample.contactSupported) flags |= 1 << 2;
            if (sample.energy !== undefined) flags |= 1 << 3;
            if (sample.rr.length > 0) flags |= 1 << 4;

            const bytes = [flags];
            if (sixteenBit) pushU16(bytes, heartRate);
            else pushU8(bytes, heartRate);

            if (sample.energy !== undefined) pushU16(bytes, sample.energy);
            for (const tick of sample.rr) pushU16(bytes, tick);

            // R-R intervals are 1/1024-second ticks, a power of two, so the
            // division round-trips exactly.
            return {
                bytes,
                expected: {
                    sensorContactSupported: sample.contactSupported,
                    sensorContactStatus: sample.contactStatus,
                    heartRate,
                    energyExpenditure: sample.energy,
                    rrInterval: sample.rr.length > 0
                        ? sample.rr.map((tick) => tick / heartRateMeasurement.rrIntervalResolution)
                        : undefined,
                },
            };
        }

        test('constructs packets that decode back to the same values', () => {
            fc.assert(fc.property(packetArb, (sample) => {
                const { bytes, expected } = build(sample);

                expect(heartRateMeasurement.decode(view(bytes))).toEqual(expected);
            }), fuzz);
        });
    });

    describe('cycling power measurement round-trip', () => {
        const packetArb = fc.record({
            power:          i16,
            balance:        opt(u8),
            torque:         opt(u16),
            wheel:          opt(fc.record({ revs: u32, time: u16 })),
            crank:          opt(fc.record({ revs: u16, time: u16 })),
            force:          opt(fc.record({ max: i16, min: i16 })),
            torqueMagnitude: opt(fc.record({ max: i16, min: i16 })),
            angles:         opt(fc.record({ a: fc.integer({ min: 0, max: 0xFFF }), b: u8 })),
            topDeadSpot:    opt(u16),
            bottomDeadSpot: opt(u16),
            energy:         opt(u16),
        });

        function build(sample) {
            const present = (value) => value !== undefined;

            let flags = 0;
            if (present(sample.balance)) flags |= 1 << 0;
            if (present(sample.torque)) flags |= 1 << 2;
            if (present(sample.wheel)) flags |= 1 << 4;
            if (present(sample.crank)) flags |= 1 << 5;
            if (present(sample.force)) flags |= 1 << 6;
            if (present(sample.torqueMagnitude)) flags |= 1 << 7;
            if (present(sample.angles)) flags |= 1 << 8;
            if (present(sample.topDeadSpot)) flags |= 1 << 9;
            if (present(sample.bottomDeadSpot)) flags |= 1 << 10;
            if (present(sample.energy)) flags |= 1 << 11;

            const bytes = [];
            const expected = { flags };

            pushU16(bytes, flags);
            pushU16(bytes, sample.power);
            expected.power = sample.power;

            if (present(sample.balance)) {
                pushU8(bytes, sample.balance);
                expected.pedalPowerBalance = sample.balance * 0.5;
            }
            if (present(sample.torque)) {
                pushU16(bytes, sample.torque);
                expected.accumulatedTorque = sample.torque * (1 / 32);
            }
            if (present(sample.wheel)) {
                pushU16(bytes, sample.wheel.revs & 0xFFFF);        // low half
                pushU16(bytes, (sample.wheel.revs >> 16) & 0xFFFF); // high half
                pushU16(bytes, sample.wheel.time);
                expected.cumulativeWheelRevolutions = sample.wheel.revs * 1;
                expected.lastWheelEventTime = sample.wheel.time * (1 / 2048);
            }
            if (present(sample.crank)) {
                pushU16(bytes, sample.crank.revs);
                pushU16(bytes, sample.crank.time);
                expected.cumulativeCrankRevolutions = sample.crank.revs * 1;
                expected.lastCrankEventTime = sample.crank.time * (1 / 1024);
                // The first crank sample of a fresh stream has no previous reading.
                expected.cadence = 0;
            }
            if (present(sample.force)) {
                pushU16(bytes, sample.force.max);
                pushU16(bytes, sample.force.min);
                expected.maximumForceMagnitude = sample.force.max * 1;
                expected.minimumForceMagnitude = sample.force.min * 1;
            }
            if (present(sample.torqueMagnitude)) {
                pushU16(bytes, sample.torqueMagnitude.max);
                pushU16(bytes, sample.torqueMagnitude.min);
                expected.maximumTorqueMagnitude = sample.torqueMagnitude.max * (1 / 32);
                expected.minimumTorqueMagnitude = sample.torqueMagnitude.min * (1 / 32);
            }
            if (present(sample.angles)) {
                // The decoder's packed form: 12-bit angle in the top bits of the
                // first uint16, the second byte appended after a four-bit shift.
                pushU16(bytes, sample.angles.a << 4);
                pushU8(bytes, sample.angles.b);
                expected.extreamAngles = (sample.angles.a << 8) + sample.angles.b;
            }
            if (present(sample.topDeadSpot)) {
                pushU16(bytes, sample.topDeadSpot);
                expected.topDeadSpotAngle = sample.topDeadSpot * 1;
            }
            if (present(sample.bottomDeadSpot)) {
                pushU16(bytes, sample.bottomDeadSpot);
                expected.bottomDeadSpotAngle = sample.bottomDeadSpot * 1;
            }
            if (present(sample.energy)) {
                pushU16(bytes, sample.energy);
                expected.accumulatedEnergy = sample.energy * 1;
            }

            return { bytes, expected };
        }

        test('constructs packets that decode back to the same values', () => {
            fc.assert(fc.property(packetArb, (sample) => {
                const { bytes, expected } = build(sample);

                expect(CyclingPowerMeasurement().decode(view(bytes))).toEqual(expected);
            }), fuzz);
        });
    });

    describe('WCPS control-point round-trip', () => {

        test('grade encodes and decodes back to the same percent', () => {
            fc.assert(fc.property(fc.integer({ min: -500, max: 500 }), (n) => {
                const grade = n / 10;

                const packet = control.grade.encode({ grade });

                expect(control.grade.decode(new DataView(packet))).toEqual({ grade });
            }), fuzz);
        });

        test('wind speed encodes and decodes back to the same speed', () => {
            fc.assert(fc.property(fc.integer({ min: -3200, max: 3200 }), (n) => {
                const windSpeed = n / 100;

                const packet = control.windSpeed.encode({ windSpeed });

                expect(control.windSpeed.decode(new DataView(packet))).toEqual({ windSpeed });
            }), fuzz);
        });

        test('wheel circumference encodes and decodes back to the same millimetres', () => {
            fc.assert(fc.property(fc.integer({ min: 0, max: 6553 }), (millimetres) => {
                const packet = control.wheelCircumference.encode({ circumference: millimetres });

                expect(control.wheelCircumference.decode(new DataView(packet)))
                    .toEqual({ circumference: millimetres });
            }), fuzz);
        });

        test('load level encodes and decodes back to the same level', () => {
            fc.assert(fc.property(fc.integer({ min: 0, max: 9 }), (level) => {
                const packet = control.loadLevel.encode({ level });

                expect(control.loadLevel.decode(new DataView(packet))).toEqual({ level });
            }), fuzz);
        });

        test('load intensity encodes and decodes back to the same fraction', () => {
            fc.assert(fc.property(fc.integer({ min: 0, max: 100 }), (n) => {
                const intensity = n / 100;

                const packet = control.loadIntensity.encode({ intensity });

                expect(control.loadIntensity.decode(new DataView(packet))).toEqual({ intensity });
            }), fuzz);
        });

        test('sim settings built from wire values decode to their exact meaning', () => {
            // Many decimal user values do not survive the encoder's floor, so this
            // packet is built by hand from wire integers; the decoder must apply
            // exactly the documented offsets and resolutions.
            fc.assert(fc.property(u16, u16, u16, (weight, crr, windResistance) => {
                const bytes = [control.sim.opCode];
                pushU16(bytes, weight);
                pushU16(bytes, crr);
                pushU16(bytes, windResistance);

                expect(control.sim.decode(view(bytes))).toEqual({
                    weight:         weight * 0.01,
                    crr:            crr * 0.0001,
                    windResistance: windResistance * 0.001,
                });
            }), fuzz);
        });

        test('responses decode through the status and request tables', () => {
            const requests = Object.entries(control.response.requests)
                .map(([key, entry]) => ({ opCode: parseInt(key, 16), msg: entry.msg }));

            fc.assert(fc.property(
                fc.constantFrom(...requests),
                fc.boolean(),
                fc.boolean(),
                u16,
                (request, success, short, value) => {
                    const bytes = short
                        ? [success ? 1 : 0, request.opCode]
                        : [success ? 1 : 0, request.opCode, 1, 0, value & 0xFF, (value >> 8) & 0xFF];

                    const expected = {
                        status:  success ? 'success' : 'fail',
                        request: request.msg,
                    };
                    if (!short) expected.value = value;

                    expect(control.response.decode(view(bytes))).toEqual(expected);
                }
            ), fuzz);
        });
    });
});
