/** @jest-environment jsdom */
/**
 * Opening the app with a remembered Intervals.icu connection starts a background history sync.
 * That startup sync must stay quiet on success: the transient progress line is cleared again and
 * no completion message is left behind. Manual syncs from Settings keep their confirmation.
 */

jest.mock('../../src/index.js', () => {
    queueMicrotask(() => globalThis.window.dispatchEvent(new CustomEvent('app:ready')));
    return {};
});
jest.mock('../../src/db.js', () => ({db: {
    ftp: 250, weight: 75, elapsed: 0, lapTime: 0, intervalIndex: 0, stepIndex: 0,
    power1s: 0, powerTarget: 200, heartRate: 0, cadence: 0, mode: 'erg',
    watchStatus: 'stopped', activity: [], colorScheme: 'brand',
    workout: {meta: {name: 'Free ride'}, intervals: []}, workouts: [],
}}));
jest.mock('../../src/models/intervals.js', () => ({__esModule: true, default: {
    status: jest.fn(() => ({configured: true, connected: true, status: 'connected'})),
    connect: jest.fn(),
    sync: jest.fn(),
    resync: jest.fn(),
    syncProfile: jest.fn().mockResolvedValue({ftp: 280, weight: 73}),
}}));
jest.mock('../../src/coaching/service.js', () => ({
    coachingData: () => ({activities: [], profile: null, plan: null}),
    coachingService: jest.fn(() => ({data: {activities: []}, revision: 1,
        advance: jest.fn().mockResolvedValue()})),
}));
jest.mock('../../src/models/models.js', () => ({models: {
    ftp: {toAbsolute: (value, ftp) => value < 9 ? Math.round(value * ftp) : value},
    planned: {list: () => [], getIntervals: jest.fn().mockResolvedValue([])},
}}));
jest.mock('../../src/storage/segment-discovery.js', () => ({
    automaticSegmentDiscoveryAvailable: jest.fn(() => true),
    automaticSegmentDiscoveryEnabled: jest.fn(() => false),
    segmentDiscoveryIsCurrent: jest.fn(() => true),
    segmentDiscoveryState: jest.fn(() => ({suggestions: [], dismissed: []})),
    setAutomaticSegmentDiscovery: jest.fn(),
    runAutomaticSegmentDiscovery: jest.fn(),
    discoveryProgressPercent: jest.fn(() => null),
}));

/** Drain a bounded number of queued promise callbacks so assertions observe settled state. */
const settle = async () => { for(let i = 0; i < 15; i++) await Promise.resolve(); };

test('the background Intervals.icu history sync at startup stays quiet on success', async () => {
    const {launchPlatform} = require('../../src/platform/ui.js');
    const intervals = require('../../src/models/intervals.js').default;
    let finishSync;
    intervals.sync.mockImplementationOnce(() => new Promise(resolve => { finishSync = resolve; }));
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/#/settings');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden>' +
        '<input effect="ftp-set"><button effect="ftp-set">Set</button>' +
        '<input effect="weight-set"><button effect="weight-set">Set</button></div>';
    const root = document.querySelector('#platform');
    await launchPlatform(root);
    await settle();
    const message = root.querySelector('#platform-message');
    // While the background sync is running the athlete still sees the transient progress line.
    expect(message.textContent).toContain('Syncing Intervals.icu history into local coaching');
    finishSync();
    await settle();
    // A successful startup sync leaves no completion message behind.
    expect(message.textContent).toBe('');
    expect(message.classList.contains('error')).toBe(false);
});
