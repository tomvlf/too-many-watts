/**
 * @jest-environment jsdom
 */
/**
 * Exercises the "Similar efforts" section against fake-indexeddb and a mocked Coach history:
 * matching over locally synced routes, the empty-state explanations, sorting markup, the route
 * overlay and escaping of provider-supplied names. The route-signature math itself is covered
 * by test/activity/route-signature.test.js.
 */

import indexedDB, { IDBFactory } from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';
import { idb } from '../../src/storage/idb.js';
import { encodeActivityData, putActivityData } from '../../src/storage/activity-data.js';
import { signatureFor } from '../../src/activity/route-signature.js';
import { db } from '../../src/db.js';
import { initializeCoaching, coachingService } from '../../src/coaching/service.js';
import { loadSimilarEfforts, renderSimilarEfforts } from '../../src/platform/similar-activities.js';
import { historyActivityRow } from '../../src/platform/activities.js';

window.indexedDB = indexedDB;
if(!globalThis.structuredClone) globalThis.structuredClone = value => deserialize(serialize(value));

// A straight route of lengthKm starting at (startLat, startLon), sampled every ~50 m.
const route = (startLat, startLon, lengthKm, bearingDeg = 90) => {
    const points = [];
    const steps = Math.round(lengthKm * 1000 / 50);
    for(let i = 0; i <= steps; i++) {
        const d = i * 50 / 1000;
        points.push([
            startLat + (d * Math.cos(bearingDeg * Math.PI / 180)) / 111.32,
            startLon + (d * Math.sin(bearingDeg * Math.PI / 180)) / (111.32 * Math.cos(startLat * Math.PI / 180)),
        ]);
    }
    return points;
};

const sameRoute = route(52.37, 4.89, 10);
const otherRoute = route(52.37, 4.89, 10, 45);

const historyRide = (id, day, overrides = {}) => ({
    id, day, start: `${day}T12:00:00Z`, name: id, sport: 'cycling', indoor: false,
    source: 'intervals', distance: 10_000, movingTime: 3600, duration: 3600, ...overrides,
});

async function seedStore(id, latlngs, overrides = {}) {
    await putActivityData(encodeActivityData({
        id, externalId: id.replace('intervals:', ''), start: overrides.start ?? '2026-03-01T12:00:00Z',
        streams: {watts: [100, 200]}, route: {latlngs}, signature: signatureFor(latlngs),
        ...overrides,
    }));
}

beforeAll(async () => {
    await idb.start('store', 4, ['session', 'workouts', 'activity']);
    await initializeCoaching(new IDBFactory());
});

beforeEach(async () => {
    db.activity = [];
    coachingService().data.activities = [
        historyRide('intervals:subj', '2026-03-01', {name: 'Subject ride'}),
        historyRide('intervals:fast', '2026-02-01', {name: 'Fast <img src=x onerror=alert(1)>', movingTime: 3000}),
        historyRide('intervals:slow', '2026-01-01', {name: 'Slow', movingTime: 4200}),
        historyRide('intervals:other', '2026-04-01', {name: 'Other route'}),
    ];
    await seedStore('intervals:subj', sameRoute);
    await seedStore('intervals:fast', sameRoute, {start: '2026-02-01T12:00:00Z'});
    await seedStore('intervals:slow', sameRoute, {start: '2026-01-01T12:00:00Z'});
    await seedStore('intervals:other', otherRoute, {start: '2026-04-01T12:00:00Z'});
});

test('loads matches from local data, fastest-first, with the current activity flagged', async () => {
    const result = await loadSimilarEfforts(coachingService().data.activities[0]);
    expect(result.reason).toBeNull();
    expect(result.matches.map(m => [m.activity.id, m.rank, m.isCurrentActivity])).toEqual([
        ['intervals:fast', 1, false],
        ['intervals:subj', 2, true],
        ['intervals:slow', 3, false],
    ]);
    expect(result.routes.map(r => r.id).sort()).toEqual(['intervals:fast', 'intervals:slow', 'intervals:subj']);
    expect(result.routes.find(r => r.id === 'intervals:subj').isCurrent).toBe(true);
});

test('explains when there is no GPS route or no other match', async () => {
    expect((await loadSimilarEfforts({id: 'intervals:ghost'})).reason).toBe('no-route');
    await idb.clear('activity-data');
    await seedStore('intervals:subj', sameRoute);
    const result = await loadSimilarEfforts(coachingService().data.activities[0]);
    expect(result.reason).toBe('no-matches');
    expect(result.matches).toHaveLength(1);
});

