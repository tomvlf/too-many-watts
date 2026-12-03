/*
 * Shared mock data + tiny SVG builders for the home-screen prototypes.
 * Every prototype renders the same rider state that the real dashboard()
 * in src/platform/ui.js renders from coaching/activity data, so the
 * prototypes are comparable against each other and against the live app.
 */
window.TMW = (() => {

    const data = {
        rider: { ftp: 250, weight: 72, sport: 'cycling' },
        goal: { name: '100-mile Gran Fondo', date: '24 May', daysLeft: 84 },
        daily: {
            status: 'planned',
            title: 'Sweet Spot +2',
            family: 'Sweet spot',
            duration: 75,
            reason: 'Quality session fits your readiness and this week\u2019s load. Next hard day is Saturday.',
            snapshotDate: '12 Feb'
        },
        streak: { current: 6, longest: 11, last: 'yesterday' },
        week: { hours: 4.2, rides: 3, adherence: 0.67, done: 2, due: 3 },
        heat: [42, 68, 0, 55, 74, 61, 88],           // Mon..Sun load, today = Sun(88)? keep generic
        heatDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Today'],
        loads8: [180, 210, 195, 240, 225, 260, 248, 272],
        load: { weekly: 272, acute: 248, chronic: 231, form: -17, source: 'power', confidence: 'medium' },
        activities: [
            { day: 'Today',     name: 'Sweet Spot +2 (planned)', duration: '75 min', load: '--',  power: '--',  zone: 'Sweet spot' },
            { day: 'Yesterday', name: 'Endurance ride',           duration: '1h 50m', load: '88', power: '178 W', zone: 'Endurance' },
            { day: 'Sat',       name: 'VO2max 5x3',               duration: '1h 05m', load: '74', power: '231 W', zone: 'VO2 max' },
            { day: 'Thu',       name: 'Tempo 2x20',               duration: '1h 30m', load: '61', power: '205 W', zone: 'Tempo' },
            { day: 'Tue',       name: 'Recovery spin',            duration: '45 min', load: '28', power: '141 W', zone: 'Recovery' }
        ],
        coachNote: 'Keep today\u2019s sweet spot honest \u2014 if form stays negative, swap Saturday\u2019s hard session for endurance.',
        workoutProfile: [ // minutes, %FTP for "Sweet Spot +2"
            [0, 60], [10, 75], [10, 88], [12, 88], [5, 60], [12, 91], [5, 60], [10, 75], [10, 55]
        ]
    };

    const svgOpen = (w, h, label) =>
        `<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" role="img" aria-label="${label}" preserveAspectRatio="none">`;

    /** Filled sparkline / area chart from an array of numbers. */
    function spark(values, w = 120, h = 36, color = 'currentColor', fill = true) {
        const max = Math.max(...values, 1), min = Math.min(...values, 0);
        const step = w / (values.length - 1);
        const pts = values.map((v, i) => [i * step, h - 2 - ((v - min) / (max - min || 1)) * (h - 4)]);
        const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
        const area = fill ? `<path d="${line} L${w},${h} L0,${h} Z" fill="${color}" opacity="0.14" stroke="none"/>` : '';
        return `${svgOpen(w, h, 'trend chart')}${area}<path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
    }

    /** Workout power profile (step area) like rideProfile() in the app. */
    function profile(w = 560, h = 120, color = '#0e7a4f') {
        const rows = data.workoutProfile;
        const total = rows.reduce((s, r) => s + r[0], 0);
        const maxPct = Math.max(...rows.map(r => r[1]));
        let x = 0;
        let d = '';
        for (const [mins, pct] of rows) {
            const x2 = x + (mins / total) * w;
            const y = h - (pct / maxPct) * (h - 8) - 4;
            d += `M${x.toFixed(1)},${h} L${x.toFixed(1)},${y.toFixed(1)} L${x2.toFixed(1)},${y.toFixed(1)} L${x2.toFixed(1)},${h} Z `;
            x = x2;
        }
        return `${svgOpen(w, h, 'Workout power profile, sweet spot intervals')}
            <path d="${d}" fill="${color}" opacity="0.22"/>
            ${rows.map(([mins, pct], i) => {
                const x1 = rows.slice(0, i).reduce((s, r) => s + r[0], 0) / total * w;
                const x2 = (rows.slice(0, i + 1).reduce((s, r) => s + r[0], 0)) / total * w;
                const y = h - (pct / maxPct) * (h - 8) - 4;
                return `<line x1="${x1.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${color}" stroke-width="3"/>`;
            }).join('')}
        </svg>`;
    }

    /** Vertical bar chart (8-week load). */
    function bars(values, w = 480, h = 140, color = 'currentColor', labels = []) {
        const max = Math.max(...values, 1);
        const bw = w / values.length;
        return `${svgOpen(w, h, 'bar chart')}${values.map((v, i) => {
            const bh = (v / max) * (h - 22);
            return `<rect x="${(i * bw + bw * 0.18).toFixed(1)}" y="${(h - 18 - bh).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${color}" opacity="${0.45 + 0.55 * (v / max)}"/>
            ${labels[i] ? `<text x="${(i * bw + bw / 2).toFixed(1)}" y="${h - 4}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".6">${labels[i]}</text>` : ''}`;
        }).join('')}</svg>`;
    }

    /** 7-day heat strip cells. */
    function heat() {
        const max = Math.max(...data.heat);
        return data.heat.map((v, i) => {
            const level = v === 0 ? 0 : 1 + Math.min(3, Math.ceil(v / max * 4));
            return `<div class="heat-cell h${level}" title="${data.heatDays[i]}: ${v} load"><strong>${v || '–'}</strong><span>${data.heatDays[i]}</span></div>`;
        }).join('');
    }

    /** Readiness / form ring. pct 0..100 */
    function ring(pct, size = 180, stroke = 14, color = '#0e7a4f') {
        const r = (size - stroke) / 2, c = 2 * Math.PI * r;
        return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${pct} percent">
            <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".12" stroke-width="${stroke}"/>
            <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
                stroke-dasharray="${(c * pct / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
        </svg>`;
    }

    const icon = p => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;

    const icons = {
        home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>',
        library: '<path d="M4 5h4v14H4zM10 5h4v14h-4z"/><path d="M16 6l3.5 13.5"/>',
        coach: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/>',
        calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
        progress: '<path d="M4 19V9M10 19V5M16 19v-8M22 19H2"/>',
        settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0z"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
        bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/>'
    };

    /** Inject the app shell (sidebar, topbar, mobile bottom bar) around #content. */
    function chrome(active = 'Overview') {
        const items = [
            ['Overview', 'home', '#'], ['Library', 'library', '#'], ['Coach', 'coach', '#'],
            ['Calendar', 'calendar', '#'], ['Progress', 'progress', '#'], ['Settings', 'settings', '#']
        ];
        const nav = items.map(([label, ic]) =>
            `<a href="#" ${label === active ? 'aria-current="page"' : ''}>${icon(icons[ic])}${label}</a>`).join('');
        document.body.insertAdjacentHTML('afterbegin', `
            <a class="skip-link" href="#content">Skip to content</a>
            <div class="app">
                <aside class="sidebar">
                    <div class="brand">${icon(icons.bolt)} Too Many Watts</div>
                    <nav aria-label="Main">${nav}</nav>
                    <div class="foot">Data stays on this device</div>
                </aside>
                <div class="main">
                    <header class="topbar">
                        <h1 id="route-title">${active === 'Overview' ? 'Ready to ride?' : active}</h1>
                        <span class="spacer"></span>
                        <span class="device"><i aria-hidden="true"></i> KICKR SNAP · connected</span>
                    </header>
                    <main class="content" id="content"></main>
                </div>
            </div>
            <nav class="bottombar" aria-label="Mobile">${nav}</nav>
        `);
        const content = document.getElementById('content');
        const main = document.getElementById('page');
        if (main) { content.appendChild(main); main.removeAttribute('id'); }
    }

    return { data, spark, profile, bars, heat, ring, icon, icons, chrome };
})();
