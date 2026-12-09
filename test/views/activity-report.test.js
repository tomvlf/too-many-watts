/** @jest-environment jsdom */
/**
 * Checks the activity detail first-wave helpers: the heuristic ride verdict names its inputs,
 * splits fall back honestly between kilometre and time modes, the ride report renders best-effort
 * bars with the FTP mark, zone histograms omit empty zones, and the training impact card replays
 * the coaching model without inventing numbers for missing inputs.
 */

import {
    bestEffortRows, powerZoneSeconds, renderActivityAnalysisPanel, renderRideReport, renderRideVerdict,
    renderSplitsCard, renderTrainingImpact, renderZoneHistograms, rideVerdict, splitRows, trainingImpact,
} from '../../src/views/activity-report.js';

const text = markup => {
    const element = document.createElement('div');
    element.innerHTML = markup;
    return element;
};

describe('ride verdict', () => {
    test('classifies a threshold session from work above FTP and names its inputs', () => {
        const verdict = rideVerdict({
            duration: 5040,
            details: {workAboveFtp: 180000, intensity: 84, decoupling: 3.1},
        });
        expect(verdict.kind).toBe('threshold');
        expect(verdict.headline).toBe('Threshold session');
        expect(verdict.evidence).toContain('180 kJ of work above FTP');
        expect(verdict.evidence).toContain('intensity 84% of FTP');
        expect(verdict.freshness).toContain('keep tomorrow easy');
    });

    test('classifies recovery, endurance and tempo sessions from intensity and duration', () => {
        expect(rideVerdict({duration: 1800, details: {intensity: 55}}).kind).toBe('recovery');
        expect(rideVerdict({duration: 7200, details: {intensity: 68}}).kind).toBe('endurance');
        expect(rideVerdict({duration: 3600, details: {intensity: 80}}).kind).toBe('tempo');
        expect(rideVerdict({duration: 2400, intensityFactor: 0.97}).kind).toBe('high-intensity');
    });

    test('reports heart-rate drift only above the drift threshold and stays absent without inputs', () => {
        expect(rideVerdict({duration: 3600, details: {intensity: 80, decoupling: 7.2}}).evidence)
            .toContain('heart-rate drift 7.2%');
        expect(rideVerdict({duration: 3600, details: {intensity: 80, decoupling: 2}}).evidence)
            .not.toContain('drift');
        expect(rideVerdict({duration: 3600})).toBeNull();
        expect(rideVerdict(null)).toBeNull();
    });

    test('renders the verdict with its heuristic disclaimer and escapes nothing into markup', () => {
        const root = text(renderRideVerdict({duration: 5040, details: {workAboveFtp: 180000, intensity: 84}}));
        expect(root.querySelector('.activity-verdict')).not.toBeNull();
        expect(root.textContent).toContain('Threshold session:');
        expect(root.textContent).toContain('Heuristic summary');
    });

    test('renders nothing when no verdict is possible', () => {
        expect(renderRideVerdict({duration: 3600})).toBe('');
    });
});

describe('splits', () => {
    // 360 one-second samples whose aligned route advances 100.2 m per sample: 36 km in total,
    // with the second kilometre ridden hardest. 35 complete kilometre splits, partial tail omitted.
    const kmStreams = {
        watts: Array.from({length: 360}, (_, i) => i < 10 ? 100 : i < 20 ? 300 : i < 30 ? 150 : 200),
        heartrate: Array.from({length: 360}, (_, i) => 120 + (i % 50)),
        altitude: Array.from({length: 360}, (_, i) => 10 + i),
    };
    const kmRoute = Array.from({length: 360}, (_, i) => [50 + i * 0.0009, 5.1]);

    test('builds complete kilometre splits from an aligned route and marks the strongest', () => {
        const splits = splitRows(kmStreams, kmRoute);
        expect(splits.mode).toBe('km');
        expect(splits.rows).toHaveLength(35);
        expect(splits.rows[0]).toMatchObject({seconds: 10, avgPower: 100, elevDelta: 9});
        expect(splits.rows[1].avgPower).toBe(300);
        expect(splits.bestIndex).toBe(1);
    });

    test('falls back to complete 5-minute splits without an aligned route', () => {
        const splits = splitRows({watts: Array.from({length: 700}, (_, i) => 100 + (i > 350 ? 50 : 0))});
        expect(splits.mode).toBe('time');
        expect(splits.rows.map(row => row.label)).toEqual(['0–5', '5–10']);
        expect(splits.rows[0].seconds).toBe(300);
        expect(splits.rows[1].avgPower).toBeGreaterThan(splits.rows[0].avgPower);
        expect(splits.bestIndex).toBe(1);
    });

    test('keeps missing measurement streams missing and rejects unusable input', () => {
        const splits = splitRows({watts: kmStreams.watts}, kmRoute);
        expect(splits.rows[0].avgHr).toBeNull();
        expect(splits.rows[0].elevDelta).toBeNull();
        expect(splitRows({watts: [100, 200]})).toBeNull();
        expect(splitRows(null)).toBeNull();
    });

    test('renders a splits table with an honest mode note and a details fallback for long lists', () => {
        const root = text(renderSplitsCard(kmStreams, kmRoute));
        expect(root.querySelector('.activity-splits')).not.toBeNull();
        expect(root.querySelector('th').textContent).toBe('Km');
        expect(root.querySelector('.activity-splits--table').querySelectorAll('tbody tr')).toHaveLength(8);
        expect(root.querySelector('details.activity-details summary').textContent).toContain('Show all 35 splits');
        expect(root.querySelector('details.activity-details').querySelectorAll('tbody tr')).toHaveLength(35);
        expect(root.textContent).toContain('strongest split by average power');

        const long = {watts: Array.from({length: 3000}, (_, i) => 150 + (i % 60))};
        const longRoot = text(renderSplitsCard(long));
        expect(longRoot.querySelector('.activity-splits--table').querySelectorAll('tbody tr')).toHaveLength(8);
        expect(longRoot.querySelector('details.activity-details summary').textContent).toContain('Show all 9 splits');
        expect(longRoot.textContent).toContain('5-minute windows');
    });

    test('renders nothing without usable streams', () => {
        expect(renderSplitsCard({})).toBe('');
    });
});

