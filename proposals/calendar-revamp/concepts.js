(function () {
    const concepts = [
        {id: 1, slug: 'month-heatmap', name: 'Month heatmap', level: 'Original, upgraded',
            thesis: 'Read the month. Keep every intention visible.',
            description: 'A familiar month grid layers separate event markers over known recorded load, with exact day details alongside.',
            caption: 'Blue density represents known recorded load, never planned load. A question mark means recorded load is unavailable. Faded dates outside the three sample weeks have no fixture data, not zero training.'},
        {id: 2, slug: 'journal-feed', name: 'Journal feed', level: 'Original, upgraded',
            thesis: 'Read what happened, one date at a time.',
            description: 'A reverse-chronological journal opens each date inline, keeping plans and recordings as separate entries.',
            caption: 'The journal includes every date in the selected sample week, including future plans and empty dates. Open a date for its separate intentions and recordings.'},
        {id: 3, slug: 'week-planner', name: 'Week planner', level: 'Original, upgraded',
            thesis: 'Make space for the training you intend to do.',
            description: 'Seven dated columns hold duration-scaled blocks, with hollow plans and solid recordings on one time scale.',
            caption: 'Block height represents minutes on the same scale for plans and recordings, not intensity or adherence. Workout families are text labels, not physiological zones. Scroll the week locally on small screens.'},
        {id: 4, slug: 'year-heatmap', name: 'Year heatmap', level: 'Original, upgraded',
            thesis: 'Find the training within the bigger picture.',
            description: 'A full-year matrix locates the three sample weeks without inventing a year of training. A month navigator supports day inspection.',
            caption: 'Only 23 November-13 December has fixture data. Other dates are unavailable, not rest days. Blue density is known recorded load; a question mark means unavailable load. Use the month navigator for larger date targets.'},
        {id: 5, slug: 'plan-timeline', name: 'Plan timeline', level: 'Original, upgraded',
            thesis: 'See the plan unfold beyond a single week.',
            description: 'Three dated week lanes retain plans, explicit misses and separate recordings across the sample horizon.',
            caption: 'All three sample weeks stay in view. Dashed plans and solid recordings remain separate, even when explicitly linked. Bars share one minutes scale within each date column. Selecting another week updates the detail and whole-week totals.'},
        {id: 6, slug: 'split-rail', name: 'Split rail', level: 'Original, upgraded',
            thesis: 'Navigate the month. Read the week. Inspect the day.',
            description: 'A compact month navigator, dated agenda and shared detail panel keep three levels of context together.',
            caption: 'The month rail navigates only dates in the sample. The agenda shows the selected week. Plans and recordings are separate; an empty date does not imply rest.'},
        {id: 7, slug: 'carbon-copy', name: 'Carbon copy', level: 'Familiar, rethought',
            thesis: 'Keep the intention. Put the real training beside it.',
            description: 'A paired ledger keeps the original plan visible, even when the ride went differently.',
            caption: 'Plans and recordings remain separate. Only an explicit link in the sample data connects a session to a recording.'},
        {id: 8, slug: 'training-line', name: 'Training line', level: 'Novel, still navigable',
            thesis: 'A week is a journey, not a collection of boxes.',
            description: 'Move through the week along a single line. Filled stations have recordings; open stations show what is ahead.',
            caption: 'The line represents dates, not a GPS route. A filled station means a recording exists, not that every planned session was completed.'},
        {id: 9, slug: 'effort-mirror', name: 'Effort mirror', level: 'Familiar, rethought',
            thesis: 'See the difference between the plan and the ride.',
            description: 'Planned minutes extend left. Recorded minutes extend right. Each date is the hinge.',
            caption: 'Both sides share one minutes scale. Daily totals compare time, not workout compliance; an unlinked ride does not fulfil a plan.'},
        {id: 10, slug: 'training-score', name: 'Training score', level: 'Novel, still navigable',
            thesis: 'Read the rhythm of your training week.',
            description: 'Training families become lanes. Hollow notes are plans; solid notes are recordings. Length shows time.',
            caption: 'Lanes describe workout families, not power zones. Each note is one separate event; a recording and its linked plan both stay visible.'},
        {id: 11, slug: 'week-orbit', name: 'Week orbit', level: 'Experimental',
            thesis: 'Give the whole week one continuous shape.',
            description: 'An outer orbit holds intentions. An inner orbit holds recordings. Seven dated sectors keep the two in sync.',
            caption: 'Read clockwise from Monday. Outer dashed arcs are plans; inner solid arcs are recordings. Arc length uses the same minutes scale on both rings.'},
        {id: 12, slug: 'match-board', name: 'Match board', level: 'Familiar, rethought',
            thesis: 'See exactly which ride belongs to which plan.',
            description: 'Separate event ports, joined only by an explicit link. Extra training stays visibly independent.',
            caption: 'A connector means an explicit plan link, not matching dates or similar durations. Unconnected recordings are additional training.'},
        {id: 13, slug: 'minute-tiles', name: 'Minute tiles', level: 'Novel, still navigable',
            thesis: 'Give every ten minutes a little space.',
            description: 'Sessions become runs of hollow or solid tiles. Short final tiles retain the exact duration.',
            caption: 'One full tile represents 10 minutes. A short tile shows the exact remainder. Tiles represent time, not load, power or a training score.'},
        {id: 14, slug: 'week-climb', name: 'Week climb', level: 'Experimental',
            thesis: 'Watch a week of intentions and recordings take shape.',
            description: 'Two cumulative staircases show how planned and recorded minutes build through the week.',
            caption: 'These are cumulative minutes in the sample, not elevation, fitness or adherence. The recording line ends at sample today, never projects into future dates, and does not imply a plan was fulfilled.'},
        {id: 15, slug: 'outcome-shelves', name: 'Outcome shelves', level: 'Familiar, rethought',
            thesis: 'A place for the plan. A place for the unexpected.',
            description: 'Group the week by explicit outcomes without losing the date on any session.',
            caption: 'Shelves describe sample relationships, not an automatic compliance judgement. Missed status is explicit; no recording alone never marks a plan missed.'},
        {id: 16, slug: 'focus-strip', name: 'Focus strip', level: 'Novel, still navigable',
            thesis: 'Give one date room. Keep the whole week in sight.',
            description: 'One date opens into the week. Its neighbours retain compact, separate plan and recording summaries.',
            caption: 'Select a date to open its entries without leaving the week. Summaries distinguish planned and recorded time; no entry is not a rest-day judgement.'},
        {id: 17, slug: 'view-modes', name: 'View modes', level: 'Combined prototype',
            thesis: 'One calendar, three lenses.',
            description: 'An Activities / Week / Month / Year view switcher moves between a Dreeve-style activities list, the carbon-copy ledger, the calendar month grid and the year heatmap. Plans and recordings are always shown together.',
            caption: 'There is no plans/recordings filter: every view always shows both. Switch views to change the lens, not the data. The Activities view lists every recording and opens the same day detail. Month-view markers carry a sport icon (ride/run); Intervals.icu plans keep a distinct cyan marker. Day selection, week navigation and the detail panel stay shared across all four views.'},
    ];
    const data = window.TMW_COMPARISON;
    // Concept 17 never changes filter, so plans and recordings are always shown together.
    const state = {week: 1, selected: data.today, filter: 'both', view: 'calendar'};
    const number = Number(document.body.dataset.concept);
    const concept = concepts.find(item => item.id === number);
    const svgNS = 'http://www.w3.org/2000/svg';

    function el(tag, attrs = {}, ...children) {
        const node = document.createElement(tag);
        for(const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
        node.append(...children.flat().filter(child => child !== null && child !== undefined));
        return node;
    }

    function svg(tag, attrs = {}, ...children) {
        const node = document.createElementNS(svgNS, tag);
        for(const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
        node.append(...children.flat());
        return node;
    }

    function icon(name) {
        const paths = {
            left: 'm14 5-7 7 7 7', right: 'm10 5 7 7-7 7',
            check: 'm5 12 4 4L19 6', plan: 'M6 4v4m12-4v4M4 10h16M4 6h16v14H4z',
            missed: 'm7 7 10 10M17 7 7 17',
        };
        // Multi-part glyphs: sport icons for the calendar markers and the Intervals.icu bolt.
        const shapes = {
            bike: [svg('circle', {cx: '6.5', cy: '16.5', r: '3.2'}), svg('circle', {cx: '17.5', cy: '16.5', r: '3.2'}),
                svg('path', {d: 'M6.5 16.5 10 9h4.5l3 7.5M10 9l3.5 7.5M9.5 6.5h3'})],
            run: [svg('circle', {cx: '13.5', cy: '4.8', r: '1.7'}),
                svg('path', {d: 'M13 8l-3.2 3.6 3 2.9-1.2 5M9.8 11.6 6.5 13M13 8l4 1.8 2.5-1.2'})],
            intervals: [svg('path', {d: 'M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z'})],
        };
        return svg('svg', {viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
            'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true'},
        shapes[name] ?? [svg('path', {d: paths[name]})]);
    }

    const fmt = date => new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'})
        .format(new Date(`${date}T12:00:00Z`));
    const weekday = date => new Intl.DateTimeFormat('en-GB', {weekday: 'short', timeZone: 'UTC'})
        .format(new Date(`${date}T12:00:00Z`));
    const duration = minutes => minutes >= 60
        ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;
    const events = (day, kind) => day.entries.filter(entry => entry.kind === kind);
    const total = (day, kind) => events(day, kind).reduce((sum, entry) => sum + entry.minutes, 0);
    const visible = entry => state.filter === 'both' || state.filter === entry.kind;
    const visibleEvents = day => day.entries.filter(visible);
    const weekDays = () => data.weeks[state.week];
    const range = () => `${fmt(weekDays()[0].date)} - ${fmt(weekDays()[6].date)}`;
    const file = item => `prototype-${item.id}-${item.slug}.html`;
    const label = day => `${weekday(day.date)} ${fmt(day.date)}`;

    function status(entry) {
        const kind = entry.kind === 'record' ? 'record' : entry.status === 'missed' ? 'missed' : 'plan';
        const text = entry.kind === 'record' ? 'Recorded'
            : entry.status === 'missed' ? 'Missed plan'
                : entry.status === 'completed' ? 'Plan with linked recording' : 'Planned';
        return el('span', {class: `status ${kind}`}, icon(kind === 'record' ? 'check' : kind), text);
    }

    function dayLabel(day) {
        return el('span', {class: 'day-label'}, weekday(day.date),
            el('small', {}, fmt(day.date)),
            day.date === data.today ? el('span', {class: 'today-tag'}, 'Today') : null);
    }

    function compact(entry) {
        return el('span', {class: 'entry-compact'}, status(entry),
            el('span', {class: 'event-name'}, entry.name),
            el('span', {class: 'event-meta'}, `${duration(entry.minutes)} / ${entry.sport === 'running' ? 'Run' : 'Ride'}`));
    }

    function selectDay(date) {
        const week = data.weeks.findIndex(days => days.some(day => day.date === date));
        if(week !== state.week) {
            state.week = week;
            state.selected = date;
            renderView();
            document.querySelector(`button[data-day="${date}"]`)?.focus();
            return;
        }
        state.selected = date;
        // Keep the focused control mounted when selecting a day or changing a filter.
        document.querySelectorAll('[data-day]').forEach(control => {
            const selected = control.dataset.day === date;
            if(control.namespaceURI === svgNS) {
                if(selected) control.setAttribute('aria-current', 'date');
                else control.removeAttribute('aria-current');
            } else {
                control.setAttribute('aria-pressed', String(selected));
                if(control.hasAttribute('aria-expanded')) control.setAttribute('aria-expanded', String(selected));
            }
        });
        renderDetail();
    }

    function dayButton(day, className, ...children) {
        const button = el('button', {type: 'button', class: className, 'data-day': day.date,
            'aria-pressed': String(day.date === state.selected), 'aria-label': `Inspect ${label(day)}`}, ...children);
        if(className === 'journal-day') button.setAttribute('aria-expanded', String(day.date === state.selected));
        button.addEventListener('click', () => selectDay(day.date));
        return button;
    }

    function header() {
        return el('header', {class: 'app-header'},
            el('div', {class: 'brand'}, el('img', {src: '../../src/images/logo/tmw-logo-horizontal-exact.svg',
                alt: 'Too Many Watts', width: '180', height: '44'})),
            el('nav', {class: 'header-links', 'aria-label': 'Proposal navigation'},
                el('a', {href: 'index.html'}, 'All concepts'),
                el('a', {href: 'README.md'}, 'Design notes'),
                el('a', {href: 'index.html', 'aria-current': 'page'}, 'Calendar lab')));
    }

    function gallery() {
        const main = el('main', {id: 'main', class: 'workspace'},
            el('h1', {}, 'More than a calendar.'),
            el('p', {class: 'gallery-intro'}, 'Seventeen interactive alternatives connect what you planned with what you actually did. '
                + 'The same sample week, from practical to experimental. Open a concept, select a day, '
                + 'filter plans and recordings, or move between three weeks. The six upgraded originals come first.'));
        const cards = el('div', {class: 'gallery'});
        for(const item of [...concepts.slice(0, 6), ...concepts.slice(11), ...concepts.slice(6, 11)]) {
            cards.append(el('a', {href: file(item), class: 'gallery-link'},
                el('img', {src: `screenshots/${item.id}-desktop.png`, width: '1440', height: '1000',
                    alt: `${item.name} calendar layout`, loading: 'lazy'}),
                el('div', {class: 'gallery-copy'}, el('h2', {}, `${item.id}. ${item.name}`),
                    el('p', {}, item.description), el('small', {}, item.level))));
        }
        main.append(cards);
        document.body.replaceChildren(header(), main);
    }

    function renderDetail() {
        const day = weekDays().find(item => item.date === state.selected);
        const detail = document.getElementById('detail');
        detail.replaceChildren(el('h2', {id: 'detail-title'}, day.date === data.today ? 'Today, in detail' : 'Day detail'),
            el('p', {class: 'detail-date'}, label(day)));
        for(const [kind, title] of [['plan', 'The intention'], ['record', 'What happened']]) {
            if(state.filter !== 'both' && state.filter !== kind) continue;
            const entries = events(day, kind);
            const section = el('section', {class: 'detail-section'}, el('h3', {}, el('i',
                {class: `swatch ${kind === 'plan' ? 'plan' : ''}`, 'aria-hidden': 'true'}), title));
            if(!entries.length) section.append(el('p', {class: 'empty'}, kind === 'plan'
                ? 'Nothing scheduled.' : 'No recording in this sample. This does not prove rest or a missed workout.'));
            for(const entry of entries) {
                const content = el('div', {class: 'detail-entry'}, status(entry), el('strong', {}, entry.name),
                    el('p', {}, `${duration(entry.minutes)} / ${entry.sport === 'running' ? 'Running' : 'Cycling'} / ${entry.family}`),
                    el('p', {}, entry.source));
                if(kind === 'record') {
                    content.append(el('p', {}, `${entry.distance.toFixed(1)} km / ${entry.load === null ? 'Load unavailable' : `Load ${entry.load}`}`),
                        el('p', {}, entry.planId ? 'Explicitly linked to a plan.' : 'Additional training. Not linked to a plan.'));
                }
                section.append(content);
            }
            detail.append(section);
        }
        const pairs = events(day, 'record').filter(entry => entry.planId);
        if(pairs.length && state.filter === 'both') {
            const differences = pairs.map(record => {
                const planned = events(day, 'plan').find(entry => entry.id === record.planId);
                const delta = record.minutes - planned.minutes;
                return `${record.name}: ${delta > 0 ? '+' : ''}${delta} min versus its linked plan.`;
            });
            detail.append(el('p', {class: 'comparison-note'}, differences.join(' ')));
        }
        detail.append(el('p', {class: 'detail-help'}, 'Prototype only. Selecting and filtering never changes saved training data.'));
    }

    function ledger() {
        const container = el('div', {class: 'ledger'},
            el('div', {class: 'ledger-head', 'aria-hidden': 'true'}, el('span', {}, 'Date'),
                el('span', {}, 'The intention'), el('span', {}, 'What happened')));
        for(const day of weekDays()) {
            const row = dayButton(day, 'ledger-row', dayLabel(day));
            for(const kind of ['plan', 'record']) {
                const list = el('span', {class: 'entry-list'});
                const entries = visibleEvents(day).filter(entry => entry.kind === kind);
                list.append(...(entries.length ? entries.map(compact)
                    : [el('span', {class: 'empty'}, state.filter !== 'both' && state.filter !== kind ? 'Hidden by filter'
                        : kind === 'plan' ? 'Nothing scheduled' : 'No recording')]));
                row.append(list);
            }
            container.append(row);
        }
        return container;
    }

    // Dreeve-style activities list: every recording in the sample, newest first.
    // Selecting a row opens the same shared day detail as the Week, Month and Year views.
    function activitiesView() {
        const rows = sampleDays()
            .map(day => ({day, records: visibleEvents(day).filter(entry => entry.kind === 'record')}))
            .filter(item => item.records.length)
            .reverse();
        const list = el('div', {class: 'activities-list'});
        for(const {day, records} of rows) {
            for(const entry of records) {
                const row = dayButton(day, 'activity-row',
                    el('span', {class: 'activity-date'}, dayLabel(day)),
                    el('span', {class: 'activity-main'},
                        el('i', {class: 'activity-sport', 'aria-hidden': 'true'},
                            icon(entry.sport === 'running' ? 'run' : 'bike')),
                        el('strong', {}, entry.name)),
                    el('span', {class: 'activity-meta'},
                        `${duration(entry.minutes)} · ${entry.distance.toFixed(1)} km · ${entry.load === null ? 'Load unavailable' : `Load ${entry.load}`}`),
                    el('span', {class: 'activity-source'},
                        `${entry.source} · ${entry.planId ? 'linked to a plan' : 'additional training'}`));
                row.dataset.entry = entry.id;
                row.setAttribute('aria-label', `${entry.name}, ${label(day)}. Inspect this day`);
                list.append(row);
            }
        }
        if(!list.childNodes.length) list.append(el('p', {class: 'empty'}, 'No recordings in this sample.'));
        return el('div', {class: 'activities-view'},
            el('p', {class: 'coverage-note'}, `${list.childNodes.length} recordings across the three sample weeks, newest first. `
                + 'Select one to open the same day detail as the Week, Month and Year views.'),
            list);
    }

    function journey() {
        const track = el('div', {class: 'journey-track'});
        for(const day of weekDays()) {
            const hasRecord = visibleEvents(day).some(entry => entry.kind === 'record');
            const station = el('span', {class: `station${hasRecord ? ' done' : ''}${day.date === data.today ? ' now' : ''}`,
                'aria-hidden': 'true'}, hasRecord ? icon('check') : null);
            const entries = visibleEvents(day);
            track.append(dayButton(day, 'journey-stop', dayLabel(day), station,
                el('span', {class: 'stop-events'}, ...(entries.length ? entries.map(compact)
                    : [el('span', {class: 'empty'}, state.filter === 'both' ? 'Open day' : 'No matching events')]))));
        }
        return el('div', {class: 'journey'}, track);
    }

    function mirror() {
        const maximum = Math.max(60, ...weekDays().flatMap(day => [total(day, 'plan'), total(day, 'record')]));
        const container = el('div', {class: 'mirror'},
            el('div', {class: 'mirror-head'}, el('span', {}, 'Planned minutes'), el('span', {}, 'Date'),
                el('span', {}, 'Recorded minutes')));
        for(const day of weekDays()) {
            const halves = ['plan', 'record'].map(kind => {
                const minutes = total(day, kind);
                const show = (state.filter === 'both' || state.filter === kind) && minutes > 0;
                const missed = kind === 'plan' && events(day, kind).some(entry => entry.status === 'missed');
                return el('span', {class: 'mirror-half'},
                    show ? el('span', {class: `duration-bar ${kind}${missed ? ' missed' : ''}`,
                        style: `--length:${minutes / maximum * 100}%`, 'data-minutes': minutes, 'aria-hidden': 'true'}) : null,
                    el('small', {}, show ? `${minutes} min${missed ? ' / missed' : ''}`
                        : state.filter !== 'both' && state.filter !== kind ? 'Hidden' : 'No entry'));
            });
            container.append(dayButton(day, 'mirror-row', halves[0], dayLabel(day), halves[1]));
        }
        container.append(el('div', {class: 'mirror-scale'}, `Left edge: ${maximum} min`,
            el('span', {}, 'Centre: 0'), `Right edge: ${maximum} min`));
        return container;
    }

    function score() {
        const maximum = Math.max(...weekDays().flatMap(day => day.entries.map(entry => entry.minutes)));
        const sheet = el('div', {class: 'score'},
            el('div', {class: 'score-header'}, el('span'), ...weekDays().map(day => dayButton(day, '', dayLabel(day)))));
        for(const family of ['Easy', 'Aerobic', 'Hard', 'Long']) {
            const lane = el('div', {class: 'score-lane'}, el('span', {class: 'lane-name'}, family));
            for(const day of weekDays()) {
                const entries = visibleEvents(day).filter(entry => entry.family === family);
                const cell = dayButton(day, `score-cell${entries.length ? '' : ' empty-cell'}`);
                cell.setAttribute('aria-label', `${label(day)}, ${family}: ${entries.length ? entries.map(entry =>
                    `${entry.kind === 'record' ? 'recorded' : entry.status === 'missed' ? 'missed plan' : 'planned'} ${entry.minutes} minutes`).join(', ') : 'no matching events'}`);
                for(const entry of entries) {
                    cell.append(el('span', {class: `score-note ${entry.kind}${entry.status === 'missed' ? ' missed' : ''}`},
                        el('i', {style: `--length:${entry.minutes / maximum * 65}%`, 'aria-hidden': 'true'}),
                        `${entry.minutes}m`));
                }
                lane.append(cell);
            }
            sheet.append(lane);
        }
        return el('div', {}, el('p', {class: 'score-hint'}, 'Scroll across the score to see all seven dates.'),
            el('div', {class: 'score-scroll', tabindex: '0', role: 'region',
                'aria-label': 'Training score. Scroll horizontally on small screens.'}, sheet));
    }

    function point(radius, angle) {
        const radians = (angle - 90) * Math.PI / 180;
        return {x: 320 + radius * Math.cos(radians), y: 310 + radius * Math.sin(radians)};
    }

    function arc(radius, start, end) {
        const a = point(radius, start);
        const b = point(radius, end);
        return `M${a.x},${a.y} A${radius},${radius} 0 ${end - start > 180 ? 1 : 0} 1 ${b.x},${b.y}`;
    }

    function orbit() {
        const maximum = Math.max(60, ...weekDays().flatMap(day => [total(day, 'plan'), total(day, 'record')]));
        const chart = svg('svg', {class: 'orbit', viewBox: '0 0 640 620', role: 'group', 'aria-label': 'Seven-day training orbit'});
        chart.append(svg('circle', {cx: 320, cy: 310, r: 220, class: 'guide'}),
            svg('circle', {cx: 320, cy: 310, r: 170, class: 'guide'}));
        weekDays().forEach((day, index) => {
            const start = index * 360 / 7;
            const end = start + 360 / 7 - 10;
            const link = svg('a', {href: `#${day.date}`, 'data-day': day.date,
                'aria-label': `Inspect ${label(day)}`, ...(day.date === state.selected ? {'aria-current': 'date'} : {})});
            link.append(svg('path', {d: arc(198, start, end + 5), class: 'orbit-hit'}));
            for(const [kind, radius] of [['plan', 220], ['record', 170]]) {
                if(state.filter !== 'both' && state.filter !== kind) continue;
                const minutes = total(day, kind);
                if(!minutes) continue;
                const missed = kind === 'plan' && events(day, kind).some(entry => entry.status === 'missed');
                // Equal physical arc length per minute on both rings.
                const sweep = minutes / maximum * 170 * (end - start) / radius;
                link.append(svg('path', {d: arc(radius, start, start + sweep),
                    class: `orbit-${kind}${missed ? ' missed' : ''}`, 'data-minutes': minutes}));
            }
            const position = point(274, start + (end - start) / 2);
            const date = svg('text', {x: position.x, y: position.y - 5, class: 'orbit-date'});
            date.textContent = day.date.slice(8);
            const name = svg('text', {x: position.x, y: position.y + 16, class: 'orbit-weekday'});
            name.textContent = weekday(day.date);
            link.append(date, name);
            link.addEventListener('click', event => { event.preventDefault(); selectDay(day.date); });
            chart.append(link);
        });
        const center = svg('text', {x: 320, y: 295, class: 'orbit-center'});
        center.textContent = 'One week.';
        const sub = svg('text', {x: 320, y: 325, class: 'orbit-sub'});
        sub.textContent = 'Intention / reality';
        const scale = svg('text', {x: 320, y: 355, class: 'orbit-sub'});
        scale.textContent = `Longest arc: ${maximum}m`;
        chart.append(center, sub, scale);
        return el('div', {}, el('div', {class: 'orbit-wrap'}, chart),
            el('div', {class: 'day-strip', role: 'group', 'aria-label': 'Choose a date'},
                weekDays().map(day => dayButton(day, '', weekday(day.date), el('strong', {}, day.date.slice(8))))));
    }

    function dateStrip() {
        return el('div', {class: 'day-strip', role: 'group', 'aria-label': 'Choose a date'},
            weekDays().map(day => dayButton(day, '', weekday(day.date), el('strong', {}, day.date.slice(8)))));
    }

    function matchBoard() {
        const board = el('div', {class: 'match-board'});
        for(const day of weekDays()) {
            const section = el('section', {class: 'match-day'}, dayButton(day, 'match-date', dayLabel(day)));
            const recordings = events(day, 'record');
            const pairs = events(day, 'plan').map(plan => [plan, recordings.filter(record => record.planId === plan.id)]);
            pairs.push(...recordings.filter(record => !record.planId).map(record => [null, [record]]));
            let shown = 0;
            for(const [plan, records] of pairs) {
                const left = plan && visible(plan);
                const right = records.filter(visible);
                if(!left && !right.length) continue;
                const linked = Boolean(left && right.some(record => record.planId === plan.id));
                const connection = el('span', {class: `match-connection${linked ? ' linked' : ''}`},
                    linked ? svg('svg', {viewBox: '0 0 90 28', 'aria-hidden': 'true'},
                        svg('path', {d: 'M8 14H82', fill: 'none', stroke: 'currentColor', 'stroke-width': '2'}),
                        svg('circle', {cx: 8, cy: 14, r: 4, fill: 'white', stroke: 'currentColor', 'stroke-width': '2'}),
                        svg('circle', {cx: 82, cy: 14, r: 4, fill: 'currentColor'})) : null,
                    el('small', {}, linked ? 'Linked' : state.filter === 'both' ? 'No link' : 'Filtered'));
                const row = dayButton(day, 'match-pair',
                    el('span', {class: 'match-port', ...(left ? {'data-kind': 'plan'} : {})}, left ? compact(plan)
                        : el('span', {class: 'empty'}, state.filter === 'record' ? 'Plans hidden' : 'No linked plan')),
                    connection,
                    el('span', {class: 'match-port', ...(right.length ? {'data-kind': 'record'} : {})}, right.length ? right.map(compact)
                        : el('span', {class: 'empty'}, state.filter === 'plan' ? 'Recordings hidden' : 'No linked recording')));
                if(linked) row.setAttribute('data-link', plan.id);
                section.append(row);
                shown++;
            }
            if(!shown) section.append(el('p', {class: 'empty'}, 'No matching entries in this sample.'));
            board.append(section);
        }
        return board;
    }

    function minuteTiles() {
        const grid = el('div', {class: 'tile-week'});
        for(const day of weekDays()) {
            const entries = el('span', {class: 'tile-entries'});
            for(const entry of visibleEvents(day)) {
                const tiles = el('span', {class: 'minute-tiles', 'aria-hidden': 'true'});
                for(let remaining = entry.minutes; remaining > 0; remaining -= 10) {
                    const minutes = Math.min(10, remaining);
                    tiles.append(el('span', {class: 'minute-tile', 'data-minutes': minutes},
                        el('i', {style: `--fraction:${minutes / 10}`})));
                }
                entries.append(el('span', {class: `tile-event ${entry.kind}${entry.status === 'missed' ? ' missed' : ''}`,
                    'data-event': entry.id, 'data-kind': entry.kind}, status(entry),
                    el('strong', {}, entry.name), tiles, el('small', {}, `${duration(entry.minutes)} / ${entry.sport === 'running' ? 'Run' : 'Ride'}`)));
            }
            if(!entries.childNodes.length) entries.append(el('span', {class: 'empty'}, 'No matching entries'));
            grid.append(dayButton(day, 'tile-day', dayLabel(day), entries));
        }
        return grid;
    }

    function weekClimb() {
        const days = weekDays();
        const maximum = Math.ceil(Math.max(60,
            days.reduce((sum, day) => sum + total(day, 'plan'), 0),
            days.reduce((sum, day) => sum + total(day, 'record'), 0)) / 60) * 60;
        const x = index => 90 + index * 105;
        const y = minutes => 340 - minutes / maximum * 270;
        const chart = svg('svg', {class: 'climb-chart', viewBox: '0 0 800 420',
            role: 'group', 'aria-label': 'Cumulative sample minutes, not elevation or adherence'});
        for(let minutes = 0; minutes <= maximum; minutes += 60) {
            const text = svg('text', {x: 48, y: y(minutes) + 4, class: 'climb-axis'});
            text.textContent = minutes;
            chart.append(svg('path', {d: `M62 ${y(minutes)}H760`, class: 'climb-guide'}), text);
        }
        const axis = svg('text', {x: 62, y: 30, class: 'climb-label'});
        axis.textContent = 'Minutes accumulated this sample week';
        chart.append(axis);
        const links = days.map((day, index) => {
            const link = svg('a', {href: `#${day.date}`, 'data-day': day.date, 'aria-label': `Inspect ${label(day)}`,
                ...(day.date === state.selected ? {'aria-current': 'date'} : {})},
            svg('rect', {x: x(index) - 36, y: 45, width: 72, height: 320, class: 'climb-hit'}));
            link.addEventListener('click', event => { event.preventDefault(); selectDay(day.date); });
            chart.append(link);
            return link;
        });
        for(const kind of ['plan', 'record']) {
            if(state.filter !== 'both' && state.filter !== kind) continue;
            const shownDays = kind === 'plan' ? days : days.filter(day => day.date <= data.today);
            if(!shownDays.length) continue;
            let accumulated = 0;
            const values = shownDays.map(day => (accumulated += total(day, kind)));
            const path = values.map((value, index) => `H${x(index)}V${y(value)}`).join(' ');
            chart.insertBefore(svg('path', {d: `M62 ${y(0)} ${path}`, class: `climb-line ${kind}`,
                'data-kind': kind, 'data-values': values.join(',')}), links[0]);
            shownDays.forEach((day, index) => {
                const text = svg('text', {x: x(index) + (kind === 'record' ? 10 : 0), y: y(values[index]) + (kind === 'plan' ? -12 : 23),
                    class: `climb-value ${kind}`, 'data-kind': kind});
                text.textContent = values[index];
                links[index].append(svg('circle', {cx: x(index), cy: y(values[index]), r: 5,
                    class: `climb-dot ${kind}`, 'data-kind': kind}), text);
            });
        }
        days.forEach((day, index) => {
            const text = svg('text', {x: x(index), y: 392, class: 'climb-day'});
            text.textContent = weekday(day.date);
            chart.append(text);
        });
        return el('div', {}, el('p', {class: 'climb-key climb-hint'}, 'Scroll across the chart to see all seven dates.'),
        el('div', {class: 'climb-scroll', tabindex: '0', role: 'region',
            'aria-label': 'Week climb chart. Scroll horizontally on small screens.'}, chart),
        el('p', {class: 'climb-key'}, 'Dashed: planned minutes. Solid: recorded minutes. Select a date below for its individual events.'),
        dateStrip());
    }

    function outcomeShelves() {
        const groups = [
            {name: 'Linked pairs', key: 'linked', entries: []},
            {name: 'Plans without recordings', key: 'planned', entries: []},
            {name: 'Explicitly missed', key: 'missed', entries: []},
            {name: 'Additional training', key: 'additional', entries: []},
        ];
        for(const day of weekDays()) {
            const recordings = events(day, 'record');
            for(const plan of events(day, 'plan')) {
                const linked = recordings.filter(record => record.planId === plan.id);
                const index = linked.length ? 0 : plan.status === 'missed' ? 2 : 1;
                groups[index].entries.push({day, entries: [plan, ...linked]});
            }
            for(const record of recordings.filter(entry => !entry.planId)) {
                groups[3].entries.push({day, entries: [record]});
            }
        }
        const shelves = el('div', {class: 'outcome-shelves'});
        for(const group of groups) {
            const items = group.entries.filter(item => item.entries.some(visible));
            const unit = group.key === 'linked' ? (items.length === 1 ? 'pair' : 'pairs')
                : items.length === 1 ? 'entry' : 'entries';
            const shelf = el('section', {class: 'outcome-shelf', 'data-shelf': group.key},
                el('h3', {}, group.name), el('p', {class: 'shelf-count'}, `${items.length} ${unit}`));
            for(const item of items) {
                shelf.append(dayButton(item.day, 'shelf-entry', dayLabel(item.day),
                    item.entries.filter(visible).map(entry => el('span', {'data-kind': entry.kind}, compact(entry)))));
            }
            if(!items.length) shelf.append(el('p', {class: 'empty'}, 'No matching entries'));
            shelves.append(shelf);
        }
        return el('div', {}, dateStrip(), shelves);
    }

    function focusStrip() {
        return el('div', {class: 'focus-strip'}, weekDays().map(day => {
            const summaries = el('span', {class: 'lens-summary'});
            for(const kind of ['plan', 'record']) {
                if(state.filter !== 'both' && state.filter !== kind) continue;
                const count = events(day, kind).length;
                const missed = kind === 'plan' && events(day, kind).some(entry => entry.status === 'missed');
                summaries.append(el('span', {'data-kind': kind}, el('i', {class: `swatch${missed ? ' missed' : kind === 'plan' ? ' plan' : ''}`,
                    'aria-hidden': 'true'}), el('span', {}, missed ? 'Missed plan' : kind === 'plan' ? 'Planned' : 'Recorded'),
                el('strong', {}, count ? duration(total(day, kind)) : 'No entry')));
            }
            const entries = visibleEvents(day);
            return dayButton(day, 'lens-day', dayLabel(day), summaries,
                el('span', {class: 'lens-events'}, entries.length
                    ? entries.map(entry => el('span', {'data-kind': entry.kind}, compact(entry)))
                    : el('span', {class: 'empty'}, 'No matching entries in this sample.')),
                el('span', {class: 'lens-prompt', 'aria-hidden': 'true'}, 'Open date'));
        }));
    }

    const sampleDays = () => data.weeks.flat();
    const monthName = date => new Intl.DateTimeFormat('en-GB', {month: 'long', year: 'numeric', timeZone: 'UTC'})
        .format(new Date(`${date}T12:00:00Z`));

    function loadState(day) {
        const recordings = events(day, 'record');
        if(!recordings.length) return {level: 0, text: 'No recording in sample'};
        if(recordings.some(entry => entry.load === null)) return {level: 'unknown', text: 'Load unavailable'};
        const load = recordings.reduce((sum, entry) => sum + entry.load, 0);
        return {level: load >= 80 ? 3 : load >= 40 ? 2 : 1, text: `Recorded load ${load}`};
    }

    // One marker per entry: a sport icon (ride/run) inside the plan/record/missed state
    // styling; Intervals.icu-sourced entries keep a distinct cyan intervals marker.
    function eventMarkers(day) {
        const entries = visibleEvents(day);
        return el('span', {class: 'calendar-markers', 'aria-hidden': 'true'}, entries.map(entry =>
            el('i', {class: `calendar-marker ${entry.kind}${entry.status === 'missed' ? ' missed' : ''}${entry.source === 'Intervals.icu' ? ' intervals' : ''}`,
                'data-kind': entry.kind, 'data-sport': entry.sport,
                title: `${entry.name} — ${entry.sport === 'running' ? 'Run' : 'Ride'}, ${entry.source}`},
                icon(entry.sport === 'running' ? 'run' : 'bike'))));
    }

    function monthGrid() {
        // Anchor to the week's Thursday so a cross-month week has one stable month.
        const anchor = new Date(`${weekDays()[3].date}T12:00:00Z`);
        const start = new Date(anchor);
        start.setUTCDate(1);
        start.setUTCDate(1 - (start.getUTCDay() + 6) % 7);
        const grid = el('div', {class: 'calendar-grid'});
        for(const name of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
            grid.append(el('span', {class: 'calendar-weekday'}, name));
        }
        for(let index = 0; index < 42; index++) {
            const date = new Date(start);
            date.setUTCDate(start.getUTCDate() + index);
            const key = date.toISOString().slice(0, 10);
            const day = sampleDays().find(item => item.date === key);
            if(!day) {
                grid.append(el('button', {type: 'button', class: 'calendar-cell unavailable', disabled: '',
                    'aria-label': `${fmt(key)}: outside sample coverage`}, String(date.getUTCDate())));
                continue;
            }
            const load = loadState(day);
            const showLoad = state.filter !== 'plan';
            const cell = dayButton(day, 'calendar-cell',
                el('span', {class: 'calendar-number'}, String(date.getUTCDate())),
                key === data.today ? el('span', {class: 'calendar-today'}, 'Today') : null,
                eventMarkers(day),
                el('span', {class: 'calendar-load'}, showLoad
                    ? load.level === 'unknown' ? '?' : load.level ? String(events(day, 'record').reduce((sum, entry) => sum + entry.load, 0)) : ''
                    : ''));
            cell.setAttribute('data-load', showLoad ? load.level : 0);
            const sports = [...new Set(visibleEvents(day).map(entry => entry.sport))].join(' and ');
            cell.setAttribute('aria-label', `Inspect ${label(day)}. ${showLoad ? load.text : 'Plans only'}. `
                + `${visibleEvents(day).length} visible entries${sports ? ` (${sports})` : ''}.`);
            grid.append(cell);
        }
        return el('section', {class: 'month-navigator', 'aria-label': 'Sample month navigator'},
            el('h3', {}, monthName(weekDays()[3].date)), grid);
    }

    function heatKey() {
        return el('p', {class: 'coverage-note'}, 'Density: known recorded load, low to high. '
            + '? = load unavailable. Faded dates = outside sample coverage. '
            + 'Markers distinguish plans, recordings and explicitly missed plans.');
    }

    function monthHeatmap() {
        return el('div', {class: 'month-view'}, monthGrid(), heatKey(), dateStrip());
    }

    function journalFeed() {
        return el('div', {class: 'journal-feed'}, [...weekDays()].reverse().map(day => {
            const entries = visibleEvents(day);
            return dayButton(day, 'journal-day', dayLabel(day),
                el('span', {class: 'journal-overview'},
                    el('strong', {}, entries.length ? entries.map(entry => entry.name).join(' / ') : 'No visible entries'),
                    el('small', {}, `${entries.filter(entry => entry.kind === 'plan').length} planned / `
                        + `${entries.filter(entry => entry.kind === 'record').length} recorded`),
                    entries.filter(entry => entry.status === 'missed').map(status)),
                el('span', {class: 'journal-open'}, 'Inspect date'),
                el('span', {class: 'journal-entries'}, entries.length ? entries.map(compact)
                    : el('span', {class: 'empty'}, 'No visible entries in this sample. No rest or completion inferred.')));
        }));
    }

    function weekPlanner() {
        const columns = el('div', {class: 'planner-columns'});
        for(const day of weekDays()) {
            const blocks = el('span', {class: 'planner-blocks', 'aria-hidden': 'true'});
            const descriptions = el('span', {class: 'planner-descriptions'});
            for(const entry of visibleEvents(day)) {
                blocks.append(el('span', {class: `planner-block ${entry.kind} ${entry.status === 'missed' ? 'missed' : ''}`,
                    'data-kind': entry.kind, 'data-minutes': entry.minutes, style: `--minutes:${entry.minutes}`}));
                descriptions.append(el('span', {class: 'entry-compact'}, compact(entry),
                    el('small', {class: 'event-meta'}, entry.family)));
            }
            columns.append(dayButton(day, 'planner-day', dayLabel(day), blocks, descriptions,
                !visibleEvents(day).length ? el('span', {class: 'empty'}, 'No visible entries') : null));
        }
        return el('div', {}, el('p', {class: 'coverage-note'}, 'Height = time: 1 px per minute. '
            + 'Separate blocks retain every plan and recording. Scroll across to inspect all seven dates.'),
        el('div', {class: 'planner-scroll', role: 'region', tabindex: '0',
            'aria-label': 'Week planner. Scroll horizontally on small screens.'}, columns));
    }

    function yearHeatmap() {
        const matrix = el('div', {class: 'year-matrix'});
        const first = new Date('2026-01-01T12:00:00Z');
        const leading = (first.getUTCDay() + 6) % 7;
        for(let index = 0; index < leading; index++) matrix.append(el('span', {'aria-hidden': 'true'}));
        for(let index = 0; index < 365; index++) {
            const date = new Date(first);
            date.setUTCDate(first.getUTCDate() + index);
            const key = date.toISOString().slice(0, 10);
            const day = sampleDays().find(item => item.date === key);
            if(!day) {
                matrix.append(el('span', {class: 'year-cell unavailable', title: `${fmt(key)}: outside sample coverage`}));
                continue;
            }
            const load = loadState(day);
            // Same sport-icon markers as the month grid, scaled down to the year cell.
            const markers = el('span', {class: 'year-markers', 'aria-hidden': 'true'}, visibleEvents(day).map(entry =>
                el('i', {class: `calendar-marker ${entry.kind}${entry.status === 'missed' ? ' missed' : ''}${entry.source === 'Intervals.icu' ? ' intervals' : ''}`,
                    'data-kind': entry.kind, 'data-sport': entry.sport},
                    icon(entry.sport === 'running' ? 'run' : 'bike'))));
            const cell = dayButton(day, 'year-cell', markers,
                state.filter !== 'plan' && load.level === 'unknown' ? '?' : '');
            cell.setAttribute('data-load', state.filter === 'plan' ? 0 : load.level);
            const sports = [...new Set(visibleEvents(day).map(entry => entry.sport))].join(' and ');
            cell.setAttribute('aria-label', `Inspect ${label(day)}. ${state.filter === 'plan' ? 'Plans only' : load.text}`
                + `${sports ? ` (${sports})` : ''}`);
            if(visibleEvents(day).some(entry => entry.kind === 'plan')) cell.classList.add('has-plan');
            if(visibleEvents(day).some(entry => entry.status === 'missed')) cell.classList.add('has-missed');
            matrix.append(cell);
        }
        return el('div', {class: 'year-view'},
            el('p', {class: 'coverage-note'}, '2026 / 21 sample dates / all other dates unavailable. '
                + 'Outlined sample cells contain plans. Use the month below for larger date targets.'),
            el('div', {class: 'year-scroll', tabindex: '0', role: 'region',
                'aria-label': '2026 load heatmap. Scroll horizontally to November and December.'},
                el('div', {class: 'year-months', 'aria-hidden': 'true'},
                    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(name => el('span', {}, name))),
                matrix),
            heatKey(), monthGrid(), dateStrip());
    }

    function planTimeline() {
        const maximum = Math.max(...sampleDays().flatMap(day => day.entries.map(entry => entry.minutes)));
        return el('div', {class: 'plan-horizon'}, data.weeks.map((days, index) =>
            el('section', {class: 'horizon-week', 'aria-label': `Sample week ${index + 1}`},
                el('h3', {}, `${fmt(days[0].date)} - ${fmt(days[6].date)}`,
                    el('small', {}, index === 1 ? 'Sample today falls in this week' : index === 0 ? 'Previous sample week' : 'Next sample week')),
                el('div', {class: 'horizon-days'}, days.map(day =>
                    dayButton(day, 'horizon-day', dayLabel(day),
                        el('span', {class: 'horizon-entries'}, visibleEvents(day).length
                            ? visibleEvents(day).map(entry => el('span', {class: 'horizon-event', 'data-kind': entry.kind},
                                compact(entry), el('small', {class: 'event-meta'}, entry.family),
                                el('span', {class: `horizon-bar ${entry.kind} ${entry.status === 'missed' ? 'missed' : ''}`,
                                    'aria-hidden': 'true', 'data-minutes': entry.minutes,
                                    style: `--length:${entry.minutes / maximum * 100}%`})))
                            : el('span', {class: 'empty'}, 'No visible entries'))))))));
    }

    function splitRail() {
        const agenda = el('section', {class: 'rail-agenda', 'aria-label': 'Selected week agenda'}, el('h3', {}, 'Week agenda'));
        for(const day of weekDays()) {
            agenda.append(dayButton(day, 'rail-day', dayLabel(day),
                el('span', {class: 'entry-list'}, visibleEvents(day).length ? visibleEvents(day).map(compact)
                    : el('span', {class: 'empty'}, 'No visible entries in sample'))));
        }
        return el('div', {class: 'split-rail'}, monthGrid(), agenda);
    }

    function renderView() {
        const views = {1: monthHeatmap, 2: journalFeed, 3: weekPlanner, 4: yearHeatmap,
            5: planTimeline, 6: splitRail, 7: ledger, 8: journey, 9: mirror, 10: score, 11: orbit,
            12: matchBoard, 13: minuteTiles, 14: weekClimb, 15: outcomeShelves, 16: focusStrip};
        // Concept 17 switches between four lenses of the same data instead of filtering it.
        const modeViews = {activities: activitiesView, calendar: monthHeatmap, year: yearHeatmap, copy: ledger};
        const headings = {activities: 'All activities', calendar: 'Month overview', year: '2026 sample coverage', copy: 'Intention and reality'};
        document.getElementById('visualization').replaceChildren(
            (number === 17 ? modeViews[state.view] : views[number])());
        if(number === 17) {
            document.querySelector('.panel-heading h2').textContent = headings[state.view];
        }
        revealYearSample();
        const days = weekDays();
        const planned = days.reduce((sum, day) => sum + total(day, 'plan'), 0);
        const recorded = days.reduce((sum, day) => sum + total(day, 'record'), 0);
        const additional = days.flatMap(day => events(day, 'record')).filter(entry => !entry.planId).length;
        document.getElementById('summary').replaceChildren(
            el('span', {}, 'Full week planned', el('b', {}, duration(planned))),
            el('span', {}, 'Recorded so far', el('b', {}, duration(recorded))),
            el('span', {}, 'Unlinked recordings', el('b', {}, String(additional))));
        document.getElementById('range').textContent = range();
        document.getElementById('previous').disabled = state.week === 0;
        document.getElementById('next').disabled = state.week === data.weeks.length - 1;
        renderDetail();
    }

    function revealYearSample() {
        const region = document.querySelector('.year-scroll');
        if(region) region.scrollLeft = region.scrollWidth;
    }

    function moveWeek(delta) {
        const offset = weekDays().findIndex(day => day.date === state.selected);
        state.week += delta;
        state.selected = weekDays()[offset].date;
        renderView();
    }

    function build() {
        const select = el('select', {id: 'concept-select', 'aria-label': 'Calendar concept'},
            concepts.map(item => el('option', {value: file(item), ...(item.id === number ? {selected: ''} : {})}, `${item.id}. ${item.name}`)));
        select.addEventListener('change', () => { window.location.href = select.value; });
        const previous = el('button', {id: 'previous', type: 'button', class: 'icon-button', 'aria-label': 'Previous sample week'}, icon('left'));
        const next = el('button', {id: 'next', type: 'button', class: 'icon-button', 'aria-label': 'Next sample week'}, icon('right'));
        previous.addEventListener('click', () => moveWeek(-1));
        next.addEventListener('click', () => moveWeek(1));
        const today = el('button', {type: 'button', class: 'quiet-button'}, 'Sample today');
        today.addEventListener('click', () => { state.week = 1; state.selected = data.today; renderView(); });
        const filters = el('div', {class: 'filters', role: 'group', 'aria-label': 'Visible events'});
        for(const [value, text] of [['both', 'Both'], ['plan', 'Plans'], ['record', 'Recordings']]) {
            const button = el('button', {type: 'button', 'data-filter': value, 'aria-pressed': String(value === state.filter)}, text);
            button.addEventListener('click', () => {
                state.filter = value;
                filters.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
                renderView();
            });
            filters.append(button);
        }
        // Concept 17 drops the both/plans/recordings filter and switches views instead;
        // plans and recordings are always shown together in every view.
        const viewSwitcher = el('div', {class: 'filters', role: 'group', 'aria-label': 'View mode'},
            [['activities', 'Activities'], ['copy', 'Week'], ['calendar', 'Month'], ['year', 'Year']].map(([value, text]) => {
                const button = el('button', {type: 'button', 'data-view': value,
                    'aria-pressed': String(value === state.view)}, text);
                button.addEventListener('click', () => {
                    state.view = value;
                    viewSwitcher.querySelectorAll('button').forEach(item =>
                        item.setAttribute('aria-pressed', String(item === button)));
                    renderView();
                });
                return button;
            }));
        const legend = el('div', {class: 'legend', 'aria-label': 'Event legend'},
            el('span', {}, el('i', {class: 'swatch plan', 'aria-hidden': 'true'}), 'Plan'),
            el('span', {}, el('i', {class: 'swatch', 'aria-hidden': 'true'}), 'Recording'),
            el('span', {}, el('i', {class: 'swatch missed', 'aria-hidden': 'true'}), 'Missed plan'),
            el('span', {}, el('i', {class: 'swatch intervals', 'aria-hidden': 'true'}), 'Intervals.icu'),
            el('span', {}, icon('bike'), 'Ride'),
            el('span', {}, icon('run'), 'Run'));
        document.body.replaceChildren(
            el('a', {href: '#main', class: 'skip'}, 'Skip to calendar'),
            header(),
            el('p', {class: 'demo-note'}, `Interactive design proposal ${number} of ${concepts.at(-1).id}. Synthetic data. Sample today: 3 December 2026. Nothing is saved.`),
            el('main', {id: 'main', class: 'workspace'},
                el('div', {class: 'page-heading'}, el('div', {}, el('h1', {}, concept.name), el('p', {}, concept.thesis)),
                    el('label', {class: 'concept-select', for: 'concept-select'}, 'Explore another concept', select)),
                el('div', {class: 'toolbar'},
                    el('div', {class: 'week-nav'}, previous, el('strong', {id: 'range', 'aria-live': 'polite'}), next), today,
                    number === 17 ? viewSwitcher : filters),
                el('div', {class: 'content-grid'},
                    el('section', {class: 'visual-panel', 'aria-label': concept.name},
                        el('div', {class: 'panel-heading'}, el('h2', {}, number === 1 ? 'Month overview'
                            : number === 4 ? '2026 sample coverage' : number === 5 ? 'Three-week horizon' : 'Your training week'), legend),
                        el('div', {id: 'visualization'}),
                        el('p', {class: 'view-caption'}, concept.caption),
                        el('div', {id: 'summary', class: 'week-summary', 'aria-label': 'Whole-week totals, independent of filters'})),
                    el('aside', {id: 'detail', class: 'day-detail', 'aria-live': 'polite', 'aria-label': 'Selected day detail'}))));
        renderView();
    }

    if(number === 4 || number === 17) window.addEventListener('resize', revealYearSample);
    if(document.body.dataset.concept === 'gallery') gallery();
    else build();
})();