test('renders the section with count, sort controls, overlay and escaped names', () => {
    const activity = coachingService().data.activities[0];
    const result = {reason: null, matches: [
        {rank: 1, recencyRank: 2, speedRank: 1, isCurrentActivity: false,
            activity: historyRide('intervals:fast', '2026-02-01', {name: 'Fast <img src=x onerror=alert(1)>', movingTime: 3000})},
        {rank: 2, recencyRank: 3, speedRank: 2, isCurrentActivity: true,
            activity: historyRide('intervals:subj', '2026-03-01', {name: 'Subject ride'})},
    ], routes: [
        {id: 'intervals:subj', latlngs: sameRoute, isCurrent: true},
        {id: 'intervals:fast', latlngs: sameRoute, isCurrent: false},
    ]};
    const root = document.createElement('div');
    root.innerHTML = renderSimilarEfforts(activity, result);
    const section = root.querySelector('.similar-efforts');
    expect(section.dataset.sort).toBe('rank');
    expect(root.querySelector('.similar-efforts--count').textContent).toBe('2');
    expect([...root.querySelectorAll('[data-similar-sort]')].map(b => b.dataset.similarSort)).toEqual(['rank', 'date', 'speed']);
    expect(root.querySelector('[data-similar-sort="speed"]').textContent).toBe('Speed');
    const rows = [...root.querySelectorAll('li')];
    expect(rows).toHaveLength(2);
    expect(rows[0].style.getPropertyValue('--r')).toBe('1');
    const current = rows.find(row => row.classList.contains('is-current'));
    expect(current.querySelector('button[data-goto-activity]')).toBeNull();
    expect(current.querySelector('.similar-efforts--name').textContent).toBe('Subject ride');
    const other = rows.find(row => !row.classList.contains('is-current'));
    const goto = other.querySelector('button[data-goto-activity="intervals:fast"]');
    expect(goto.dataset.date).toBe('2026-02-01');
    // Provider-supplied markup in names stays text.
    expect(other.querySelector('img')).toBeNull();
    expect(other.querySelector('.similar-efforts--name').textContent).toContain('<img src=x');
    const paths = [...root.querySelectorAll('.similar-efforts--routes path')];
    expect(paths).toHaveLength(2);
    expect(paths.filter(path => path.classList.contains('is-current'))).toHaveLength(1);
});

test('renders explicit empty states and pace label for foot sports', () => {
    const noRoute = document.createElement('div');
    noRoute.innerHTML = renderSimilarEfforts({}, {reason: 'no-route', matches: []});
    expect(noRoute.textContent).toContain('No GPS route was recorded');
    const noMatches = document.createElement('div');
    noMatches.innerHTML = renderSimilarEfforts({}, {reason: 'no-matches', matches: []});
    expect(noMatches.textContent).toContain('No similar efforts yet');
    const run = document.createElement('div');
    run.innerHTML = renderSimilarEfforts({sport: 'running'}, {reason: null, matches: [
        {rank: 1, recencyRank: 1, speedRank: 1, isCurrentActivity: true,
            activity: {...historyRide('intervals:subj', '2026-03-01', {sport: 'running', movingTime: 3000}),
                averageSpeed: 10000 / 3000}},
        {rank: 2, recencyRank: 2, speedRank: 2, isCurrentActivity: false,
            activity: {...historyRide('intervals:fast', '2026-02-01', {sport: 'running', movingTime: 3300}),
                averageSpeed: 10000 / 3300}},
    ], routes: []});
    expect(run.querySelector('[data-similar-sort="speed"]').textContent).toBe('Pace');
    expect(run.textContent).toContain('/km');
});

test('history rows expose the Similar efforts button and panel only for synced provider activities', () => {
    const activity = historyRide('intervals:i123', '2026-03-01', {source: 'intervals', externalId: 'i123'});
    const row = document.createElement('table');
    row.innerHTML = `<tbody>${historyActivityRow(activity, null, true)}</tbody>`;
    expect(row.querySelector('[data-load-similar="intervals:i123"]').getAttribute('aria-expanded')).toBe('false');
    expect(row.querySelector('.activity-similar-panel').hidden).toBe(true);
    const disconnected = document.createElement('table');
    disconnected.innerHTML = `<tbody>${historyActivityRow(activity, null, false)}</tbody>`;
    expect(disconnected.querySelector('[data-load-similar]')).toBeNull();
    expect(disconnected.querySelector('.activity-similar-panel')).toBeNull();
});
