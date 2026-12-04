/** @jest-environment jsdom */
/**
 * Covers the stats-first home dashboard (proposals/home-screen, mockup A): the compact today
 * strip, streak card, weekly goal bars, week heat strip, eight-week load chart and the recent
 * activities table, plus the fallbacks that keep missing data unavailable instead of zero.
 * The platform shell and rendering are real; Coach data is fictional sample data. One launch
 * per file, then the Coach data changes through the real coaching:changed event.
 */
import { launchPlatform } from '../../src/platform/ui.js';
import { xf } from '../../src/functions.js';
import { coachingData } from '../../src/coaching/service.js';
import { normalizeActivity } from '../../src/coaching/normalizer.js';
import { profile } from '../coaching/fixtures.js';
import { today } from '../../src/platform/format.js';
import { addDays, weekday } from '../../src/coaching/domain.js';

jest.mock('../../src/index.js', () => {
    queueMicrotask(() => globalThis.window.dispatchEvent(new CustomEvent('app:ready')));
    return {};
});
jest.mock('../../src/db.js', () => ({db: {
    ftp: 250, weight: 75, elapsed: 0, lapTime: 0, watchStatus: 'stopped', workoutStatus: 'stopped',
    intervalIndex: 0, stepIndex: 0, activity: [], workouts: [],
    workout: {id: 'ride', meta: {name: 'Session', duration: 60}, intervals: [{duration: 60, steps: [{duration: 60, power: .8}]}]},
}}));
jest.mock('../../src/models/intervals.js', () => ({__esModule: true, default: {
    status: jest.fn(() => ({configured: true, connected: false, status: 'disconnected'})),
    connect: jest.fn(), sync: jest.fn(), syncProfile: jest.fn(),
}}));
jest.mock('../../src/coaching/service.js', () => ({
    coachingData: jest.fn(),
    coachingService: jest.fn(() => ({data: {}, revision: 1, syncPending: false, advance: jest.fn()})),
}));
jest.mock('../../src/functions.js', () => {
    const actual = jest.requireActual('../../src/functions.js');
    return {...actual, xf: {...actual.xf, dispatch: jest.fn(actual.xf.dispatch)}};
});

const settle = async () => { for(let i = 0; i < 20; i++) await Promise.resolve(); };

const ride = (id, day, duration = 3600) => normalizeActivity({
    id, start: `${day}T10:00:00Z`, duration, name: `Ride ${id}`,
    averagePower: 200, normalizedPower: 210, averageHeartRate: 140, rpe: 4,
}, profile);

