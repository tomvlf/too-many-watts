/**
 * Settings > Rider heart-rate zone display and edit dialog (proposal variant C). Boots the real
 * platform renderer with controlled engine/provider doubles; the coach profile is fictional. Verifies
 * the colored per-sport bars, the read-only bars with popup editing, preset alternatives, custom
 * bpm boundaries and reset. jsdom has no showModal, so the dialog fallback sets the open attribute.
 */

/** @jest-environment jsdom */
import { launchPlatform } from '../../src/platform/ui.js';
import { xf } from '../../src/functions.js';
import { db } from '../../src/db.js';
import { coachingData, coachingService } from '../../src/coaching/service.js';
import { profile as baseProfile } from '../coaching/fixtures.js';

jest.mock('../../src/index.js', () => {
    queueMicrotask(() => globalThis.window.dispatchEvent(new CustomEvent('app:ready')));
    return {};
});
jest.mock('../../src/db.js', () => ({db: {
    ftp: 250, weight: 75, elapsed: 0, lapTime: 60, power1s: 180, powerTarget: 200,
    cadence: 90, heartRate: 140, mode: 'erg', watchStatus: 'stopped', workoutStatus: 'stopped',
    intervalIndex: 0, stepIndex: 0, activity: [], colorScheme: 'brand', workout: null, workouts: [],
}}));
jest.mock('../../src/models/intervals.js', () => ({__esModule: true, default: {
    status: jest.fn(() => ({configured: false, connected: false, status: 'disconnected'})),
    connect: jest.fn(), sync: jest.fn(), syncProfile: jest.fn(),
}}));
const mockSetHeartRateZones = jest.fn().mockResolvedValue({});
const mockSetHeartRateZonesAuto = jest.fn().mockResolvedValue({});
jest.mock('../../src/coaching/service.js', () => ({
    coachingData: jest.fn(),
    coachingService: jest.fn(() => ({data: {}, revision: 1, setHeartRateZones: mockSetHeartRateZones,
        setHeartRateZonesAuto: mockSetHeartRateZonesAuto})),
}));
jest.mock('../../src/storage/idb.js', () => ({idb: {getChecked: jest.fn(), removeChecked: jest.fn()}}));
jest.mock('../../src/models/models.js', () => ({models: {
    ftp: {toAbsolute: (value, ftp) => value < 9 ? Math.round(value * ftp) : value},
    activity: {}, planned: {list: () => [], getIntervals: jest.fn().mockResolvedValue([])},
    api: {intervals: {getAthlete: jest.fn()}},
    workout: {readFromFile: jest.fn(), parse: jest.fn()}, workouts: {save: jest.fn()},
}}));
jest.mock('../../src/functions.js', () => {
    const actual = jest.requireActual('../../src/functions.js');
    return {...actual, xf: {...actual.xf, dispatch: jest.fn(actual.xf.dispatch)}};
});

