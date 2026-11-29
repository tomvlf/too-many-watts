/** Extends the Coach dashboard with today guidance, review controls, forecasts and revision history. */

import { CoachingPanel } from './coaching-panel.js';
import { coachingService } from '../coaching/service.js';
import { reviewMicrocycle, acceptMicrocycle } from '../coaching/microcycle-service.js';
import { microcycleChangeSummary, todayRecommendation } from '../coaching/microcycle-summary.js';
import { compareMicrocycleForecasts } from '../coaching/microcycle-forecast.js';
import { microcycleRevisionHistory } from '../coaching/microcycle-history.js';
import { microcycleReviewTrigger } from '../coaching/microcycle-triggers.js';
import { addDays, localDay } from '../coaching/domain.js';
import { formatMicrocycleTimestamp, formatMicrocycleDate, formatMicrocycleMinutes,
    formatMicrocycleNumber, microcycleMessage } from '../coaching/microcycle-format.js';
import { recordMicrocycleEvent } from '../coaching/microcycle-diagnostics.js';

/** Escape dynamic values before inserting them into Coach HTML. */
const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
    ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
const visibleText = value => {
    let text = String(value ?? '').replace(/\+/g, ' ');
    try { text = decodeURIComponent(text); } catch {}
    return text.replace(/%20/gi, ' ').replace(/%09/gi, ' ');
};
/** Format a duration in seconds as UI-safe whole minutes. */
const minutes = seconds => formatMicrocycleMinutes(seconds);
/** Empty pending per-day choices for the adapt-week session picker. */
const emptyPending = {unavailableDates: [], maxMinutesByDate: {}, environmentByDate: {}, notesByDate: {}, note: ''};
/** Scheduled plan sessions inside the next-7-days window, oldest first. */
const upcomingSessions = (plan, today) => (plan?.workouts || [])
    .filter(workout => workout.status === 'scheduled' &&
        (!today || (workout.date >= today && workout.date <= addDays(today, 6))))
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
/** Short badge summarizing the pending choices for one day. */
const pendingBadge = (pending, day) => {
    if(pending.unavailableDates.includes(day)) return microcycleMessage('badgeSkipped');
    const parts = [];
    if(pending.environmentByDate[day] === 'indoor') parts.push(microcycleMessage('badgeIndoor'));
    if(pending.environmentByDate[day] === 'outdoor') parts.push(microcycleMessage('badgeOutdoor'));
    if(pending.maxMinutesByDate[day] != null) parts.push(`${microcycleMessage('badgeMax')} ${pending.maxMinutesByDate[day]} min`);
    if(pending.notesByDate[day]) parts.push(microcycleMessage('badgeNote'));
    return parts.join(' · ');
};

/**
 * Render today's conservative Coach recommendation.
 *
 * @param {object|null} recommendation - Today recommendation data.
 * @returns {string} Safe HTML fragment.
 */
export function todayRecommendationView(recommendation) {
    if(!recommendation) return '';
    const session = recommendation.session;
    return `<section class="coach-card" data-today-recommendation><p class="eyebrow">Today</p><h3>${escape(visibleText(recommendation.title))}</h3>
        ${session ? `<p><strong>${escape(session.family)}</strong> · ${minutes(session.duration)} · Effort ${escape(session.expectedRpe ?? '—')}/10</p>` : ''}
        <p>${escape(visibleText(recommendation.reason))}</p>
        ${recommendation.snapshotDate ? `<p class="muted">Evidence snapshot: ${escape(formatMicrocycleDate(recommendation.snapshotDate))}</p>` : ''}
        ${recommendation.status === 'review' ? `<button type="button" class="secondary" data-coach="microcycle-review">${microcycleMessage('reviewBeforeTraining')}</button>` : ''}
        ${recommendation.status === 'rest' && recommendation.canTrainNow
            ? '<div class="button-row"><button type="button" data-action="train-now" data-rest-day="true">Feeling like riding today?</button></div>'
            : ''}</section>`;
}

/**
 * Render the transparent current-versus-candidate forecast comparison.
 *
 * @param {object} review - Reviewed microcycle proposal.
 * @returns {string} Safe HTML fragment.
 */
