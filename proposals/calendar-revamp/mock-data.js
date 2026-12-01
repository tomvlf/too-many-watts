/*
 * Shared mock dataset for the calendar-revamp prototypes. Deterministic (seeded), fully local:
 * no network, no app code. Open any prototype-*.html next to this file in a browser.
 *
 * Shape: window.TMW_MOCK = { today, zoneColors, families, days: [{date, entries: [...] }] }
 * Entry: { id, kind: 'activity'|'planned'|'missed', source: 'coach'|'local'|'intervals',
 *          name, sport: 'cycling'|'running', durationMin, distanceKm, load, family, zone, status }
 */
(function () {
    const TODAY = '2026-12-01';
    const ZONE_COLORS = ['#636468', '#328AFF', '#44A5AB', '#57C057', '#F8C73A', '#FF663A', '#FE340B'];
    const FAMILIES = ['Endurance', 'Tempo', 'Threshold', 'VO2', 'Recovery', 'Long ride', 'Hills', 'Easy run'];

    const iso = d => d.toISOString().slice(0, 10);
    const addDays = (date, n) => {
        const d = new Date(`${date}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + n);
        return iso(d);
    };
    let seed = 42;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pick = list => list[Math.floor(rnd() * list.length)];

    const days = [];
    for(let i = 119; i >= -28; i--) {
        const date = addDays(TODAY, -i);
        const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
        const entries = [];
        if(i > 0) {
            // Past: mostly completed activities, some missed coach sessions, rest days.
            const roll = rnd();
            if(dow === 0 || roll < 0.16) {
                // rest day, no entries
            } else if(roll < 0.26) {
                entries.push({id: `m-${date}`, kind: 'missed', source: 'coach', status: 'missed',
                    name: `Coach: ${pick(FAMILIES)}`, sport: 'cycling', durationMin: 60 + Math.floor(rnd() * 60),
                    distanceKm: 0, load: 0, family: pick(FAMILIES), zone: 2});
            } else {
                const running = rnd() < 0.25;
                const durationMin = running ? 25 + Math.floor(rnd() * 50) : 45 + Math.floor(rnd() * 150);
                const distanceKm = running ? +(durationMin * 0.16).toFixed(1) : +(durationMin * 0.55).toFixed(1);
                entries.push({id: `a-${date}`, kind: 'activity', source: 'local', status: 'done',
                    name: running ? 'Easy run' : pick(['Endurance ride', 'Tempo ride', 'Long ride', 'Recovery spin', 'Hills']),
                    sport: running ? 'running' : 'cycling', durationMin, distanceKm,
                    load: Math.round(20 + rnd() * 120), family: pick(FAMILIES), zone: 1 + Math.floor(rnd() * 5)});
            }
        } else if(i <= 0) {
            // Future (and today): planned workouts from the coach or scheduled locally.
            if(dow !== 0 && rnd() > 0.22) {
                const coach = rnd() < 0.6;
                entries.push({id: `p-${date}`, kind: 'planned', source: coach ? 'coach' : 'local',
                    status: 'scheduled', name: coach ? `Coach: ${pick(FAMILIES)}` : pick(['Endurance ride', 'VO2 intervals', 'Easy run']),
                    sport: rnd() < 0.2 ? 'running' : 'cycling', durationMin: 45 + Math.floor(rnd() * 90),
                    distanceKm: 0, load: Math.round(40 + rnd() * 90), family: pick(FAMILIES), zone: 1 + Math.floor(rnd() * 5)});
            }
        }
        days.push({date, entries});
    }

    window.TMW_MOCK = {today: TODAY, zoneColors: ZONE_COLORS, families: FAMILIES, days};
    window.TMW_UTILS = {
        addDays,
        dayLoad: day => day.entries.reduce((t, e) => t + (e.load || 0), 0),
        fmtDuration: min => min >= 60 ? `${Math.floor(min / 60)} h ${min % 60 ? `${min % 60} min` : ''}`.trim() : `${min} min`,
        fmtDistance: km => km > 0 ? `${km.toFixed(1)} km` : '—',
        weekday: date => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${date}T00:00:00Z`).getUTCDay()],
        monthLabel: date => new Date(`${date}T00:00:00Z`).toLocaleString('en', {month: 'long', year: 'numeric', timeZone: 'UTC'}),
        dayLabel: date => new Date(`${date}T00:00:00Z`).toLocaleString('en', {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'}),
    };
})();