const settle = async () => { for(let i = 0; i < 10; i++) await Promise.resolve(); };
const go = async route => {
    window.history.replaceState({}, '', `/#/${route}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await settle();
};
const dispatch = xf.dispatch;

const hrProfile = overrides => ({...baseProfile, maxHeartRate: 190, ...overrides});

async function boot(profile) {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden></div>';
    coachingData.mockReturnValue({activities: [], plan: null, profile});
    const root = document.querySelector('#platform');
    // The app:ready mock fires only once per module registry; re-signal it for repeat launches.
    const launching = launchPlatform(root, {email: 'rider@example.com'});
    window.dispatchEvent(new CustomEvent('app:ready'));
    await launching;
    await settle();
    await go('settings');
    return root;
}

test('settings Rider shows one colored zone bar per sport when zones differ, editing via popup', async () => {
    const root = await boot(hrProfile({heartRateZones: {
        cycling: {reference: 'maxHeartRate', cuts: [0.6, 0.7, 0.8, 0.9]},
        running: {reference: 'maxHeartRate', cuts: [0.62, 0.72, 0.82, 0.92]},
    }}));
    // Both sports are shown because the zones differ.
    const blocks = root.querySelectorAll('.hr-zones--sport-block');
    expect(blocks).toHaveLength(2);
    expect(blocks[0].querySelector('.hr-zones--sport').textContent).toContain('Cycling');
    expect(blocks[1].querySelector('.hr-zones--sport').textContent).toContain('Running');
    expect(blocks[0].querySelector('.hr-zones--sport').textContent).toContain('190 bpm');
    // Five colored segments reusing the shared zone palette, with bpm ranges in the legend.
    const segments = blocks[0].querySelectorAll('.hr-zone-bar .hr-zone-seg');
    expect(segments).toHaveLength(5);
    expect([...segments].map(el => el.className)).toEqual([
        'hr-zone-seg zone-one', 'hr-zone-seg zone-two', 'hr-zone-seg zone-three',
        'hr-zone-seg zone-four', 'hr-zone-seg zone-five']);
    expect(blocks[0].querySelector('.hr-zone-legend').textContent).toContain('Z2 114–133');
    expect(blocks[0].querySelector('.hr-zone-legend').textContent).toContain('Z5 171+');
    // Read-only bars: one edit button per sport opens the dialog for that sport.
    const editButtons = root.querySelectorAll('[data-action="hr-zones-edit"]');
    expect(editButtons).toHaveLength(2);
    expect(editButtons[0].dataset.sport).toBe('cycling');
    editButtons[1].click();
    await settle();
    const dialog = root.querySelector('#hr-zones-dialog');
    expect(dialog).not.toBeNull();
    expect(dialog.open || dialog.hasAttribute('open')).toBe(true);
    expect(dialog.querySelector('h3').textContent).toContain('Running');
    // Variant C alternatives: preset models plus custom boundaries.
    const models = [...dialog.querySelectorAll('[name="hrZoneModel"]')].map(input => input.value);
    expect(models).toEqual(['standard', 'lthr', 'three', 'custom']);
    expect(dialog.querySelector('[name="hrZoneModel"]:checked').value).toBe('custom');
    expect(dialog.querySelector('.hr-zones-custom').hidden).toBe(false);
    // Preset lthr is unavailable without a threshold heart rate.
    expect(dialog.querySelector('[value="lthr"]').disabled).toBe(true);
    // Switching to a preset hides the custom fields again.
    const standard = dialog.querySelector('[value="standard"]');
    standard.checked = true;
    standard.dispatchEvent(new Event('change', {bubbles: true}));
    expect(dialog.querySelector('.hr-zones-custom').hidden).toBe(true);
    // Applying a preset saves fractions of the reference HR for the edited sport.
    dialog.querySelector('#hr-zones-form').dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}));
    await settle();
    expect(mockSetHeartRateZones).toHaveBeenCalledWith('running',
        {reference: 'maxHeartRate', cuts: [0.6, 0.7, 0.8, 0.9]});
    expect(dispatch).toHaveBeenCalledWith('coaching:changed');
});

test('custom boundaries are entered in bpm and converted to fractions of the reference HR', async () => {
    mockSetHeartRateZones.mockClear();
    dispatch.mockClear();
    const root = await boot(hrProfile({heartRateZones: {
        cycling: {reference: 'maxHeartRate', cuts: [0.6, 0.7, 0.8, 0.9]},
    }}));
    // Only cycling has an override, but both sports fall back to the same default: one shared bar.
    expect(root.querySelectorAll('.hr-zones--sport-block')).toHaveLength(1);
    expect(root.querySelector('.hr-zones--sport-block .hr-zones--sport').textContent).toContain('Cycling');
    const edit = root.querySelector('[data-action="hr-zones-edit"]');
    expect(edit.textContent).toContain('Edit zones');
    edit.click();
    await settle();
    const dialog = root.querySelector('#hr-zones-dialog');
    expect(dialog.querySelector('[name="hrZoneModel"]:checked').value).toBe('standard');
    // A stored custom model is detected and its bpm boundaries are prefilled.
    const custom = dialog.querySelector('[value="custom"]');
    custom.checked = true;
    custom.dispatchEvent(new Event('change', {bubbles: true}));
    const inputs = [...dialog.querySelectorAll('.hr-zones-custom input[type="number"]')];
    expect(inputs).toHaveLength(4);
    for(const [i, value] of [[0, '120'], [1, '135'], [2, '150'], [3, '165']]) inputs[i].value = value;
    dialog.querySelector('#hr-zones-form').dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}));
    await settle();
    expect(mockSetHeartRateZones).toHaveBeenCalledWith('cycling', {
        reference: 'maxHeartRate',
        cuts: [120 / 190, 135 / 190, 150 / 190, 165 / 190],
    });
    // Non-increasing boundaries are rejected before saving.
    mockSetHeartRateZones.mockClear();
    root.querySelector('[data-action="hr-zones-edit"]').click();
    await settle();
    const again = root.querySelector('#hr-zones-dialog');
    const customAgain = again.querySelector('[value="custom"]');
    customAgain.checked = true;
    customAgain.dispatchEvent(new Event('change', {bubbles: true}));
    for(const [i, value] of [[0, '150'], [1, '135'], [2, '160'], [3, '170']]) {
        again.querySelectorAll('.hr-zones-custom input[type="number"]')[i].value = value;
    }
    again.querySelector('#hr-zones-form').dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}));
    await settle();
    expect(mockSetHeartRateZones).not.toHaveBeenCalled();
    expect(root.querySelector('#platform-message').getAttribute('role')).toBe('alert');
    expect(root.querySelector('#platform-message').textContent).toMatch(/increase/);
});

test('auto-calculated zones show an auto badge, the estimate summary and the auto toggle', async () => {
    mockSetHeartRateZonesAuto.mockClear();
    dispatch.mockClear();
    const autoProfile = hrProfile({
        heartRateZonesAuto: {cycling: true, running: false},
        heartRateZones: {
            cycling: {reference: 'thresholdHeartRate', referenceValue: 169,
                cuts: [0.81, 0.89, 0.95, 1.03],
                estimate: {source: 'estimated', method: 'field-window', sessionsUsed: 5,
                    maxHeartRate: 193, thresholdHeartRate: 169}},
            running: {reference: 'maxHeartRate', cuts: [0.62, 0.72, 0.82, 0.92]},
        },
    });
    const root = await boot(autoProfile);
    // Both sports differ, so both blocks render; cycling is auto with its estimate, running manual.
    const blocks = root.querySelectorAll('.hr-zones--sport-block');
    expect(blocks).toHaveLength(2);
    expect(blocks[0].querySelector('.hr-zones--mode').textContent).toBe('auto');
    expect(blocks[0].querySelector('.hr-zones--mode').classList.contains('hr-zones--mode-auto')).toBe(true);
    const estimates = root.querySelectorAll('.hr-zones--estimate');
    expect(estimates).toHaveLength(1);
    expect(estimates[0].textContent).toMatch(/Estimated from 5 sessions.*threshold 169 bpm, max 193 bpm/);
    expect(blocks[1].querySelector('.hr-zones--mode').textContent).toBe('manual');
    // The estimated per-sport reference (169 bpm) is used for the bar legend, not 190.
    expect(blocks[0].querySelector('.hr-zones--sport').textContent).toContain('169 bpm');
    const toggles = root.querySelectorAll('[data-action="hr-zones-auto"]');
    expect(toggles).toHaveLength(2);
    expect(toggles[0].checked).toBe(true);
    expect(toggles[1].checked).toBe(false);
    // Turning auto off for cycling asks the service and re-renders from the stored profile.
    toggles[0].checked = false;
    toggles[0].dispatchEvent(new Event('change', {bubbles: true}));
    await settle();
    expect(mockSetHeartRateZonesAuto).toHaveBeenCalledWith('cycling', false);
    expect(dispatch).toHaveBeenCalledWith('coaching:changed');
    // Turning it back on recalculates from history.
    mockSetHeartRateZonesAuto.mockClear();
    const on = root.querySelector('[data-action="hr-zones-auto"][data-sport="running"]');
    on.checked = true;
    on.dispatchEvent(new Event('change', {bubbles: true}));
    await settle();
    expect(mockSetHeartRateZonesAuto).toHaveBeenCalledWith('running', true);
});

test('reset to default clears the sport override; without a profile only a Coach pointer shows', async () => {
    mockSetHeartRateZones.mockClear();
    dispatch.mockClear();
    const root = await boot(hrProfile({heartRateZones: {
        running: {reference: 'maxHeartRate', cuts: [0.62, 0.72, 0.82, 0.92]},
        cycling: {reference: 'maxHeartRate', cuts: [0.6, 0.7, 0.8, 0.9]},
    }}));
    root.querySelector('[data-action="hr-zones-edit"][data-sport="running"]').click();
    await settle();
    const reset = root.querySelector('[data-action="hr-zones-reset"]');
    expect(reset).not.toBeNull();
    reset.click();
    await settle();
    expect(mockSetHeartRateZones).toHaveBeenCalledWith('running', null);
    expect(dispatch).toHaveBeenCalledWith('coaching:changed');

    coachingData.mockReturnValue({activities: [], plan: null, profile: null});
    await go('settings');
    expect(root.querySelector('.hr-zones--sport-block')).toBeNull();
    expect(root.querySelector('#hr-zones-dialog')).toBeNull();
    expect(root.querySelector('#settings-rider').textContent).toMatch(/Coach/);
});