export function microcycleForecastView(review) {
    const forecast = compareMicrocycleForecasts(review.current, review.candidate);
    const rows = [['Sessions', 'sessions'], ['Training days', 'trainingDays'], ['Minutes', 'minutes'], ['Planned load', 'load'],
        ['Quality sessions', 'qualitySessions'], ['Recovery sessions', 'recoverySessions'], ['Longest session (min)', 'longestMinutes']];
    return `<section data-microcycle-forecast aria-labelledby="microcycle-forecast-title"><h4 id="microcycle-forecast-title">${microcycleMessage('forecastTitle')}</h4><p><strong>${escape(forecast.headline)}</strong></p>
        <dl aria-label="Current plan and candidate forecast">${rows.map(([label, key]) =>
            `<div><dt>${escape(label)}</dt><dd><span>${microcycleMessage('currentPlan')}: ${escape(formatMicrocycleNumber(forecast.current[key]))}</span> → <span>${microcycleMessage('candidatePlan')}: ${escape(formatMicrocycleNumber(forecast.candidate[key]))}</span></dd></div>`).join('')}</dl>
        <p class="muted">${escape(forecast.disclaimer)}</p></section>`;
}

/**
 * Render accepted microcycle revisions from the existing plan history.
 *
 * @param {object} data - Current Coach data containing immutable revisions.
 * @returns {string} Safe HTML fragment.
 */
export function microcycleHistoryView(data) {
    const history = microcycleRevisionHistory(data, 10);
    if(!history.length) return '';
    return `<details class="coach-card" data-microcycle-history><summary>${microcycleMessage('historyTitle')} <span class="muted">${history.length} ${microcycleMessage('historyApplied')}</span></summary>
        <p class="muted">Read-only audit trail. Historical revisions cannot be restored from here.</p>
        <ol>${history.map(item => `<li><details><summary>Revision ${escape(item.revision)} · ${escape(item.trigger)} · ${escape(formatMicrocycleTimestamp(item.timestamp))}</summary>
            <p><strong>${escape(item.summary.headline)}</strong> · ${escape(item.summary.detail)}</p>
            <p>${escape(item.reasoning)}</p><p class="muted">Snapshot ${escape(item.snapshotId)} · Load change ${escape(item.loadChange ?? 'unknown')} · ${escape(item.warningCount)} warning${item.warningCount === 1 ? '' : 's'}</p>
        </details></li>`).join('')}</ol></details>`;
}

/**
 * Render the adapt-week picker (planned sessions with per-session options) or a candidate proposal.
 *
 * @param {object|null} review - Review proposal or null for the session picker.
 * @param {object|null} plan - Active Coach plan used to list upcoming sessions.
 * @param {object|null} [ui] - Picker state: pending per-day choices, selected session id, today.
 * @returns {string} Safe HTML fragment.
 */
