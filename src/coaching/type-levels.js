/*
 * Per-family progression levels calibrated from the athlete's own history — the
 * Cyclotron levels.ts idea in TMW's Coach vocabulary. One level 1..10 per workout
 * family is replayed from completed sessions every time (nothing to store or
 * migrate), including rides outside any plan: a family's level moves toward the
 * difficulty actually ridden, rises faster for the first sessions of a family,
 * falls on failed sessions and decays slowly when a family is left untrained.
 *
 * Pure functions over session records; joining activities, outcomes and feedback
 * into those records is the caller's job, so the calibration itself stays
 * testable without the event bus or storage.
 */

import { FAMILIES, } from './workouts.js';
import { RUN_FAMILIES, } from './running.js';

/** A new athlete's starting level per family, keyed like FAMILIES. */
const START_CYCLING = {
    endurance: 5,
    recovery: 5,
    durability: 4,
    threshold: 3,
    aerobic: 3,
    sprint: 3,
};
const START_RUNNING = {
    endurance: 5,
    recovery: 5,
    durability: 4,
    threshold: 3,
    aerobic: 3,
    sprint: 3,
};

/** A completed session moves the level this fraction of the way toward its difficulty. */
export const STEP = 0.6;
/** The first sessions of a family move the level all the way: the starting levels are guesses. */
export const CALIBRATION_SESSIONS = 3;
/** A failed session lowers the level by this much (less when it was clearly too hard). */
export const FAIL_STEP_NEAR = 0.5;
export const FAIL_STEP_FAR = 0.3;
/** Levels decay when a family is untrained: after a grace period, per day, capped. */
export const DECAY_AFTER_DAYS = 14;
export const DECAY_PER_DAY = 0.02;
export const DECAY_MAX = 2;
export const LEVEL_MAX = 10;

/** Feedback bonus on a session's difficulty: easy means the athlete can go higher. */
const FEEDBACK_BONUS = {easy: 1, right: 0.2, hard: -0.2, none: 0.1};
/** "Easy" on a session near the level counts from the level, so easy picks still move it. */
const EASY_NEAR = 1;

const daysBetween = (from, to) =>
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/**
 * Where a new athlete starts in a family. Fitness (CTL) above 30 lifts every start by
 * up to 3 levels (CTL 75), so a fit athlete new to the app is not offered beginner work.
 */
export function startLevel(family, ctl = 0, sport = 'cycling') {
    const starts = sport === 'running' ? START_RUNNING : START_CYCLING;
    const base = starts[family] ?? (familySpecHard(family, sport) ? 3 : 4);
    return base + Math.min(3, Math.max(0, (ctl - 30) / 15));
}

function familySpecHard(family, sport) {
    const spec = (sport === 'running' ? RUN_FAMILIES : FAMILIES)[family];
    return spec?.hard === true;
}

/**
 * Calibrate one level per family from the session history.
 *
 * @param {Array<{day: string, family: string, difficulty?: number, seconds?: number,
 *   failed?: boolean, feedback?: 'easy'|'right'|'hard'}>} sessions oldest-first order is
 *   not required; sessions are sorted by day. Difficulty is the session's progression
 *   level as ridden; sessions without one are skipped.
 * @param {object} args asOf 'YYYY-MM-DD' today; ctl current fitness for the starting
 *   levels; sport selects the family set, cycling by default.
 * @returns {Record<string, number>} one level per family, rounded to one decimal
 */
export function progressionLevels(sessions, {asOf, ctl = 0, sport = 'cycling'} = {}) {
    const families = Object.keys(sport === 'running' ? RUN_FAMILIES : FAMILIES);
    const levels = Object.fromEntries(families.map(family => [family, startLevel(family, ctl, sport)]));
    const last = {};
    const count = {};

    const decay = (family, to) => {
        const from = last[family];
        if(from == null) return;
        const idle = daysBetween(from, to) - DECAY_AFTER_DAYS;
        if(idle <= 0) return;
        // Never below where a new athlete starts: a long break makes the athlete new to the
        // family, not worse than new.
        const floor = Math.min(levels[family], startLevel(family, ctl, sport));
        levels[family] = Math.max(floor, levels[family] - Math.min(DECAY_MAX, idle * DECAY_PER_DAY));
    };

    const sorted = [...(Array.isArray(sessions) ? sessions : [])]
        .sort((a, b) => String(a.day).localeCompare(String(b.day)));

    for(const session of sorted) {
        if(!families.includes(session.family)) continue;
        if(session.difficulty == null || !(session.seconds > 0)) continue;

        decay(session.family, session.day);
        const level = levels[session.family];

        if(session.failed) {
            levels[session.family] = Math.max(1,
                level - (session.difficulty <= level ? FAIL_STEP_NEAR : FAIL_STEP_FAR));
        } else {
            const feedback = FEEDBACK_BONUS[session.feedback] != null ? session.feedback : 'none';
            const bonus = FEEDBACK_BONUS[feedback];
            // An easy session near the level counts from the level, or easy picks never move it.
            const base = (feedback === 'easy' && session.difficulty >= level - EASY_NEAR)
                ? Math.max(level, session.difficulty)
                : session.difficulty;
            const target = base + bonus;
            const step = (count[session.family] ?? 0) < CALIBRATION_SESSIONS ? 1 : STEP;
            if(target > level) {
                levels[session.family] = Math.min(LEVEL_MAX, level + (target - level) * step);
            }
        }

        count[session.family] = (count[session.family] ?? 0) + 1;
        last[session.family] = session.day;
    }

    for(const family of families) {
        decay(family, asOf);
        levels[family] = Math.round(levels[family] * 10) / 10;
    }
    return levels;
}
