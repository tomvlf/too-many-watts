/**
 * Historical workout-storage placeholder with a simulated database. Its only assertion is 1 equals
 * 1, so it does not prove import/storage behavior. See library.test.js and zwo.test.js for active
 * recipe/parser checks, and the platform tests for visible import failure handling.
 */

/**
 * @jest-environment jsdom
 */


import indexedDB from 'fake-indexeddb';

window.indexedDB = indexedDB;

describe('Workouts', () => {

    global.console = {
        log: jest.fn(),
        error: console.error,
        warn: console.warn,
    };

    test('placeholder', async () => {
        expect(1).toBe(1);
    });
});
