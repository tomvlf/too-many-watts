/**
 * Central fallback-safe presentation and formatting helpers for Adaptive Microcycle Engine text.
 * There is no existing i18n framework in Too Many Watts, so this module intentionally remains local and
 * does not introduce a second framework.
 */

const messages = Object.freeze({
    eyebrowNext7: 'Next 7 days',
    coachReview: 'Adapt your next 7 days',
    adaptIntro: 'Life happens. Tell the Coach what changed this week — days off, less time, indoor only — and it re-fits the next 7 days to your life.',
    chipsLabel: 'Quick add a change',
    chipDayOff: 'Day off',
    chipIndoor: 'Indoor only',
    chipOutdoor: 'Outdoor only',
    chipShort: 'Shorter sessions',
    adaptDetails: 'What changed this week?',
    reviewNextSeven: 'Adjust my next 7 days',
    adjustAria: 'Adjust the next 7 days to fit your week',
    safetyLine: 'Unavailable work is removed, never moved or made up. Nothing changes until you apply.',
    proposalEyebrow: 'Proposal · not applied yet',
    today: 'Today',
    proposedUpdate: 'Your adjusted week',
    reviewRecommended: 'Time to adapt your week',
    bannerSuffix: 'Nothing is applied without your approval.',
    acceptUpdate: 'Apply changes',
    applyAria: 'Apply the adjusted week',
    dismiss: 'Keep current plan',
    dismissAria: 'Keep the current plan and discard the proposal',
    noChanges: 'No session changes — the plan already fits your week.',
    historyTitle: 'Applied adjustments',
    historyApplied: 'applied',
    noticeReady: 'Adjusted week ready — nothing applied yet.',
    noticeAccepted: 'Week adjusted and saved.',
    noticeDismissed: 'Kept the current plan — no changes made.',
    errorDefault: 'The adjustment could not be prepared.',
    temporaryAvailability: 'A day that changed',
    addAnotherDay: 'Add another day',
    removeDay: 'Remove day',
    date: 'Date',
    availability: 'Availability',
    available: 'Available',
    unavailable: 'Unavailable',
    maximumMinutes: 'Maximum minutes',
    environment: 'Environment',
    indoor: 'Indoor',
    outdoor: 'Outdoor',
    either: 'Either',
    dayNote: 'Day note',
    generalNote: 'General context note',
    reviewBeforeTraining: 'Adapt your week',
    forecastTitle: 'Current vs adjusted',
    currentPlan: 'Current',
    candidatePlan: 'Adjusted',
});

/** Return an AME message with a safe English fallback. */
export function microcycleMessage(key) {
    return messages[key] ?? '';
}

/** Format an ISO date using the browser locale and an explicit safe fallback. */
export function formatMicrocycleDate(value, locale = undefined, timeZone = undefined) {
    if(typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Unknown date';
    const parsed = new Date(`${value}T12:00:00Z`);
    if(!Number.isFinite(parsed.getTime())) return 'Unknown date';
    if(parsed.toISOString().slice(0, 10) !== value) return 'Unknown date';
    try { return new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone}).format(parsed); }
    catch { return value; }
}

/** Format an ISO timestamp using the browser locale and a safe fallback. */
export function formatMicrocycleTimestamp(value, locale = undefined, timeZone = undefined) {
    const parsed = new Date(value);
    if(!Number.isFinite(parsed.getTime())) return 'Unknown time';
    try { return new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short', timeZone}).format(parsed); }
    catch { return String(value); }
}

/** Format whole or fractional numbers with locale-aware separators. */
export function formatMicrocycleNumber(value, digits = 0, locale = undefined) {
    return Number.isFinite(value)
        ? new Intl.NumberFormat(locale, {maximumFractionDigits: digits}).format(value)
        : '—';
}

/** Format seconds as locale-aware whole minutes. */
export function formatMicrocycleMinutes(seconds, locale = undefined) {
    return `${formatMicrocycleNumber(Math.round((seconds || 0) / 60), 0, locale)} min`;
}
