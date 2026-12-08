/**
 * Bike-mode ramp rows must expand into steps that cover exactly the interval
 * duration, matching the ZWO importer's ramp conversion instead of truncating
 * to uniform ten-second steps.
 */
/** @jest-environment jsdom */

import { Editor } from '../../src/views/editor.js';
import { zwo } from '../../src/workouts/zwo.js';

function rampInterval(duration, power, ramp, slope, cadence) {
    const editor = Editor();
    const [row] = editor.add();
    row.setDuration(duration);
    row.setPower(power);
    row.setRamp(ramp);
    if(slope !== undefined) row.setSlope(slope);
    if(cadence !== undefined) row.setCadence(cadence);
    return editor.save().intervals[0];
}

test('a 45-second bike ramp covers 45 seconds with the remainder on the last step', () => {
    const interval = rampInterval('0:45', '50%', '70%', '2%', '90');

    expect(interval.duration).toBe(45);
    expect(interval.steps.map(step => step.duration)).toEqual([10, 10, 10, 15]);
    for(const step of interval.steps) {
        expect(step.slope).toBe(2);
        expect(step.cadence).toBe(90);
        expect(Number.isFinite(step.power)).toBe(true);
    }
});

test('a 10-second bike ramp yields a single finite-power step', () => {
    const interval = rampInterval('0:10', '50%', '70%');

    expect(interval.steps).toEqual([{duration: 10, power: 0.5}]);
});

test('a bike ramp shorter than one step plays a single step of its full duration', () => {
    const interval = rampInterval('0:05', '50%', '70%');

    expect(interval.duration).toBe(5);
    expect(interval.steps).toEqual([{duration: 5, power: 0.5}]);
});

test('bike ramp steps match the ZWO importer ramp conversion', () => {
    const interval = rampInterval('0:45', '50%', '70%');
    const imported = zwo.readToInterval(`<workout_file><name>Ramp</name><workout>
        <Warmup Duration="45" PowerLow="0.5" PowerHigh="0.7"/>
    </workout></workout_file>`).intervals[0];

    const targets = (steps) => steps.map(({duration, power}) => ({duration, power}));
    expect(targets(interval.steps)).toEqual(targets(imported.steps));
    expect(targets(interval.steps)).toEqual([
        {duration: 10, power: 0.5},
        {duration: 10, power: 0.57},
        {duration: 10, power: 0.63},
        {duration: 15, power: 0.7},
    ]);
});