describe('ride report', () => {
    // One-second power stream: 60 s at 100 W, then 60 s at 300 W — enough for every report period.
    const watts = [...Array(60).fill(100), ...Array(60).fill(300)];

    test('computes best efforts for the report periods from the stream', () => {
        const rows = bestEffortRows({watts});
        expect(rows.map(row => row.seconds)).toEqual([5, 60, 300, 1200]);
        expect(rows[0].watts).toBe(300);
        expect(rows[1].watts).toBe(300);
        expect(rows[2].watts).toBeNull();
    });

    test('renders bars scaled with the FTP mark and imported ratio chips', () => {
        const root = text(renderRideReport(
            {details: {intensity: 84, variabilityIndex: 1.08, maxWbalDepletion: 9800, workAboveFtp: 4200}},
            {watts}, 200));
        expect(root.querySelector('.activity-report--bars')).not.toBeNull();
        expect(root.querySelectorAll('.activity-report--bars > div')).toHaveLength(4);
        expect(root.querySelector('.ftp-mark')).not.toBeNull();
        expect(root.textContent).toContain('Best 20 min');
        expect(root.textContent).toContain('your FTP (200 W)');
        expect(root.textContent).toContain('Intensity 84%');
        expect(root.textContent).toContain('W′ used 9.8 kJ');
        expect(root.textContent).toContain('Above FTP 4.2 kJ');
        expect(root.querySelectorAll('script, img')).toHaveLength(0);
    });

    test('omits the FTP mark when no FTP is recorded and renders chips without a stream', () => {
        const noFtp = text(renderRideReport({}, {watts}, null));
        expect(noFtp.querySelector('.ftp-mark')).toBeNull();
        expect(noFtp.textContent).toContain('FTP mark is omitted');
        const chipsOnly = text(renderRideReport({details: {intensity: 60}}, null, null));
        expect(chipsOnly.querySelector('.activity-report--bars')).toBeNull();
        expect(chipsOnly.textContent).toContain('Intensity 60%');
        expect(renderRideReport({}, null, null)).toBe('');
    });
});

describe('zone histograms', () => {
    test('computes time in power zones from the stream against FTP', () => {
        // 60 samples at 100 W (below 55% of 200 W: zone 1) and 60 at 200 W (100%: zone 4).
        const zones = powerZoneSeconds({watts: [...Array(60).fill(100), ...Array(60).fill(200)]}, 200);
        expect(zones).toEqual([{id: 'Z1', secs: 60}, {id: 'Z4', secs: 60}]);
        expect(powerZoneSeconds({watts: [100, 200]}, null)).toEqual([]);
    });

    test('prefers imported zone times and renders percentages with times, omitting empty zones', () => {
        const root = text(renderZoneHistograms({
            details: {powerZoneTimes: [{id: 'Z1', secs: 1109}, {id: 'Z2', secs: 2072}]},
        }, {ftp: 245}));
        expect(root.querySelector('.activity-zones')).not.toBeNull();
        expect(root.querySelectorAll('.activity-zone-bars > div')).toHaveLength(2);
        expect(root.textContent).toContain('Z1');
        expect(root.textContent).toContain('18:29');
        expect(root.textContent).toContain('your FTP (245 W)');
    });

    test('falls back to stream-derived power zones and profile-based heart-rate zones', () => {
        const activity = {details: {}, streams: {heartRate: [...Array(60).fill(120), ...Array(60).fill(150)]}};
        const profile = {thresholdHeartRate: 160};
        const root = text(renderZoneHistograms(activity, {
            streams: {watts: [...Array(60).fill(100), ...Array(60).fill(200)]}, ftp: 200, profile,
        }));
        const groups = [...root.querySelectorAll('.activity-zones--groups > div')];
        expect(groups).toHaveLength(2);
        expect(groups[0].textContent).toContain('Power zones');
        expect(groups[1].textContent).toContain('Heart-rate zones');
        expect(root.textContent).toContain('threshold heart rate (160 bpm)');
        expect(root.textContent).toContain('your FTP (200 W)');
    });

    test('renders nothing when neither imported zones nor usable streams exist', () => {
        expect(renderZoneHistograms({details: {}}, {ftp: 200})).toBe('');
        expect(renderZoneHistograms({details: {}})).toBe('');
    });
});

