#!/usr/bin/env node
/*
 * Generates the static high-fidelity HTML mockups for the activity detail
 * redesign proposal. Re-runnable from the repository root:
 *
 *   node proposals/activity-detail-redesign/mockups/generate.mjs
 *
 * The written pages link the real app stylesheets (src/css/base.css,
 * platform.css, cyberpunk.css, schemes.css) plus the local mockups.css, so
 * every mockup renders with the actual product look in every color scheme.
 * Charts, the route and the stream data are synthesized deterministically
 * (fixed LCG seed) so re-runs produce byte-identical files. No proposal code
 * is wired into src/; these pages are inert review artifacts.
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = dirname(fileURLToPath(import.meta.url));

/* ---------------------------------------------------------------- data ---- */

let seed = 20261208;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0, seed / 4294967296);
const jitter = amp => (rnd() - 0.5) * 2 * amp;

const DURATION = 5050; // 1:24:10
const STEP = 10;       // seconds between synthesized samples
const FTP = 245;

function powerAt(t) {
    if(t < 960) return 150 + t / 960 * 25 + jitter(8);           // warm-up
    if(t < 3120) {                                               // 3 x (8' work / 4' recovery)
        const cycle = (t - 960) % 720;
        return cycle < 480 ? 285 + jitter(12) : 150 + jitter(8);
    }
    if(t < 4320) return 195 + jitter(10);                       // endurance block
    return 135 + jitter(8);                                      // cool-down
}

const hrTarget = t => t < 960 ? 128 + t / 960 * 10
    : t < 3120 ? ((t - 960) % 720 < 480 ? 162 : 143)
    : t < 4320 ? 148 : 124;

const cadenceTarget = t => t < 960 ? 85
    : t < 3120 ? ((t - 960) % 720 < 480 ? 92 : 78)
    : t < 4320 ? 87 : 82;

const power = [], heartRate = [], cadence = [];
let hr = 95, cd = 80;
for(let t = 0; t <= DURATION; t += STEP) {
    power.push(Math.max(60, powerAt(t)));
    hr += (hrTarget(t) - hr) * 0.35 + jitter(1.4);
    heartRate.push(Math.round(hr));
    cd += (cadenceTarget(t) - cd) * 0.4 + jitter(2.5);
    cadence.push(Math.round(cd));
}

/* Winding point-to-point route in unit coordinates (x grows east, y grows down). */
const route = Array.from({length: 60}, (_, i) => {
    const t = i / 59;
    const y = 0.5 + 0.22 * Math.sin(t * 2 * Math.PI * 1.25)
        + 0.12 * Math.sin(t * 2 * Math.PI * 3.2 + 1) + (rnd() - 0.5) * 0.02;
    return [0.05 + 0.9 * t, Math.min(0.92, Math.max(0.08, y))];
});

/* ------------------------------------------------------------- svg bits --- */

const round = (value, digits = 1) => Number(value.toFixed(digits));
const pathFor = (values, {x0, x1, yTop, yBottom, max}) => values.map((value, index) => {
    const x = x0 + index / (values.length - 1) * (x1 - x0);
    const y = yBottom - Math.max(0, value) / max * (yBottom - yTop);
    return `${index ? 'L' : 'M'}${round(x)} ${round(y)}`;
}).join(' ');

const routePath = (points, width, height, margin) => points.map(([u, v], index) => {
    const x = margin + u * (width - 2 * margin);
    const y = margin + v * (height - 2 * margin);
    return `${index ? 'L' : 'M'}${round(x)} ${round(y)}`;
}).join(' ');

const routeEnds = (points, width, height, margin) => [
    [margin + points[0][0] * (width - 2 * margin), margin + points[0][1] * (height - 2 * margin)],
    [margin + points.at(-1)[0] * (width - 2 * margin), margin + points.at(-1)[1] * (height - 2 * margin)],
];

function largeMap() {
    const [w, h, m] = [900, 420, 34];
    const [start, finish] = routeEnds(route, w, h, m);
    let grid = '';
    for(let x = m; x <= w - m; x += 61) grid += `<line class="mock-grid" x1="${x}" y1="14" x2="${x}" y2="${h - 14}"/>`;
    for(let y = m; y <= h - m; y += 61) grid += `<line class="mock-grid" x1="14" y1="${y}" x2="${w - 14}" y2="${y}"/>`;
    return `<figure class="mock-map">
        <figcaption>Activity route <span>1,847 GPS points · 42.3 km</span></figcaption>
        <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Large map of the recorded activity route">
            ${grid}
            <rect class="mock-tile" x="244" y="34" width="183" height="122" rx="10"/>
            <rect class="mock-tile" x="611" y="216" width="122" height="183" rx="10"/>
            <path class="route" d="${routePath(route, w, h, m)}" vector-effect="non-scaling-stroke"/>
            <circle class="start" cx="${round(start[0])}" cy="${round(start[1])}" r="5"/>
            <circle class="finish" cx="${round(finish[0])}" cy="${round(finish[1])}" r="5"/>
        </svg>
    </figure>`;
}

