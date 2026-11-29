/**
 * Checks calendar-date formatting around midnight. Local examples use a browser-local date; UTC
 * examples include explicit +02:00 offsets. This distinction prevents a ride being displayed on the
 * wrong day when converting between a timestamp and a calendar date.
 *
 * The remaining suites cover the shared display, unit, FIT and retry helpers with fixed inputs.
 * Unknown input units are returned unchanged rather than replaced by zero, so an unavailable
 * reading never masquerades as a real zero.
 */

/**
 * @jest-environment jsdom
 */

import {
    avgColor, arrayToHexColor, backoff, calculateCRC, dateToDashString, digits, divisors,
    escapeHTML, format, formatTime, getStartEndOfWeek, gt, hex, hexColorToArray, inRange, isoDate,
    isoDateToWeekDay, isToday, kphToMps, lt, mpsToKph, now, pad, rand, splitAt, time, timeDiff,
    toFitDistance, toFitSpeed, toFitTimestamp, toJsTimestamp, translate, typeToAccessor,
} from '../src/utils.js';

// nyc        utc        hel
//
// 24 16:00   24 21:00   24 23:00
// 24 17:00   24 22:00   25 00:00
//
// 24 18:00   25 23:00   25 01:00
// 24 19:00   25 00:00   25 02:00
// 24 20:00   25 01:00   25 03:00
//
// 24 23:00   25 04:00   25 06:00
// 25 00:00   25 05:00   25 07:00
// 25 01:00   25 06:00   25 08:00

describe('isoDate', () => {
    describe('hel', () => {
        describe('local = true', () => {
            test('utc 24 21:00 - hel 24 23:00 -> 24', () => {
                const localDate = new Date('2025-02-24T23:00:00');
                expect(isoDate(localDate)).toBe('2025-02-24');
            });

            test('utc 24 22:00 - hel 25 00:00 -> 25', () => {
                const localDate = new Date('2025-02-25T00:00:00');
                expect(isoDate(localDate)).toBe('2025-02-25');
            });

            test('utc 24 23:00 - hel 25 01:00 -> 25', () => {
                const localDate = new Date('2025-02-25T00:00:00');
                expect(isoDate(localDate)).toBe('2025-02-25');
            });

            test('utc 25 00:00 - hel 25 02:00 -> 25', () => {
                const localDate = new Date('2025-02-25T02:00:00');
                expect(isoDate(localDate)).toBe('2025-02-25');
            });

            test('utc 25 01:00 - hel 25 03:00 -> 25', () => {
                const localDate = new Date('2025-02-25T02:00:00');
                expect(isoDate(localDate)).toBe('2025-02-25');
            });
        });

        describe('local = false', () => {
            test('utc 24 21:00 - hel 24 23:00 -> 24', () => {
                const localDate = new Date('2025-02-24T23:00:00+02:00');
                expect(isoDate(localDate, false)).toBe('2025-02-24');
            });

            test('utc 24 22:00 - hel 25 00:00 -> 24', () => {
                const localDate = new Date('2025-02-25T00:00:00+02:00');
                expect(isoDate(localDate, false)).toBe('2025-02-24');
            });

            test('utc 25 00:00 - hel 25 02:00 -> 25', () => {
                const localDate = new Date('2025-02-25T02:00:00+02:00');
                expect(isoDate(localDate, false)).toBe('2025-02-25');
            });

            test('utc 25 01:00 - hel 25 03:00 -> 25', () => {
                const localDate = new Date('2025-02-25T03:00:00+02:00');
                expect(isoDate(localDate, false)).toBe('2025-02-25');
            });
        });
    });
});