test('home dashboard renders the stats-first layout and keeps unavailable data explicit', async () => {
    window.innerWidth = 1024;
    window.history.replaceState({}, '', '/');
    document.body.innerHTML = '<div id="platform"></div><div class="wrapper" hidden><training-calendar></training-calendar></div>';
    const calendar = document.querySelector('training-calendar');
    calendar.entriesForDate = () => [];
    calendar.plannedWorkouts = [];
    calendar.loadPlannedMonth = jest.fn().mockResolvedValue();

    // Full scenario: 30 varied rides (varied so weekly monotony stays a non-signal), an active
    // plan with this week's targets and a scheduled session today.
    const day = today({profile});
    const activities = Array.from({length: 30}, (_, i) => ride(`r${i}`, addDays(day, -i), i % 2 ? 7200 : 1800));
    const weekStart = addDays(day, -((weekday(day) + 6) % 7));
    coachingData.mockReturnValue({
        profile,
        goal: {id: 'g', name: 'Mountain fondo', type: 'gran_fondo', date: addDays(day, 60)},
        plan: {
            status: 'active', rationale: 'Test plan rationale.', adaptations: [{reasoning: 'Test adaptation reasoning.'}],
            weeks: [{id: 'week-1', startDate: weekStart, endDate: addDays(weekStart, 6), targetMinutes: 600, targetLoad: 900}],
            workouts: [
                {id: 'w-today', date: day, status: 'scheduled', duration: 4500, title: 'Sweet Spot 3x12',
                    family: 'threshold', sport: 'cycling', expectedRpe: 7, description: 'Key session.'},
                {id: 'w-yday', date: addDays(day, -1), status: 'completed', duration: 3600, title: 'Endurance', family: 'endurance'},
            ],
        },
        activities, snapshots: [],
    });
    const root = document.querySelector('#platform');
    await launchPlatform(root);
    await settle();
    window.history.replaceState({}, '', '/#/dashboard');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await settle();

    // Compact today strip keeps the primary action in a horizontal band.
    const strip = root.querySelector('.overview-today');
    expect(strip).not.toBeNull();
    expect(strip.querySelector('.overview-today-main .hero-title').textContent).toBe('Sweet Spot 3x12');
    expect(strip.querySelector('.overview-today-copy')).toBeNull();
    expect(strip.querySelector('[data-action="start-workout"]')).not.toBeNull();

    // Proposal 13 hero: readiness ring derived from form, plus the key-number chips.
    const ring = strip.querySelector('.overview-ring svg');
    expect(ring).not.toBeNull();
    expect(ring.getAttribute('aria-label')).toMatch(/Readiness \d+ percent, from form -?\d/);
    expect(strip.querySelector('.overview-ring-center strong').textContent).toMatch(/^-?\d/);
    const chips = strip.querySelector('.overview-chips');
    expect(chips.getAttribute('aria-label')).toBe('Key numbers');
    expect(chips.textContent).toContain('Today');
    expect(chips.textContent).toContain('75 min');
    expect(chips.textContent).toContain('Load');
    expect(chips.textContent).toContain('Streak');
    expect(chips.textContent).toContain('30 days');
    expect(chips.textContent).toContain('Goal');
    expect(chips.textContent).toContain('60 days');

    // Streak card: 30 consecutive days including today.
    const streak = root.querySelector('.overview-streak');
    expect(streak.textContent).toContain('30 days');
    expect(streak.textContent).toContain('Longest run: 30');

    // Goals this week: one bar per weekly target plus the nested daily goal card.
    const goals = root.querySelector('.overview-goals');
    expect(goals.querySelectorAll('.goal-bar-row')).toHaveLength(3);
    // Last seven days: 4 x 30 min + 3 x 120 min = 480 of 600 target minutes.
    expect(goals.querySelector('.goal-bar').getAttribute('aria-label')).toContain('80 percent');
    expect(goals.querySelector('[data-today-goal-card]')).not.toBeNull();

    // Week card: seven heat cells with today marked.
    expect(root.querySelectorAll('.overview-week .heat-strip .heat-cell')).toHaveLength(7);
    expect(root.querySelectorAll('.overview-week .heat-cell.today')).toHaveLength(1);

    // Load card: with eight weeks of history it renders the PMC (fitness/fatigue/form) chart
    // instead of bars, plus the scale/confidence line and the PMC legend.
    const pmc = root.querySelector('.overview-load .pmc-chart svg');
    expect(pmc).not.toBeNull();
    expect(pmc.getAttribute('aria-label')).toMatch(/Fitness, fatigue and form over the last 8 weeks/);
    expect(root.querySelector('.overview-load .load-chart')).toBeNull();
    expect(root.querySelector('.overview-load .eyebrow').textContent).toMatch(/Scale: \w+ \/ confidence: \w+/);
    expect(root.querySelector('.overview-load .load-legend').textContent).toMatch(/Fitness \(chronic\)/);
    expect(root.querySelector('.overview-load .load-legend').textContent).toMatch(/Form \(TSB\)/);

    // Recent activities: today's planned session first, then newest rides with power and zone.
    const rows = root.querySelectorAll('.overview-activities tbody tr');
    expect(rows[0].classList.contains('planned-row')).toBe(true);
    expect(rows[0].textContent).toContain('Sweet Spot 3x12');
    expect(rows).toHaveLength(6);
    expect(rows[1].textContent).toContain('Ride r0');
    expect(rows[1].textContent).toContain('200 W');
    expect(rows[1].querySelector('.zone-chip')).not.toBeNull();
    expect(root.querySelector('.overview-activities thead').textContent).toMatch(/load/i);

    // Coach card keeps the rationale and the disclaimer.
    expect(root.querySelector('.overview-coach').textContent).toContain('Test adaptation reasoning');
    expect(root.querySelector('.overview-coach').textContent).toContain('Not medical advice');

    // Unconfigured athlete: fallback copy and the duration chart, never fabricated numbers.
    coachingData.mockReturnValue({profile: null, goal: null, plan: null, activities: [], snapshots: []});
    xf.dispatch('coaching:changed');
    await settle();
    expect(root.querySelector('.overview-today')).not.toBeNull();
    expect(root.querySelector('[data-action="train-now"]')).not.toBeNull();
    // Unavailable form and targets stay explicit: empty ring, "--" center and chips.
    expect(root.querySelector('.overview-today .overview-ring svg').getAttribute('aria-label')).toContain('unavailable');
    expect(root.querySelector('.overview-today .overview-ring-center strong').textContent).toBe('--');
    expect(root.querySelector('.overview-today .overview-chips').textContent).toContain('--');
    expect(root.querySelector('.overview-streak').textContent).toContain('No recorded sessions yet');
    expect(root.querySelector('.overview-goals').textContent).toContain('Set a dated goal');
    expect(root.querySelector('.overview-goals [data-today-goal-card]')).not.toBeNull();
    expect(root.querySelector('.overview-week .week-chart')).not.toBeNull();
    expect(root.querySelector('.overview-week .heat-strip')).toBeNull();
    expect(root.querySelector('.overview-load').textContent).toContain('No load is shown without data');
    expect(root.querySelector('.overview-activities').textContent).toContain('No recorded rides yet');

    // Activities without a Coach profile: streak and ride table still work, load visuals do not.
    const localDay = today({});
    coachingData.mockReturnValue({
        profile: null, goal: null, plan: null,
        activities: [ride('a', localDay), ride('b', addDays(localDay, -1))], snapshots: [],
    });
    xf.dispatch('coaching:changed');
    await settle();
    expect(root.querySelector('.overview-streak').textContent).toContain('2 days');
    expect(root.querySelector('.overview-week .heat-strip')).toBeNull();
    expect(root.querySelector('.overview-week .week-chart')).not.toBeNull();
    expect(root.querySelector('.overview-load').textContent).toContain('No load is shown without data');
    const plainRows = root.querySelectorAll('.overview-activities tbody tr');
    expect(plainRows).toHaveLength(2);
    expect(plainRows[0].textContent).toContain('Ride a');
    expect(root.querySelector('.overview-activities .planned-row')).toBeNull();

    // Plan without a Coach profile: goal bars render, but the load bar stays "unavailable", not 0%.
    // Without a profile the app falls back to the system timezone for "today", so build this
    // plan's week from today({}) — using the profile-timezone weekStart would be date-dependent.
    const bareDay = today({});
    const bareWeekStart = addDays(bareDay, -((weekday(bareDay) + 6) % 7));
    coachingData.mockReturnValue({
        profile: null, goal: null,
        plan: {status: 'active', rationale: 'r', adaptations: [],
            weeks: [{id: 'week-1', startDate: bareWeekStart, endDate: addDays(bareWeekStart, 6), targetMinutes: 600, targetLoad: 900}],
            workouts: []},
        activities: [], snapshots: [],
    });
    xf.dispatch('coaching:changed');
    await settle();
    const goalBars = root.querySelectorAll('.overview-goals .goal-bar');
    expect(goalBars).toHaveLength(3);
    expect(goalBars[1].getAttribute('aria-label')).toContain('unavailable');
    expect(goalBars[1].querySelector('i')).toBeNull();

    // Missing history object: streak and table say unavailable instead of inventing an empty state.
    coachingData.mockReturnValue({profile: null, goal: null, plan: null, snapshots: []});
    xf.dispatch('coaching:changed');
    await settle();
    expect(root.querySelector('.overview-streak').textContent).toContain('unavailable right now');
    expect(root.querySelector('.overview-activities').textContent).toContain('unavailable right now');

    // Coach data gone entirely: the dashboard shows the reload card.
    coachingData.mockReturnValue(undefined);
    xf.dispatch('coaching:changed');
    await settle();
    expect(root.querySelector('.overview-page')).toBeNull();
    expect(root.textContent).toContain('Training data unavailable');
    expect(root.querySelector('[data-action="reload"]')).not.toBeNull();

    // Paused streak, partial load week and a ride without power: explicit fallbacks, no zeros.
    const sparse = Array.from({length: 10}, (_, i) => ride(`s${i}`, addDays(day, -3 - i)));
    sparse.push({...ride('old', addDays(day, -40)), loadMetrics: {}, averagePower: undefined});
    const noPower = ride('np', addDays(day, -4));
    delete noPower.averagePower;
    coachingData.mockReturnValue({
        profile, goal: null,
        plan: {status: 'active', rationale: 'r', adaptations: [],
            weeks: [{id: 'week-1', startDate: weekStart, endDate: addDays(weekStart, 6), targetMinutes: 600, targetLoad: 900}],
            workouts: []},
        activities: [...sparse, noPower], snapshots: [],
    });
    xf.dispatch('coaching:changed');
    for(let i = 0; i < 40; i++) await Promise.resolve();
    await settle();
    expect(root.querySelector('.overview-streak').textContent).toContain('Streak paused');
    expect(root.querySelector('.overview-streak').textContent).toContain('Longest run:');
    expect(root.querySelector('.overview-load .pmc-chart svg .partial-week')).not.toBeNull();
    const edgeRows = root.querySelectorAll('.overview-activities tbody tr');
    expect([...edgeRows].some(row => row.textContent.includes('--'))).toBe(true);
    expect(root.querySelector('.overview-week .heat-strip')).not.toBeNull();
});
