/**
 * One compact running reference instead of a catalogue of disconnected calculators. It derives
 * every pace from the saved threshold pace and keeps missing values explicitly unavailable.
 */

import { formatPace, runningPaceGuide } from '../coaching/running.js';
import { html } from '../html.js';

const sourceText = profile => {
    if(profile?.thresholdPaceSource === 'race-estimate') return 'Estimated from a recent race';
    if(profile?.thresholdPaceSource === 'history-estimate') return 'Estimated from your recent runs';
    if(profile?.thresholdPaceSource === 'declared') return 'Declared threshold pace';
    return 'Saved threshold pace';
};

export function renderRunningPaceGuide(data = {}) {
    const profile = data.profile || {};
    const guide = runningPaceGuide(profile.thresholdPace);
    return html`<section class="panel running-pace-guide">
        <header class="running-pace-guide--head">
            <div><p class="eyebrow">Running reference</p><h2>Your pace guide</h2></div>
            <a class="button secondary" href="#/dashboard">Back to Coach</a>
        </header>
        ${guide.length ? html`
            <div class="running-pace-guide--source">
                <span>${sourceText(profile)}</span>
                <strong>${formatPace(profile.thresholdPace, profile.unitSystem)}</strong>
                ${profile.thresholdPaceDate ? html`<small>Reference date ${profile.thresholdPaceDate}</small>` : ''}
            </div>
            <dl class="running-pace-guide--zones">${guide.map(zone => html`<div>
                <dt><strong>${zone.name}</strong><span>${zone.description}</span></dt>
                <dd>${formatPace(zone.pace, profile.unitSystem)}
                    <small>${Math.round(zone.intensity * 100)}% of threshold speed</small></dd>
            </div>`)}</dl>
            <p class="muted">These are local training references, not measured physiological
                thresholds. Heat, hills, fatigue and running surface can make heart rate or effort
                more useful than pace.</p>
        ` : html`
            <div class="running-pace-guide--empty">
                <h3>No absolute running paces yet</h3>
                <p>Set a threshold pace directly, estimate one from a recent race, or let Coach
                    estimate one from your recorded runs. Until then, run workouts show effort and
                    threshold-speed percentages without inventing an absolute pace.</p>
                <a class="button" href="#/dashboard">Set up a running pace</a>
            </div>
        `}
    </section>`;
}
