/**
 * Parses the real bundled workout recipes and checks descriptive metadata, unique names, advertised
 * durations and selected work/recovery structures. These checks catch accidental recipe changes;
 * they do not make every library workout eligible for Coach selection.
 */
/**
 * @jest-environment jsdom
 */

import { workouts } from '../../src/workouts/workouts.js';
import { zwo } from '../../src/workouts/zwo.js';

const parsed = workouts.map(w => zwo.readToInterval(w));

test('every built-in workout parses with a name, category, description and duration', () => {
    for(const w of parsed) {
        expect(w.meta.name).toBeTruthy();
        expect(w.meta.category).toBeTruthy();
        expect(w.meta.description.trim()).toBeTruthy();
        expect(w.meta.duration).toBeGreaterThan(0);
        expect(w.intervals.length).toBeGreaterThan(0);
    }
    expect(new Set(parsed.map(w => w.meta.name)).size).toBe(parsed.length);
});

test('classic training sessions are in the library with their prescribed structure', () => {
    const find = name => parsed.find(w => w.meta.name === name);
    /**
     * Total the seconds spent at one exact prescribed power fraction across all parsed steps, so a
     * named interval session is checked by its actual work rather than its title alone.
     */
    const work = (w, power) => w.intervals.flatMap(i => i.steps).filter(s => s.power === power)
        .reduce((total, s) => total + s.duration, 0);
    expect(work(find('2x20 Threshold'), 0.96)).toBe(2 * 1200);
    expect(work(find('Sweet Spot 3x15'), 0.9)).toBe(3 * 900);
    expect(work(find('VO2 Max 5x5'), 1.12)).toBe(5 * 300);
    expect(work(find('Ronnestad 30/15'), 1.25)).toBe(3 * 13 * 30);
    expect(work(find('Tabata'), 1.7)).toBe(2 * 8 * 20);
    expect(find('20 Minute FTP Test').intervals.some(i => i.duration === 1200 && i.steps[0].slope === 0)).toBe(true);
    for(const name of ['Over-Unders', 'Tempo 2x30', 'Seiler 4x8', 'Billat 30/30', 'Sprints 8x12s',
        'Cadence Drills', 'Endurance 90', 'Openers']) expect(find(name)).toBeDefined();
});

test('appended license-cleared workouts keep source attribution and the running set is sportType run', () => {
    // 25 appended cycling recipes credit their source repository and license in <author>.
    const attributed = parsed.filter(w => /(MIT|zwift-workouts-library)\)/.test(w.meta.author));
    expect(attributed.length).toBe(25);
    expect(attributed.every(w => w.meta.sportType === 'bike')).toBe(true);
    // 15 originally authored running recipes use sportType run with threshold-pace fractions.
    const runs = parsed.filter(w => w.meta.sportType === 'run');
    expect(runs.length).toBe(15);
    expect(runs.every(w => w.meta.name.startsWith('Run '))).toBe(true);
    expect(runs.every(w => w.meta.author === 'Too Many Watts')).toBe(true);
    const find = name => parsed.find(w => w.meta.name === name);
    expect(find('Run 400m Repeats').intervals.length).toBeGreaterThan(0);
    expect(find('MAP Pyramid 30min').meta.author).toContain('phisad/structured-cycling-workouts');
    expect(find('Sweet Spot L03 - 2x15 @ 88%').meta.author).toContain('seblambla/zwift-workouts-library');
});

test('long endurance rides have the advertised multi-hour durations', () => {
    const durations = new Map(parsed.map(w => [w.meta.name, w.meta.duration]));
    expect(durations.get('Endurance 2h30')).toBe(2.5 * 60 * 60);
    expect(durations.get('Endurance 3h')).toBe(3 * 60 * 60);
    expect(durations.get('Endurance 3h30 Progressive')).toBe(3.5 * 60 * 60);
    expect(durations.get('Endurance 4h')).toBe(4 * 60 * 60);
});

test('guided FTP tests include the gentler ramp and the two-effort 8-minute protocol', () => {
    const find = name => parsed.find(w => w.meta.name === name);

    // Ramp Test Lite: one five-minute opening step, then per-minute steps rising 3% of FTP.
    const steps = find('Ramp Test Lite').intervals.flatMap(i => i.steps);
    expect(steps.length).toBe(40);
    expect(steps[0]).toMatchObject({duration: 300, power: 0.46});
    expect(steps[1]).toMatchObject({duration: 60, power: 0.49});
    expect(steps[steps.length - 1]).toMatchObject({duration: 60, power: 1.63});

    // 8 Minute FTP Test: two 8-minute all-out free-ride efforts, each on a flat road off ERG.
    const efforts = find('8 Minute FTP Test').intervals.filter(i => i.duration === 480);
    expect(efforts.length).toBe(2);
    expect(efforts.every(i => i.steps[0].slope === 0)).toBe(true);
});
