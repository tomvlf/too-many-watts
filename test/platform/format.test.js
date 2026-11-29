/**
 * Checks shared display helpers: escaping imported text, showing missing values, counting the last
 * seven cycling days and building workout/course previews. These are presentation tests with sample
 * data, not live sensor or map requests.
 */

import { escape, time, number, today, trainingSummary, profileGraph, activityStreaks, weeklyLoadChart } from '../../src/platform/format.js';
import { addDays } from '../../src/coaching/domain.js';

test('today resolves the local day per profile timezone and falls back to the system timezone at a date boundary', () => {
    // 23:30 UTC: already the next day in Europe/Paris and UTC+14, still the same day in New York.
    jest.useFakeTimers({now: new Date('2026-11-29T23:30:00Z')});
    try {
        expect(today({profile: {timeZone: 'Europe/Paris'}})).toBe('2026-11-30');
        expect(today({profile: {timeZone: 'Pacific/Kiritimati'}})).toBe('2026-11-30');
        expect(today({profile: {timeZone: 'America/New_York'}})).toBe('2026-11-29');
        // Without a profile the system timezone decides; whatever zone this process runs in.
        const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        expect(today({})).toBe(today({profile: {timeZone: systemZone}}));
        expect(today({profile: null})).toBe(today({profile: {timeZone: systemZone}}));
    } finally {
        jest.useRealTimers();
    }
});

test('escapes user-supplied content and formats missing values explicitly', () => {
    expect(escape('<img src=x onerror="x">&')).toBe('&lt;img src=x onerror=&quot;x&quot;&gt;&amp;');
    expect(time(65)).toBe('1:05');
    expect(time(-10)).toBe('0:00');
    expect(time(null)).toBe('--:--');
    expect(number(null)).toBe('--');
    expect(number(NaN)).toBe('--');
    expect(number(0)).toBe('0');
});

test('training summary excludes future and non-cycling activities, calculates exact rolling days and adherence', () => {
    const data = {activities: [
        {sport: 'cycling', day: '2026-03-20', duration: 3600},
        {sport: 'cycling', day: '2026-03-14', duration: 1800},
        {sport: 'cycling', day: '2026-03-13', duration: 9999},
        {sport: 'cycling', day: '2026-03-21', duration: 9999},
        {sport: 'running', day: '2026-03-20', duration: 9999},
    ], plan: {status: 'active', workouts: [
        {date: '2026-03-17', status: 'completed'},
        {date: '2026-03-18', status: 'substituted'},
        {date: '2026-03-19', status: 'missed'},
        {date: '2026-03-20', status: 'scheduled'},
        {date: '2026-03-21', status: 'scheduled'},
    ]}};
    const summary = trainingSummary(data, '2026-03-20');
    expect(summary.seconds).toBe(5400);
    expect(summary.week).toHaveLength(2);
    expect(summary.days).toHaveLength(7);
    expect(summary.days[0]).toEqual({date: '2026-03-14', seconds: 1800});
    expect(summary.days.at(-1).seconds).toBe(3600);
    expect(summary.completed).toBe(2);
    expect(summary.due).toBe(4);
    expect(summary.adherence).toBe(0.5);
    expect(summary.upcoming).toHaveLength(2);
    data.plan.status = 'archived';
    expect(trainingSummary(data, '2026-03-20').adherence).toBeNull();
});

test('empty training history does not invent metrics', () => {
    const summary = trainingSummary(null, '2026-03-20');
    expect(summary.seconds).toBe(0);
    expect(summary.adherence).toBeNull();
    expect(summary.upcoming).toEqual([]);
    expect(summary.days.every(day => day.seconds === 0)).toBe(true);
});

test('activity streaks count consecutive days, stay null without history and pause after a gap', () => {
    const day = '2026-03-20';
    const at = offset => ({day: addDays(day, -offset)});
    expect(activityStreaks([at(0), at(1), at(2), at(4), at(5)], day))
        .toEqual({current: 3, longest: 3, last: day});
    const paused = activityStreaks([at(2), at(3), at(4)], day);
    expect(paused.current).toBe(0);
    expect(paused.longest).toBe(3);
    expect(paused.last).toBe(addDays(day, -2));
    expect(activityStreaks([], day)).toEqual({current: null, longest: null, last: null});
    expect(activityStreaks(undefined, day)).toEqual({current: null, longest: null, last: null});
    expect(activityStreaks([{day: 'not-a-date'}, {}], day)).toEqual({current: null, longest: null, last: null});
});

test('weekly load chart groups daily loads into Monday-start weeks and keeps unknown weeks null', () => {
    const day = '2026-03-20'; // Friday; the current week starts Monday 2026-03-16
    const dailyLoad = [];
    for(let offset = 49; offset >= 0; offset--) {
        const entryDay = addDays(day, -offset);
        dailyLoad.push({day: entryDay, load: 10, duration: 3600, incomplete: entryDay === '2026-03-18'});
    }
    const weeks = weeklyLoadChart(dailyLoad, day, 8);
    expect(weeks).toHaveLength(8);
    expect(weeks[0].start).toBe('2026-01-26');
    expect(weeks[7].start).toBe('2026-03-16');
    expect(weeks[6].load).toBe(70);
    expect(weeks[6].partial).toBe(false);
    expect(weeks[7].load).toBe(50);
    expect(weeks[7].partial).toBe(true);
    expect(weeklyLoadChart([], day)).toEqual([]);
    expect(weeklyLoadChart(null, day)).toEqual([]);
    const sparse = weeklyLoadChart([{day, load: 5, incomplete: false}], day, 8);
    expect(sparse[7].load).toBe(5);
    expect(sparse[0].load).toBeNull();
});

test('workout profile uses real interval durations and finite power targets', () => {
    expect(String(profileGraph({}))).toContain('Free ride');
    const html = String(profileGraph({intervals: [{steps: [{duration: 60, power: .5}, {duration: 120, power: 1.1}]}]}));
    expect(html).toContain('flex-grow:60');
    expect(html).toContain('flex-grow:120');
    expect(html).not.toContain('undefined');
    expect(html).not.toContain('NaN');
});

test('course profiles use actual elevation, handle flat tracks and cap the number of plotted points', () => {
    const points = Array.from({length: 1000}, (_, index) => ({x: index * 10, y: 50 + index % 20}));
    const html = String(profileGraph({points, pointsSimplified: []}));
    expect(html).toContain('aria-label="Course elevation profile"');
    const coordinates = html.match(/<polyline points="([^"]+)"/)[1].split(' ');
    expect(coordinates).toHaveLength(128);
    expect(coordinates[0]).toMatch(/^0\.00,/);
    expect(coordinates.at(-1)).toMatch(/^100\.00,/);
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
    const flat = String(profileGraph({points: [null, {x: 0, y: 25}, {x: 0, y: 25}]}));
    expect(flat).toContain('0.00,24.00 100.00,24.00');
    expect(String(profileGraph({points: [null, {x: 0, y: NaN}]}))).toContain('Free ride');
});