export function microcycleReviewView(review, plan = null, ui = null) {
    if(!review) {
        const pending = ui?.pending ?? emptyPending;
        const sessions = upcomingSessions(plan, ui?.today ?? null);
        const selected = sessions.find(workout => workout.id === ui?.selectedId) ?? null;
        const list = sessions.length ? `<ul class="microcycle-sessions">${sessions.map(workout => {
            const badge = pendingBadge(pending, workout.date);
            return `<li><button type="button" class="secondary microcycle-session" data-microcycle-session="${escape(workout.id)}" aria-expanded="${selected?.id === workout.id}">
                <span class="microcycle-session-date">${escape(formatMicrocycleDate(workout.date))}</span>
                <strong>${escape(workout.family)}</strong>
                <span class="microcycle-session-meta">${minutes(workout.duration)} · Effort ${escape(workout.expectedRpe ?? '—')}/10</span>
                ${badge ? `<span class="microcycle-session-badge">${escape(badge)}</span>` : ''}
            </button></li>`;
        }).join('')}</ul>` : `<p class="muted">${microcycleMessage('sessionEmpty')}</p>`;
        const options = selected ? `<div class="microcycle-options" data-microcycle-options>
            <h4 tabindex="-1" data-microcycle-options-title>${microcycleMessage('optionsFor')} ${escape(formatMicrocycleDate(selected.date))}</h4>
            <p><strong>${escape(selected.family)}</strong> · ${minutes(selected.duration)} · Effort ${escape(selected.expectedRpe ?? '—')}/10</p>
            <div class="microcycle-chips" role="group" aria-label="${escape(microcycleMessage('sessionOptionsLabel'))}">
                <button type="button" class="secondary" data-microcycle-option="skip">${microcycleMessage('optionSkip')}</button>
                <button type="button" class="secondary" data-microcycle-option="indoor">${microcycleMessage('optionIndoor')}</button>
                <button type="button" class="secondary" data-microcycle-option="outdoor">${microcycleMessage('optionOutdoor')}</button>
                <button type="button" class="secondary" data-microcycle-option="shorter">${microcycleMessage('optionShorter')}</button>
                <button type="button" class="secondary" data-microcycle-option="clear">${microcycleMessage('optionClear')}</button>
            </div>
            <label>${microcycleMessage('maximumMinutes')}<input type="number" name="maxMinutes" min="0" max="1440" step="1" inputmode="numeric" placeholder="Optional" value="${pending.maxMinutesByDate[selected.date] ?? ''}"></label>
            <label>${microcycleMessage('dayNote')}<input type="text" name="dayNote" maxlength="240" placeholder="e.g. late meeting" value="${escape(pending.notesByDate[selected.date] ?? '')}"></label>
            <div class="button-row">
                <button type="button" data-microcycle-option="apply" aria-label="${escape(microcycleMessage('applyOptionsAria'))}">${microcycleMessage('optionApply')}</button>
                <button type="button" class="secondary" data-microcycle-back>${microcycleMessage('backToSessions')}</button>
            </div>
            <p class="coach-alert" role="alert" data-microcycle-form-error hidden></p>
        </div>` : '';
        return `<section class="coach-card" data-microcycle-review aria-live="polite"><p class="eyebrow">${microcycleMessage('eyebrowNext7')}</p><h3>${microcycleMessage('coachReview')}</h3><p>${microcycleMessage('adaptIntro')}</p>
        ${options}
        ${selected ? '' : `<p class="muted">${microcycleMessage('sessionsHint')}</p>`}
        ${list}
        <details data-microcycle-details>
            <summary>${microcycleMessage('anythingElse')}</summary>
            <form data-microcycle-disruptions>
                <label>${microcycleMessage('generalNote')}<input type="text" name="note" maxlength="240" placeholder="e.g. busy work week" value="${escape(pending.note ?? '')}"></label>
            </form>
        </details>
        <p class="muted">${microcycleMessage('safetyLine')}</p>
        <button type="button" data-coach="microcycle-review" aria-label="${escape(microcycleMessage('adjustAria'))}">${microcycleMessage('reviewNextSeven')}</button></section>`;
    }
    const changes = review.changes || [], summary = microcycleChangeSummary(review);
    return `<section class="coach-card" data-microcycle-review aria-live="polite"><p class="eyebrow">${microcycleMessage('proposalEyebrow')}</p><h3 tabindex="-1" data-microcycle-review-title>${review.automaticTrigger ? microcycleMessage('reviewRecommended') : microcycleMessage('proposedUpdate')}</h3>
        ${review.automaticTrigger ? `<p class="coach-notice">${escape(visibleText(review.automaticTrigger.reason))} ${microcycleMessage('bannerSuffix')}</p>` : ''}
        <p><strong>${escape(summary.headline)}</strong> · ${escape(summary.detail)}</p><p>${escape(visibleText(review.reasoning))}</p>${microcycleForecastView(review)}
        <p class="muted">${escape(review.window.startDate)} to ${escape(review.window.endDate)} · based on revision ${escape(review.source.revision)}</p>
        ${changes.length ? `<ul class="coach-upcoming">${changes.map(change => { const previous = change.previous, current = change.current, day = current?.date || previous?.date;
            const text = change.action === 'removed' ? `${escape(previous.family)} removed (${minutes(previous.duration)})` : change.action === 'added' ? `${escape(current.family)} added (${minutes(current.duration)})` : `${escape(previous.family)} ${minutes(previous.duration)} → ${escape(current.family)} ${minutes(current.duration)}`;
            return `<li><span>${escape(day)}</span><strong>${text}</strong></li>`; }).join('')}</ul>` : `<p class="muted">${microcycleMessage('noChanges')}</p>`}
        <div class="coach-actions">${changes.length ? `<button type="button" data-coach="microcycle-accept" aria-label="${escape(microcycleMessage('applyAria'))}">${microcycleMessage('acceptUpdate')}</button>` : ''}<button type="button" class="secondary" data-coach="microcycle-dismiss" aria-label="${escape(microcycleMessage('dismissAria'))}">${microcycleMessage('dismiss')}</button></div></section>`;
}

