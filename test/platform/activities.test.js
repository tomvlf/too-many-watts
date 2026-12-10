/** @jest-environment jsdom */
/**
 * Checks the Activities page's data preparation and HTML: deduplication, all-sport week/month
 * totals, local dates, incomplete measurements, file actions and optional charts/routes. Fixed
 * fictional records keep boundary cases repeatable, and imported labels must appear as text rather
 * than executable markup.
 */

import {
    activityLists, historyActivityRow, localActivityRow, renderActivityDetailPage, renderActivityOverview,
    renderActivityRouteLarge, renderActivityStreamData, summarizeActivityPeriods,
} from '../../src/platform/activities.js';

/**
 * Create one known dated history record, then replace selected fields to test missing values, other
 * sports or overlapping local recordings.
 */
const ride = (id, day, overrides = {}) => ({
    id, day, start: `${day}T12:00:00Z`, name: id, sport: 'cycling', source: 'manual',
    duration: 3600, distance: 10000, loadMetrics: {power: {value: 50}}, streams: {},
    ...overrides,
});
const data = activities => ({activities, profile: {timeZone: 'UTC'}});
const date = Date.parse('2026-03-01T18:00:00Z');
/**
 * Read the displayed value beside a named definition-list label, checking user-visible totals
 * rather than an internal calculation alone.
 */
const metric = (section, label) => {
    const term = [...section.querySelectorAll('dt')].find(item => item.textContent === label);
    return term?.nextElementSibling.textContent;
};

test('summarizes Monday-start weeks and calendar months without double-counting local rides', () => {
    const history = [
        ride('previous', '2026-02-25'),
        ride('synced', '2026-03-01', {duration: 1800, distance: 5000, loadMetrics: {power: {value: 25}}}),
        ride('older', '2026-02-22'),
        ride('future', '2026-03-02'),
    ];
    const local = [
        {id: 'synced', pendingSync: true, powerProfile: [100, 200]},
        {id: 'pending', pendingSync: true, timestamp: Date.parse('2026-03-01T10:00:00Z'),
            duration: 600, distance: null, powerProfile: [120, 180]},
        {id: 'cached', timestamp: Date.parse('2026-02-28T10:00:00Z'), duration: 300, distance: 2000},
        {id: 'undated', pendingSync: true, duration: 200},
    ];
    const lists = activityLists(data(history), local, false);
    expect(lists.history).toHaveLength(4);
    expect(lists.pending.map(item => item.id)).toEqual(['pending', 'undated']);
    expect(lists.cached.map(item => item.id)).toEqual(['cached']);
    expect(lists.localById.get('synced').powerProfile).toEqual([100, 200]);
    expect(activityLists(data(history), local, true).cached).toHaveLength(0);

    const totals = summarizeActivityPeriods(lists, {day: '2026-03-01', timeZone: 'UTC'});
    expect(totals.week).toEqual({
        count: 4, duration: {value: 6300, complete: true},
        distance: {value: 17000, complete: false}, load: {value: 75, complete: false},
    });
    expect(totals.month).toEqual({
        count: 2, duration: {value: 2400, complete: true},
        distance: {value: 5000, complete: false}, load: {value: 25, complete: false},
    });
    expect(totals.undated).toBe(1);

    const root = document.createElement('div');
    root.innerHTML = renderActivityOverview(data(history), lists, {
        date: '2026-03-01', loadSource: 'power', chronicLoad: 26, acuteLoad: 7, formBalance: 19, rampRate: -3.6,
    }, date);
    const week = root.querySelector('[aria-label="This week activity totals"]');
    const month = root.querySelector('[aria-label="This month activity totals"]');
    expect(metric(week, 'Activities')).toBe('4');
    expect(metric(week, 'Time')).toBe('1h 45m');
    expect(metric(week, 'Known distance')).toBe('17 km');
    expect(metric(week, 'Known power load')).toBe('75');
    expect(metric(month, 'Activities')).toBe('2');
    expect(metric(month, 'Time')).toBe('40m');
    expect(root.textContent).toContain('1 undated activity is excluded');
    expect(root.textContent).toContain('Device-only rides are not included in the model');
    expect(root.querySelector('[aria-label="Current training load"]').textContent).toContain('Fitness 26');
});

test('uses available local measurements to fill missing values in the matching history ride', () => {
    const activity = ride('saved', '2026-03-01', {
        distance: null, averagePower: null, averageHeartRate: null, ftp: null,
    });
    const lists = activityLists(data([activity]), [{
        id: 'saved', distance: 12500, averagePower: 190, averageHeartRate: 140, ftp: 250,
    }], true);
    expect(lists.history[0]).toMatchObject({distance: 12500, averagePower: 190, averageHeartRate: 140, ftp: 250});
    expect(activity.distance).toBeNull();
    expect(lists.cached).toHaveLength(0);
});

