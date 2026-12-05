/*
 * analysis.js: renderers for the Progress-page analysis sections (best-efforts power curve,
 * PMC, Eddington, heatmap, milestones, rolling totals, FTP estimate, year review, segments).
 * Everything here is presentation: pure data in, html fragments out. Charts are inline SVG so
 * no map/chart dependency is needed; missing values render as placeholders, never as zero.
 */

import { html } from '../html.js';
import { number, time } from '../platform/format.js';
import { BEST_EFFORT_PERIODS } from '../analysis/best-efforts.js';
import { heatColor, heatOpacity } from '../analysis/heatmap.js';

const W = 320;
const H = 140;

const pts = (points, w = W, h = H) => points.map(([x, y]) => `${x.toFixed(1)},${(h - y).toFixed(1)}`).join(' ');

function chartFrame(inner, label) {
    return html`<div class="analysis-chart" role="img" aria-label="${label}">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${inner}</svg></div>`;
}

/** Power curve: log-duration x axis, watts y axis, one point per duration. */
export function powerCurveSvg(efforts) {
    const valid = (efforts || []).filter(e => Number.isFinite(e.watts) && e.watts > 0);
    if(valid.length < 2) return '';
    const minS = Math.log10(valid[0].seconds);
    const maxS = Math.log10(valid[valid.length - 1].seconds);
    const maxW = Math.max(...valid.map(e => e.watts)) * 1.05;
    const minW = Math.min(...valid.map(e => e.watts)) * 0.95;
    const point = e => [((Math.log10(e.seconds) - minS) / Math.max(maxS - minS, 1e-9)) * (W - 20) + 10,
        (e.watts - minW) / Math.max(maxW - minW, 1e-9) * (H - 24) + 8];
    const coordinates = valid.map(point);
    return chartFrame(html`<polyline points="${pts(coordinates)}" fill="none" stroke="var(--platform-accent)" stroke-width="2" vector-effect="non-scaling-stroke"></polyline>
        ${valid.map((e, i) => html`<circle cx="${coordinates[i][0].toFixed(1)}" cy="${(H - coordinates[i][1]).toFixed(1)}" r="3" fill="var(--platform-accent)"></circle>`)}`,
        'Best-efforts power curve');
}

/** PMC: CTL and TSB lines over the daily series, projection dashed. */
export function pmcSvg(series, projected) {
    const all = [...(series || []), ...(projected || [])];
    const real = (series || []).filter(e => Number.isFinite(e.ctl));
    if(!real.length) return '';
    const max = Math.max(...all.map(e => e.ctl), 1);
    const min = Math.min(0, ...all.map(e => e.tsb ?? 0));
    const span = Math.max(max - min, 1e-9);
    const x = i => 10 + i / Math.max(all.length - 1, 1) * (W - 20);
    const y = v => 8 + (1 - (v - min) / span) * (H - 16);
    const line = key => real.map((e, i) => `${x(i).toFixed(1)},${y(e[key]).toFixed(1)}`).join(' ');
    const proj = key => (projected || []).map((e, i) =>
        `${x(real.length + i).toFixed(1)},${y(e[key]).toFixed(1)}`).join(' ');
    // Partially measured days stay marked so incomplete history is never drawn as complete.
    const partials = (series || []).map((e, i) => e.incomplete === true
        ? html`<circle class="partial-load" cx="${x(i).toFixed(1)}" cy="${y(e.ctl).toFixed(1)}" r="3"
            fill="none" stroke="var(--platform-accent)" stroke-width="1.5"><title>Partially measured day: ${e.day}</title></circle>`
        : '');
    return chartFrame(html`<line x1="10" y1="${y(0).toFixed(1)}" x2="${W - 10}" y2="${y(0).toFixed(1)}" stroke="var(--platform-border)" stroke-width="1"></line>
        ${partials}
        <polyline points="${line('ctl')}" fill="none" stroke="var(--platform-muted)" stroke-width="1.6" vector-effect="non-scaling-stroke"></polyline>
        <polyline points="${line('tsb')}" fill="none" stroke="var(--platform-accent)" stroke-width="2" vector-effect="non-scaling-stroke"></polyline>
        ${proj('tsb') ? html`<polyline points="${proj('tsb')}" fill="none" stroke="var(--platform-accent)" stroke-width="2" stroke-dasharray="4 3" vector-effect="non-scaling-stroke" opacity=".65"></polyline>` : ''}
        <line x1="${x(real.length - 1).toFixed(1)}" y1="8" x2="${x(real.length - 1).toFixed(1)}" y2="${H - 8}" stroke="var(--platform-border)" stroke-dasharray="3 3"></line>`,
        'Training load chart: chronic and acute load with form (TSB) and projection');
}

// Cap rendered cells (top by visits) so a multi-year history cannot create 100k+ DOM nodes.
const MAX_HEATMAP_RECTS = 3000;