const originalPlanView = CoachingPanel.prototype.planView;
CoachingPanel.prototype.planView = function(data, plan) {
    let todayState = null;
    let now = new Date().toISOString();
    let day = null;
    if(data?.profile) {
        try {
            const working = JSON.parse(JSON.stringify(data));
            const service = coachingService();
            now = service.clock();
            day = localDay(now, data.profile.timeZone);
            todayState = service.snapshot(working, day);
        } catch(error) {
            console.warn('Fresh Coach evidence snapshot could not be prepared:', error);
        }
    }
    const trigger = microcycleReviewTrigger({data});
    if(trigger && !this.microcycleReview && this.dismissedMicrocycleFingerprint !== trigger.fingerprint) {
        try {
            this.microcycleReview = reviewMicrocycle(coachingService(), trigger.today, undefined, {}, trigger);
            void coachingService().setMicrocycleReviewStatus(trigger, 'seen');
        }
        catch(error) { console.warn('Automatic Coach review could not be prepared:', error); }
    }
    this.syncMicrocyclePending();
    return `${todayRecommendationView(todayRecommendation({data, state: todayState, now}))}${originalPlanView.call(this, data, plan)}${microcycleReviewView(this.microcycleReview, plan, {pending: this.microcyclePending ?? emptyPending, selectedId: this.microcycleSelectedId ?? null, today: day})}${microcycleHistoryView(data)}`;
};

/** Pending per-day adapt choices, created on first use. */
CoachingPanel.prototype.microcyclePendingOrInit = function() {
    if(!this.microcyclePending) {
        this.microcyclePending = {unavailableDates: [], maxMinutesByDate: {}, environmentByDate: {}, notesByDate: {}, note: ''};
    }
    return this.microcyclePending;
};

/** Copy the currently visible picker inputs into the pending choices before re-rendering. */
CoachingPanel.prototype.syncMicrocyclePending = function() {
    const pending = this.microcyclePendingOrInit();
    const note = this.querySelector('[data-microcycle-disruptions] [name=note]');
    if(note) pending.note = note.value;
    const options = this.querySelector('[data-microcycle-options]');
    const session = options && this.microcycleSelectedId
        ? coachingService().data?.plan?.workouts?.find(workout => workout.id === this.microcycleSelectedId)
        : null;
    if(options && session) {
        const max = options.querySelector('[name=maxMinutes]');
        const dayNote = options.querySelector('[name=dayNote]');
        if(max) {
            if(max.value === '') delete pending.maxMinutesByDate[session.date];
            else pending.maxMinutesByDate[session.date] = Number(max.value);
        }
        if(dayNote) {
            const text = dayNote.value.trim();
            if(!text) delete pending.notesByDate[session.date];
            else pending.notesByDate[session.date] = text.slice(0, 240);
        }
    }
    return pending;
};

