/*
 * Eddington number: largest E with at least E days of at least E units, completion history
 * and the remaining days for the next number (ported from Dreeve's EddingtonCalculator).
 */

import { eddington } from '../../src/analysis/eddington.js';

test('classic example: three 100 km days give E3', () => {
    const result = eddington([
        {day: '2026-01-01', meters: 100_000},
        {day: '2026-01-02', meters: 100_000},
        {day: '2026-01-03', meters: 100_000},
    ]);
    expect(result.number).toBe(3);
    expect(result.history).toEqual([
        {number: 1, day: '2026-01-01'}, {number: 2, day: '2026-01-02'}, {number: 3, day: '2026-01-03'},
    ]);
    expect(result.longest).toBe(100);
    expect(result.next).toEqual({number: 4, daysNeeded: 1});
});

test('days below the threshold do not count; floors per day', () => {
    const result = eddington([
        {day: '2026-01-01', meters: 50_999}, // floors to 50 km
        {day: '2026-01-02', meters: 50_000},
    ]);
    expect(result.number).toBe(2);
    expect(result.next).toEqual({number: 3, daysNeeded: 1});
});

test('next is null when the longest day caps the number', () => {
    const result = eddington([{day: '2026-01-01', meters: 1_000}]);
    expect(result.number).toBe(1);
    expect(result.next).toBeNull();
});

test('empty or invalid input yields a zero result, not an error', () => {
    expect(eddington([]).number).toBe(0);
    expect(eddington([{day: 'bad', meters: 1000}]).number).toBe(0);
    expect(eddington([{day: '2026-01-01', meters: 5000}], 0).number).toBe(0);
});

test('miles use the mile divisor', () => {
    const result = eddington([{day: '2026-01-01', meters: 1609.344 * 2}], 1609.344);
    expect(result.number).toBe(1);
    expect(result.longest).toBe(2);
});