/** Heatmap: one rect per visited route cell, opacity scaled by visit count. */
export function heatmapSvg(view) {
    const rects = view?.rects || [];
    if(!rects.length) return '';
    const max = Math.max(view.max, 1);
    const shown = rects.length > MAX_HEATMAP_RECTS
        ? [...rects].sort((a, b) => b.count - a.count).slice(0, MAX_HEATMAP_RECTS)
        : rects;
    return chartFrame(html`<g>
        ${shown.map(r => html`<rect x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${r.size.toFixed(1)}" height="${r.size.toFixed(1)}" rx="1" fill="${heatColor(r.count, max)}" opacity="${heatOpacity(r.count, max).toFixed(2)}"></rect>`)}
    </g>`, `Heatmap of recorded routes: ${rects.length} cells covered, most-ridden cell ${max} times` +
        (shown.length < rects.length ? `, showing the top ${shown.length}` : ''));
}

const ZONE_COLORS = ['#328AFF', '#44A5AB', '#57C057', '#F8C73A', '#FF663A', '#FE340B', '#B04AD4'];

/** Stacked time-in-zone bar for one activity's heart-rate distribution. */
export function hrZoneBars(dist) {
    if(!dist?.available || !dist.seconds?.some(s => s > 0)) return '';
    const total = dist.seconds.reduce((a, b) => a + b, 0);
    const labels = dist.cuts.map((cut, i) => `Z${i + 1} ≤${Math.round(cut * (dist.reference ?? 0))}`).concat([`Z${dist.cuts.length + 1}`]);
    const segments = dist.seconds.map((secs, i) => {
        const share = total > 0 ? secs / total * 100 : 0;
        return html`<span class="zone-segment" style="width:${share.toFixed(2)}%;background:${ZONE_COLORS[i % ZONE_COLORS.length]}" title="${labels[i]}: ${time(secs)}"></span>`;
    });
    return html`<div class="zone-bar" role="img" aria-label="Heart-rate zone distribution: ${labels.map((l, i) => `${l} ${time(dist.seconds[i] ?? 0)}`).join(', ')}">${segments}</div>
        <p class="muted zone-legend">${labels.map((l, i) => html`<span><i class="zone-swatch" style="background:${ZONE_COLORS[i % ZONE_COLORS.length]}"></i>${l} ${time(dist.seconds[i] ?? 0)}</span>`)}</p>`;
}

/** Per-month distance bars for the year review. */
export function monthBarsSvg(review) {
    const months = review?.months || [];
    const max = Math.max(...months.map(m => m.distance), 1);
    return chartFrame(html`<g fill="var(--platform-accent)">
        ${months.map((m, i) => html`<rect x="${(10 + i * (W - 20) / 12).toFixed(1)}" y="${(H - 10 - (m.distance / max) * (H - 24)).toFixed(1)}" width="${((W - 20) / 12 - 3).toFixed(1)}" height="${((m.distance / max) * (H - 24)).toFixed(1)}" opacity="${m.count ? 1 : 0.15}"></rect>`)}
    </g>`, 'Distance per month');
}

/** FTP estimate history: one point per month. */
export function ftpHistorySvg(history) {
    const valid = (history || []).filter(h => Number.isFinite(h.ftp) && h.ftp > 0);
    if(valid.length < 2) return '';
    const max = Math.max(...valid.map(h => h.ftp)) * 1.05;
    const min = Math.min(...valid.map(h => h.ftp)) * 0.95;
    const point = (h, i) => [10 + i / (valid.length - 1) * (W - 20),
        (h.ftp - min) / Math.max(max - min, 1e-9) * (H - 24) + 8];
    const coordinates = valid.map(point);
    return chartFrame(html`<polyline points="${pts(coordinates)}" fill="none" stroke="var(--platform-accent)" stroke-width="2" vector-effect="non-scaling-stroke"></polyline>
        ${valid.map((h, i) => html`<circle cx="${coordinates[i][0].toFixed(1)}" cy="${(H - coordinates[i][1]).toFixed(1)}" r="3" fill="var(--platform-accent)"></circle>`)}`,
        'Estimated FTP history per month');
}

/** Period selector for the power curve. */
export function powerCurvePeriodSelect(selected) {
    return html`<label class="analysis-period">Period
        <select data-action="power-curve-period" aria-label="Best-efforts period">
            ${BEST_EFFORT_PERIODS.map(([key, label]) =>
                html`<option value="${key}" ${key === selected ? 'selected' : ''}>${label}</option>`)}
        </select></label>`;
}

/** Power curve table rows: duration, watts, W/kg, date. */
export function powerCurveTable(efforts) {
    return html`<div class="table-scroll"><table><thead><tr><th>Duration</th><th>Watts</th><th>W/kg</th><th>Date</th></tr></thead>
        <tbody>${(efforts || []).map(e => html`<tr><td>${time(e.seconds)}</td><td>${e.watts == null ? '--' : number(e.watts)}</td><td>${e.wKg == null ? '--' : number(e.wKg, 2)}</td><td>${e.date ?? '--'}</td></tr>`)}</tbody></table></div>`;
}