function smallRouteFigure() {
    const [w, h, m] = [320, 140, 10];
    const [start, finish] = routeEnds(route, w, h, m);
    return `<figure class="activity-route">
        <figcaption>Activity route <span>1,847 GPS points</span></figcaption>
        <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Map of the recorded activity route">
            <path d="${routePath(route, w, h, m)}" vector-effect="non-scaling-stroke"></path>
            <circle class="activity-route-start" cx="${round(start[0])}" cy="${round(start[1])}" r="3"></circle>
            <circle class="activity-route-finish" cx="${round(finish[0])}" cy="${round(finish[1])}" r="3"></circle>
        </svg>
    </figure>`;
}

function streamChartFigure(label, unit, values, className, max) {
    return `<figure class="activity-stream-chart ${className}">
        <figcaption>${label} <span>max ${Math.round(max)} ${unit}</span></figcaption>
        <svg viewBox="0 0 640 150" role="img" aria-label="${label} per-second values across the activity">
            <path d="${pathFor(values, {x0: 8, x1: 632, yTop: 8, yBottom: 142, max})}" vector-effect="non-scaling-stroke"></path>
        </svg><small>5,050 full-resolution samples</small>
    </figure>`;
}

function currentStreamPanel() {
    return `<section class="activity-stream-data" aria-label="Full activity data">
        ${smallRouteFigure()}
        <div class="activity-stream-charts">
            ${streamChartFigure('Power', 'W', power, 'activity-stream-chart--power', 330)}
            ${streamChartFigure('Heart rate', 'bpm', heartRate, 'activity-stream-chart--heart-rate', 190)}
            ${streamChartFigure('Cadence', 'rpm', cadence, 'activity-stream-chart--cadence', 120)}
        </div>
        <p class="activity-stream-note">Full-resolution streams are loaded on demand and held only in this browser session.
            5,050 samples are available for CSV export.</p>
        <button type="button" class="secondary">Download full streams as CSV</button>
    </section>`;
}

const POWER_ZONE_STOPS = [[0, '#636468'], [0.54, '#328AFF'], [0.75, '#44A5AB'], [0.87, '#57C057'], [0.94, '#F8C73A'], [1.05, '#FF663A'], [1.2, '#FE340B']];

function powerProfileFigure() {
    const width = 240, height = 58, left = 2, right = width - 2, top = 5, bottom = height - 4;
    const bucketCount = 64;
    const buckets = Array.from({length: bucketCount}, (_, index) => {
        const start = Math.floor(index * power.length / bucketCount);
        const end = Math.max(start + 1, Math.floor((index + 1) * power.length / bucketCount));
        return power.slice(start, end).reduce((sum, value) => sum + value, 0) / (end - start);
    });
    const maxWatts = Math.max(FTP, ...buckets);
    const x = index => left + index / (bucketCount - 1) * (right - left);
    const y = value => bottom - value / maxWatts * (bottom - top);
    const line = buckets.map((value, index) => `${index ? 'L' : 'M'}${round(x(index))} ${round(y(value))}`).join(' ');
    const area = `${line} L${right} ${bottom} L${left} ${bottom} Z`;
    const ftpY = round(bottom - FTP / maxWatts * (bottom - top));
    const stops = POWER_ZONE_STOPS.filter(([share]) => share * FTP <= maxWatts)
        .map(([share, color]) => `<stop offset="${round(share * FTP / maxWatts * 100)}%" stop-color="${color}"></stop>`);
    stops.push(`<stop offset="100%" stop-color="#FF663A"></stop>`);
    return `<figure class="power-profile">
        <figcaption>Power profile</figcaption>
        <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Morning Threshold Ride: recorded power from 0 to ${Math.round(maxWatts)} watts" preserveAspectRatio="none">
            <defs><linearGradient id="mock-pp" gradientUnits="userSpaceOnUse" x1="0" y1="${bottom}" x2="0" y2="${top}">${stops.join('')}</linearGradient></defs>
            <line class="power-profile--ftp" x1="${left}" y1="${ftpY}" x2="${right}" y2="${ftpY}"></line>
            <path class="power-profile--recorded-area" d="${area}" fill="url(#mock-pp)" fill-opacity="0.2"></path>
            <path class="power-profile--recorded" d="${line}" stroke="url(#mock-pp)"></path>
        </svg>
    </figure>`;
}

