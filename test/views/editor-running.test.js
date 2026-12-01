/**
 * Running workout authoring keeps the player's existing timed-step shape, while translating
 * pace-first input into threshold-speed fractions and stripping all cycling controls from ZWO.
 */
/** @jest-environment jsdom */

import { db } from '../../src/db.js';
import { models } from '../../src/models/models.js';
import { zwo } from '../../src/workouts/zwo.js';
import { decodeRunTarget, Editor, WorkoutEditor } from '../../src/views/editor.js';

const fixture = () => {
    const editor = document.createElement('workout-editor');
    editor.innerHTML = `<div class="editor-cont"><form>
        <select class="editor--sport"><option value="bike">Cycling</option><option value="run">Running</option></select>
        <div class="editor--form--group"><input class="editor--threshold-pace"></div>
        <input class="editor--name"><input class="editor--author"><input class="editor--category">
        <textarea class="editor--description"></textarea>
        <div class="editor--body"></div>
        <span class="editor--add"></span><span class="editor--remove"></span>
        <span class="editor--save"></span><span class="editor--download"></span>
        <span class="editor--target-label">Power</span><p class="editor--status"></p>
    </form></div>`;
    document.body.append(editor);
    return editor;
};

test('absolute run pace and percentage targets decode into threshold-speed fractions', () => {
    const original = db.measurement;
    db.measurement = 'metric';
    try {
        expect(decodeRunTarget('5:00', 300)).toBe(1);
        expect(decodeRunTarget('4:30', 300)).toBeCloseTo(300 / 270, 5);
        expect(decodeRunTarget('80%', null)).toBe(.8);
        expect(() => decodeRunTarget('5:00', null)).toThrow('threshold pace');
    } finally {
        db.measurement = original;
    }
});

test('running editor exports a sportType run ZWO without cycling fields', () => {
    const editor = Editor();
    editor.setSport('run');
    editor.setThresholdPace(300);
    editor.setName('Custom intervals');
    const [row] = editor.add();
    row.setDuration('5:00');
    row.setPowerFraction(.98);
    row.setRamp('90%');
    row.setSlope('2%');
    row.setCadence('180');
    const workout = editor.save();
    const parsed = zwo.readToInterval(editor.format());

    expect(workout.meta.sportType).toBe('run');
    expect(parsed.meta.sportType).toBe('run');
    expect(parsed.intervals).toEqual([{duration: 300, steps: [{duration: 300, power: .98}]}]);
    expect(editor.format()).not.toMatch(/Slope=|Cadence=|Ramp=|Warmup|Cooldown/);
});

test('run mode exposes pace fields and save writes the workout into the local library', async () => {
    const original = db.workouts;
    db.workouts = [];
    const save = jest.spyOn(models.workouts, 'save').mockResolvedValue();
    const editor = fixture();
    try {
        expect(editor).toBeInstanceOf(WorkoutEditor);
        editor.editor.setThresholdPace(300);
        editor.$sport.value = 'run';
        editor.$sport.dispatchEvent(new Event('change'));
        expect(editor.dataset.sport).toBe('run');
        expect(editor.querySelector('.editor--threshold-pace').closest('.editor--form--group').hidden).toBe(false);
        expect(editor.querySelector('.editor--target-label').textContent).toBe('Pace / effort');

        editor.$threshold.value = '5:00';
        editor.$threshold.dispatchEvent(new Event('input'));
        const target = editor.querySelector('.editor--body .power');
        target.value = '4:30';
        target.dispatchEvent(new Event('input', {bubbles: true}));
        expect(target.validationMessage).toBe('');

        await editor.save();
        expect(save).toHaveBeenCalledTimes(1);
        expect(db.workouts).toHaveLength(1);
        expect(db.workouts[0].meta.sportType).toBe('run');
        expect(db.workouts[0].intervals[0].steps[0].power).toBeCloseTo(300 / 270, 5);
        expect(editor.querySelector('.editor--status').textContent).toContain('saved');
    } finally {
        editor.remove();
        save.mockRestore();
        db.workouts = original;
    }
});

test('run-mode UI rejects an absolute pace until a threshold pace is supplied', () => {
    const editor = fixture();
    try {
        editor.$sport.value = 'run';
        editor.$sport.dispatchEvent(new Event('change'));
        const target = editor.querySelector('.editor--body .power');
        target.value = '5:00';
        target.dispatchEvent(new Event('input', {bubbles: true}));
        expect(target.validationMessage).toContain('threshold pace');
        editor.validate(jest.fn());
        expect(editor.querySelector('.editor--status').getAttribute('role')).toBe('alert');
    } finally {
        editor.remove();
    }
});
