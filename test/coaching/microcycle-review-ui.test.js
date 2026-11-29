/** Exercises Phase 4/5 review controls, today guidance and XSS-safe summaries. */

/** @jest-environment jsdom */

import { IDBFactory } from 'fake-indexeddb';
import { initializeCoaching } from '../../src/coaching/service.js';
import { CoachingPanel } from '../../src/views/coaching-panel.js';
import '../../src/views/microcycle-review.js';
import {
    todayRecommendationView,
    microcycleForecastView,
    microcycleHistoryView,
    microcycleReviewView,
} from '../../src/views/microcycle-review.js';
import { formatMicrocycleDate, formatMicrocycleTimestamp, formatMicrocycleNumber,
    formatMicrocycleMinutes, microcycleMessage } from '../../src/coaching/microcycle-format.js';
import { profile, goal, start, timestamp, history } from './fixtures.js';

async function setup() {
    const service = await initializeCoaching(new IDBFactory());
    service.clock = () => timestamp;
    if(!service.data.profile) {
        await service.configure(profile, goal);
        await service.importActivities(history().map(activity => activity.original));
        await service.generate(start);
    }
    const panel = new CoachingPanel();
    document.body.append(panel);
    return {service, panel};
}

describe('Adaptive Microcycle Engine review UI', () => {
    test('formats AME dates, numbers and durations safely', () => {
        expect(formatMicrocycleDate('2026-02-30')).toBe('Unknown date');
        expect(formatMicrocycleDate('2026-01-01', 'en-US', 'UTC')).toMatch(/Jan/);
        expect(formatMicrocycleTimestamp('invalid')).toBe('Unknown time');
        expect(formatMicrocycleNumber(12.5, 1, 'en-US')).toBe('12.5');
        expect(formatMicrocycleMinutes(5400, 'en-US')).toBe('90 min');
        expect(microcycleMessage('coachReview')).toBe('Adapt your next 7 days');
        expect(microcycleMessage('missing-key')).toBe('');
    });

    test('lists planned sessions and offers per-session options', async () => {
        const {panel} = await setup();
        try {
            const sessions = panel.querySelectorAll('[data-microcycle-session]');
            expect(sessions.length).toBeGreaterThanOrEqual(2);
            expect(panel.querySelector('[data-microcycle-options]')).toBeNull();
            panel.click({target: sessions[0]});
            const options = panel.querySelector('[data-microcycle-options]');
            expect(options).not.toBeNull();
            expect([...options.querySelectorAll('[data-microcycle-option]')].length).toBe(6);
            expect(document.activeElement).toBe(options.querySelector('[data-microcycle-options-title]'));
            panel.click({target: options.querySelector('[data-microcycle-option=skip]')});
            expect(panel.querySelector('.microcycle-session-badge')?.textContent).toContain('Skipped');
            panel.click({target: panel.querySelector('[data-microcycle-back]')});
            expect(panel.querySelector('[data-microcycle-options]')).toBeNull();
            expect(panel.querySelector('.microcycle-session-badge')?.textContent).toContain('Skipped');
        } finally { panel.remove(); }
    });

    test('per-session time limit and note apply to the pending day', async () => {
        const {panel} = await setup();
        try {
            panel.click({target: panel.querySelector('[data-microcycle-session]')});
            const options = panel.querySelector('[data-microcycle-options]');
            options.querySelector('[name=maxMinutes]').value = '45';
            options.querySelector('[name=dayNote]').value = 'late meeting';
            await panel.click({target: options.querySelector('[data-microcycle-option=apply]')});
            const badge = panel.querySelector('.microcycle-session-badge');
            expect(badge?.textContent).toContain('Max 45 min');
            expect(badge?.textContent).toContain('Note');
            panel.click({target: panel.querySelector('[data-microcycle-option=clear]')});
            expect(panel.querySelector('.microcycle-session-badge')).toBeNull();
        } finally { panel.remove(); }
    });

    test('keeps the session picker usable in a 320-pixel mobile viewport', async () => {
        window.innerWidth = 320;
        document.body.classList.add('mobile-app');
        const {panel} = await setup();
        try {
            const sessions = panel.querySelectorAll('[data-microcycle-session]');
            expect(sessions.length).toBeGreaterThanOrEqual(2);
            expect([...sessions].every(button => button.textContent.trim().length > 0)).toBe(true);
            panel.click({target: sessions[0]});
            const options = panel.querySelector('[data-microcycle-options]');
            expect(options).not.toBeNull();
            expect([...options.querySelectorAll('button')].length).toBeGreaterThanOrEqual(5);
            expect([...options.querySelectorAll('input')].every(field =>
                field.getAttribute('aria-label') || field.closest('label'))).toBe(true);
            expect(panel.querySelector('[data-coach=microcycle-review]')).not.toBeNull();
        } finally {
            document.body.classList.remove('mobile-app');
            window.innerWidth = 1024;
            panel.remove();
        }
    });

    test('links option validation errors to the max minutes field', async () => {
        const {panel} = await setup();
        try {
            panel.click({target: panel.querySelector('[data-microcycle-session]')});
            const options = panel.querySelector('[data-microcycle-options]');
            options.querySelector('[name=maxMinutes]').value = '5000';
            await panel.click({target: options.querySelector('[data-microcycle-option=apply]')});
            expect(panel.querySelector('[data-microcycle-form-error]').hidden).toBe(false);
            expect(panel.querySelector('[name=maxMinutes][aria-invalid="true"]')).not.toBeNull();
            expect(document.activeElement).toBe(panel.querySelector('[name=maxMinutes][aria-invalid="true"]'));
        } finally { panel.remove(); }
    });

    test('renders direct view helpers for recommendation, forecast and history', () => {
        expect(todayRecommendationView(null)).toBe('');
        expect(todayRecommendationView({
            status: 'review',
            title: '<b>Today</b>',
            reason: '<img src=x>',
            session: {family: 'threshold', duration: 2700, expectedRpe: 7},
        })).not.toContain('<b>');
        const rest = todayRecommendationView({
            status: 'rest',
            title: 'Recovery and rest today',
            reason: 'Keep today easy.',
            canTrainNow: true,
        });
        expect(rest).toContain('Feeling like riding today?');
        expect(rest).toContain('data-action="train-now"');
        expect(rest).toContain('data-rest-day="true"');

        const forecast = microcycleForecastView({
            current: {sessions: [{
                workoutId: 'a', date: '2026-01-01', role: 'quality', duration: 3600,
                scheduledLoad: 60, status: 'scheduled',
            }]},
            candidate: {sessions: [{
                workoutId: 'a', date: '2026-01-01', role: 'recovery', duration: 1800,
                scheduledLoad: 15, status: 'scheduled',
            }]},
        });
        expect(forecast).toContain('Current vs adjusted');

        expect(microcycleHistoryView({revisions: []})).toBe('');
        expect(microcycleHistoryView({revisions: [{
            id: 'plan', revision: 2, sourceSnapshot: 'state-2',
            adaptations: [{
                previousRevision: 1, newRevision: 2, trigger: 'feedback',
                timestamp: '2026-01-02T10:00:00Z', reasoning: 'Evidence review',
                observations: {microcycleReview: {kind: 'weekly', reason: 'Seven days passed.'}},
                changes: [{action: 'modified', previous: {duration: 3600}, current: {duration: 2700}}],
                validationWarnings: [],
            }],
        }]})).toContain('Applied adjustments');
        const pickerPlan = {workouts: [
            {id: 'w1', date: '2026-01-03', family: 'endurance', duration: 3600, expectedRpe: 4, status: 'scheduled'},
            {id: 'w2', date: '2026-01-05', family: 'tempo', duration: 2700, expectedRpe: 7, status: 'scheduled'},
            {id: 'w3', date: '2026-01-06', family: 'rest', duration: 1800, expectedRpe: 2, status: 'completed'},
        ]};
        const pickerUi = {pending: {unavailableDates: ['2026-01-03'], maxMinutesByDate: {}, environmentByDate: {}, notesByDate: {}, note: ''},
            selectedId: null, today: '2026-01-01'};
        const picker = microcycleReviewView(null, pickerPlan, pickerUi);
        expect(picker).toContain('Adjust my next 7 days');
        expect(picker).toContain('data-microcycle-session="w1"');
        expect(picker).toContain('data-microcycle-session="w2"');
        expect(picker).not.toContain('data-microcycle-session="w3"');
        expect(picker).toContain('Skipped');
        const withOptions = microcycleReviewView(null, pickerPlan, {...pickerUi, selectedId: 'w2'});
        expect(withOptions).toContain('data-microcycle-options');
        expect(withOptions).toContain('Options for');
        expect(withOptions).toContain('Skip this session');
        expect(microcycleReviewView({
            reasoning: '<b>Review</b>',
            source: {revision: 2},
            window: {startDate: '2026-01-01', endDate: '2026-01-07'},
            changes: [],
            current: {sessions: []},
            candidate: {sessions: []},
        })).not.toContain('<b>');
    });

    test('shows today guidance and review/dismiss remains side-effect free', async () => {
        const {service, panel} = await setup();
        const before = JSON.stringify(service.data);
        try {
            expect(panel.querySelector('[data-today-recommendation]')).not.toBeNull();
            expect(panel.textContent).toContain('Evidence snapshot:');
            await panel.click({target: panel.querySelector('[data-coach=microcycle-review]')});
            expect(panel.textContent).toContain('Your adjusted week');
            expect(JSON.stringify(service.data)).toBe(before);
            await panel.click({target: panel.querySelector('[data-coach=microcycle-dismiss]')});
            expect(JSON.stringify(service.data)).toBe(before);
        } finally { panel.remove(); }
    });

    test('accept saves a reviewed candidate', async () => {
        const {service, panel} = await setup();
        try {
            panel.click({target: panel.querySelector('[data-microcycle-session]')});
            await panel.click({target: panel.querySelector('[data-microcycle-option=skip]')});
            await panel.click({target: panel.querySelector('[data-coach=microcycle-review]')});
            const revision = service.data.plan.revision;
            await panel.click({target: panel.querySelector('[data-coach=microcycle-accept]')});
            expect(service.data.plan.revision).toBe(revision + 1);
            expect(panel.textContent).toContain('Week adjusted and saved');
        } finally { panel.remove(); }
    });

    test('escapes summary and candidate values', () => {
        const panel = new CoachingPanel();
        panel.microcycleReview = {reasoning: '<img src=x onerror=alert(1)>', source: {revision: 1},
            window: {startDate: '2026-01-01', endDate: '2026-01-07'}, changes: [{action: 'added',
                workoutId: 'x', previous: null, current: {date: '2026-01-02', family: '<script>', duration: 3600}}],
            current: {sessions: []}, candidate: {sessions: []}, validationWarnings: []};
        document.body.append(panel);
        try {
            expect(panel.querySelector('[data-microcycle-review] img')).toBeNull();
            expect(panel.querySelector('[data-microcycle-review] script')).toBeNull();
        } finally { panel.remove(); }
    });
});