test('uses the athlete timezone for device recordings at a month boundary', () => {
    const local = [{id: 'local', timestamp: Date.parse('2026-03-01T00:30:00Z'), duration: 600}];
    const lists = activityLists(data([]), local, false);
    const totals = summarizeActivityPeriods(lists, {day: '2026-03-01', timeZone: 'America/Los_Angeles'});
    expect(totals.week.count).toBe(1);
    expect(totals.month.count).toBe(0);
});

test('uses the recorded start rather than the save time for a ride crossing midnight', () => {
    const local = [{id: 'local', start: '2026-02-28T23:30:00Z',
        timestamp: Date.parse('2026-03-01T00:30:00Z'), duration: 3600}];
    const totals = summarizeActivityPeriods(activityLists(data([]), local, false),
        {day: '2026-03-01', timeZone: 'UTC'});
    expect(totals.week.count).toBe(1);
    expect(totals.month.count).toBe(0);
});

test('uses one load scale, identifies missing values, and does not invent totals when history is unavailable', () => {
    const activities = [
        ride('rpe', '2026-03-01', {distance: null, loadMetrics: {
            power: {value: 80}, sessionRpe: {value: 120},
        }}),
        ride('power-only', '2026-03-01', {distance: null, loadMetrics: {power: {value: 80}}}),
    ];
    const lists = activityLists(data(activities), [], true);
    const root = document.createElement('div');
    root.innerHTML = renderActivityOverview(data(activities), lists, {
        date: '2026-03-01', loadSource: 'sessionRpe',
        chronicLoad: 2, acuteLoad: 4, formBalance: -2, rampRate: 1,
    }, date);
    const week = root.querySelector('[aria-label="This week activity totals"]');
    expect(metric(week, 'Known distance')).toBe('--');
    expect(metric(week, 'Known session RPE load')).toBe('120');
    expect(root.textContent).not.toContain('240');

    const rpeOnly = [ride('rpe-only', '2026-03-01', {loadMetrics: {sessionRpe: {value: 120}}})];
    root.innerHTML = renderActivityOverview(data(rpeOnly), activityLists(data(rpeOnly), [], true), null, date);
    expect(metric(root.querySelector('[aria-label="This week activity totals"]'), 'Session RPE load')).toBe('120');

    root.innerHTML = renderActivityOverview(null, activityLists(null, [], true), null, date);
    expect(root.textContent).toContain('history is unavailable');
    expect(root.querySelector('.activity-period')).toBeNull();
    root.innerHTML = renderActivityOverview(data([]), activityLists(data([]), [], true), null, date);
    expect(metric(root.querySelector('[aria-label="This week activity totals"]'), 'Activities')).toBe('0');
    expect(root.querySelector('[aria-label="Current training load"]')).toBeNull();
});

test('renders real profiles, safe labels, feedback, and retained FIT actions in list rows', () => {
    const activity = ride('ride" onmouseover="bad', '2026-03-01', {
        name: '<img src=x onerror=bad>', source: '<script>bad</script>',
        duration: 600, averagePower: 200, averageHeartRate: 140,
        loadMetrics: {power: {value: 33.25}}, rpe: 6,
    });
    const local = {powerProfile: [100, 180, 230], ftp: 250};
    const root = document.createElement('div');
    root.innerHTML = `<table><tbody>${historyActivityRow(activity, local, true)}</tbody></table>
        <ul>${localActivityRow({...local, id: 'pending', name: 'Pending ride', duration: 600,
        timestamp: date, pendingSync: true}, 'UTC')}</ul>`;
    expect(root.querySelectorAll('.power-profile--recorded')).toHaveLength(2);
    expect(root.querySelector('.activity-title strong').textContent).toBe(activity.name);
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('[data-download]').dataset.download).toBe(activity.id);
    expect(root.querySelector('[data-upload-ride]').dataset.uploadRide).toBe(activity.id);
    expect(root.textContent).toContain(`Power load ${(33.25).toLocaleString(undefined, {maximumFractionDigits: 1})} / RPE 6`);
    expect(root.querySelector('[data-download="pending"]')).not.toBeNull();
    expect(root.querySelector('[data-delete-ride="pending"]')).not.toBeNull();
    expect(root.querySelector('tr [data-delete-ride]')).toBeNull();

    root.innerHTML = `<table><tbody>${historyActivityRow({...activity, streams: {power: [100]}}, null, false)}</tbody></table>`;
    expect(root.querySelector('.power-profile--recorded')).toBeNull();
    expect(root.textContent).toContain('No recorded power profile');
    expect(root.querySelector('[data-upload-ride]')).toBeNull();
    root.innerHTML = `<table><tbody>${historyActivityRow({...activity, source: 'too-many-watts'}, null, false)}</tbody></table>`;
    expect(root.querySelector('[data-delete-ride]').dataset.deleteRide).toBe(activity.id);
});

