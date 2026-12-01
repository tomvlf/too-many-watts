/** @jest-environment jsdom */
import { renderRunningPaceGuide } from '../../src/platform/running-pace-guide.js';
import { runningPaceGuide } from '../../src/coaching/running.js';

test('running pace guide derives every zone from the threshold-speed model', () => {
    const rows = runningPaceGuide(300);
    expect(rows.map(row => [row.name, row.intensity, Math.round(row.pace)]))
        .toEqual([
            ['Recovery', .72, 417], ['Easy', .8, 375], ['Threshold', .98, 306],
            ['Intervals', 1.07, 280], ['Repetitions', 1.15, 261],
        ]);
    expect(runningPaceGuide(null)).toEqual([]);
});

test('renders pace provenance and does not invent pace when the source is missing', () => {
    const root = document.createElement('div');
    root.innerHTML = renderRunningPaceGuide({profile: {
        thresholdPace: 300, thresholdPaceSource: 'race-estimate',
        thresholdPaceDate: '2026-11-01', unitSystem: 'metric',
    }});
    expect(root.textContent).toContain('Estimated from a recent race');
    expect(root.textContent).toContain('Reference date 2026-11-01');
    expect(root.textContent).toContain('5:00/km');
    expect(root.querySelectorAll('.running-pace-guide--zones > div')).toHaveLength(5);

    root.innerHTML = renderRunningPaceGuide({profile: {sport: 'running'}});
    expect(root.textContent).toContain('No absolute running paces yet');
    expect(root.textContent).not.toContain('undefined');
});
