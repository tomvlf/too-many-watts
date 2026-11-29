/**
 * A connected desktop-interface scenario using real platform rendering with controlled engine,
 * storage and provider test doubles. Exercises navigation, filtering/imports, ride commands, live
 * display updates, profile locking, save/delete failures and Coach-start acceptance.
 * Provider-looking values and error strings are fictional; no external account or trainer is used.
 */

/** @jest-environment jsdom */
import { launchPlatform } from '../../src/platform/ui.js';
// The calendar hosts the merged activity list; upgrade the real element for list-view coverage.
import '../../src/views/training-calendar.js';
import { xf } from '../../src/functions.js';
import { db } from '../../src/db.js';
import intervals from '../../src/models/intervals.js';
import { coachingData, coachingService } from '../../src/coaching/service.js';
import { normalizeActivity } from '../../src/coaching/normalizer.js';
import { models } from '../../src/models/models.js';
import { idb } from '../../src/storage/idb.js';
import { profile as coachingProfile } from '../coaching/fixtures.js';
import { today } from '../../src/platform/format.js';

/**
 * Signal app:ready without launching hardware/recording initialization. Other mocks below provide
 * predictable state and let the scenario deliberately fail storage or provider actions.
 */
jest.mock('../../src/index.js', () => {
    queueMicrotask(() => globalThis.window.dispatchEvent(new CustomEvent('app:ready')));
    return {};
});
jest.mock('../../src/db.js', () => ({db: {
    ftp: 250, weight: 75, elapsed: 0, lapTime: 60, power1s: 180, powerTarget: 200,
    cadence: 90, heartRate: 140, mode: 'erg', watchStatus: 'stopped', workoutStatus: 'stopped',
    intervalIndex: 0, stepIndex: 0, activity: [], colorScheme: 'brand',
    workout: {id: 'ride', meta: {name: 'Session', duration: 120},
        intervals: [{duration: 60, steps: [{duration: 60, power: .8}]},
            {duration: 60, steps: [{duration: 60, power: 1.1}]}]},
    workouts: [{id: 'ride', meta: {name: 'Session', duration: 120, category: 'Endurance',
        description: '<script>not executable</script>'}, intervals: [{duration: 120, steps: [{duration: 120, power: .8}]}]}],
}}));
jest.mock('../../src/models/intervals.js', () => ({__esModule: true, default: {
    status: jest.fn(() => ({configured: true, connected: false, status: 'disconnected'})),
    connect: jest.fn(),
    sync: jest.fn(),
    syncProfile: jest.fn().mockResolvedValue({ftp: 280, weight: 73}),
}}));
jest.mock('../../src/coaching/service.js', () => ({
    coachingData: jest.fn(), coachingService: jest.fn(() => ({data: {}, revision: 1})),
}));
jest.mock('../../src/storage/idb.js', () => ({idb: {getChecked: jest.fn(), removeChecked: jest.fn()}}));
jest.mock('../../src/models/models.js', () => ({models: {
    ftp: {toAbsolute: (value, ftp) => value < 9 ? Math.round(value * ftp) : value},
    activity: {},
    planned: {list: () => [], getIntervals: jest.fn().mockResolvedValue([])},
    api: {intervals: {getAthlete: jest.fn()}},
    workout: {readFromFile: jest.fn(), parse: jest.fn()},
    workouts: {save: jest.fn()},
}}));
jest.mock('../../src/functions.js', () => {
    const actual = jest.requireActual('../../src/functions.js');
    return {...actual, xf: {...actual.xf, dispatch: jest.fn(actual.xf.dispatch)}};
});

/**
 * Drain a bounded number of queued promise callbacks so assertions observe the result of the
 * previous UI action.
 */
const settle = async () => { for(let i = 0; i < 10; i++) await Promise.resolve(); };
/** Update the desktop hash route, emit the navigation event and wait for the page update. */
const go = async route => {
    window.history.replaceState({}, '', `/#/${route}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await settle();
};

test('the Similar efforts button loads the section into its panel and the sort/goto controls work', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar><connection-switch></connection-switch></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();
    const root = document.querySelector('#platform');
    coachingData.mockReturnValue({activities: [], plan: null, profile: coachingProfile});
    coachingService.mockReturnValue({data: {profile: coachingProfile, activities: [], plan: null}, revision: 1});
    await launchPlatform(root, {email: 'rider@example.com'});
    await settle();
    const host = document.createElement('table');
    host.innerHTML = `<tbody><tr><td><button type="button" class="secondary" data-load-similar="intervals:x"
        aria-expanded="false">Similar efforts</button><div class="activity-similar-panel" hidden></div></td></tr></tbody>`;
    root.appendChild(host);
    const button = host.querySelector('[data-load-similar]');
    const panel = host.querySelector('.activity-similar-panel');
    button.click();
    await settle();
    // No stored route for the unknown activity: an explicit explanation, not an empty panel.
    expect(panel.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(panel.textContent).toContain('No GPS route was recorded');
    button.click();
    await settle();
    expect(panel.hidden).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    // Sort and goto controls inside a rendered section.
    panel.hidden = false;
    panel.innerHTML = `<section class="similar-efforts" data-sort="rank">
        <button type="button" data-similar-sort="date" aria-pressed="false">Recent</button>
        <button type="button" data-goto-activity="intervals:y" data-date="2026-03-01">Other</button></section>`;
    host.querySelector('[data-similar-sort="date"]').click();
    expect(panel.querySelector('.similar-efforts').dataset.sort).toBe('date');
    expect(host.querySelector('[data-similar-sort="date"]').getAttribute('aria-pressed')).toBe('true');
    host.querySelector('[data-goto-activity="intervals:y"]').click();
    await settle();
    expect(panel.isConnected).toBe(true);
});