describe('escapeHTML', () => {
    test('turns markup-significant characters into character references', () => {
        expect(escapeHTML(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
        expect(escapeHTML('plain text')).toBe('plain text');
    });
});

describe('formatTime', () => {
    test('formats seconds as hh:mm:ss by default', () => {
        expect(formatTime({value: 3661})).toBe('01:01:01');
        expect(formatTime({value: 75})).toBe('00:01:15');
    });

    test('mm:ss keeps the clock format once the value reaches an hour', () => {
        expect(formatTime({value: 75, format: 'mm:ss'})).toBe('01:15');
        expect(formatTime({value: 3661, format: 'mm:ss'})).toBe('01:01:01');
    });

    test('returns other input units unchanged instead of inventing a zero', () => {
        expect(formatTime({value: 42, unit: 'minutes'})).toBe(42);
    });
});

describe('date helpers', () => {
    test('dateToDashString builds a local file-name stamp', () => {
        expect(dateToDashString(new Date(2026, 2, 4, 9, 5))).toBe('04-03-2026-at-09-05h');
    });

    test('time returns an hh:mm:ss:milliseconds log prefix', () => {
        expect(time()).toMatch(/^\d{2}:\d{2}:\d{2}:\d{4}$/);
    });

    test('isoDateToWeekDay returns the numeric day and short weekday', () => {
        expect(isoDateToWeekDay('2026-03-04')).toEqual({day: 4, weekDay: 'Wed'});
    });

    test('getStartEndOfWeek finds Monday..Sunday without mutating the input, also as iso strings', () => {
        const wednesday = new Date('2026-03-04T12:00:00');
        const week = getStartEndOfWeek(wednesday);
        expect(isoDate(week.startOfWeek)).toBe('2026-03-02');
        expect(isoDate(week.endOfWeek)).toBe('2026-03-08');
        expect(wednesday.getDate()).toBe(4);
        expect(getStartEndOfWeek(new Date('2026-03-04T12:00:00'), true))
            .toEqual({startOfWeek: '2026-03-02', endOfWeek: '2026-03-08'});
        // A Sunday belongs to the week that started the previous Monday.
        expect(getStartEndOfWeek(new Date('2026-03-01T12:00:00'), true))
            .toEqual({startOfWeek: '2026-02-23', endOfWeek: '2026-03-01'});
    });

    test('isToday compares local calendar days only', () => {
        expect(isToday(new Date().toISOString())).toBe(true);
        expect(isToday('2000-01-01')).toBe(false);
    });
});

describe('unit and number helpers', () => {
    test('format rounds to three decimals by default and to the requested precision', () => {
        expect(format(3.14159)).toBe(3.142);
        expect(format(3.14159, 100)).toBe(3.14);
    });

    test('kphToMps and mpsToKph convert speed both ways', () => {
        expect(kphToMps(36)).toBe(10);
        expect(mpsToKph(10)).toBe(36);
    });

    test('digits counts the decimal digits of a whole number', () => {
        expect(digits(745)).toBe(3);
        expect(digits(5)).toBe(1);
        expect(digits(1000)).toBe(4);
    });

    test('rand stays a whole number inside the inclusive range', () => {
        for(let i = 0; i < 50; i++) {
            const value = rand(3, 5);
            expect(Number.isInteger(value)).toBe(true);
            expect(value).toBeGreaterThanOrEqual(3);
            expect(value).toBeLessThanOrEqual(5);
        }
    });

    test('comparators and inRange check inclusive bounds by default and accept other comparisons', () => {
        expect(inRange(0, 10, 5)).toBe(true);
        expect(inRange(0, 10, 10)).toBe(true);
        expect(inRange(0, 10, 11)).toBe(false);
        expect(inRange(0, 10, 5, gt, lt)).toBe(true);
        expect(inRange(0, 10, 0, gt, lt)).toBe(false);
    });

    test('divisors lists one and the divisors below half the number', () => {
        expect(divisors(12)).toEqual([1, 2, 3, 4]);
        expect(divisors(7)).toEqual([1]);
    });
});

describe('backoff', () => {
    test('returns the success result without retrying', async () => {
        const fn = jest.fn(async () => 'fine');
        await expect(backoff({fn, wait: 0})).resolves.toBe('fine');
        expect(fn).toHaveBeenCalledTimes(1);
    });

    test('retries after a failure and resolves once the operation succeeds', async () => {
        const fn = jest.fn(async remaining => {
            if(remaining > 0) throw new Error('not yet');
            return 'recovered';
        });
        await expect(backoff({max: 2, wait: 0, fn})).resolves.toBe('recovered');
        expect(fn).toHaveBeenCalledTimes(3);
    });

    test('runs the fail callback when no retries remain', async () => {
        const fn = jest.fn(async () => { throw new Error('boom'); });
        await expect(backoff({max: 1, wait: 0, fn, fail: error => `failed:${error.message}`}))
            .resolves.toBe('failed:boom');
        expect(fn).toHaveBeenCalledTimes(2);
    });
});

describe('graph helpers', () => {
    test('translate moves a value between ranges and extrapolates outside them', () => {
        expect(translate(5, 0, 10, 0, 100)).toBe(50);
        expect(translate(20, 0, 10, 0, 100)).toBe(200);
    });

    test('hex colours convert to rgb arrays and back', () => {
        expect(hexColorToArray('#65e4be')).toEqual([101, 228, 190]);
        expect(arrayToHexColor([101, 228, 190])).toBe('#65E4BE');
    });

    test('avgColor averages the channels of two hex colours', () => {
        expect(avgColor('#000000', '#ffffff')).toBe('#7F7F7F');
        expect(avgColor('#65e4be', '#000000')).toBe('#32725F');
    });

    test('hex pads Web BLE identifiers to two digits', () => {
        expect(hex(255)).toBe('0xFF');
        expect(hex(10)).toBe('0x0A');
        expect(hex(0)).toBe('0x00');
    });
});

describe('FIT helpers', () => {
    test('timestamps convert between JavaScript milliseconds and the FIT epoch', () => {
        const garminEpoch = Date.parse('31 Dec 1989 00:00:00 GMT');
        expect(toFitTimestamp(garminEpoch)).toBe(0);
        expect(toJsTimestamp(0)).toBe(garminEpoch);
        expect(toJsTimestamp(toFitTimestamp(1700000000000))).toBe(1700000000000);
        expect(now()).toBe(toFitTimestamp(Date.now()));
    });

    test('timeDiff is the absolute difference in whole seconds', () => {
        expect(timeDiff(5000, 2000)).toBe(3);
        expect(timeDiff(2000, 5000)).toBe(3);
    });

    test('toFitSpeed converts kph to thousandths of m/s and leaves other units unchanged', () => {
        expect(toFitSpeed(36)).toBe(10000);
        expect(toFitSpeed(5, 'mps')).toBe(5);
    });

    test('toFitDistance converts km to hundredths of metres and leaves other units unchanged', () => {
        expect(toFitDistance(1.5)).toBe(150000);
        expect(toFitDistance(500, 'm')).toBe(500);
    });

    test('splitAt starts a new group at each marker and rejects non-arrays', () => {
        expect(splitAt([1, 2, 0, 3, 0, 4], 0)).toEqual([[1, 2], [0, 3], [0, 4]]);
        expect(() => splitAt('nope', 0)).toThrow('splitAt takes an array');
    });

    test('pad appends filler up to length + 1 and returns the same array', () => {
        expect(pad([1], 3, 0)).toEqual([1, 0, 0, 0]);
        expect(pad([], 2, 9)).toEqual([9, 9, 9]);
    });

    test('calculateCRC computes the FIT checksum over the byte range', () => {
        expect(calculateCRC(new Uint8Array([]), 0, 0)).toBe(0);
        expect(calculateCRC(new Uint8Array([1, 2, 3, 4]), 0, 4)).toBe(4001);
        expect(calculateCRC(new Uint8Array([10, 20, 30]), 0, 3)).toBe(2735);
    });

    test('typeToAccessor maps FIT base types to DataView accessors, defaulting to uint8', () => {
        expect(typeToAccessor(0)).toBe('setUint8');
        expect(typeToAccessor('enum', 'get')).toBe('getUint8');
        expect(typeToAccessor(132)).toBe('setUint16');
        expect(typeToAccessor('uint32')).toBe('setUint32');
        expect(typeToAccessor(143)).toBe('setUint64');
        expect(typeToAccessor(1)).toBe('setInt8');
        expect(typeToAccessor('sint32')).toBe('setInt32');
        expect(typeToAccessor(136, 'get')).toBe('getFloat32');
        expect(typeToAccessor(137)).toBe('setFloat64');
        expect(typeToAccessor(999)).toBe('setUint8');
    });
});
