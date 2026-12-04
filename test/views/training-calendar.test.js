/*
 * Checks the combined training calendar: date grids, activity totals, stored schedules,
 * provider imports, start requests, escaped text, and keyboard focus after redraws.
 *
 * jsdom supplies a simulated page and local storage. Coaching answers and provider
 * responses are controlled so no real account is needed. Most calendars stay detached
 * to avoid startup subscriptions; focus tests mount them because focus belongs to a page.
 * Fixed dates and fake clocks make "today", week boundaries, and history repeatable.
 */

/** @jest-environment jsdom */

import { localDate, TrainingCalendar } from '../../src/views/training-calendar.js';
import { xf } from '../../src/functions.js';
import { db } from '../../src/db.js';
import { setAccountScope } from '../../src/storage/account.js';
import { coachingData, coachingService } from '../../src/coaching/service.js';
import { normalizeActivity } from '../../src/coaching/normalizer.js';
import { estimateState } from '../../src/coaching/state.js';
import { profile } from '../coaching/fixtures.js';

jest.mock('../../src/coaching/service.js', () => ({
    coachingData: jest.fn(),
    coachingService: jest.fn(),
}));
jest.mock('../../src/coaching/state.js', () => ({
    estimateState: jest.fn(),
}));

describe('training calendar', () => {
    // Build an unmounted November calendar with known inputs, without running startup hooks.
    function createCalendar(workouts = []) {
        const calendar = new TrainingCalendar();
        calendar.displayMonth = new Date(2026, 10, 1);
        calendar.selectedDate = '2026-11-03';
        calendar.entries = [];
        calendar.workouts = workouts;
        calendar.plannedWorkouts = [];
        calendar.watchStatus = 'stopped';
        calendar.storageError = '';
        calendar.actionMessage = '';
        calendar.render();
        return calendar;
    }

    // Clear guest-account browser storage and coaching answers between independent scenarios.
    beforeEach(() => {
        window.localStorage.clear();
        setAccountScope(null);
        db.activity = [];
        coachingData.mockReset().mockReturnValue(null);
        coachingService.mockReset();
        estimateState.mockReset();
    });

    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    test('formats local dates without shifting to the previous day', () => {
        expect(localDate(2024, 1, 29)).toBe('2024-02-29');
    });

    test('defaults to a multi-week calendar with Monday-to-Sunday rows and weekly totals', () => {
        const calendar = createCalendar();
        calendar.plannedWorkouts = [{
            id: 'threshold-1',
            meta: {name: 'Threshold', startDateLocal: '2026-11-03', duration: 900},
            intervals: [{steps: [{duration: 900, power: 0.9}]}],
        }];

        calendar.render();

        expect(calendar.view).toBe('month');
        expect([...calendar.querySelectorAll('thead th')].map(cell => cell.textContent.trim()))
            .toEqual(['Week', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
        const rows = [...calendar.querySelectorAll('tbody tr')];
        expect(rows).toHaveLength(6);
        expect(rows.map(row => row.dataset.weekStart)).toEqual([
            '2026-10-26', '2026-11-02', '2026-11-09',
            '2026-11-16', '2026-11-23', '2026-11-30',
        ]);
        expect(rows.every(row => row.querySelectorAll('td').length === 7)).toBe(true);
        expect(rows.every(row => row.querySelector('.training-calendar--week-summary'))).toBe(true);
        const day = calendar.querySelector('.calendar-day--select[data-date="2026-11-03"]').closest('td');
        const marker = day.querySelector('.calendar-marker.plan');
        expect(marker).not.toBeNull();
        expect(marker.getAttribute('title')).toContain('Threshold');
        expect(marker.getAttribute('data-sport')).toBe('cycling');
        expect(marker.querySelector('.calendar-marker--sport').textContent).toBe('Ride');
        expect(marker.querySelector('.calendar-marker--name').textContent).toBe('Threshold');
        expect(day.getAttribute('data-load')).toBe('0');
        // Below the grid only the selected day's recordings are listed; plans stay in the grid.
        const dayActivities = calendar.querySelector('.training-calendar--day-activities');
        expect(dayActivities).not.toBeNull();
        expect(dayActivities.querySelector('.activity-row')).toBeNull();
        expect(dayActivities.textContent).toContain('No recordings on this day');
        expect(dayActivities.querySelector('a[href="#/workout/threshold-1"]')).toBeNull();
        expect(calendar.querySelector('button figure, button button')).toBeNull();
        expect(calendar.querySelector('[data-action="week"]')).not.toBeNull();
        // Prototype-17 chrome: legend, toolbar with range and segmented switcher.
        expect(calendar.querySelector('.training-calendar--legend').textContent)
            .toMatch(/Plan\s*Recording\s*Missed plan/);
        expect(calendar.querySelector('.training-calendar--legend').textContent).not.toContain('Intervals');
        expect(calendar.querySelector('.training-calendar--toolbar .training-calendar--range').textContent)
            .toContain('November 2026');
        expect(calendar.querySelector('.training-calendar--day-strip')).toBeNull();
        expect(calendar.querySelector('.training-calendar--period-summary').textContent)
            .toMatch(/1\s*sessions\s*1\s*planned\s*0\s*completed/);
        const plannedWeek = day.closest('tr').querySelector('.training-calendar--week-summary');
        expect(plannedWeek.textContent).toMatch(/Planned\s*1/);
        expect(calendar.querySelector('[data-week-start="2026-10-26"] .training-calendar--week-summary')
            .textContent).toContain('No sessions');
    });

    test('calculates week dates across a year boundary', () => {
        const calendar = createCalendar();
        calendar.selectedDate = '2027-01-01';

        expect(calendar.weekDates()).toEqual([
            '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
            '2027-01-01', '2027-01-02', '2027-01-03',
        ]);
    });

    test('shows a locally recorded ride in its calendar day and links to its activity page', () => {
        const calendar = createCalendar();
        db.activity = [{
            id: 'ride-local',
            start: new Date(2026, 10, 3, 23, 30).toISOString(),
            timestamp: new Date(2026, 10, 4, 0, 30).getTime(),
            name: 'Evening ride',
            duration: 3600,
            distance: 30000,
            averagePower: 175,
            powerProfile: [100, 150, 200],
        }];

        calendar.render();

        const day = calendar.querySelector('.calendar-day--select[data-date="2026-11-03"]').closest('td');
        const marker = day.querySelector('.calendar-marker.record');
        expect(marker).not.toBeNull();
        expect(marker.getAttribute('title')).toContain('Evening ride');
        // The recording marker opens the activity page directly.
        expect(marker.getAttribute('data-open-activity')).toBe('ride-local');
        // This ride has no load value: the cell says "?", never zero.
        expect(day.getAttribute('data-load')).toBe('unknown');
        expect(day.querySelector('.calendar-load').textContent).toBe('?');
        // Below the grid the day's recordings are a subselection of the Activities list:
        // one clickable row per recording, no profiles or file actions.
        const panel = calendar.querySelector('.training-calendar--day-activities');
        const row = panel.querySelector('.activity-row[data-entry="ride-local"]');
        expect(row).not.toBeNull();
        expect(row.textContent).toContain('Evening ride');
        expect(panel.querySelector('.power-profile')).toBeNull();
        calendar.onClick({target: row});
        expect(window.location.hash).toBe('#/activity/ride-local');
        window.location.hash = '#/calendar';
        const nextDay = calendar.querySelector('.calendar-day--select[data-date="2026-11-04"]').closest('td');
        expect(nextDay.querySelector('.calendar-marker')).toBeNull();
        const summary = day.closest('tr').querySelector('.training-calendar--week-summary');
        expect(summary.textContent).toMatch(/Completed\s*1/);
        expect(summary.textContent).toMatch(/Time\s*1h 0m/);
    });

    test('renders leap-year dates and adjacent-month dates in complete weeks', () => {
        const calendar = new TrainingCalendar();
        calendar.displayMonth = new Date(2024, 1, 1);
        calendar.selectedDate = '2024-02-29';
        calendar.entries = [];

        const container = document.createElement('div');
        container.innerHTML = calendar.renderMonth();

        const dates = [...container.querySelectorAll('.calendar-day--select')]
            .map((day) => day.dataset.date);
        expect(dates).toHaveLength(35);
        expect(calendar.monthDates()[0]).toBe('2024-01-29');
        expect(calendar.monthDates().at(-1)).toBe('2024-03-03');
        expect(container.querySelector('.calendar-day--select[data-date="2024-02-29"]')).not.toBeNull();
        expect(container.querySelector('.calendar-day--select[data-date="2024-03-03"]')
            .closest('td').classList.contains('outside-month')).toBe(true);
        expect(container.querySelector('.calendar-day--select[aria-pressed="true"]').dataset.date)
            .toBe('2024-02-29');
    });

    test('counts duplicate local and imported rides once and labels incomplete load totals', () => {
        coachingData.mockReturnValue({
            profile: null,
            activities: [{
                id: 'ride-1', day: '2026-11-03', name: 'Imported',
                duration: 3600, distance: 30000, loadMetrics: {power: {value: 42}},
            }],
            plan: null,
        });
        const calendar = createCalendar();
        db.activity = [
            {id: 'ride-1', timestamp: new Date(2026, 10, 3, 12).getTime(), duration: 3600},
            {id: 'ride-2', timestamp: new Date(2026, 10, 4, 12).getTime(), duration: 1800, distance: 10000},
        ];

        calendar.render();

        const summary = calendar.querySelector('[data-week-start="2026-11-02"] .training-calendar--week-summary');
        expect(summary.textContent).toMatch(/Completed\s*2/);
        expect(summary.textContent).toMatch(/Time\s*1h 30m/);
    });

    // The fake fitness value encodes the requested day, exposing wrong dates or cache reuse.
    test('calculates historical models at each week end and never forecasts future weeks', () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-11-18T12:00:00Z'));
        const data = {
            profile: {timeZone: 'UTC', adultAthleteConfirmed: true},
            activities: [{id: 'ride-1', day: '2026-11-03', sport: 'cycling', duration: 3600}],
            plan: null,
        };
        coachingData.mockReturnValue(data);
        estimateState.mockImplementation((history, profile, asOf) => ({
            chronicLoad: Number(asOf.slice(-2)),
            acuteLoad: 5,
            formBalance: 2,
            loadSource: 'power',
        }));
        const calendar = createCalendar();

        expect(estimateState.mock.calls.map(call => call[2])).toEqual([
            '2026-11-08', '2026-11-15', '2026-11-18',
        ]);
        calendar.onClick({target: calendar.querySelector('.calendar-day--select[data-date="2026-11-12"]')});
        const historical = calendar.querySelector('[data-week-start="2026-11-02"] .training-calendar--week-summary');
        expect(historical.textContent).toMatch(/Completed\s*1/);
        expect(historical.textContent).toMatch(/Time\s*1h 0m/);
        const future = calendar.querySelector('[data-week-start="2026-11-23"] .training-calendar--week-summary');
        expect(future.textContent).toContain('No sessions');
        calendar.render();
        expect(estimateState).toHaveBeenCalledTimes(3);

        coachingData.mockReturnValue({...data, activities: [...data.activities]});
        calendar.render();
        expect(estimateState).toHaveBeenCalledTimes(6);
    });

    // Restore the real estimator for one case: a mocked number alone cannot prove integration.
    test('renders historical weekly metrics from the real coaching model', () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-11-18T12:00:00Z'));
        const activity = normalizeActivity({
            id: 'ride-1',
            start: '2026-11-03T09:00:00Z',
            duration: 3600,
            distance: 30000,
            normalizedPower: profile.ftp,
        }, profile);
        coachingData.mockReturnValue({profile, activities: [activity], plan: null});
        estimateState.mockImplementation(jest.requireActual('../../src/coaching/state.js').estimateState);

        const calendar = createCalendar();
        const summary = calendar.querySelector('[data-week-start="2026-11-02"] .training-calendar--week-summary');

        expect(summary.textContent).toMatch(/Completed\s*1/);
        expect(summary.textContent).toMatch(/Time\s*1h 0m/);
        expect(calendar.querySelector('[role="alert"]')).toBeNull();
    });

    test('reports a training-state calculation error instead of silently hiding it', () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-11-18T12:00:00Z'));
        jest.spyOn(console, 'error').mockImplementation(() => {});
        coachingData.mockReturnValue({
            profile: {timeZone: 'UTC'},
            activities: [{id: 'ride-1', day: '2026-11-03', sport: 'cycling', duration: 3600}],
            plan: null,
        });
        estimateState.mockImplementation(() => { throw new Error('Invalid profile'); });

        const calendar = createCalendar();

        expect(calendar.querySelector('[role="alert"]').textContent)
            .toContain('Weekly training metrics could not be calculated');
        expect(console.error).toHaveBeenCalled();
    });

    test('below the grid, the selected day lists its recordings as activity rows without file actions', () => {
        db.activity = [{id: 'tmw-1', timestamp: new Date(2026, 10, 3, 12).getTime(), duration: 600}];
        coachingData.mockReturnValue({
            profile: {timeZone: 'UTC'},
            activities: [
                {id: 'tmw-1', day: '2026-11-03', start: '2026-11-03T12:00:00Z', name: 'Saved ride',
                    source: 'too-many-watts', duration: 600},
                {id: 'ext-1', day: '2026-11-03', start: '2026-11-03T13:00:00Z', name: 'Imported ride',
                    source: 'intervals', externalId: 'i-9', duration: 600},
            ],
            plan: null,
        });
        const calendar = createCalendar();
        calendar.intervalsConnected = true;
        calendar.render();

        // File actions live on the dedicated activity page; the calendar only links there.
        const rows = [...calendar.querySelectorAll('.training-calendar--day-activities .activity-row')];
        expect(rows.map(row => row.dataset.entry).sort()).toEqual(['ext-1', 'tmw-1']);
        expect(calendar.querySelector('[data-download]')).toBeNull();
        expect(calendar.querySelector('[data-upload-ride]')).toBeNull();
        expect(calendar.querySelector('[data-delete-ride]')).toBeNull();
        expect(calendar.querySelector('[data-load-activity]')).toBeNull();
        expect(calendar.querySelector('[data-load-similar]')).toBeNull();
        expect(calendar.querySelector('.activity-stream-panel')).toBeNull();
        expect(calendar.querySelector('.activity-similar-panel')).toBeNull();

        calendar.onClick({target: rows.find(row => row.dataset.entry === 'tmw-1')});
        expect(window.location.hash).toBe('#/activity/tmw-1');
        window.location.hash = '#/calendar';
    });

    // Recordings from any source (app, Intervals.icu, future providers) are merged by id and
    // shown as plain recordings — never labelled or styled by where they came from.
    test('recordings from every source appear as recordings in grid, day list and activity list', () => {
        coachingData.mockReturnValue({
            profile: {timeZone: 'UTC'},
            activities: [{id: 'ext-1', day: '2026-11-03', start: '2026-11-03T13:00:00Z', name: 'Imported ride',
                source: 'intervals', externalId: 'i-9', duration: 600}],
            plan: null,
        });
        const calendar = createCalendar();
        db.activity = [
            // Local copy of the same imported ride: must not be duplicated.
            {id: 'ext-1', timestamp: new Date(2026, 10, 3, 13).getTime(), duration: 600},
            {id: 'local-1', timestamp: new Date(2026, 10, 3, 12).getTime(), name: 'App ride', duration: 3600},
        ];
        calendar.render();

        // Both appear as record markers on the day, each opening its activity page.
        const day = calendar.querySelector('.calendar-day--select[data-date="2026-11-03"]');
        const markers = [...day.querySelectorAll('.calendar-marker.record')];
        expect(markers.map(marker => marker.getAttribute('data-open-activity')).sort())
            .toEqual(['ext-1', 'local-1']);
        expect(markers.every(marker => !/intervals/i.test(marker.getAttribute('title')))).toBe(true);

        // The below-grid day subselection lists both, newest first, without source branding.
        const rows = [...calendar.querySelectorAll('.training-calendar--day-activities .activity-row')];
        expect(rows.map(row => row.dataset.entry)).toEqual(['ext-1', 'local-1']);
        expect(rows.every(row => !/intervals|local recording/i.test(row.textContent))).toBe(true);

        // The Activities list view shows the same merged recordings.
        calendar.onClick({target: calendar.querySelector('[data-action="list"]')});
        const listRows = [...calendar.querySelectorAll('.activity-row')];
        expect(listRows.map(row => row.dataset.entry)).toEqual(['ext-1', 'local-1']);
        expect(listRows.every(row => !/intervals|local recording/i.test(row.textContent))).toBe(true);
    });

    test('switches to the activity list and back to the grids', () => {
        db.activity = [{id: 'pending', pendingSync: true,
            timestamp: Date.parse('2026-11-01T10:00:00Z'), duration: 600}];
        coachingData.mockReturnValue({
            profile: {timeZone: 'UTC'},
            activities: [{id: 'hist-1', day: '2026-11-03', start: '2026-11-03T12:00:00Z',
                name: 'Imported', duration: 3600}],
            plan: null,
        });
        const calendar = createCalendar();

        calendar.onClick({target: calendar.querySelector('[data-action="list"]')});

        expect(calendar.view).toBe('list');
        expect(calendar.querySelector('.training-calendar--grid')).toBeNull();
        expect(calendar.querySelector('.activity-row[data-entry="hist-1"]')).not.toBeNull();
        expect(calendar.querySelector('.activity-row[data-entry="pending"]')).not.toBeNull();
        // Nothing below the list: no history table, no file actions on this page.
        expect(calendar.querySelector('.activity-history')).toBeNull();
        expect(calendar.querySelector('[data-download]')).toBeNull();
        expect(calendar.querySelector('.training-calendar--detail')).toBeNull();
        expect(calendar.querySelector('[aria-label="This week activity totals"]')).toBeNull();
        expect(calendar.querySelector('.activity-overview')).toBeNull();
        // No plan/recording/missed legend on the activity list view.
        expect(calendar.querySelector('.training-calendar--legend')).toBeNull();
        // Filters exist only on the activity list view.
        expect(calendar.querySelector('.training-calendar--list-filters')).not.toBeNull();

        calendar.onClick({target: calendar.querySelector('[data-action="month"]')});

        expect(calendar.view).toBe('month');
        expect(calendar.querySelector('.training-calendar--grid')).not.toBeNull();
        // Week/month/year keep the legend and have no list filters.
        expect(calendar.querySelector('.training-calendar--legend')).not.toBeNull();
        expect(calendar.querySelector('.training-calendar--list-filters')).toBeNull();
    });

    // Filters apply to the Activities list only; paging keeps the view light via endless scroll.
    test('activity list filters by text, sport and period, and pages with a sentinel', () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-11-18T12:00:00Z'));
        coachingData.mockReturnValue({
            profile: {timeZone: 'UTC'},
            activities: [
                {id: 'h1', day: '2026-11-17', start: '2026-11-17T12:00:00Z', name: 'Morning ride', sport: 'cycling', duration: 3600},
                {id: 'h2', day: '2026-11-02', start: '2026-11-02T12:00:00Z', name: 'Lunch run', sport: 'running', duration: 1800},
                {id: 'h3', day: '2026-10-20', start: '2026-10-20T12:00:00Z', name: 'Old ride', sport: 'cycling', duration: 7200},
            ],
            plan: null,
        });
        const calendar = createCalendar();
        calendar.listPageSize = 2;
        calendar.listLimit = 2;
        calendar.onClick({target: calendar.querySelector('[data-action="list"]')});

        const ids = () => [...calendar.querySelectorAll('.activity-row')].map(row => row.dataset.entry);
        // All three match, newest first, but only the first page renders; a sentinel remains.
        expect(calendar.querySelector('.training-calendar--note').textContent).toContain('3 recordings');
        expect(ids()).toEqual(['h1', 'h2']);
        expect(calendar.querySelector('.activity-list--sentinel')).not.toBeNull();

        // Endless scroll: growing the limit renders the rest and drops the sentinel.
        calendar.listLimit += calendar.listPageSize;
        calendar.render();
        expect(ids()).toEqual(['h1', 'h2', 'h3']);
        expect(calendar.querySelector('.activity-list--sentinel')).toBeNull();

        // Text filter.
        const q = calendar.querySelector('[data-list-filter="q"]');
        q.value = 'run';
        calendar.onChange({target: q});
        expect(ids()).toEqual(['h2']);

        // Sport filter (text filter still active would hide it; reset it first).
        q.value = '';
        calendar.onChange({target: q});
        const sport = calendar.querySelector('[data-list-filter="sport"]');
        sport.value = 'cycling';
        calendar.onChange({target: sport});
        expect(ids()).toEqual(['h1', 'h3']);

        // Period filter: this week starts Monday 2026-11-16, so only h1 remains.
        const period = calendar.querySelector('[data-list-filter="period"]');
        period.value = 'week';
        calendar.onChange({target: period});
        expect(ids()).toEqual(['h1']);
    });

    // The Activities view is a newest-first list; selecting a row opens its activity page.
    test('activities view lists every recording newest first and opens its activity page', () => {
        db.activity = [{id: 'pending', pendingSync: true,
            timestamp: Date.parse('2026-11-01T10:00:00Z'), duration: 600}];
        coachingData.mockReturnValue({
            profile: {timeZone: 'UTC'},
            activities: [
                {id: 'hist-1', day: '2026-11-03', start: '2026-11-03T12:00:00Z', name: 'Imported', duration: 3600},
                {id: 'hist-2', day: '2026-11-05', start: '2026-11-05T12:00:00Z', name: 'Easy run',
                    duration: 1800, distance: 10000, load: 30, sport: 'running'},
            ],
            plan: {status: 'active', workouts: [{id: 'w1', date: '2026-11-03', matchedActivity: 'hist-1'}]},
        });
        const calendar = createCalendar();

        calendar.onClick({target: calendar.querySelector('[data-action="list"]')});

        const rows = [...calendar.querySelectorAll('.activity-row')];
        expect(rows.map(row => row.dataset.entry)).toEqual(['hist-2', 'hist-1', 'pending']);
        expect(rows[0].querySelector('.activity-sport').textContent).toBe('Run');
        expect(rows[0].querySelector('.activity-meta').textContent).toContain('30m');
        expect(rows[0].querySelector('.activity-meta').textContent).toContain('10.0 km');
        expect(rows[0].querySelector('.activity-meta').textContent).toContain('Load 30');
        // Source branding (app vs Intervals.icu) is not shown; only the plan link matters.
        expect(rows[1].querySelector('.activity-source').textContent).toContain('Linked to a plan');
        expect(rows[2].querySelector('.activity-source').textContent).toContain('Additional training');
        expect(rows[1].querySelector('.activity-source').textContent).not.toContain('Intervals');
        expect(rows[1].querySelector('.activity-source').textContent).not.toContain('Local recording');
        // A missing load stays "unavailable", never zero.
        expect(rows[2].querySelector('.activity-meta').textContent).toContain('Load unavailable');

        calendar.onClick({target: rows[1]});
        expect(window.location.hash).toBe('#/activity/hist-1');
        window.location.hash = '#/calendar';
    });

    // Prototype 17: the Week view is the carbon-copy ledger pairing intention with reality.
    test('week view is the intention-versus-reality ledger', () => {
        const calendar = createCalendar();
        calendar.intervalsConnected = false;
        calendar.selectedDate = '2026-11-03';
        db.activity = [{id: 'a1', timestamp: new Date(2026, 10, 3, 12).getTime(),
            name: 'Morning ride', duration: 3600, distance: 30000}];

        calendar.onClick({target: calendar.querySelector('[data-action="week"]')});
        // Switching views reloads provider plans; seed the range cache like a finished load.
        calendar.plannedWorkouts = [{
            id: 'p1', meta: {name: 'Threshold steps', startDateLocal: '2026-11-03', duration: 3000},
        }];
        calendar.render();

        expect(calendar.view).toBe('week');
        const head = calendar.querySelector('.training-calendar--ledger-head');
        expect(head.textContent).toContain('The intention');
        expect(head.textContent).toContain('What happened');
        const rows = [...calendar.querySelectorAll('.training-calendar--ledger-row')];
        expect(rows).toHaveLength(7);
        expect(rows[0].dataset.date).toBe('2026-11-02');

        const selected = rows.find(row => row.dataset.date === '2026-11-03');
        expect(selected.getAttribute('aria-pressed')).toBe('true');
        const lists = [...selected.querySelectorAll('.entry-list')];
        expect(lists).toHaveLength(2);
        expect(lists[0].querySelector('.entry-status.plan').textContent).toContain('Planned');
        expect(lists[0].querySelector('.event-name').textContent).toBe('Threshold steps');
        expect(lists[0].querySelector('.event-meta').textContent).toContain('50m');
        expect(lists[0].querySelector('.event-meta').textContent).toContain('Planned');
        expect(lists[0].querySelector('.event-meta').textContent).not.toContain('Intervals');
        expect(lists[1].querySelector('.entry-status.record').textContent).toContain('Recorded');
        expect(lists[1].querySelector('.event-name').textContent).toBe('Morning ride');
        // Recorded entries open their activity page instead of expanding details below.
        const recordLink = lists[1].querySelector('.event-name.event-link');
        expect(recordLink.getAttribute('data-open-activity')).toBe('a1');
        calendar.onClick({target: recordLink});
        expect(window.location.hash).toBe('#/activity/a1');
        window.location.hash = '#/calendar';

        // An empty day says so explicitly; it is never labelled a rest day.
        const emptyRow = rows.find(row => row.dataset.date === '2026-11-08');
        expect(emptyRow.textContent).toContain('Nothing scheduled');
        expect(emptyRow.textContent).toContain('No recording');

        // No week-summary strip or day strip below the ledger anymore.
        expect(calendar.querySelector('.training-calendar--ledger-summary')).toBeNull();
        expect(calendar.querySelector('.training-calendar--day-strip')).toBeNull();

        calendar.onClick({target: emptyRow});
        expect(calendar.selectedDate).toBe('2026-11-08');
    });

    test('month cells carry readable sport labels, state styling and load shading', () => {
        const calendar = createCalendar();
        calendar.plannedWorkouts = [{
            id: 'i1', meta: {name: 'Over-under intervals', startDateLocal: '2026-11-04', duration: 3300},
        }];
        calendar.entries = [{id: 'c1', date: '2026-11-04', name: 'Local plan', workoutId: 'w1'}];
        coachingData.mockReturnValue({
            profile: {timeZone: 'UTC'},
            activities: [{id: 'r1', day: '2026-11-04', start: '2026-11-04T10:00:00Z', name: 'Lunch run',
                sport: 'running', duration: 1800, load: 55}],
            plan: {status: 'active', workouts: [
                {id: 'w9', date: '2026-11-05', title: 'Missed session', status: 'missed', matchedActivity: null,
                    sport: 'cycling', family: 'Endurance', duration: 1800,
                    steps: [{duration: 1800, power: 0.7}]},
            ]},
        });
        calendar.render();

        const day = calendar.querySelector('.calendar-day--select[data-date="2026-11-04"]').closest('td');
        const markers = [...day.querySelectorAll('.calendar-marker')];
        expect(markers).toHaveLength(3);
        // Source branding is gone: every plan marker is a plain plan, whatever imported it.
        expect(markers.filter(marker => marker.getAttribute('data-kind') === 'plan')).toHaveLength(2);
        expect(markers.every(marker => !marker.classList.contains('intervals'))).toBe(true);
        expect(markers.every(marker => !marker.getAttribute('title').includes('Intervals'))).toBe(true);
        const run = markers.find(marker => marker.classList.contains('record'));
        expect(run.getAttribute('data-sport')).toBe('running');
        expect(run.querySelector('.calendar-marker--sport').textContent).toBe('Run');
        expect(run.querySelector('.calendar-marker--name').textContent).toBe('Lunch run');
        expect(day.querySelector('.activity-icon')).toBeNull();
        calendar.onClick({target: day.querySelector('.calendar-day--select')});
        // The selected day's recordings show below the grid as an activity-row subselection.
        const dayRow = calendar.querySelector('.training-calendar--day-activities .activity-row[data-entry="r1"]');
        expect(dayRow).not.toBeNull();
        expect(dayRow.querySelector('.activity-sport').textContent).toBe('Run');
        expect(day.getAttribute('data-load')).toBe('2');
        expect(day.querySelector('.calendar-load').textContent).toBe('55');
        expect(day.querySelector('.calendar-day--select').getAttribute('aria-label')).toContain('running');

        const missedDay = calendar.querySelector('.calendar-day--select[data-date="2026-11-05"]');
        expect(missedDay.querySelector('.calendar-marker.missed')).not.toBeNull();
    });

    // Below the grids: a subselection of the Activities list with only the selected day's recordings.
    test('below the grid, only the selected day\'s recordings are listed as activity rows', () => {
        const calendar = createCalendar();
        db.activity = [
            {id: 'a1', timestamp: new Date(2026, 10, 3, 12).getTime(), name: 'Evening ride', duration: 3600},
            {id: 'a2', timestamp: new Date(2026, 10, 5, 12).getTime(), name: 'Other day ride', duration: 1800},
        ];
        calendar.render();

        let panel = calendar.querySelector('.training-calendar--day-activities');
        expect(panel.getAttribute('aria-label')).toContain('3 November 2026');
        expect(panel.textContent).toContain('1 recording');
        let rows = [...panel.querySelectorAll('.activity-row')];
        expect(rows.map(row => row.dataset.entry)).toEqual(['a1']);
        expect(rows[0].textContent).toContain('Evening ride');

        // Selecting another day swaps the subselection; a row opens the activity page.
        calendar.onClick({target: calendar.querySelector('.calendar-day--select[data-date="2026-11-05"]')});
        panel = calendar.querySelector('.training-calendar--day-activities');
        rows = [...panel.querySelectorAll('.activity-row')];
        expect(rows.map(row => row.dataset.entry)).toEqual(['a2']);
        calendar.onClick({target: rows[0]});
        expect(window.location.hash).toBe('#/activity/a2');
        window.location.hash = '#/calendar';

        // No day strip and no old detail panel remain anywhere.
        expect(calendar.querySelector('.training-calendar--day-strip')).toBeNull();
        expect(calendar.querySelector('.training-calendar--detail')).toBeNull();
    });

    // HTML-looking names must be visible words, not executable elements in the calendar.
    test('escapes workout names displayed in calendar cells', () => {
        const calendar = new TrainingCalendar();
        calendar.displayMonth = new Date(2026, 10, 1);
        calendar.selectedDate = '2026-11-03';
        calendar.entries = [{
            date: '2026-11-03',
            name: '<img src=x onerror=alert(1)>',
            workout: {},
        }];

        const container = document.createElement('div');
        container.innerHTML = calendar.renderMonth();

        expect(container.querySelector('img')).toBeNull();
        const cell = container.querySelector('.calendar-day--select[data-date="2026-11-03"]');
        expect(cell.getAttribute('aria-label')).toContain('<img src=x onerror=alert(1)>');
        expect(cell.querySelector('.calendar-marker').getAttribute('title'))
            .toContain('<img src=x onerror=alert(1)>');
    });

    test('shows planned workout duration, distance, category, and coaching targets', () => {
        const calendar = new TrainingCalendar();
        const metrics = calendar.workoutMetrics({
            source: 'coaching',
            workout: {meta: {duration: 3600, distance: 42000, category: 'Endurance'}},
            coaching: {targetLoad: 75.4, expectedRpe: 6},
        });

        expect(metrics).toEqual(['60 min', '42.0 km', 'Endurance', 'Load 75', 'RPE 6']);
        expect(calendar.workoutMetrics({
            source: 'coaching',
            workout: {meta: {}},
            coaching: {targetLoad: null, expectedRpe: null},
        })).toEqual(['Workout']);
    });

    test.each(['future', 'today', 'archived'])('keeps %s coaching details separate from action controls', (scenario) => {
        jest.useFakeTimers().setSystemTime(new Date('2026-11-03T12:00:00Z'));
        const calendar = new TrainingCalendar();
        const date = scenario === 'future' ? '2026-11-17' : '2026-11-03';
        const data = {
            profile: {timeZone: 'UTC', adultAthleteConfirmed: true},
            plan: {status: scenario === 'archived' ? 'archived' : 'active', workouts: []},
            activities: [{id: 'ride-1', day: date, duration: 1800}],
        };
        coachingData.mockReturnValue(data);
        coachingService.mockReturnValue({data});
        const description = 'Endurance supports base objectives. '.repeat(20) + '<img src=x onerror=alert(1)>';
        calendar.innerHTML = calendar.renderEntry({
            id: 'coach-1',
            name: 'Salmon',
            date,
            source: 'coaching',
            workout: {
                id: 'salmon',
                meta: {duration: 1620, category: 'Endurance'},
                intervals: [{steps: [{duration: 1620, power: 0.6}]}],
            },
            coaching: {date, status: 'scheduled', targetLoad: 15, expectedRpe: 3, description},
        });

        const entry = calendar.querySelector('.training-calendar--entry.is-coaching');
        const copy = entry.querySelector('.training-calendar--copy');
        const explanation = copy.querySelector('.training-calendar--description');
        const actions = entry.querySelector('.training-calendar--entry-actions');
        expect(explanation.textContent).toContain('15 planned power-load points');
        expect(explanation.textContent).toContain('RPE 3.');
        expect(explanation.textContent).toContain(description);
        expect(explanation.previousElementSibling.className).toBe('training-calendar--meta');
        expect(copy.querySelector('.power-profile')).toBeNull();
        expect(entry.querySelector('a[href="#/workout/salmon"]')).not.toBeNull();
        expect(actions.textContent).not.toContain(description);
        expect(actions.querySelector('[data-action="coach-export"]')).not.toBeNull();
        expect(actions.querySelector('[data-action="start"]') !== null).toBe(scenario === 'today');
        expect(actions.querySelector('[data-action="coach-missed"]') !== null).toBe(scenario === 'today');
        expect(actions.querySelector('[data-action="coach-failed"]') !== null).toBe(scenario === 'today');
        expect(actions.querySelector('[data-action="coach-substitute"]') !== null).toBe(scenario === 'today');
        expect(calendar.querySelector('img')).toBeNull();
    });

    test('today\'s scheduled running session gets an indoor Start button on the run trainer', () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-11-03T12:00:00Z'));
        const calendar = new TrainingCalendar();
        const date = '2026-11-03';
        const data = {
            profile: {timeZone: 'UTC', adultAthleteConfirmed: true, thresholdPace: 300},
            plan: {status: 'active', workouts: []},
            activities: [],
        };
        coachingData.mockReturnValue(data);
        coachingService.mockReturnValue({data});
        calendar.innerHTML = calendar.renderEntry({
            id: 'coach-run',
            name: 'Threshold run',
            date,
            source: 'coaching',
            workout: {
                id: 'run-1',
                meta: {duration: 1800, category: 'Threshold', sportType: 'run'},
                intervals: [{steps: [{duration: 1800, power: 1.0}]}],
            },
            coaching: {date, status: 'scheduled', sport: 'running', targetLoad: 20, expectedRpe: 7,
                description: 'Comfortably hard.', steps: [{duration: 1800, power: 1.0}]},
        });
        const actions = calendar.querySelector('.training-calendar--entry-actions');
        expect(actions.querySelector('[data-action="start"]')).not.toBeNull();
        expect(calendar.textContent).toContain('Pace guide');
    });

    test.each([
        ['month', '2026-11-30', ['2026-11-30', '2027-01-03']],
        ['week', '2026-12-15', ['2026-12-14', '2026-12-20']],
    ])('loads connected Intervals.icu plans for the entire visible %s', async (view, futureDate, range) => {
        const originalFetch = global.fetch;
        // A tiny encoded ZWO exercises real workout import using only fake HTTP responses.
        const workoutFile = Buffer.from(
            '<workout_file><name>Intervals workout</name><workout><SteadyState Duration="60" Power="0.5"/></workout></workout_file>',
        ).toString('base64');
        const requests = [];
        global.fetch = jest.fn(async (url, options) => {
            if(url.endsWith('/integrations/intervals')) {
                return {
                    ok: true,
                    status: 200,
                    headers: {get: () => 'application/json'},
                    json: async () => ({connected: true}),
                };
            }

            const query = new URL(url, 'http://localhost').searchParams;
            requests.push([query.get('oldest'), query.get('newest')]);
            return {
                ok: true,
                status: 200,
                headers: {get: () => 'application/json'},
                json: async () => [{
                    id: 123,
                    start_date_local: `${futureDate}T09:00:00`,
                    workout_file_base64: workoutFile,
                }],
            };
        });

        try {
            localStorage.setItem('too-many-watts-intervals-v1', JSON.stringify({
                apiKey: 'test-key', athleteId: '123', oldest: '2026-01-01',
            }));
            const calendar = createCalendar();
            calendar.displayMonth = new Date(2026, 11, 1);
            calendar.selectedDate = futureDate;
            calendar.view = view;
            calendar.signal = {signal: new AbortController().signal};
            await calendar.loadPlannedMonth();
            calendar.render();

            expect(requests).toEqual([range]);
            const day = calendar.querySelector(`[data-date="${futureDate}"]`);
            const dayText = `${day.getAttribute('aria-label')} ${day.querySelector('.calendar-marker')?.getAttribute('title') ?? ''} ${day.textContent}`;
            expect(dayText).toContain('Intervals workout');
            const storedPlans = JSON.parse(localStorage.getItem('planned'));
            expect(storedPlans.workouts.some(workout => workout.intervals_id === 123)).toBe(true);
        } finally {
            setAccountScope(null);
            global.fetch = originalFetch;
        }
    });

    test('switches between month and week grids and navigates over a year boundary', () => {
        const calendar = createCalendar();
        calendar.intervalsConnected = false;
        calendar.displayMonth = new Date(2026, 11, 1);
        calendar.selectedDate = '2026-12-31';
        calendar.render();

        calendar.onClick({target: calendar.querySelector('[data-action="week"]')});
        const weekRows = [...calendar.querySelectorAll('.training-calendar--ledger-row')];
        expect(weekRows).toHaveLength(7);
        expect(weekRows[0].dataset.date).toBe('2026-12-28');
        expect(calendar.plannedRange()).toEqual({oldest: '2026-12-28', newest: '2027-01-03'});

        calendar.onClick({target: calendar.querySelector('[data-action="week-next"]')});
        expect(calendar.selectedDate).toBe('2027-01-07');
        expect(calendar.querySelector('.training-calendar--ledger-row').dataset.date).toBe('2027-01-04');
        calendar.onClick({target: calendar.querySelector('[data-action="week-previous"]')});
        expect(calendar.selectedDate).toBe('2026-12-31');

        calendar.onClick({target: calendar.querySelector('[data-action="month"]')});
        expect(calendar.displayMonth.getMonth()).toBe(11);
        expect(calendar.querySelectorAll('tbody tr').length).toBeGreaterThan(1);
        calendar.onClick({target: calendar.querySelector('[data-action="next"]')});
        expect(calendar.selectedDate).toBe('2027-01-01');
        expect(calendar.plannedRange()).toEqual({oldest: '2026-12-28', newest: '2027-01-31'});
    });

    test('offers the Activities / Week / Month / Year view switcher with the active view pressed', () => {
        const calendar = createCalendar();

        const switcher = calendar.querySelector('.training-calendar--view-switcher');
        expect([...switcher.querySelectorAll('button')].map(button => button.textContent.trim()))
            .toEqual(['Activities', 'Week', 'Month', 'Year']);
        expect(switcher.querySelector('[data-action="month"]').getAttribute('aria-pressed')).toBe('true');
        expect(switcher.querySelector('[data-action="list"]').getAttribute('aria-pressed')).toBe('false');

        calendar.onClick({target: calendar.querySelector('[data-action="list"]')});
        expect(calendar.view).toBe('list');
        expect(calendar.querySelector('[data-action="list"]').getAttribute('aria-pressed')).toBe('true');

        calendar.onClick({target: calendar.querySelector('[data-action="month"]')});
        expect(calendar.querySelector('[data-action="month"]').getAttribute('aria-pressed')).toBe('true');
    });

    test('year view renders a full-year heatmap with labelled status markers and selects days', () => {
        const calendar = createCalendar();
        db.activity = [{id: 'run-1', timestamp: new Date(2026, 10, 3, 12).getTime(),
            sport: 'running', duration: 1800, load: 50}];
        calendar.entries = [{id: 'plan-1', date: '2026-11-05', name: 'Workout', workoutId: 'w-1'}];

        calendar.onClick({target: calendar.querySelector('[data-action="year"]')});

        expect(calendar.view).toBe('year');
        expect(calendar.plannedRange()).toEqual({oldest: '2026-01-01', newest: '2026-12-31'});
        expect(calendar.querySelectorAll('.year-cell')).toHaveLength(365);
        expect(calendar.querySelector('.training-calendar--year-grid').getAttribute('aria-label')).toBe('2026');
        // Year chrome: month labels, scroll region, notes — no embedded month overview anymore.
        expect(calendar.querySelectorAll('.training-calendar--year-months span')).toHaveLength(12);
        expect(calendar.querySelector('.training-calendar--year-scroll').getAttribute('aria-label')).toContain('2026');
        expect(calendar.querySelector('.training-calendar--note').textContent).toContain('heat');
        expect(calendar.querySelector('.training-calendar--grid')).toBeNull();
        expect(calendar.querySelector('.mobile-details')).toBeNull();
        expect(calendar.querySelector('.training-calendar--day-strip')).toBeNull();
        // The year heatmap shows only the heat, no plan/recording/missed legend.
        expect(calendar.querySelector('.training-calendar--legend')).toBeNull();
        expect(calendar.querySelector('[data-heat-metric]')).not.toBeNull();
        const runDay = calendar.querySelector('.year-cell[data-date="2026-11-03"]');
        expect(runDay.getAttribute('data-heat')).toBe('5');
        expect(runDay.querySelector('.year-marker.record[data-sport="running"]').getAttribute('title')).toContain('Run');
        expect(runDay.getAttribute('aria-label')).toContain('running');
        expect(calendar.querySelector('.year-cell[data-date="2026-11-05"] .year-marker.plan')).not.toBeNull();
        expect(calendar.querySelector('.year-cell[data-date="2026-11-05"]').classList.contains('has-plan')).toBe(true);
        expect(calendar.querySelector('.year-cell[data-date="2026-11-05"] .year-marker.plan').getAttribute('title')).toContain('Ride');

        calendar.onClick({target: calendar.querySelector('.year-cell[data-date="2026-11-05"]')});
        expect(calendar.selectedDate).toBe('2026-11-05');
        expect(calendar.querySelector('.year-cell[data-date="2026-11-05"]').getAttribute('aria-pressed')).toBe('true');

        calendar.onClick({target: calendar.querySelector('[data-action="year-next"]')});
        expect(calendar.displayMonth.getFullYear()).toBe(2027);
        expect(calendar.querySelectorAll('.year-cell')).toHaveLength(365);
        calendar.onClick({target: calendar.querySelector('[data-action="year-previous"]')});
        expect(calendar.displayMonth.getFullYear()).toBe(2026);
    });

    test('year heatmap is rebuilt only when an input changes, and a new activity updates it', () => {
        const calendar = createCalendar();
        db.activity = [{id: 'ride-1', timestamp: new Date(2026, 10, 3, 12).getTime(),
            sport: 'cycling', duration: 3600, load: 90}];
        calendar.onClick({target: calendar.querySelector('[data-action="year"]')});
        expect(calendar.view).toBe('year');
        expect(calendar.querySelector('.year-cell[data-date="2026-11-03"]').getAttribute('data-heat')).toBe('5');
        const firstGrid = calendar.querySelector('.training-calendar--year-grid').innerHTML;

        // A re-render with unchanged inputs (page visit, unrelated db event) reuses the cache.
        const buildSpy = jest.spyOn(calendar, 'buildYearView');
        calendar.render();
        calendar.render();
        expect(buildSpy).not.toHaveBeenCalled();
        expect(calendar.querySelector('.training-calendar--year-grid').innerHTML).toBe(firstGrid);

        // A newly saved ride unshifts db.activity in place; the heatmap must pick it up.
        db.activity.unshift({id: 'ride-2', timestamp: new Date(2026, 10, 4, 12).getTime(),
            sport: 'cycling', duration: 1800, load: 45});
        calendar.render();
        expect(buildSpy).toHaveBeenCalledTimes(1);
        expect(calendar.querySelector('.year-cell[data-date="2026-11-04"]').getAttribute('data-heat')).toBe('3');
        expect(calendar.querySelector('.year-cell[data-date="2026-11-04"] .year-marker.record')).not.toBeNull();

        // Selecting another day changes the cache key and repaints the selection.
        calendar.onClick({target: calendar.querySelector('.year-cell[data-date="2026-11-04"]')});
        expect(buildSpy).toHaveBeenCalledTimes(2);
        expect(calendar.querySelector('.year-cell[data-date="2026-11-04"]').getAttribute('aria-pressed')).toBe('true');
    });

    // Heat per day is the chosen metric totaled over all recordings, scaled relative to the
    // year's maximum so the hottest day is level 5 (deep red); missing values stay 'unknown'.
    test('year heatmap heat follows the chosen metric and scales to the year maximum', () => {
        const calendar = createCalendar();
        db.activity = [
            {id: 'r1', timestamp: new Date(2026, 10, 3, 12).getTime(), duration: 3600,
                load: 90, distance: 40000, elevation: 500},
            {id: 'r2', timestamp: new Date(2026, 10, 4, 12).getTime(), duration: 1800,
                load: 30, distance: 10000, elevation: 100},
        ];
        calendar.onClick({target: calendar.querySelector('[data-action="year"]')});
        const heat = date => calendar.querySelector(`.year-cell[data-date="${date}"]`).getAttribute('data-heat');
        const select = calendar.querySelector('[data-heat-metric]');
        expect(select).not.toBeNull();
        expect([...select.options].map(option => option.value)).toEqual(['load', 'distance', 'elevation']);

        // Default: intensity. Max 90 -> r1 level 5, r2 ceil(5*30/90) = 2.
        expect(select.value).toBe('load');
        expect(heat('2026-11-03')).toBe('5');
        expect(heat('2026-11-04')).toBe('2');
        expect(calendar.querySelector('.year-cell[data-date="2026-11-03"]').getAttribute('aria-label'))
            .toContain('Heat 90 load');

        // Distance: max 40 km -> r1 level 5, r2 ceil(5*10/40) = 2.
        select.value = 'distance';
        calendar.onChange({target: select});
        expect(calendar.yearHeatMetric).toBe('distance');
        expect(heat('2026-11-03')).toBe('5');
        expect(heat('2026-11-04')).toBe('2');
        expect(calendar.querySelector('.year-cell[data-date="2026-11-03"]').getAttribute('aria-label'))
            .toContain('Heat 40.0 km');

        // Elevation: max 500 m -> r1 level 5, r2 ceil(5*100/500) = 1.
        select.value = 'elevation';
        calendar.onChange({target: select});
        expect(heat('2026-11-03')).toBe('5');
        expect(heat('2026-11-04')).toBe('1');
        expect(calendar.querySelector('.year-cell[data-date="2026-11-03"]').getAttribute('aria-label'))
            .toContain('Heat 500 m');

        // A recording without the chosen value makes that day 'unknown', never a partial sum.
        db.activity.push({id: 'r3', timestamp: new Date(2026, 10, 5, 12).getTime(), duration: 600, load: 10});
        calendar.render();
        expect(heat('2026-11-05')).toBe('unknown');
    });

    test('selects a day from a workout preview', () => {
        const calendar = createCalendar([{id: 'workout-1', meta: {name: 'Intervals'}}]);
        calendar.entries = [{id: 'existing', date: '2026-11-05', name: 'Intervals', workoutId: 'workout-1'}];
        calendar.render();

        calendar.onClick({target: calendar.querySelector('.calendar-day--select[data-date="2026-11-05"]')});
        expect(calendar.selectedDate).toBe('2026-11-05');
        expect(calendar.querySelector('.calendar-day--select[data-date="2026-11-05"]').getAttribute('aria-pressed'))
            .toBe('true');
        // The selected day shows no recordings: the below-grid panel stays an activity list.
        expect(calendar.querySelector('.training-calendar--day-activities .activity-row')).toBeNull();
        expect(calendar.querySelector('.training-calendar--day-activities').textContent)
            .toContain('No recordings on this day');
    });

    // Mounted elements can hold document focus; redraws must transfer it to their replacements.
    test('preserves scroll position and preview focus during a calendar rerender', () => {
        const calendar = createCalendar();
        document.body.append(calendar);
        try {
            calendar.displayMonth = new Date(2026, 10, 1);
            calendar.selectedDate = '2026-11-03';
            calendar.plannedWorkouts = [{
                id: 'workout-1',
                meta: {name: 'Intervals', startDateLocal: '2026-11-05'},
            }];
            calendar.render();
            const grid = calendar.querySelector('.training-calendar--grid-wrap');
            grid.scrollLeft = 240;
            const preview = calendar.querySelector('.calendar-day--select[data-date="2026-11-05"]');
            preview.focus();

            calendar.onClick({target: preview});

            expect(calendar.selectedDate).toBe('2026-11-05');
            expect(calendar.querySelector('.training-calendar--grid-wrap').scrollLeft).toBe(240);
            expect(document.activeElement)
                .toBe(calendar.querySelector('.calendar-day--select[data-date="2026-11-05"]'));

            const updatedGrid = calendar.querySelector('.training-calendar--grid-wrap');
            updatedGrid.focus();
            calendar.render();
            expect(document.activeElement).toBe(calendar.querySelector('.training-calendar--grid-wrap'));
        } finally {
            calendar.remove();
        }
    });
});
