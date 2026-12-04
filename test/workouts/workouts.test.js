/**
 * Workout-library persistence: a parsed user workout is saved to IndexedDB with a stable id,
 * restored on the next load, and replaces a built-in entry that shares its id. The built-in
 * catalogue keeps stable builtin-<index> ids, so new recipes must be appended, not reordered.
 */

/**
 * @jest-environment jsdom
 */

import indexedDB from 'fake-indexeddb';

window.indexedDB = indexedDB;

import { idb } from '../../src/storage/idb.js';
import { MAIN_DB_VERSION } from '../../src/storage/migrations.js';
import { models } from '../../src/models/models.js';
import { workouts as builtinRecipes } from '../../src/workouts/workouts.js';

const sampleZwo = `<workout_file>
    <name>Test Ride</name>
    <description>round-trip sample</description>
    <workout>
        <intervals>
            <interval duration="60" power="0.75" cadence="90"/>
        </intervals>
    </workout>
</workout_file>`;

describe('Workouts', () => {

    global.console = {
        log: jest.fn(),
        error: console.error,
        warn: console.warn,
    };

    test('a parsed workout round-trips through IndexedDB and merges over the built-ins', async () => {
        await idb.start('too-many-watts-test-1', MAIN_DB_VERSION, ['workouts']);

        const list = await models.workouts.restore({});
        expect(list.length).toBe(builtinRecipes.length);

        const workout = models.workout.parse(sampleZwo, 'test.zwo');
        models.workouts.add(list, workout);
        await models.workouts.save(workout);

        expect(workout.id).toBeTruthy();
        const restored = await models.workouts.restore({});
        expect(restored.length).toBe(builtinRecipes.length + 1);
        expect(restored.find(w => w.id === workout.id).meta.name).toBe('Test Ride');
    });

    test('a stored workout with a built-in id replaces the built-in entry on restore', async () => {
        await idb.start('too-many-watts-test-2', MAIN_DB_VERSION, ['workouts']);

        const custom = models.workout.parse(sampleZwo, 'override.zwo');
        custom.id = 'builtin-0';
        await models.workouts.save(custom);

        const restored = await models.workouts.restore({});
        // Exactly one builtin-0 entry remains, and it is the stored override.
        expect(restored.filter(w => w.id === 'builtin-0')).toHaveLength(1);
        expect(restored.find(w => w.id === 'builtin-0').meta.name).toBe('Test Ride');
    });
});
