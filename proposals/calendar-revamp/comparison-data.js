(function () {
    const plan = (id, name, minutes, family, status = 'scheduled', source = 'Coach') =>
        ({id, name, minutes, family, status, source, kind: 'plan', sport: 'cycling'});
    const ride = (id, name, minutes, distance, family, planId = null, load = null, sport = 'cycling') =>
        ({id, name, minutes, distance, family, planId, load, sport, kind: 'record', source: 'Local recording'});
    const week = (start, entries) => Array.from({length: 7}, (_, index) => {
        const date = new Date(`${start}T12:00:00Z`);
        date.setUTCDate(date.getUTCDate() + index);
        return {date: date.toISOString().slice(0, 10), entries: entries[index]};
    });

    // Links are explicit fixture provenance, never inferred from a date or duration match.
    window.TMW_COMPARISON = {
        today: '2026-12-03',
        weeks: [
            week('2026-11-23', [
                [plan('p01', 'Aerobic foundation', 60, 'Aerobic', 'completed'),
                    ride('a01', 'After-work endurance', 62, 28.1, 'Aerobic', 'p01', 42)],
                [],
                [plan('p02', 'Threshold steps', 50, 'Hard', 'completed'),
                    ride('a02', 'Threshold steps', 48, 23.2, 'Hard', 'p02', 62)],
                [ride('a03', 'Lunch run', 30, 5.2, 'Easy', null, null, 'running')],
                [plan('p03', 'Easy spin', 30, 'Easy', 'missed')],
                [plan('p04', 'Long endurance', 120, 'Long', 'completed'),
                    ride('a04', 'Saturday lanes', 132, 64.8, 'Long', 'p04', 86)],
                [],
            ]),
            week('2026-11-30', [
                [plan('p1', 'Aerobic foundation', 60, 'Aerobic', 'completed'),
                    ride('a1', 'Sunset endurance', 64, 31.2, 'Aerobic', 'p1', 44)],
                [plan('p2', 'Threshold steps', 50, 'Hard', 'missed')],
                [plan('p3', 'Easy spin', 40, 'Easy', 'completed'),
                    ride('a3', 'Easy spin', 38, 17.4, 'Easy', 'p3', 18),
                    ride('a4', 'Lunch run', 25, 4.3, 'Easy', null, null, 'running')],
                [ride('a5', 'Morning commute', 22, 8.6, 'Easy'),
                    plan('p4', 'Over-under intervals', 55, 'Hard', 'scheduled', 'Intervals.icu')],
                [plan('p5', 'Recovery spin', 30, 'Easy')],
                [plan('p6', 'Long endurance', 150, 'Long', 'scheduled', 'Local calendar')],
                [],
            ]),
            week('2026-12-07', [
                [plan('p7', 'Aerobic foundation', 60, 'Aerobic')],
                [plan('p8', 'VO2 repeats', 45, 'Hard')],
                [],
                [plan('p9', 'Tempo progression', 65, 'Aerobic', 'scheduled', 'Intervals.icu')],
                [plan('p10', 'Recovery spin', 30, 'Easy')],
                [plan('p11', 'Long endurance', 120, 'Long')],
                [],
            ]),
        ],
    };
})();