test('does not display training-state values from another day', () => {
    const activities = [ride('today', '2026-03-01')];
    const root = document.createElement('div');
    root.innerHTML = renderActivityOverview(data(activities), activityLists(data(activities), [], true), {
        date: '2026-02-28', loadSource: 'power',
        chronicLoad: 99, acuteLoad: 99, formBalance: 0, rampRate: 0,
    }, date);
    expect(root.querySelector('[aria-label="Current training load"]')).toBeNull();
});

test('includes every sport in totals and shows type icons and all imported metrics', () => {
    const activities = [
        ride('ride', '2026-03-01', {activityType: 'GravelRide', powerProfile: [150, 220, 180]}),
        ride('run', '2026-03-01', {sport: 'running', activityType: 'TrailRun', distance: 8000,
            movingTime: 2400, maximumHeartRate: 181, loadMetrics: {},
            details: {trainingLoad: 61, calories: 640, description: '<b>Hills</b>',
                heartRateZoneTimes: [600, 1200], gear: 'Trail shoes'}}),
    ];
    const lists = activityLists(data(activities), [], true);
    expect(summarizeActivityPeriods(lists, {day: '2026-03-01', timeZone: 'UTC'}).week.count).toBe(2);

    const root = document.createElement('div');
    root.innerHTML = `<table><tbody>${lists.history.map(item => historyActivityRow(item, null, false)).join('')}</tbody></table>`;
    const [gravel, run] = root.querySelectorAll('tr');
    expect(gravel.querySelector('.activity-icon--cycling')).not.toBeNull();
    expect(gravel.querySelector('.activity-type').getAttribute('aria-label')).toBe('Gravel ride');
    expect(gravel.querySelector('.power-profile--recorded')).not.toBeNull();
    expect(run.querySelector('.activity-icon--running')).not.toBeNull();
    expect(run.textContent).toContain('Trail run');
    const insight = run.querySelector('.activity-insight');
    const details = run.querySelector('details.activity-details');
    expect(details.querySelector('b')).toBeNull();
    expect(insight.querySelector('b')).toBeNull();
    expect(insight.querySelector('.activity-details--description').textContent)
        .toContain('<b>Hills</b>');
    const value = label => [...details.querySelectorAll('dt')].find(term => term.textContent === label)?.nextElementSibling.textContent;
    expect(value('Training load (Intervals)')).toBe('61');
    expect(value('Max heart rate')).toBe('181 bpm');
    expect(value('Pace')).toBe('5:00 /km');
    expect(value('Heart-rate zones')).toBe('Z1 10:00 · Z2 20:00');
    expect(value('Gear')).toBe('Trail shoes');
});

test('shows route failures explicitly while retaining valid streams', () => {
    const root = document.createElement('div');
    root.innerHTML = renderActivityStreamData({
        streams: {watts: [180, 200]}, map: null,
        routeError: 'Route could not be displayed: invalid data <script>.',
    });
    expect(root.querySelector('[role="alert"]').textContent).toContain('Route could not be displayed');
    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('.activity-stream-chart--power')).not.toBeNull();
    expect(root.querySelector('[data-download-activity-csv]')).not.toBeNull();
    expect(root.textContent).not.toContain('No route is available');
});

test('offers on-demand route and renders full-resolution stream previews', () => {
    const activity = ride('intervals:i123', '2026-03-01', {
        source: 'intervals', externalId: 'i123',
    });
    const row = document.createElement('table');
    row.innerHTML = `<tbody>${historyActivityRow(activity, null, true)}</tbody>`;
    expect(row.querySelector('[data-load-activity]').dataset.loadActivity).toBe('i123');
    expect(row.querySelector('.activity-stream-panel').hidden).toBe(true);
    expect(row.querySelector('[data-load-similar="intervals:i123"]').getAttribute('aria-expanded')).toBe('false');
    expect(row.querySelector('.activity-similar-panel').hidden).toBe(true);

    const root = document.createElement('div');
    root.innerHTML = renderActivityStreamData({
        streams: {watts: [100, 200, null, 300], heartrate: [120, 130, 140, 150],
            cadence: [80, 82, 84, 86]},
        map: {latlngs: [[52.1, 5.1], [52.2, 5.2], [52.15, 5.3]]},
    });
    expect(root.querySelector('.activity-route path').getAttribute('d')).toMatch(/^M /);
    expect(root.querySelectorAll('.activity-stream-chart')).toHaveLength(3);
    expect(root.textContent).toContain('4 samples');
    expect(root.querySelector('[data-download-activity-csv]')).not.toBeNull();
    expect(String(renderActivityStreamData({streams: {}, map: null}))).toContain('No route is available');
});

