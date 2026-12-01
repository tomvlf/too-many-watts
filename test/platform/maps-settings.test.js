/**
 * @jest-environment jsdom
 *
 * The maps settings handler in src/db.js: `ui:maps-settings-set` merges valid fields into
 * db.maps and persists them through the maps model. The tile URL is stored as entered — the
 * https-only check happens at the network boundary in src/views/interactive-map.js, so a stored
 * value can never itself trigger a request.
 */
import { xf } from '../../src/functions.js';
import { db } from '../../src/db.js';
import { UI_EVENTS } from '../../src/state/events.js';

jest.mock('../../src/sound.js', () => ({Sound: jest.fn()}));
jest.mock('../../src/storage/idb.js', () => ({idb: {}}));
jest.mock('../../src/models/intervals.js', () => ({__esModule: true, default: {}}));
jest.mock('../../src/storage/ride-sync.js', () => ({syncRecordedRides: jest.fn()}));
jest.mock('../../src/coaching/service.js', () => ({
    coachingService: jest.fn(() => ({data: {}})),
    initializeCoaching: jest.fn(),
}));

describe('maps settings handler', () => {
    beforeEach(() => window.localStorage.clear());

    test('db starts with interactive maps off and the OpenStreetMap default tile URL', () => {
        expect(db.maps).toEqual({interactive: false, tileLayerUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'});
    });

    test('a full payload is accepted, applied to db and persisted', () => {
        xf.dispatch(UI_EVENTS.mapsSettingsSet, {interactive: true, tileLayerUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'});
        expect(db.maps).toEqual({interactive: true, tileLayerUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'});
        expect(JSON.parse(window.localStorage.getItem('maps'))).toEqual(db.maps);
    });

    test('a partial payload keeps the other field and invalid types are ignored', () => {
        xf.dispatch(UI_EVENTS.mapsSettingsSet, {interactive: true, tileLayerUrl: ''});
        xf.dispatch(UI_EVENTS.mapsSettingsSet, {tileLayerUrl: 'https://tiles.example/{z}/{x}/{y}.png'});
        expect(db.maps).toEqual({interactive: true, tileLayerUrl: 'https://tiles.example/{z}/{x}/{y}.png'});
        xf.dispatch(UI_EVENTS.mapsSettingsSet, {interactive: 'yes', tileLayerUrl: 42});
        expect(db.maps).toEqual({interactive: true, tileLayerUrl: 'https://tiles.example/{z}/{x}/{y}.png'});
    });

    test('an overlong tile URL is truncated to the model limit', () => {
        xf.dispatch(UI_EVENTS.mapsSettingsSet, {tileLayerUrl: `https://x.example/${'a'.repeat(600)}`});
        expect(db.maps.tileLayerUrl.length).toBeLessThanOrEqual(512);
    });
});
