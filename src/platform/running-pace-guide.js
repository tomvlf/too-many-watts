/**
 * One compact running reference instead of a catalogue of disconnected calculators. It derives
 * every pace from the saved threshold pace and keeps missing values explicitly unavailable.
 */

import { formatPace, runningPaceGuide, runningPaceReference } from '../coaching/running.js';
import { html } from '../html.js';

const sourceText = reference => {
    if(reference?.source === 'race-estimate') return 'Estimated from a recent race';
    if(reference?.source === 'history-estimate') return 'Estimated from your recent runs';
    if(reference?.source === 'declared') return 'Declared threshold pace';
    return 'Saved threshold pace';
};

export function renderRunningPaceGuide(data = {}, unitSystem = data?.profile?.unitSystem || 'metric') {
    const reference = runningPaceReference(data);
    const guide = runningPaceGuide(reference?.pace);
    const unit = unitSystem === 'imperial' ? 'mile' : 'km';
    return html`<section class="panel running-pace-guide">
        <header class="running-pace-guide--head">
            <div><p class="eyebrow">Running reference</p><h2>Your pace guide</h2></div>
            <a class="button secondary" href="#/library">Back to workouts</a>
        </header>
        <div class="running-pace-guide--reference">
            <label for="running-threshold-pace">Threshold pace (min:sec per ${unit})</label>
            <input id="running-threshold-pace" name="thresholdPace" inputmode="numeric"
                placeholder="e.g. 5:00" value="${reference ? formatPace(reference.pace, unitSystem).split('/')[0] : ''}">
            <div class="button-row">
                <button type="button" data-action="save-pace">Save pace</button>
                <button type="button" class="secondary" data-action="detect-pace">Detect pace from runs</button>
            </div>
            <p class="muted">Detection needs at least 3 runs of 1 km or more in the last 12 weeks.
                Faster estimates from new runs can update your saved pace automatically.</p>
        </div>
        ${guide.length ? html`
            <div class="running-pace-guide--source">
                <span>${sourceText(reference)}</span>
                <strong>${formatPace(reference.pace, unitSystem)}</strong>
                ${reference.date ? html`<small>Reference date ${reference.date}</small>` : ''}
            </div>
            <dl class="running-pace-guide--zones">${guide.map(zone => html`<div>
                <dt><strong>${zone.name}</strong><span>${zone.description}</span></dt>
                <dd>${formatPace(zone.pace, unitSystem)}
                    <small>${Math.round(zone.intensity * 100)}% of threshold speed</small></dd>
            </div>`)}</dl>
            <p class="muted">These are local training references, not measured physiological
                thresholds. Heat, hills, fatigue and running surface can make heart rate or effort
                more useful than pace.</p>
        ` : html`
            <div class="running-pace-guide--empty">
                <h3>No absolute running paces yet</h3>
                <p>Enter a threshold pace above or detect one from your recorded runs.
                    Until then, run workouts show effort and
                    threshold-speed percentages without inventing an absolute pace.</p>
            </div>
        `}
    </section>`;
}