test('activity route renders the SVG sketch by default and a mount point only when interactive maps are on', () => {
    const data = {streams: {}, map: {latlngs: [[52.1, 5.1], [52.2, 5.2], [52.15, 5.3]]}};

    const off = document.createElement('div');
    off.innerHTML = renderActivityStreamData(data);
    expect(off.querySelector('.activity-route > svg path')).not.toBeNull();
    expect(off.querySelector('[data-interactive-map]')).toBeNull();

    const on = document.createElement('div');
    on.innerHTML = renderActivityStreamData(data, {maps: {interactive: true, tileLayerUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'}});
    expect(on.querySelector('.activity-route > svg')).toBeNull();
    const node = on.querySelector('[data-interactive-map]');
    expect(node).not.toBeNull();
    const payload = JSON.parse(node.getAttribute('data-interactive-map'));
    expect(payload.points).toEqual([[52.1, 5.1], [52.2, 5.2], [52.15, 5.3]]);
    expect(payload.tileLayerUrl).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(typeof payload.path).toBe('string');
    expect(payload.path).toMatch(/^M /);
    expect(payload.start).toHaveLength(2);
    expect(payload.finish).toHaveLength(2);
});

test('renders the standalone activity page with metrics and file actions', () => {
    const activity = ride('ride-42', '2026-03-01', {
        name: 'Morning ride', source: 'too-many-watts', averagePower: 210,
        averageHeartRate: 140, rpe: 6, powerProfile: [120, 200, 240],
    });
    const local = {id: 'ride-42', powerProfile: [120, 200, 240], ftp: 250};
    const container = document.createElement('div');
    container.innerHTML = renderActivityDetailPage(activity, local, {connected: true, profile: {timeZone: 'UTC'}});

    expect(container.querySelector('.activity-page h2').textContent).toBe('Morning ride');
    expect(container.querySelector('.activity-page--hero').textContent).toContain('2026');
    expect(container.querySelector('[data-download="ride-42"]')).not.toBeNull();
    expect(container.querySelector('[data-download-zip="ride-42"]')).not.toBeNull();
    expect(container.querySelector('[data-upload-ride="ride-42"]')).not.toBeNull();
    expect(container.querySelector('[data-delete-ride="ride-42"]')).not.toBeNull();
    // Route/data and similar efforts are visible directly, not behind toggle buttons.
    expect(container.querySelector('[data-load-activity]')).toBeNull();
    expect(container.querySelector('[data-load-similar]')).toBeNull();
    const streamPanel = container.querySelector('.activity-stream-panel[data-stream-panel="ride-42"]');
    expect(streamPanel).not.toBeNull();
    expect(streamPanel.hidden).toBe(false);
    const similarPanel = container.querySelector('.activity-similar-panel[data-similar-panel="ride-42"]');
    expect(similarPanel).not.toBeNull();
    expect(similarPanel.hidden).toBe(false);
    // An Intervals-sourced activity shows the same direct panels instead of local file actions.
    const imported = ride('ext-1', '2026-03-02', {source: 'intervals', externalId: 'i-9'});
    const other = document.createElement('div');
    other.innerHTML = renderActivityDetailPage(imported, null, {connected: true, profile: null});
    expect(other.querySelector('[data-stream-panel="ext-1"]')).not.toBeNull();
    expect(other.querySelector('[data-similar-panel="ext-1"]')).not.toBeNull();
    expect(other.querySelector('[data-delete-ride]')).toBeNull();
    expect(other.querySelector('[data-download-zip]')).toBeNull();
    expect(other.querySelector('a[href="#/calendar"]')).not.toBeNull();
    expect(renderActivityDetailPage(null, null, {})).toBe('');
});

test('renders the recommended first-wave hero with map slot, stat grid and verdict', () => {
    const activity = ride('ride-7', '2026-03-01', {
        name: 'Threshold morning', source: 'too-many-watts', averagePower: 214,
        averageHeartRate: 148, elevation: 780, ftp: 245, duration: 5050,
        details: {workAboveFtp: 180000, intensity: 84, decoupling: 3.1},
    });
    const local = {id: 'ride-7', powerProfile: [120, 200, 240], ftp: 245};
    const container = document.createElement('div');
    container.innerHTML = renderActivityDetailPage(activity, local, {profile: {timeZone: 'UTC'}});

    // The hero grid holds the (still loading) map slot beside the stat grid; the analysis panel
    // and stream panel wait for the shared data-load handlers.
    const hero = container.querySelector('.activity-page--hero');
    expect(hero.querySelector('.activity-page--grid')).not.toBeNull();
    expect(hero.querySelector('[data-hero-map="ride-7"]')).not.toBeNull();
    expect(hero.querySelector('.activity-hero-map').textContent).toContain('Loading route');
    const stats = hero.querySelector('.hero-stats');
    const value = label => metric(stats, label);
    expect(value('Duration')).toBe('84:10');
    expect(value('Distance')).toBe('10 km');
    expect(value('Elevation')).toBe('780 m');
    expect(value('Avg power')).toBe('214 W');
    expect(value('Load')).toBe('50 power');
    expect(stats.querySelector('dd small')?.textContent).toBe('power');
    // The verdict names its inputs and its heuristic basis.
    expect(hero.querySelector('.activity-verdict').textContent).toContain('Threshold session:');
    expect(hero.querySelector('.activity-verdict').textContent).toContain('180 kJ of work above FTP');
    expect(hero.querySelector('.activity-verdict').textContent).toContain('Heuristic summary');
    expect(container.querySelector('[data-analysis-panel="ride-7"]')).not.toBeNull();
    // Without a coaching state the impact card stays away instead of guessing.
    expect(container.querySelector('.activity-impact')).toBeNull();

    // An indoor ride takes the chart-first fallback: the power profile fills the map slot and is
    // not duplicated in the body.
    const indoor = {...activity, indoor: true};
    const indoorRoot = document.createElement('div');
    indoorRoot.innerHTML = renderActivityDetailPage(indoor, local, {profile: {timeZone: 'UTC'}});
    expect(indoorRoot.querySelector('[data-hero-map]')).toBeNull();
    expect(indoorRoot.querySelectorAll('.power-profile')).toHaveLength(1);
    expect(indoorRoot.querySelector('.activity-page--grid .power-profile')).not.toBeNull();

    // No intensity or work-above-FTP inputs: no verdict line.
    const bare = document.createElement('div');
    bare.innerHTML = renderActivityDetailPage(ride('bare', '2026-03-01', {}), null, {profile: {timeZone: 'UTC'}});
    expect(bare.querySelector('.activity-verdict')).toBeNull();
    expect(bare.querySelector('[data-hero-map="bare"]')).not.toBeNull();
});

test('renders the training impact card from the coaching state and stays absent outside the model', () => {
    const series = Array.from({length: 40}, (_, index) => ({
        day: `2026-03-${String(index + 1).padStart(2, '0')}`, load: 20,
    }));
    const state = {date: '2026-03-30', loadSource: 'power', chronicLoad: 20, acuteLoad: 20, dailyLoad: series};
    const activity = ride('ride-8', '2026-03-15', {loadMetrics: {power: {value: 100}}});
    const container = document.createElement('div');
    container.innerHTML = renderActivityDetailPage(activity, null, {profile: {timeZone: 'UTC'}, state});
    const impact = container.querySelector('.activity-impact');
    expect(impact).not.toBeNull();
    expect(metric(impact, 'Power load')).toBe('100');
    expect(impact.textContent).toContain('Form after this ride');
    expect(impact.textContent).toContain('next day');
    expect(impact.textContent).toContain('not direct measurements');

    // A ride day outside the modelled window renders no card.
    const other = document.createElement('div');
    other.innerHTML = renderActivityDetailPage(ride('ride-9', '2025-01-01'), null,
        {profile: {timeZone: 'UTC'}, state});
    expect(other.querySelector('.activity-impact')).toBeNull();
});

test('renders the large hero route sketch at hero size', () => {
    const root = document.createElement('div');
    root.innerHTML = renderActivityRouteLarge({latlngs: [[52.1, 5.1], [52.2, 5.2], [52.15, 5.3]]});
    expect(root.querySelector('svg').getAttribute('viewBox')).toBe('0 0 900 420');
    expect(root.querySelector('.activity-route-start').getAttribute('r')).toBe('4');
});