const originalClick = CoachingPanel.prototype.click;
CoachingPanel.prototype.click = async function(event) {
    const sessionButton = event.target.closest('[data-microcycle-session]');
    if(sessionButton) {
        const id = sessionButton.dataset.microcycleSession;
        if(coachingService().data?.plan?.workouts?.some(workout => workout.id === id)) {
            this.microcycleSelectedId = id;
            this.render();
            this.querySelector('[data-microcycle-options-title]')?.focus();
        }
        return;
    }
    if(event.target.closest('[data-microcycle-back]')) {
        this.microcycleSelectedId = null;
        this.render();
        this.querySelector('[data-microcycle-session]')?.focus();
        return;
    }
    const optionButton = event.target.closest('[data-microcycle-option]');
    if(optionButton) {
        const pending = this.syncMicrocyclePending();
        const session = coachingService().data?.plan?.workouts?.find(workout => workout.id === this.microcycleSelectedId);
        if(!session) return;
        const day = session.date, kind = optionButton.dataset.microcycleOption;
        try {
            if(kind === 'skip') {
                if(!pending.unavailableDates.includes(day)) pending.unavailableDates.push(day);
            } else if(kind === 'indoor' || kind === 'outdoor') {
                pending.unavailableDates = pending.unavailableDates.filter(entry => entry !== day);
                pending.environmentByDate[day] = kind;
            } else if(kind === 'clear') {
                pending.unavailableDates = pending.unavailableDates.filter(entry => entry !== day);
                delete pending.environmentByDate[day];
                delete pending.maxMinutesByDate[day];
                delete pending.notesByDate[day];
                const options = this.querySelector('[data-microcycle-options]');
                if(options?.querySelector('[name=maxMinutes]')) options.querySelector('[name=maxMinutes]').value = '';
                if(options?.querySelector('[name=dayNote]')) options.querySelector('[name=dayNote]').value = '';
            } else if(kind === 'shorter') {
                this.render();
                this.querySelector('[data-microcycle-options] [name=maxMinutes]')?.focus();
                return;
            } else if(kind === 'apply') {
                pending.unavailableDates = pending.unavailableDates.filter(entry => entry !== day);
                const value = pending.maxMinutesByDate[day];
                if(value != null && (!Number.isInteger(value) || value < 0 || value > 1440)) {
                    this.microcycleValidationField = 'maxMinutes';
                    throw new Error('Maximum minutes must be a whole number between 0 and 1440.');
                }
            }
            this.render();
            this.querySelector('[data-microcycle-options-title]')?.focus();
        } catch(error) {
            console.error('Microcycle option action failed:', error);
            this.error = error.message || error.name || microcycleMessage('errorDefault');
            this.render();
            const formError = this.querySelector('[data-microcycle-form-error]');
            if(formError) {
                formError.hidden = false;
                formError.textContent = error.message || microcycleMessage('errorDefault');
            }
            const invalidField = this.querySelector(`[name="${this.microcycleValidationField || 'maxMinutes'}"]`);
            if(invalidField) {
                invalidField.setAttribute('aria-invalid', 'true');
                invalidField.focus();
            }
            this.microcycleValidationField = null;
        }
        return;
    }
    const action = event.target.closest('[data-coach]')?.dataset.coach;
    if(!['microcycle-review', 'microcycle-accept', 'microcycle-dismiss'].includes(action)) return originalClick.call(this, event);
    try {
        const service = coachingService();
        if(action === 'microcycle-review') {
            const pending = this.syncMicrocyclePending();
            const form = this.querySelector('[data-microcycle-disruptions]');
            this.microcycleReview = reviewMicrocycle(service, null, undefined, {
                unavailableDates: [...pending.unavailableDates],
                maxMinutesByDate: {...pending.maxMinutesByDate},
                environmentByDate: {...pending.environmentByDate},
                notesByDate: {...pending.notesByDate},
                note: form?.elements.note.value || pending.note || '',
            });
            this.notice = microcycleMessage('noticeReady');
            this.render();
            this.querySelector('[data-microcycle-review-title]')?.focus();
            return;
        }
        if(action === 'microcycle-accept') { if(!this.microcycleReview) throw new Error('Adjust the current plan before applying an update.'); await acceptMicrocycle(service, this.microcycleReview); this.microcycleReview = null; this.dismissedMicrocycleFingerprint = null; this.microcyclePending = null; this.microcycleSelectedId = null; this.notice = microcycleMessage('noticeAccepted'); }
        if(action === 'microcycle-dismiss') {
            const trigger = this.microcycleReview?.automaticTrigger;
            this.dismissedMicrocycleFingerprint = trigger?.fingerprint ?? null;
            if(trigger) await service.setMicrocycleReviewStatus(trigger, 'dismissed');
            recordMicrocycleEvent({type: 'review_dismissed', timestamp: service.clock(),
                planRevision: service.data.plan?.revision ?? null, trigger: trigger?.kind ?? null,
                changeCount: this.microcycleReview?.changes?.length ?? null});
            this.microcycleReview = null;
            this.microcycleSelectedId = null;
            this.notice = microcycleMessage('noticeDismissed');
        }
        this.changed();
        if(action === 'microcycle-dismiss') {
            this.querySelector('[data-coach=microcycle-review]')?.focus();
        } else if(action === 'microcycle-accept') {
            this.querySelector('[role=status]')?.setAttribute('tabindex', '-1');
            this.querySelector('[role=status]')?.focus();
        }
    } catch(error) {
        console.error('Microcycle review action failed:', error);
        this.error = error.message || error.name || microcycleMessage('errorDefault');
        this.microcycleReview = null;
        this.render({keepInput: true});
        const formError = this.querySelector('[data-microcycle-form-error]');
        if(formError) {
            formError.hidden = false;
            formError.textContent = error.message || microcycleMessage('errorDefault');
        }
        const invalidField = this.querySelector(`[name="${this.microcycleValidationField || 'maxMinutes'}"]`);
        if(invalidField) {
            invalidField.setAttribute('aria-invalid', 'true');
            invalidField.focus();
        }
        this.microcycleValidationField = null;
    }
};