function clock(seconds) {
    const total = Math.round(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor(total % 3600 / 60);
    const s = total % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/* Option 4: one aligned chart with lanes for power, heart rate and cadence. */
function analysisChart() {
    const w = 860, x0 = 44, x1 = 832;
    const tx = t => x0 + t / DURATION * (x1 - x0);
    const cursorT = 1865; // 31:05
    const cursorI = Math.round(cursorT / STEP);
    const lanes = [
        {label: 'Power', unit: 'W', values: power, max: 330, y0: 16, y1: 156, grids: [100, 200, 300], ftp: FTP, readout: `${Math.round(power[cursorI])} W`},
        {label: 'Heart rate', unit: 'bpm', values: heartRate, max: 190, y0: 186, y1: 276, grids: [100, 150], readout: `${heartRate[cursorI]} bpm`},
        {label: 'Cadence', unit: 'rpm', values: cadence, max: 120, y0: 306, y1: 376, grids: [60, 90], readout: `${cadence[cursorI]} rpm`},
    ];
    const parts = [];
    for(let t = 0; t <= DURATION; t += 900) {
        const x = round(tx(t));
        for(const lane of lanes) parts.push(`<line class="lane-grid" x1="${x}" y1="${lane.y0}" x2="${x}" y2="${lane.y1}"/>`);
        parts.push(`<text class="axis-label" x="${x}" y="396" text-anchor="middle">${clock(t)}</text>`);
    }
    parts.push(`<text class="axis-label" x="${x1}" y="396" text-anchor="end">${clock(DURATION)}</text>`);
    for(const lane of lanes) {
        parts.push(`<text class="lane-label" x="8" y="${lane.y0 + 12}">${lane.label}</text>`);
        for(const grid of lane.grids) {
            const y = round(lane.y1 - grid / lane.max * (lane.y1 - lane.y0));
            parts.push(`<line class="lane-grid" x1="${x0}" y1="${y}" x2="${x1}" y2="${y}"/>`);
            parts.push(`<text class="axis-label" x="${x0 - 4}" y="${y + 3}" text-anchor="end">${grid}</text>`);
        }
        if(lane.ftp) {
            const y = round(lane.y1 - lane.ftp / lane.max * (lane.y1 - lane.y0));
            parts.push(`<line class="ftp-line" x1="${x0}" y1="${y}" x2="${x1}" y2="${y}"/>`);
            parts.push(`<text class="axis-label" x="${x1}" y="${y - 4}" text-anchor="end">FTP ${lane.ftp} W</text>`);
        }
        parts.push(`<path d="${pathFor(lane.values, {x0, x1, yTop: lane.y0, yBottom: lane.y1, max: lane.max})}"/>`);
    }
    const cx = round(tx(cursorT));
    parts.push(`<line class="crosshair" x1="${cx}" y1="10" x2="${cx}" y2="380"/>`);
    for(const lane of lanes) {
        const value = lane.values[cursorI];
        const y = round(lane.y1 - value / lane.max * (lane.y1 - lane.y0));
        parts.push(`<circle class="cursor-dot" cx="${cx}" cy="${y}" r="3.5"/>`);
        parts.push(`<text class="readout" x="${cx + 8}" y="${y - 6}">${lane.readout}</text>`);
    }
    return `<figure class="mock-analysis">
        <figcaption>Analysis <span>cursor ${clock(cursorT)}</span></figcaption>
        <svg viewBox="0 0 ${w} 404" role="img" aria-label="Power, heart rate and cadence aligned on one time axis with a shared cursor">
            ${parts.join('')}
        </svg>
        <div class="mock-analysis-legend">
            <span><i></i>Power</span><span class="hr"><i></i>Heart rate</span>
            <span class="cd"><i></i>Cadence</span><span class="ftp"><i></i>FTP</span>
        </div>
    </figure>`;
}

/* Option 8: fatigue/fitness sparkline. */
function impactSparkline() {
    const values = [112, 114, 111, 116, 119, 117, 121, 118, 116, 120, 118, 122, 125, 129];
    const w = 220, h = 44, x0 = 4, x1 = w - 4, y1 = h - 4, y0 = 6;
    const max = 135, min = 105;
    const path = values.map((value, index) => {
        const x = x0 + index / (values.length - 1) * (x1 - x0);
        const y = y1 - (value - min) / (max - min) * (y1 - y0);
        return `${index ? 'L' : 'M'}${round(x)} ${round(y)}`;
    }).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Fatigue rising over the last fourteen days">
        <path class="form-high" d="${path}"/>
    </svg>`;
}

/* ------------------------------------------------------- page template ---- */

const icon = `<span class="activity-type" role="img" aria-label="Ride"><svg class="activity-icon activity-icon--cycling" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9.5h6.5L18.5 17M9 9.5 12 17h-6.5M12 17l3.5-7.5M13.5 6h3"/></svg></span>`;

const NAV = ['Overview', 'Calendar', 'Workout library', 'Running pace guide', 'Progress', 'Route heatmap', 'Segments', 'Climbs', 'Settings'];

const SCHEMES = [['sage', 'Sage'], ['brand', 'Brand'], ['paper', 'Paper'], ['slate', 'Slate'], ['dusk', 'Dusk']];

function shell({file, optionLabel, title, note, content, tabs = false}) {
    const schemeButtons = SCHEMES.map(([id, label]) =>
        `<button type="button" data-scheme="${id}"${id === 'sage' ? ' aria-pressed="true"' : ''}>${label}</button>`).join('');
    const tabScript = tabs ? `
  var tabs = document.querySelectorAll('.mock-tabs [data-panel]');
  tabs.forEach(function(btn){
    btn.addEventListener('click', function(){
      tabs.forEach(function(other){ other.setAttribute('aria-selected', String(other === btn)); });
      document.querySelectorAll('[data-tab-panel]').forEach(function(panel){
        panel.hidden = panel.dataset.tabPanel !== btn.dataset.panel;
      });
    });
  });` : '';
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${title} · Activity detail mockup</title>
<link rel="stylesheet" href="../../../src/css/base.css"/>
<link rel="stylesheet" href="../../../src/css/platform.css"/>
<link rel="stylesheet" href="../../../src/css/cyberpunk.css"/>
<link rel="stylesheet" href="../../../src/css/schemes.css"/>
<link rel="stylesheet" href="mockups.css"/>
</head>
<body class="platform-app" data-color-scheme="sage" data-route="activity">
<div class="mockup-bar">
  <strong>${optionLabel}</strong><span>${title}</span>
  <span style="margin-left:auto">Scheme:</span>${schemeButtons}
  <span>Layout:</span>
  <button type="button" data-layout="desktop" aria-pressed="true">Desktop</button>
  <button type="button" data-layout="mobile">Mobile</button>
  <a href="index.html">All mockups</a>
</div>
<a class="skip-link" href="#main-content">Skip to content</a>
<aside class="sidebar">
  <a class="brand" href="index.html" aria-label="Too Many Watts home"><span class="brand-mark" aria-hidden="true"></span><span class="brand-name">Too Many Watts</span><span class="brand-tagline">Indoor training</span></a>
  <nav aria-label="Main navigation">${NAV.map(label => `<a href="index.html">${label}</a>`).join('')}</nav>
  <div class="sidebar-bottom"><span>Train with intention.</span></div>
</aside>
<main id="main-content" tabindex="-1">
<header class="platform-header">
  <div class="platform-heading"><div><p class="eyebrow" id="route-subtitle">Activity · one session, every detail</p><h1 id="route-title" tabindex="-1">Morning Threshold Ride</h1></div></div>
</header>
<div id="platform-message" role="status" aria-live="polite"></div>
<div id="platform-content">
  <div class="mockup-note">${note}</div>
  ${content}
</div>
</main>
<script>
(function(){
  var bar = document.querySelector('.mockup-bar');
  function refresh(){
    var scheme = document.body.dataset.colorScheme;
    var mobile = document.body.classList.contains('mobile-app');
    bar.querySelectorAll('[data-scheme]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.dataset.scheme === scheme)); });
    bar.querySelectorAll('[data-layout]').forEach(function(b){ b.setAttribute('aria-pressed', String((b.dataset.layout === 'mobile') === mobile)); });
  }
  bar.addEventListener('click', function(event){
    var button = event.target.closest('button');
    if(!button) return;
    if(button.dataset.scheme) document.body.dataset.colorScheme = button.dataset.scheme;
    if(button.dataset.layout) document.body.classList.toggle('mobile-app', button.dataset.layout === 'mobile');
    refresh();
  });
  refresh();${tabScript}
})();
</script>
</body>
</html>
`;
}

/* ------------------------------------------------- page region builders --- */

function currentHero() {
    return `<header class="activity-page--hero">
        <span class="activity-heading">${icon}<h2>Morning Threshold Ride</h2></span>
        <p class="muted">Tuesday, December 8, 2026 · Ride · Intervals.icu</p>
        <div class="stats">
            <div class="stat"><span>Duration</span><strong>1:24:10</strong></div>
            <div class="stat"><span>Distance</span><strong>42.3<small>km</small></strong></div>
            <div class="stat"><span>Avg power</span><strong>214<small>W</small></strong></div>
            <div class="stat"><span>Avg HR</span><strong>148<small>bpm</small></strong></div>
            <div class="stat"><span>Load / feedback</span><strong>96<small>power load</small></strong></div>
        </div>
        <div class="button-row"><a class="button secondary" href="index.html">Back to calendar</a></div>
    </header>`;
}

function verdictLine() {
    return `<p class="mock-verdict"><span><strong>Threshold session:</strong> 18 min above 95% of FTP, heart-rate drift 3.1%.
        Expect elevated fatigue; keep tomorrow easy.</span>
        <span class="muted">Heuristic summary from locally available metrics — the full numbers follow below.</span></p>`;
}

function heroGrid() {
    return `<header class="activity-page--hero">
        <span class="activity-heading">${icon}<h2>Morning Threshold Ride</h2></span>
        <p class="muted">Tuesday, December 8, 2026 · Ride · Intervals.icu</p>
        ${verdictLine()}
        <div class="activity-page--grid">
            ${largeMap()}
            <dl class="hero-stats">
                <div class="hero-primary"><dt>Duration</dt><dd>1:24:10</dd></div>
                <div><dt>Distance</dt><dd>42.3<small>km</small></dd></div>
                <div><dt>Elevation</dt><dd>780<small>m</small></dd></div>
                <div><dt>Avg power</dt><dd>214<small>W</small></dd></div>
                <div><dt>Avg HR</dt><dd>148<small>bpm</small></dd></div>
                <div><dt>Load</dt><dd>96<small>power</small></dd></div>
            </dl>
        </div>
        <div class="button-row"><a class="button secondary" href="index.html">Back to calendar</a></div>
    </header>`;
}

const METRIC_ROWS = [
    ['Type', 'Ride (endurance)'], ['Elapsed time', '1:24:10'], ['Moving time', '1:23:44'],
    ['Distance', '42.3 km'], ['Average speed', '30.2 km/h'], ['Max speed', '47.6 km/h'],
    ['Elevation gain', '780 m'], ['Elevation loss', '642 m'], ['Average power', '214 W'],
    ['Normalized power', '236 W'], ['Max power', '312 W'], ['FTP', '245 W'],
    ['Intensity', '84.3%'], ['Variability index', '1.08'], ['Efficiency factor', '1.59'],
    ['Power/HR', '1.45'], ['Work', '1,081 kJ'], ['W\u2032 depletion', '9.8 kJ'],
    ['L/R balance', '48.2 / 51.8'], ['Average heart rate', '148 bpm'], ['Max heart rate', '171 bpm'],
    ['Decoupling', '-2.4%'], ['Average cadence', '88 rpm'], ['Training load (Intervals)', '101'],
    ['Power load', '96'], ['RPE', '7.0/10'], ['Feel', 'Good'], ['Calories', '1,150 kcal'],
    ['Temperature', '9.4 °C'], ['Laps', '42'], ['Device', 'Garmin Edge 540'],
    ['Power meter', 'Favero Assioma Duo'], ['Environment', 'Outdoor, Race'],
];

function detailsSection({withoutZoneRows = false} = {}) {
    const rows = METRIC_ROWS.filter(([label]) => !(withoutZoneRows && /zones/i.test(label)));
    return `<section class="activity-insight">
        <dl class="activity-insight--metrics">
            <div><dt>Elapsed time</dt><dd>1:24:10</dd></div>
            <div><dt>Distance</dt><dd>42.3 km</dd></div>
            <div><dt>Average power</dt><dd>214 W</dd></div>
            <div><dt>Normalized power</dt><dd>236 W</dd></div>
            <div><dt>Average heart rate</dt><dd>148 bpm</dd></div>
            <div><dt>Work</dt><dd>1,081 kJ</dd></div>
        </dl>
        <details class="activity-details">
            <summary>All metrics</summary>
            <dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
        </details>
        <details class="activity-details segment-creator">
            <summary>Save route as segment</summary>
            <p class="muted">Turn this ride's GPS route into a named segment to compare efforts on it (shown on Progress and Segments).</p>
            <div class="button-row">
                <input type="text" maxlength="80" placeholder="Segment name" aria-label="Segment name"/>
                <button type="button">Save segment</button>
            </div>
        </details>
    </section>`;
}

function fileActions() {
    return `<div class="button-row activity-file-actions">
        <button class="secondary">Download FIT</button>
        <button class="secondary">Send to Intervals.icu</button>
        <button class="secondary">Delete</button>
    </div>`;
}

function similarPanel() {
    return `<section class="activity-similar-panel" aria-label="Similar efforts">
        <h3>Similar efforts</h3>
        <div class="mock-segment-row"><span><strong>Threshold 3x8, November 24</strong><span class="muted">same workout shape · 96% similarity</span></span>
            <span>1:22:04</span><span>209 W</span><span class="mock-badge">closest match</span></div>
        <div class="mock-segment-row"><span><strong>River loop tempo, November 10</strong><span class="muted">similar load · 88% similarity</span></span>
            <span>1:41:37</span><span>196 W</span><span class="mock-badge">2nd</span></div>
    </section>`;
}

/* Option cards */

function splitsCard() {
    const rows = [
        ['1', '2:12', '176 W', '132 bpm', '+14 m', false],
        ['2', '2:06', '198 W', '139 bpm', '-3 m', false],
        ['3', '2:01', '242 W', '147 bpm', '+8 m', false],
        ['4', '1:54', '288 W', '156 bpm', '+41 m', true],
        ['5', '1:58', '281 W', '158 bpm', '+55 m', false],
        ['6', '2:04', '262 W', '152 bpm', '+18 m', false],
        ['7', '2:09', '205 W', '143 bpm', '-6 m', false],
        ['8', '2:14', '192 W', '138 bpm', '-21 m', false],
    ];
    return `<section class="panel" aria-label="Splits">
        <h2>Splits</h2>
        <div class="table-scroll"><table class="mock-splits">
            <thead><tr><th>Km</th><th>Time</th><th>Pace</th><th>Avg power</th><th>Avg HR</th><th>Elev</th></tr></thead>
            <tbody>${rows.map(([km, time, pace, watts, hr, elev, best]) =>
                `<tr${best ? ' class="best"' : ''}><td class="pos">${km}</td><td>${time}</td><td>${pace}/km</td><td class="watts">${watts}</td><td>${hr}</td><td>${elev}</td></tr>`).join('')}</tbody>
        </table></div>
        <div class="button-row"><button class="secondary">Show all 42 splits</button></div>
    </section>`;
}

function segmentsCard() {
    return `<section class="panel" aria-label="Segments on this ride">
        <h2>Segments on this ride</h2>
        <div class="mock-segment-row"><span><strong>Hill Road Climb</strong><span class="muted">1.9 km · 4.1% average gradient</span></span>
            <span>4:12</span><span>287 W</span><span class="mock-badge mock-badge--pr">Best effort on this device</span></div>
        <div class="mock-segment-row"><span><strong>River Sprint</strong><span class="muted">820 m · flat</span></span>
            <span>1:48</span><span>331 W</span><span class="mock-badge">2nd of 5 efforts</span></div>
        <div class="mock-segment-row"><span><strong>Mill Road Drag</strong><span class="muted">6.3 km · flat</span></span>
            <span>12:36</span><span>214 W</span><span class="mock-badge">3rd of 4 efforts</span></div>
        <p class="muted">Matched locally against your stored segments. Route unavailable or no match: this card stays away instead of showing empty results.</p>
    </section>`;
}

function reportCard() {
    const rows = [
        ['Best 5 s', 812, '812 W'], ['Best 1 min', 421, '421 W'],
        ['Best 5 min', 296, '296 W'], ['Best 20 min', 251, '251 W'],
    ];
    const max = 850;
    return `<section class="panel" aria-label="Ride report">
        <h2>Ride report</h2>
        <dl class="mock-report">
            ${rows.map(([label, value, text]) => `<div>
                <dt>${label}</dt>
                <span class="bar"><i style="width:${round(value / max * 100)}%"></i><span class="ftp-mark" style="left:${round(FTP / max * 100)}%"></span></span>
                <dd>${text}</dd></div>`).join('')}
        </dl>
        <div class="mock-report-chips">
            <span class="mock-badge">Intensity 84%</span>
            <span class="mock-badge">Variability 1.08</span>
            <span class="mock-badge">W\u2032 used 9.8 kJ</span>
            <span class="mock-badge">Above FTP 4.2 kJ</span>
        </div>
        <p class="muted">Best efforts computed from this ride's recorded stream; the yellow mark is your FTP (245 W).</p>
    </section>`;
}

function zonesCard() {
    const powerZones = [['Z1', 22, '18:29', 'z1'], ['Z2', 41, '34:32', 'z2'], ['Z3', 18, '15:07', 'z3'], ['Z4', 13, '10:57', 'z4'], ['Z5', 6, '5:03', 'z5']];
    const hrZones = [['Z1', 8, '6:44', 'z1'], ['Z2', 31, '26:16', 'z2'], ['Z3', 44, '37:22', 'z3'], ['Z4', 17, '14:28', 'z4']];
    const bars = zones => `<dl class="mock-zone-bars">${zones.map(([id, share, time, cls]) =>
        `<div><dt>${id}</dt><span class="bar ${cls}"><i style="width:${share}%"></i></span><dd>${share}% · ${time}</dd></div>`).join('')}</dl>`;
    return `<section class="panel" aria-label="Zone distribution">
        <h2>Zone distribution</h2>
        <div class="mock-zones">
            <div><h3>Power zones</h3>${bars(powerZones)}</div>
            <div><h3>Heart-rate zones</h3>${bars(hrZones)}</div>
        </div>
        <p class="muted">Zones with no recorded time are omitted, not zeroed. Power zones anchor to your FTP (245 W); heart-rate zones to your threshold heart rate (168 bpm).</p>
    </section>`;
}

function achievementsCard() {
    const trophy = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/></svg>';
    return `<section class="mock-achievements" aria-label="Achievements">
        <div>${trophy}<span><strong>Longest ride so far this year</strong> · 42.3 km (was 38.1 km)<br/><span class="muted">Comparison basis: dated activities recorded on this device in 2026</span></span></div>
        <div>${trophy}<span><strong>New best 5-minute power</strong> · 296 W (was 288 W)<br/><span class="muted">Comparison basis: recorded streams from the last 90 days</span></span></div>
        <div>${trophy}<span><strong>Third ride this week</strong> · streak on track<br/><span class="muted">Comparison basis: this week's dated activities (Monday start)</span></span></div>
    </section>`;
}

function impactCard() {
    return `<section class="panel" aria-label="Training impact">
        <h2>Training impact</h2>
        <dl class="mock-impact">
            <div><dt>Power load</dt><dd>96</dd>${impactSparkline()}</div>
            <div><dt>Fitness</dt><dd>62 <small>to 63</small></dd></div>
            <div><dt>Fatigue</dt><dd>118 <small>to 129</small></dd></div>
        </dl>
        <p><strong>Form today -12, tomorrow -8</strong> (modelled, power based).</p>
        <p class="muted">Fatigue rises after this ride; an easy session fits tomorrow. Modelled from coaching history using power load;
            these are not direct measurements. Device-only rides are excluded from the model.</p>
    </section>`;
}

function analysisPanel() {
    return `<section class="activity-stream-data" aria-label="Full activity data">
        ${smallRouteFigure()}
        ${analysisChart()}
        <p class="activity-stream-note">Full-resolution streams are loaded on demand and held only in this browser session.
            5,050 samples are available for CSV export.</p>
        <button type="button" class="secondary">Download full streams as CSV</button>
    </section>`;
}

/* -------------------------------------------------------- option pages ---- */

const baseTail = `${powerProfileFigure()}
    ${detailsSection()}
    ${fileActions()}
    ${currentStreamPanel()}
    ${similarPanel()}`;

const pages = [];

pages.push({
    file: 'option-01-hero-map.html', optionLabel: 'Mockup 1', title: 'Strava-style hero and map-first layout',
    note: `<strong>Option 1 — hero and map-first layout.</strong> The hero becomes a two-region grid:
        the route map is the visual anchor and the headline stats sit beside it (the primary stat, duration, is enlarged).
        Everything below stays as it is today. Indoor rides without a route fall back to the power profile in the map slot.`,
    content: `<article class="activity-page">${heroGrid()}<ul class="activity-page--body"><li>${baseTail}</li></ul></article>`,
});

pages.push({
    file: 'option-02-splits.html', optionLabel: 'Mockup 2', title: 'Strava-style splits and laps',
    note: `<strong>Option 2 — splits and laps.</strong> A new Splits card under the hero: kilometre rows computed locally
        from the recorded stream, with pace, average power, average heart rate and elevation delta. The best split is
        highlighted; the full table is behind a "show all" disclosure. Trainer rides get 5-minute time splits instead.`,
    content: `<article class="activity-page">${currentHero()}<ul class="activity-page--body"><li>
        ${splitsCard()}${powerProfileFigure()}${detailsSection()}${fileActions()}${currentStreamPanel()}${similarPanel()}
    </li></ul></article>`,
});

pages.push({
    file: 'option-03-segments.html', optionLabel: 'Mockup 3', title: 'Local segment matches on the activity',
    note: `<strong>Option 3 — segment matches.</strong> The segment matching the app already runs for Progress and the
        Segments page, surfaced on the ride itself: matched segments with elapsed time, average power and an honest local
        comparison badge. No public leaderboards — every badge names its basis, and matching respects the discovery budgets.`,
    content: `<article class="activity-page">${currentHero()}<ul class="activity-page--body"><li>
        ${powerProfileFigure()}${detailsSection()}${segmentsCard()}${fileActions()}${currentStreamPanel()}${similarPanel()}
    </li></ul></article>`,
});

pages.push({
    file: 'option-04-analysis-chart.html', optionLabel: 'Mockup 4', title: 'Interactive multi-series analysis chart',
    note: `<strong>Option 4 — aligned analysis chart.</strong> The three separate stream charts become one chart with a
        shared time axis: power, heart rate and cadence lanes, an FTP reference line and a crosshair that reads out every
        lane at the same moment. The cursor sits at 31:05 here; moving it would update all three readouts together.`,
    content: `<article class="activity-page">${currentHero()}<ul class="activity-page--body"><li>
        ${powerProfileFigure()}${detailsSection()}${fileActions()}${analysisPanel()}${similarPanel()}
    </li></ul></article>`,
});

pages.push({
    file: 'option-05-ride-report.html', optionLabel: 'Mockup 5', title: 'SYSTM-style rider report',
    note: `<strong>Option 5 — rider report.</strong> A Sufferfest/SYSTM-style report card: best efforts for fixed durations
        as bars against the FTP mark, plus the headline ratios (intensity, variability, W\u2032 used, work above FTP) as chips.
        Bars fall back to history when no stream is recorded; chips without Intervals details are omitted.`,
    content: `<article class="activity-page">${currentHero()}<ul class="activity-page--body"><li>
        ${reportCard()}${powerProfileFigure()}${detailsSection()}${fileActions()}${currentStreamPanel()}${similarPanel()}
    </li></ul></article>`,
});

const summaryTab = `${heroGrid()}
    <section class="panel" aria-label="Ride summary">${reportCard().replace('<section class="panel" aria-label="Ride report">', '').replace(/<\/section>$/, '')}${zonesCard().replace('<section class="panel" aria-label="Zone distribution">', '').replace(/<\/section>$/, '')}</section>`;
const analysisTab = `${analysisPanel()}${splitsCard()}`;
const routeTab = `${largeMap()}${segmentsCard()}${detailsSection({withoutZoneRows: false})}`;
const filesTab = `${fileActions()}
    <p class="muted">Full-resolution streams are held only in this browser session. FIT downloads are retained locally for the most recent seven rides.</p>
    <div class="button-row"><button class="secondary">Download full streams as CSV</button></div>`;

pages.push({
    file: 'option-06-ride-report-tabs.html', optionLabel: 'Mockup 6', title: 'Zwift-style Ride Report tabs',
    tabs: true,
    note: `<strong>Option 6 — Ride Report tabs.</strong> The whole page behind Zwift-style lenses: Summary, Analysis,
        Route &amp; segments and Files. The tabs here are clickable; with scripting off, the same content renders as one
        long article, so no region becomes unreachable.`,
    content: `<article class="activity-page">
        <div class="mock-tabs" role="tablist" aria-label="Activity detail views">
            <button type="button" role="tab" data-panel="summary" aria-selected="true">Summary</button>
            <button type="button" role="tab" data-panel="analysis" aria-selected="false">Analysis</button>
            <button type="button" role="tab" data-panel="route" aria-selected="false">Route &amp; segments</button>
            <button type="button" role="tab" data-panel="files" aria-selected="false">Files</button>
        </div>
        <div data-tab-panel="summary">${summaryTab}</div>
        <div data-tab-panel="analysis" hidden>${analysisTab}</div>
        <div data-tab-panel="route" hidden>${routeTab}</div>
        <div data-tab-panel="files" hidden>${filesTab}</div>
    </article>`,
});

pages.push({
    file: 'option-07-achievements.html', optionLabel: 'Mockup 7', title: 'Zwift-style local achievements',
    note: `<strong>Option 7 — local achievements.</strong> At most three celebratory facts under the hero, each naming its
        comparison basis so it can never be mistaken for a public record. All computed from history the browser already has.`,
    content: `<article class="activity-page">${currentHero()}${achievementsCard()}<ul class="activity-page--body"><li>
        ${powerProfileFigure()}${detailsSection()}${fileActions()}${currentStreamPanel()}${similarPanel()}
    </li></ul></article>`,
});

pages.push({
    file: 'option-08-training-impact.html', optionLabel: 'Mockup 8', title: 'Intervals.icu-style load impact',
    note: `<strong>Option 8 — training impact.</strong> What this ride did to the PMC model: load in the selected scale,
        fitness and fatigue movement, the modelled form change and a one-line verdict. Modelled numbers stay labelled as
        modelled, exactly like the activities overview totals.`,
    content: `<article class="activity-page">${currentHero()}<ul class="activity-page--body"><li>
        ${powerProfileFigure()}${impactCard()}${detailsSection()}${fileActions()}${currentStreamPanel()}${similarPanel()}
    </li></ul></article>`,
});

pages.push({
    file: 'option-09-zone-histograms.html', optionLabel: 'Mockup 9', title: 'Zone distribution histograms',
    note: `<strong>Option 9 — zone histograms.</strong> The "Power zones" and "Heart-rate zones" text rows become visual
        histograms in the style of the existing heart-rate zone bars, with percentage and time per zone. Zones with no
        recorded time are omitted, not zeroed. The text rows are removed from the All-metrics list in this variant.`,
    content: `<article class="activity-page">${currentHero()}<ul class="activity-page--body"><li>
        ${powerProfileFigure()}${detailsSection({withoutZoneRows: true})}${zonesCard()}${fileActions()}${currentStreamPanel()}${similarPanel()}
    </li></ul></article>`,
});

pages.push({
    file: 'option-10-verdict.html', optionLabel: 'Mockup 10', title: 'Plain-language ride verdict',
    note: `<strong>Option 10 — ride verdict.</strong> One generated sentence under the hero: what kind of session this was,
        from locally available metrics, with its inputs named. The same helper can feed the post-ride "Ride saved" card and
        the Train Now reasoning. Raw metrics stay on the page below it.`,
    content: `<article class="activity-page">${currentHero().replace('<div class="stats">', `${verdictLine()}<div class="stats">`)}<ul class="activity-page--body"><li>
        ${powerProfileFigure()}${detailsSection()}${fileActions()}${currentStreamPanel()}${similarPanel()}
    </li></ul></article>`,
});

pages.push({
    file: 'recommended.html', optionLabel: 'Recommended', title: 'Composed first wave (options 1, 10, 9, 2, 8, 5)',
    note: `<strong>Recommended composition — first wave.</strong> Option 1's hero and map-first layout, with the verdict
        line (10), zone histograms (9), splits (2), training impact (8) and the rider report (5) layered in. Segment
        matches (3) and the interactive analysis chart (4) are the proposed second wave; tabs (6) only if the page proves
        too long, achievements (7) as polish. The current panels (power profile, all-metrics list, stream charts, similar
        efforts) remain in place.`,
    content: `<article class="activity-page">
        ${heroGrid()}
        <ul class="activity-page--body"><li>
            ${reportCard()}
            ${zonesCard()}
            ${splitsCard()}
            ${impactCard()}
            ${powerProfileFigure()}
            ${detailsSection({withoutZoneRows: true})}
            ${fileActions()}
            ${currentStreamPanel()}
            ${segmentsCard()}
            ${similarPanel()}
        </li></ul>
    </article>`,
});

/* Gallery index */

const indexLinks = [
    ['recommended.html', 'Recommended composition', 'First wave: hero/map + verdict + zones + splits + impact + rider report', true],
    ['option-01-hero-map.html', '1 · Hero and map-first layout', 'Strava-style hero with the route as the visual anchor'],
    ['option-02-splits.html', '2 · Splits and laps', 'Strava-style per-kilometre rows from the recorded stream'],
    ['option-03-segments.html', '3 · Local segment matches', 'Matched segments with honest local best-effort badges'],
    ['option-04-analysis-chart.html', '4 · Multi-series analysis chart', 'Power, HR and cadence on one aligned time axis'],
    ['option-05-ride-report.html', '5 · Rider report', 'SYSTM-style best-effort bars against the FTP mark'],
    ['option-06-ride-report-tabs.html', '6 · Ride Report tabs', 'Zwift-style Summary / Analysis / Route / Files lenses'],
    ['option-07-achievements.html', '7 · Local achievements', 'At most three facts, each naming its comparison basis'],
    ['option-08-training-impact.html', '8 · Training impact', 'Intervals.icu-style load, fitness, fatigue and form change'],
    ['option-09-zone-histograms.html', '9 · Zone histograms', 'Time-in-zone bars for power and heart rate'],
    ['option-10-verdict.html', '10 · Ride verdict', 'One plain-language sentence naming its inputs'],
];

const indexContent = `<section class="mock-index">
    <p class="muted">High-fidelity mockups for the activity detail redesign. Every page links the real app stylesheets,
        so the look is the actual product in any color scheme; use the toolbar to switch schemes or the mobile layout.
        Charts and streams are synthesized sample data. The proposal itself is in the
        <a href="../README.md">folder README</a>.</p>
    <div class="mock-index-grid">
        ${indexLinks.map(([href, title, description, recommended]) =>
            `<a href="${href}"${recommended ? ' class="recommended"' : ''}><strong>${title}</strong><small>${description}</small></a>`).join('')}
    </div>
</section>`;

const indexShell = shell({
    file: 'index.html', optionLabel: 'Mockups', title: 'Activity detail redesign — gallery',
    note: `<strong>Review gallery.</strong> Open one page per proposal; the recommended composition combines the first wave.`,
    content: indexContent,
});

/* -------------------------------------------------------------- output --- */

writeFileSync(join(outDir, 'index.html'), indexShell);
for(const page of pages) {
    writeFileSync(join(outDir, page.file), shell(page));
}
console.log(`Wrote index.html and ${pages.length} mockup pages to ${outDir}`);
