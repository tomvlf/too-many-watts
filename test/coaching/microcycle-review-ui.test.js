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

    test('supports repeatable day rules and removes extra rows', async () => {
        const {panel} = await setup();
        try {
            const form = panel.querySelector('[data-microcycle-disruptions]');
            expect(form).not.toBeNull();
            const add = panel.querySelector('[data-microcycle-add-row]');
            panel.click({target: add});
            expect(panel.querySelectorAll('[data-microcycle-row]').length).toBe(2);
            const remove = panel.querySelectorAll('[data-microcycle-remove-row]')[1];
            panel.click({target: remove});
            expect(panel.querySelectorAll('[data-microcycle-row]').length).toBe(1);
        } finally { panel.remove(); }
    });

    test('quick chips add a preset day row and open the constraints details', async () => {
        const {panel} = await setup();
        try {
            const details = panel.querySelector('[data-microcycle-details]');
            expect(details.open).toBe(false);
            expect(panel.querySelectorAll('[data-microcycle-row]').length).toBe(1);
            panel.click({target: panel.querySelector('[data-microcycle-chip=day-off]')});
            let rows = panel.querySelectorAll('[data-microcycle-row]');
            expect(rows.length).toBe(2);
            expect(rows[1].querySelector('[name=availability]').value).toBe('unavailable');
            expect(details.open).toBe(true);
            expect(document.activeElement).toBe(rows[1].querySelector('[name=dayDate]'));
            panel.click({target: panel.querySelector('[data-microcycle-chip=indoor]')});
            rows = panel.querySelectorAll('[data-microcycle-row]');
            expect(rows[2].querySelector('[name=environment]').value).toBe('indoor');
            panel.click({target: panel.querySelector('[data-microcycle-chip=short]')});
            rows = panel.querySelectorAll('[data-microcycle-row]');
            expect(rows.length).toBe(4);
            expect(document.activeElement).toBe(rows[3].querySelector('[name=maxMinutes]'));
        } finally { panel.remove(); }
    });

    test('keeps repeatable review controls usable in a 320-pixel mobile viewport', async () => {
        window.innerWidth = 320;
        document.body.classList.add('mobile-app');
        const {panel} = await setup();
        try {
            const form = panel.querySelector('[data-microcycle-disruptions]');
            expect(form).not.toBeNull();
            const row = panel.querySelector('[data-microcycle-row]');
            expect(row.querySelectorAll('input, select, button').length).toBeGreaterThanOrEqual(5);
            expect([...row.querySelectorAll('input, select')].every(field =>
                field.getAttribute('aria-label') || field.closest('label'))).toBe(true);
            expect(panel.querySelector('[data-microcycle-accept]') || panel.querySelector('[data-coach=microcycle-review]'))
                .not.toBeNull();
        } finally {
            document.body.classList.remove('mobile-app');
            window.innerWidth = 1024;
            panel.remove();
        }
    });

    test('links AME validation errors to the relevant field', async () => {
        const {panel} = await setup();
        try {
            await panel.click({target: panel.querySelector('[data-microcycle-add-row]')});
            const rows = [...panel.querySelectorAll('[data-microcycle-row]')];
            rows[0].querySelector('[name=dayDate]').value = '2026-01-02';
            rows[1].querySelector('[name=dayDate]').value = '2026-01-02';
            await panel.click({target: panel.querySelector('[data-coach=microcycle-review]')});
            expect(panel.querySelector('[data-microcycle-form-error]').hidden).toBe(false);
            expect(panel.querySelector('[name=dayDate][aria-invalid="true"]')).not.toBeNull();
            expect(document.activeElement).toBe(panel.querySelector('[name=dayDate][aria-invalid="true"]'));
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
        expect(microcycleReviewView(null, {startDate: '2026-01-01', endDate: '2026-01-07'}))
            .toContain('A day that changed');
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
            panel.querySelector('[data-microcycle-row] [name=dayDate]').value = '2026-01-03';
            panel.querySelector('[data-microcycle-row] [name=availability]').value = 'unavailable';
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