describe('training impact', () => {
    // A 20-day daily-load series; the modelled ride sits on day 15 with a 100-point load spike.
    const series = Array.from({length: 20}, (_, index) => ({day: `2026-03-${String(index + 1).padStart(2, '0')}`,
        load: index === 14 ? 100 : 20}));
    const state = {date: '2026-03-20', loadSource: 'power', dailyLoad: series};
    const activity = {duration: 3600, loadMetrics: {power: {value: 100}}};

    const expected = (days, load) => {
        let chronic = 0, acute = 0;
        const kChronic = 1 - Math.exp(-1 / 42), kAcute = 1 - Math.exp(-1 / 7);
        for(let i = 0; i < days; i++) {
            const value = i === 14 ? load : 20;
            chronic += (value - chronic) * kChronic;
            acute += (value - acute) * kAcute;
        }
        return {chronic, acute};
    };

    test('replays the model before and after the ride day', () => {
        const impact = trainingImpact(activity, '2026-03-15', state, {loadLabel: 'Power load'});
        const before = expected(14, 100), after = expected(15, 100);
        expect(impact.load).toBe(100);
        expect(impact.before.fitness).toBeCloseTo(before.chronic, 6);
        expect(impact.before.fatigue).toBeCloseTo(before.acute, 6);
        expect(impact.after.fitness).toBeCloseTo(after.chronic, 6);
        expect(impact.after.fatigue).toBeCloseTo(after.acute, 6);
        expect(impact.formAfter).toBeCloseTo(after.chronic - after.acute, 6);
        // Tomorrow at rest: one further decay step without load.
        const tomorrowChronic = after.chronic + (0 - after.chronic) * (1 - Math.exp(-1 / 42));
        const tomorrowAcute = after.acute + (0 - after.acute) * (1 - Math.exp(-1 / 7));
        expect(impact.formTomorrow).toBeCloseTo(tomorrowChronic - tomorrowAcute, 6);
        expect(impact.verdict).toContain('Fatigue rises');
        expect(impact.loadIsDayTotal).toBe(false);
    });

    test('falls back to the modelled day total and says so', () => {
        const impact = trainingImpact({duration: 3600}, '2026-03-15', state, {loadLabel: 'Power load'});
        expect(impact.load).toBe(100);
        expect(impact.loadIsDayTotal).toBe(true);
        expect(impact.loadLabel).toBe('Power load');
    });

    test('stays absent outside the modelled window or without a snapshot', () => {
        expect(trainingImpact(activity, '2025-01-01', state)).toBeNull();
        expect(trainingImpact(activity, '2026-03-15', null)).toBeNull();
        expect(trainingImpact(activity, '2026-03-15', {dailyLoad: []})).toBeNull();
    });

    test('renders the impact card with modelled-value caveats', () => {
        const impact = trainingImpact(activity, '2026-03-15', state, {loadLabel: 'Power load'});
        const root = text(renderTrainingImpact(impact));
        expect(root.querySelector('.activity-impact')).not.toBeNull();
        expect(root.textContent).toContain('Power load');
        expect(root.textContent).toContain('Form after this ride');
        expect(root.textContent).toContain('not direct measurements');
        expect(root.textContent).toContain('device-only');
        expect(root.textContent).toContain('excluded from the model');
        expect(renderTrainingImpact(null)).toBe('');
    });
});

describe('analysis panel composition', () => {
    test('composes report, zones and splits from loaded streams', () => {
        const watts = [...Array(60).fill(100), ...Array(60).fill(300)];
        const root = text(renderActivityAnalysisPanel(
            {details: {intensity: 84}}, {streams: {watts}, map: null}, {ftp: 200}));
        expect(root.querySelector('.activity-report')).not.toBeNull();
        expect(root.querySelector('.activity-splits')).not.toBeNull();
    });

    test('states honestly when no streams support any region', () => {
        const root = text(renderActivityAnalysisPanel({details: {}}, {streams: {}, map: null}, {ftp: null}));
        expect(root.textContent).toContain('No recorded streams are available');
        expect(root.querySelector('.activity-report')).toBeNull();
    });
});
