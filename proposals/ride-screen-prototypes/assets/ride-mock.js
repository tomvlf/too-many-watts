/*
 * Shared mock data + live simulation for the ride-screen prototypes.
 *
 * Every prototype page includes this file and fills elements marked with
 * data-mock="..." attributes. Open any prototype directly from disk; no build
 * step, no server. Values random-walk around the current workout target so
 * the screens feel live. With prefers-reduced-motion the simulation renders
 * one static frame and stops.
 *
 * Mock scenario: "Over-Under Threshold", FTP 250 W, 28 minutes total.
 */
window.RideMock = (() => {
    'use strict';

    // Zone colours copied from src/platform/ride.js so prototypes match the app.
    const ZONES = [
        { max: 0.54, name: 'Z1 · Recovery',        short: 'Z1', color: '#636468' },
        { max: 0.75, name: 'Z2 · Endurance',       short: 'Z2', color: '#328AFF' },
        { max: 0.87, name: 'Z3 · Tempo',           short: 'Z3', color: '#44A5AB' },
        { max: 0.94, name: 'Z4 · Threshold',       short: 'Z4', color: '#57C057' },
        { max: 1.05, name: 'Z5 · VO2',             short: 'Z5', color: '#F8C73A' },
        { max: 1.20, name: 'Z6 · Anaerobic',       short: 'Z6', color: '#FF663A' },
        { max: Infinity, name: 'Z7 · Neuromuscular', short: 'Z7', color: '#FE340B' },
    ];

    const FTP = 250;
    const MAX_W = 300; // profile plot headroom, same idea as rideTimeline maximumPower

    // Warmup 5:00 @150, 3x (4:00 @250 over, 2:00 @200 under), cooldown 5:00 @140.
    const STEPS = [
        { dur: 300, w: 150, label: 'Warmup' },
        { dur: 240, w: 250, label: 'Over · 4:00 @ 250 W' },
        { dur: 120, w: 200, label: 'Under · 2:00 @ 200 W' },
        { dur: 240, w: 250, label: 'Over · 4:00 @ 250 W' },
        { dur: 120, w: 200, label: 'Under · 2:00 @ 200 W' },
        { dur: 240, w: 250, label: 'Over · 4:00 @ 250 W' },
        { dur: 120, w: 200, label: 'Under · 2:00 @ 200 W' },
        { dur: 300, w: 140, label: 'Cooldown' },
    ];
    const DURATION = STEPS.reduce((sum, s) => sum + s.dur, 0);
    const CUM = [];
    STEPS.reduce((acc, s) => { CUM.push(acc); return acc + s.dur; }, 0);

    const state = {
        t: 310,              // start inside the first "over" block
        power: 246,
        cadence: 91,
        hr: 149,
        workout: 'Over-Under Threshold',
    };

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function zoneFor(w) {
        if (!Number.isFinite(w) || w <= 0) return null;
        return ZONES.find(z => w / FTP < z.max) || ZONES[ZONES.length - 1];
    }

    function stepAt(t) {
        for (let i = 0; i < STEPS.length; i++) {
            if (t < CUM[i] + STEPS[i].dur) return { index: i, step: STEPS[i], start: CUM[i] };
        }
        return { index: STEPS.length - 1, step: STEPS[STEPS.length - 1], start: CUM[CUM.length - 1] };
    }

    function clock(s) {
        s = Math.max(0, Math.round(s));
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
        const mm = String(m).padStart(2, '0'), ss = String(r).padStart(2, '0');
        return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
    }

    // SVG bars for the workout profile, viewBox 1000x180 like src rideProfile().
    function profileSVG() {
        const bars = STEPS.map((s, i) => {
            const x = CUM[i] / DURATION * 1000;
            const w = s.dur / DURATION * 1000;
            const h = Math.max(3, s.w / MAX_W * 180);
            const z = zoneFor(s.w);
            return `<rect x="${x.toFixed(1)}" y="${(180 - h).toFixed(1)}" width="${Math.max(0.5, w - 0.6).toFixed(1)}" height="${h.toFixed(1)}" fill="${z.color}" rx="1"><title>${clock(CUM[i])} · ${s.label}</title></rect>`;
        }).join('');
        return `<svg viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <line x1="0" x2="1000" y1="90" y2="90" stroke="rgba(255,255,255,.12)" stroke-width="1" vector-effect="non-scaling-stroke"/>
            ${bars}</svg>`;
    }

    const tickHooks = [];

    function update() {
        const { step, start } = stepAt(state.t);
        const target = step.w;
        const zone = zoneFor(target);
        const countdown = start + step.dur - state.t;
        const nextIndex = STEPS.findIndex((s, i) => CUM[i] > state.t);
        const next = nextIndex === -1 ? null : STEPS[nextIndex];
        const share = state.t / DURATION;

        document.querySelectorAll('[data-mock]').forEach(el => {
            const key = el.dataset.mock;
            switch (key) {
                case 'profile': if (!el.dataset.done) { el.innerHTML = profileSVG(); el.dataset.done = '1'; } break;
                case 'cursor': el.style.left = `${share * 100}%`; break;
                case 'progress': el.value = share; break;
                case 'power': el.textContent = Math.round(state.power); break;
                case 'target': el.textContent = target; break;
                case 'targetPct': el.textContent = Math.round(target / FTP * 100) + '%'; break;
                case 'delta': {
                    const d = Math.round(state.power - target);
                    el.textContent = (d >= 0 ? '+' : '') + d;
                    el.dataset.dir = d >= 0 ? 'over' : 'under';
                    break;
                }
                case 'zone': el.textContent = zone ? zone.name : '—'; break;
                case 'zoneShort': el.textContent = zone ? zone.short : ''; break;
                case 'zoneColor': el.style.setProperty('--zone', zone ? zone.color : '#888'); break;
                case 'countdown': el.textContent = clock(countdown); break;
                case 'interval': el.textContent = step.label; break;
                case 'next': el.textContent = next ? `Next: ${next.label}` : 'Last interval'; break;
                case 'elapsed': el.textContent = clock(state.t); break;
                case 'remaining': el.textContent = clock(DURATION - state.t); break;
                case 'cadence': el.textContent = Math.round(state.cadence); break;
                case 'hr': el.textContent = Math.round(state.hr); break;
                case 'powerFill': el.style.width = `${Math.min(100, state.power / MAX_W * 100)}%`; break;
                case 'targetFill': el.style.width = `${target / MAX_W * 100}%`; break;
                case 'powerArc': {
                    const c = 2 * Math.PI * 42;
                    el.style.strokeDashoffset = String(c * (1 - Math.min(1, state.power / MAX_W)));
                    break;
                }
                case 'hrArc': {
                    const c = 2 * Math.PI * 36;
                    el.style.strokeDashoffset = String(c * (1 - (state.hr - 90) / (190 - 90)));
                    break;
                }
                case 'cadArc': {
                    const c = 2 * Math.PI * 36;
                    el.style.strokeDashoffset = String(c * (1 - Math.min(1, state.cadence / 120)));
                    break;
                }
            }
        });
        document.querySelectorAll('[data-mock-bg]').forEach(el => {
            el.style.setProperty('--zone', zone ? zone.color : '#328AFF');
        });
        tickHooks.forEach(fn => fn(state, { target, zone, countdown, share }));
    }

    function tick() {
        const { step } = stepAt(state.t);
        // Random walk around the current target; clamp so it stays believable.
        state.power = Math.min(MAX_W - 10, Math.max(80, state.power + (step.w - state.power) * 0.25 + (Math.random() - 0.5) * 14));
        state.cadence = Math.min(118, Math.max(70, state.cadence + (Math.random() - 0.5) * 5));
        state.hr = Math.min(178, Math.max(120, state.hr + (Math.random() - 0.5) * 2 + 0.05));
        state.t += 1;
        if (state.t > DURATION) state.t = DURATION;
        update();
    }

    function start() {
        update();
        if (!reduced) window.setInterval(tick, 1000);
    }

    return { ZONES, FTP, STEPS, DURATION, state, zoneFor, stepAt, clock, profileSVG, start,
        onTick: fn => tickHooks.push(fn), reduced };
})();
