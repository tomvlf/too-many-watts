/**
 * Checks one-second power averaging through the event bus. Fake timers advance the test clock
 * immediately, allowing exact sample windows, stops and restarts to be checked without waiting in
 * real time. The test db object is live in-memory state, not a persistent database.
 */

/**
 * @jest-environment jsdom
 */

import { xf } from '../../src/functions.js';
import { models, DEFAULT_TILE_LAYER_URL } from '../../src/models/models.js';

// Date.now = jest.fn(() => endTime);

describe('power1s', () => {
    const db = {
        power: 0,
        power1s: 0,
    };

    xf.create(db);

    xf.reg('power', (x, db) => db.power = x);
    xf.reg('power1s', (power, db) => db.power1s = power);

    const power1s = new models.PropInterval({
        prop: 'db:power',
        effect: 'power1s',
        interval: 1000,
    });

    jest.useFakeTimers();

    test('test 180', () => {
        // first tick
        xf.dispatch('power', 180);
        jest.advanceTimersByTime(250);
        expect(models.power1s.state).toBe(0);
        expect(models.power1s.accumulator).toBe(180);
        expect(models.power1s.count).toBe(1);

        xf.dispatch('power', 180);
        jest.advanceTimersByTime(250);
        expect(models.power1s.state).toBe(0);
        expect(models.power1s.accumulator).toBe(2*180);
        expect(models.power1s.count).toBe(2*1);

        xf.dispatch('power', 180);
        jest.advanceTimersByTime(250);
        expect(models.power1s.state).toBe(0);
        expect(models.power1s.accumulator).toBe(3*180);
        expect(models.power1s.count).toBe(3*1);

        xf.dispatch('power', 180);
        jest.advanceTimersByTime(250);
        models.power1s.onInterval();
        expect(models.power1s.state).toBe(180);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(0);
        expect(db.power1s).toBe(180);

        // second tick
        xf.dispatch('power', 100);
        jest.advanceTimersByTime(500);
        expect(models.power1s.state).toBe(180);
        expect(models.power1s.accumulator).toBe(100);
        expect(models.power1s.count).toBe(1);
        expect(db.power1s).toBe(180);

        xf.dispatch('power', 100);
        jest.advanceTimersByTime(500);
        models.power1s.onInterval();
        expect(models.power1s.state).toBe(100);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(0);
        expect(db.power1s).toBe(100);
    });

    test('stop', () => {
        // third tick
        xf.dispatch('power', 0);
        jest.advanceTimersByTime(500);
        expect(models.power1s.state).toBe(100);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(1);

        xf.dispatch('power', 0);
        jest.advanceTimersByTime(500);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(2);
        models.power1s.onInterval();
        expect(models.power1s.state).toBe(0);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(0);
        expect(db.power1s).toBe(0);
    });

    test('start again', () => {
        // third tick
        xf.dispatch('power', 180);
        jest.advanceTimersByTime(500);
        expect(models.power1s.state).toBe(0);
        expect(models.power1s.accumulator).toBe(180);
        expect(models.power1s.count).toBe(1);

        xf.dispatch('power', 180);
        jest.advanceTimersByTime(500);
        expect(models.power1s.accumulator).toBe(2*180);
        expect(models.power1s.count).toBe(2);
        models.power1s.onInterval();
        expect(models.power1s.state).toBe(180);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(0);
        expect(db.power1s).toBe(180);
    });

    test('stop mid interval', () => {
        // fourth tick
        xf.dispatch('power', 180);
        jest.advanceTimersByTime(250);
        expect(models.power1s.state).toBe(180);
        expect(models.power1s.accumulator).toBe(180);
        expect(models.power1s.count).toBe(1);

        xf.dispatch('power', 180);
        jest.advanceTimersByTime(250);
        expect(models.power1s.state).toBe(180);
        expect(models.power1s.accumulator).toBe(2*180);
        expect(models.power1s.count).toBe(2);

        xf.dispatch('power', 0);
        jest.advanceTimersByTime(250);
        expect(models.power1s.state).toBe(180);
        expect(models.power1s.accumulator).toBe(2*180);
        expect(models.power1s.count).toBe(3);

        xf.dispatch('power', 0);
        jest.advanceTimersByTime(250);
        expect(models.power1s.state).toBe(180);
        expect(models.power1s.accumulator).toBe(2*180);
        expect(models.power1s.count).toBe(4);
        models.power1s.onInterval();
        expect(models.power1s.state).toBe(90);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(0);
        expect(db.power1s).toBe(90);

        // fifth tick
        xf.dispatch('power', 0);
        jest.advanceTimersByTime(500);
        expect(models.power1s.state).toBe(90);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(1);

        xf.dispatch('power', 0);
        jest.advanceTimersByTime(500);
        expect(models.power1s.state).toBe(90);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(2);
        models.power1s.onInterval();
        expect(models.power1s.state).toBe(0);
        expect(models.power1s.accumulator).toBe(0);
        expect(models.power1s.count).toBe(0);
        expect(db.power1s).toBe(0);
    });
});


describe('colorScheme', () => {
    test('accepts only the scheme ids that schemes.css implements and rejects others', () => {
        expect(models.colorScheme.values).toEqual(['brand', 'slate', 'charcoal', 'dusk', 'paper', 'sage', 'volt', 'graphite', 'plum']);
        expect(models.colorScheme.default).toBe('brand');

        expect(models.colorScheme.set('plum')).toBe('plum');
        expect(models.colorScheme.set('neon')).toBe('brand');
        expect(models.colorScheme.set('')).toBe('brand');
    });
});

describe('maps', () => {
    beforeEach(() => window.localStorage.clear());

    test('defaults to interactive off with the OpenStreetMap standard tile URL', () => {
        expect(models.maps.default).toEqual({interactive: false, tileLayerUrl: DEFAULT_TILE_LAYER_URL});
        expect(models.maps.set({interactive: true, tileLayerUrl: 'https://tiles.example/{z}/{x}/{y}.png'}))
            .toEqual({interactive: true, tileLayerUrl: 'https://tiles.example/{z}/{x}/{y}.png'});
        expect(models.maps.set('nope')).toEqual({interactive: false, tileLayerUrl: DEFAULT_TILE_LAYER_URL});
        expect(models.maps.set({interactive: 'yes', tileLayerUrl: ''})).toEqual({interactive: false, tileLayerUrl: DEFAULT_TILE_LAYER_URL});
    });

    test('parses stored JSON and falls back to off on malformed text', () => {
        window.localStorage.setItem('maps', JSON.stringify({interactive: true, tileLayerUrl: 'https://t/{z}'}));
        expect(models.maps.restore()).toEqual({interactive: true, tileLayerUrl: 'https://t/{z}'});
        window.localStorage.setItem('maps', '{broken');
        expect(models.maps.restore()).toEqual({interactive: false, tileLayerUrl: DEFAULT_TILE_LAYER_URL});
        window.localStorage.setItem('maps', JSON.stringify({interactive: true, tileLayerUrl: 'https://t/{z}', extra: 1}));
        expect(models.maps.restore()).toEqual({interactive: true, tileLayerUrl: 'https://t/{z}'});
    });

    test('persists through backup/restore as one JSON string', () => {
        models.maps.backup({interactive: true, tileLayerUrl: 'https://t/{z}'});
        const stored = window.localStorage.getItem('maps');
        expect(typeof stored).toBe('string');
        expect(JSON.parse(stored)).toEqual({interactive: true, tileLayerUrl: 'https://t/{z}'});
        expect(models.maps.restore()).toEqual({interactive: true, tileLayerUrl: 'https://t/{z}'});
    });
});
