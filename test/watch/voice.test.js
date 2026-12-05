/**
 * Spoken-cue wording for the ride sound module: paces read as words ("5 minutes 12 per
 * kilometre") because speech synthesis reads digits and colons poorly, and every missing
 * value stays silent instead of being spoken as a zero.
 */

/** @jest-environment jsdom */
jest.mock('../../src/db.js', () => ({db: {}}));
jest.mock('../../src/coaching/service.js', () => ({
    coachingData: () => ({profile: null}),
    coachingService: () => ({}),
}));

import { spokenPace, spokenSplit, spokenTarget } from '../../src/sound.js';

test('spoken pace reads seconds per kilometre as words', () => {
    expect(spokenPace(312)).toBe('5 minutes 12 per kilometre');
    expect(spokenPace(60)).toBe('1 minute 0 per kilometre');
    expect(spokenPace(300, 'imperial')).toBe('5 minutes 0 per mile');
    expect(spokenPace(0)).toBe(null);
    expect(spokenPace(null)).toBe(null);
    expect(spokenPace(-5)).toBe(null);
});

test('spoken split and target cues stay silent without data', () => {
    expect(spokenSplit(312)).toBe('Split 5 minutes 12 per kilometre');
    expect(spokenSplit(0)).toBe(null);
    expect(spokenTarget({run: true, pace: 312})).toBe('Next 5 minutes 12 per kilometre');
    expect(spokenTarget({run: true, pace: null})).toBe(null);
    expect(spokenTarget({run: false, watts: 250})).toBe('Next 250 watts');
    expect(spokenTarget({run: false, watts: 0})).toBe(null);
    expect(spokenTarget({run: false, watts: undefined})).toBe(null);
});
