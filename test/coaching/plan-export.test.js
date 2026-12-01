/** @jest-environment jsdom */
import { planCsv, planIcs, planExportRows, printablePlan } from '../../src/coaching/plan-export.js';

const profile = {sport: 'running', thresholdPace: 300, thresholdPaceDate: '2026-11-01',
    unitSystem: 'metric'};
const plan = {
    id: 'plan-1', startDate: '2026-12-01', endDate: '2026-12-21',
    goalDefinition: {name: 'Spring 10 km'},
    phases: [{type: 'base', startDate: '2026-12-01', endDate: '2026-12-21'}],
    weeks: [{id: 'week-1', startDate: '2026-11-30', endDate: '2026-12-06'}],
    workouts: [
        {id: 'run-1', date: '2026-12-01', family: 'threshold', title: 'Threshold run',
            sport: 'running', status: 'scheduled', duration: 1800, expectedRpe: 7,
            steps: [{duration: 600, power: .75}, {duration: 600, power: .98}, {duration: 600, power: .7}]},
    ],
};

test('plan exports share canonical dates, targets, distance and source pace', () => {
    const [row] = planExportRows(plan, profile);
    expect(row).toMatchObject({
        date: '2026-12-01', week: 1, phase: 'base', sport: 'Running',
        session: 'Threshold run', status: 'Planned', durationMinutes: 30, distanceUnit: 'km',
    });
    expect(row.distance).toBeCloseTo(4.86, 2);
    expect(row.target).toContain('threshold');
    expect(row.sourceThresholdPace).toContain('saved 5:00/km');
    expect(row.sourceThresholdPace).toContain('2026-11-01');
});

test('CSV contains the plan values and neutralizes spreadsheet formulae', () => {
    const unsafe = structuredClone(plan);
    unsafe.workouts[0].family = 'custom';
    unsafe.workouts[0].title = '=HYPERLINK("bad")';
    const csv = planCsv(unsafe, profile);
    expect(csv).toContain('"Date","Week","Phase","Sport","Session","Status"');
    expect(csv).toContain(`"'=HYPERLINK(""bad"")"`);
    expect(csv).toContain('"Distance (km)"');
    expect(csv).toContain('"saved 5:00/km; reference 2026-11-01"');
});

test('ICS uses all-day local dates without inventing a start time', () => {
    const ics = planIcs(plan, profile);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261201');
    expect(ics).toContain('DTEND;VALUE=DATE:20261202');
    expect(ics).toContain('SUMMARY:Threshold run');
    expect(ics).toContain('X-TMW-SPORT:Running');
    expect(ics).not.toMatch(/DTSTART:.*T\d{6}/);
});

test('print view is text-safe and retains the unit and source reference', () => {
    const unsafe = structuredClone(plan);
    unsafe.goalDefinition.name = '<script>alert(1)</script>';
    const root = document.createElement('div');
    root.innerHTML = printablePlan(unsafe, profile);
    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('h1').textContent).toBe('<script>alert(1)</script>');
    expect(root.textContent).toContain('Threshold pace: saved 5:00/km');
    expect(root.textContent).toContain('Distance (km)');
});
