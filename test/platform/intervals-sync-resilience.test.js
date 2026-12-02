/** @jest-environment jsdom */
/**
 * A failed Intervals.icu profile sync must not block the history import: the provider profile is
 * only the source for FTP/weight, while every imported activity carries its own values. The
 * integration client is real (except sync, which is stubbed); the HTTP layer is faked.
 */

jest.mock('../../src/index.js', () => {
    queueMicrotask(() => globalThis.window.dispatchEvent(new CustomEvent('app:ready')));
    return {};
});

jest.mock('../../src/models/intervals.js', () => {
    const actual = jest.requireActual('../../src/models/intervals.js');
    return {__esModule: true, default: {...actual.default, sync: jest.fn().mockResolvedValue()}};
});

jest.mock('../../src/coaching/service.js', () => {
    const service = {data: {activities: []}, advance: jest.fn().mockResolvedValue()};
    return {coachingData: () => ({activities: [], profile: null, plan: null}),
        coachingService: () => service, initializeCoaching: jest.fn()};
});

afterEach(() => { jest.useRealTimers(); localStorage.clear(); });

test('an invalid provider profile still lets the history import run at startup', async () => {

    jest.useFakeTimers({doNotFake: ['queueMicrotask']});
    const {launchPlatform} = require('../../src/platform/ui.js');
    const intervals = require('../../src/models/intervals.js').default;
    localStorage.setItem('too-many-watts-intervals-v1', JSON.stringify({
        apiKey: 'test-key', athleteId: '123', oldest: '2026-01-01',
    }));
    window.history.replaceState({}, '', '/#/settings');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden>' +
        '<input effect="ftp-set"><button effect="ftp-set">Set</button>' +
        '<input effect="weight-set"><button effect="weight-set">Set</button></div>';
    const root = document.querySelector('#platform');
    // Weight 0 / no FTP fails profile validation, but must not stop the history sync.
    global.fetch = jest.fn().mockResolvedValue({ok: true, json: async () => ({weight: 0, sportSettings: []})});

    await launchPlatform(root);
    for(let i = 0; i < 30; i++) await Promise.resolve();

    expect(intervals.sync).toHaveBeenCalledTimes(1);
});
