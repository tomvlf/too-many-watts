/**
 * Checks that the Coach page's plan schedule explains where the rider is before technical detail:
 * a phase timeline with a legend, and week groups with this week open and older/future weeks folded
 * away. A fixed seven-week example also covers sport-appropriate running labels.
 */
import { renderPlanSchedule } from '../../src/views/plan-schedule.js';

const workout = (id, date, family, status = 'scheduled', weekId = 'week-1') =>
    ({id, date, family, status, weekId, title: `${family} 60 min`, duration: 3600, expectedRpe: 3});
/**
 * Use fixed November/December calendar dates so the tests choose a known current week rather than
 * depending on today.
 */
const weeks = Array.from({length: 7}, (_, i) => {
    const start = new Date(Date.UTC(2026, 10, 2 + i * 7));
    const end = new Date(start.getTime() + 6 * 86400000);
    return {id: `week-${i + 1}`, startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10),
        phaseType: i === 2 ? 'recovery' : 'base', rationale: 'base: technical week rationale'};
});
const plan = {
    status: 'active', revision: 3, startDate: '2026-11-02', endDate: '2026-12-20', rationale: 'gran_fondo: technical planner text',
    phases: [
        {id: 'p1', type: 'base', startDate: '2026-11-02', endDate: '2026-11-15', rationale: 'Develop easy volume.'},
        {id: 'p2', type: 'recovery', startDate: '2026-11-16', endDate: '2026-11-22', rationale: 'Absorb training.'},
        {id: 'p3', type: 'base', startDate: '2026-11-23', endDate: '2026-12-19', rationale: 'Develop easy volume.'},
        {id: 'p4', type: 'event', startDate: '2026-12-20', endDate: '2026-12-20', rationale: 'Goal.'},
    ],
    weeks,
    workouts: [
        workout('a', '2026-11-03', 'endurance', 'completed'),
        workout('b', '2026-11-10', 'endurance', 'scheduled', 'week-2'),
        workout('c', '2026-11-12', 'threshold', 'scheduled', 'week-2'),
        workout('d', '2026-11-14', 'durability', 'scheduled', 'week-2'),
        ...weeks.slice(2).map((w, i) => workout(`w${i}`, w.startDate, 'endurance', 'scheduled', w.id)),
    ],
    adaptations: [{timestamp: '2026-11-04T08:00:00Z', reasoning: 'Reduced volume after a hard ride.'}],
};

test('renders nothing without a plan; the Coach setup form takes over', () => {
    expect(String(renderPlanSchedule(null, '2026-11-12'))).toBe('');
});

test('shows the phase timeline with dates and a plain-language legend', () => {
    const html = String(renderPlanSchedule(plan, '2026-11-12'));
    expect(html).toContain('Plan at a glance');
    expect(html).toContain('aria-label="Plan phases from ');
    expect(html).toContain('Building endurance');
    expect(html).toContain('Recovery week');
    expect(html).toContain('plan-timeline-dates');
});

test('groups sessions by week with this week open and older weeks folded away', () => {
    const html = String(renderPlanSchedule(plan, '2026-11-12'));
    const thisWeek = html.match(/<details class="plan-week current" open>[\s\S]*?<\/details>/)[0];
    expect(thisWeek).toContain('This week');
    expect(thisWeek).toContain('Threshold intervals');
    expect(thisWeek).toContain('Long ride');
    expect(thisWeek).toContain('Key session');
    expect(thisWeek).toContain('Not yet logged');
    expect(thisWeek).toContain('3 rides');
    expect(html).toContain('Earlier weeks (1)');
    expect(html).toContain('Later weeks (1)');
    expect(html).not.toContain('technical planner text');
});

test('links today\'s scheduled session to its workout details', () => {
    const html = String(renderPlanSchedule(plan, '2026-11-12'));
    expect(html).toContain('href="#/workout/c"');
    expect(html).toContain('aria-label="Ride');
});

test('running plans use running words and session names', () => {
    const html = String(renderPlanSchedule({...plan, sport: 'running'}, '2026-11-12'));
    const thisWeek = html.match(/<details class="plan-week current" open>[\s\S]*?<\/details>/)[0];
    expect(thisWeek).toContain('Threshold run');
    expect(thisWeek).toContain('Long run');
    expect(thisWeek).toContain('3 runs');
    expect(html).not.toMatch(/\bride/i);
});

test('a plan without fitting sessions explains what to review instead of showing empty weeks', () => {
    const html = String(renderPlanSchedule({...plan, workouts: []}, '2026-11-12'));
    expect(html).toContain('No sessions fit');
    expect(html).toContain('reconfigure to recalculate the plan');
});
