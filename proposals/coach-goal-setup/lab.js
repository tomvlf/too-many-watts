(() => {
    'use strict';
    const concepts = [
        ['Goal gallery', 'Choose the goal that sounds like you.', 'Browse the full goal library with plain-language descriptions.'],
        ['Timeline first', 'Start with the time you have.', 'Choose a horizon before choosing what you are training for.'],
        ['One question at a time', 'A little guidance, one decision at a time.', 'A short, reversible sequence avoids a wall of choices.'],
        ['Journey stops', 'Build your goal in four stops.', 'A route-like outline shows the decisions and lets you revisit any stop.'],
        ['Find your starting point', 'Begin with the reason you ride or run.', 'A branching question narrows the goal library without hiding it.'],
        ['Goal compass', 'Orient your training around an intention.', 'Choose an intention, then pick the specific goal that fits.'],
        ['Time lens', 'Put your time frame in the foreground.', 'Compare the available horizons before selecting your destination.'],
        ['The goal brief', 'Make a clear brief for your Coach.', 'A compact editable brief keeps every decision visible together.'],
        ['Work backwards', 'Start at the finish and work backwards.', 'Choose the destination first, then move back to the time available.'],
        ['Side-by-side', 'Compare goals before committing.', 'Read two possible destinations side by side and select either.'],
        ['Finish the sentence', 'Describe your goal in your own words.', 'Build an understandable goal statement from simple choices.'],
        ['Priority spectrum', 'Decide what this goal means to you.', 'Start with its importance, then choose the goal and timing.'],
        ['Goal shortlist', 'Narrow the field without losing the options.', 'Choose a category, then explore a small shortlist or the full library.'],
    ];
    const {goals, horizons, priorities} = window.TMW_GOAL_EXAMPLES;
    const categories = [['fitness', 'Build consistency'], ['performance', 'Improve a capability'], ['event', 'Prepare for an event']];
    const selected = Number(new URLSearchParams(location.search).get('id') || 1);
    const id = Number.isInteger(selected) && selected >= 1 && selected <= concepts.length ? selected : 1;
    const state = {sport: 'cycling', goal: 'general_fitness', horizon: '91', date: '', priority: 'A', name: '', step: 0, category: 'event', compare: 1};
    const app = document.querySelector('#app');
    const node = (tag, attrs = {}, ...children) => {
        const element = document.createElement(tag);
        for(const [key, value] of Object.entries(attrs)) {
            if(value == null) continue;
            if(key === 'class') element.className = value;
            else if(key === 'text') element.textContent = value;
            else element.setAttribute(key, value);
        }
        element.append(...children.flat().filter(child => child != null));
        return element;
    };
    const text = (tag, value, attrs = {}) => node(tag, attrs, value);
    const goal = () => goals[state.sport].find(item => item[0] === state.goal);
    const header = () => node('header', {class: 'top'},
        node('div', {class: 'brand'}, node('img', {src: '../../src/images/logo/tmw-monogram-white.svg', alt: ''}), 'Too Many Watts'),
        node('a', {href: 'index.html'}, 'All concepts'));
    const button = (label, action, attrs = {}) => {
        const control = node('button', {type: 'button', class: 'button', ...attrs}, label);
        control.addEventListener('click', action);
        return control;
    };
    const update = (key, value) => {
        state[key] = value;
        if(key === 'sport') state.goal = goals[value][0][0];
        render();
        const focus = document.querySelector(`[data-focus="${key}"][aria-pressed="true"]`) ||
            document.querySelector(`[data-field="${key}"]`);
        if(focus) focus.focus();
    };
    const options = (items, key, className = 'choice-grid') => node('div', {class: className}, items.map(item =>
        button(node('span', {}, text('strong', item[1]), item[2] ? text('small', item[2]) : null),
            () => update(key, item[0]), {class: 'choice', 'aria-pressed': String(state[key] === item[0]), 'data-focus': key})));
    const sportOptions = () => options([['cycling', 'Cycling'], ['running', 'Running']], 'sport', 'toolbar');
    const goalOptions = (items = goals[state.sport], layout = 'choice-grid') => options(items, 'goal', layout);
    const timing = () => options(horizons, 'horizon', 'ribbon');
    const priority = () => options(priorities.map(([value, name]) =>
        [value, name, value === 'A' ? 'Longest taper of the three.' : value === 'B' ? 'A shorter taper.' : 'The shortest taper.']), 'priority', 'spectrum');
    const currentGoal = () => `${goal()[1]} · ${state.sport === 'cycling' ? 'Cycling' : 'Running'}`;
    const chooseCategory = () => options(categories, 'category', 'spectrum');
    const availableCategory = () => goals[state.sport].filter(item => item[3] === state.category);
    const shortlist = () => {
        const list = availableCategory();
        return list.length ? goalOptions(list, 'choice-list') : text('p', 'No running goals in this category. Choose another category or use the full goal list.');
    };
    const progress = () => node('div', {class: 'wizard-progress', 'aria-hidden': 'true'},
        node('span', {style: `width:${(state.step + 1) * 25}%`}));
    const steps = ['Sport', 'Goal', 'Time frame', 'Priority'];
    const stepContent = () => [
        () => node('div', {}, text('h2', 'Which sport?', {class: 'canvas-title'}), text('p', 'The sport determines the goals available.'), sportOptions()),
        () => node('div', {}, text('h2', 'What are you training for?', {class: 'canvas-title'}), text('p', 'Choose the closest match. You can change it later.'), goalOptions()),
        () => node('div', {}, text('h2', 'When do you want to be ready?', {class: 'canvas-title'}), text('p', 'Choose a time frame, or enter an exact event date in Your goal.'), timing()),
        () => node('div', {}, text('h2', 'How important is this goal?', {class: 'canvas-title'}), text('p', 'Priority influences the taper before your goal.'), priority()),
    ][state.step]();
    const visual = () => {
        const box = node('section', {class: 'canvas', 'aria-label': 'Concept interaction'});
        const add = (...items) => box.append(...items);
        if(id === 1) {
            add(text('h2', 'What are you training for?', {class: 'canvas-title'}), text('p', 'Start with a sport, then choose the closest goal.'), sportOptions(), goalOptions());
        } else if(id === 2) {
            add(text('h2', 'When do you want to be ready?', {class: 'canvas-title'}),
                text('p', 'An exact event date can replace the selected time frame.'), timing(),
                node('div', {class: 'question'}, text('strong', 'Your destination'), text('p', currentGoal())),
                text('h3', 'Choose a goal'), sportOptions(), goalOptions());
        } else if(id === 3 || id === 4) {
            if(id === 4) add(text('h2', 'Your route to a goal', {class: 'canvas-title'}),
                node('div', {class: 'path'}, steps.map((step, index) =>
                    node('div', {class: 'stop'}, node('div', {}, button(step, () => {state.step = index; render();}, {'aria-pressed': String(index === state.step)}),
                        text('span', [state.sport, goal()[1], horizons.find(h => h[0] === state.horizon)[1], priorities.find(p => p[0] === state.priority)[1]][index]))))));
            else add(text('p', `Question ${state.step + 1} of 4`), progress());
            add(stepContent(), node('div', {class: 'toolbar'},
                button('Back', () => {state.step--; render();}, {disabled: state.step === 0 ? '' : null}),
                button(state.step === 3 ? 'Review your goal' : 'Next question', () => {
                    if(state.step < 3) {state.step++; render();} else document.querySelector('#summary').focus();
                }, {class: 'button primary'})));
        } else if(id === 5) {
            add(text('h2', 'What brings you here?', {class: 'canvas-title'}),
                text('p', 'Pick an intention to narrow the list. Your full goal library remains available.'), sportOptions(), chooseCategory(),
                text('h3', 'Goals in this direction'), shortlist(),
                node('details', {}, text('summary', 'See all goals'), goalOptions()));
        } else if(id === 6) {
            add(text('h2', 'Find your direction', {class: 'canvas-title'}), text('p', 'Explore an intention, then choose a specific goal.'),
                sportOptions(), node('div', {class: 'compass'},
                    node('div', {class: 'compass-center'}, text('strong', currentGoal()), text('span', 'Selected goal')),
                    chooseCategory()),
                text('h3', categories.find(item => item[0] === state.category)[1]), shortlist(),
                node('details', {}, text('summary', 'See all goals'), goalOptions()));
        } else if(id === 7) {
            add(text('h2', 'Look through a time lens', {class: 'canvas-title'}),
                text('p', 'Use the horizon to frame your goal. It does not predict the shape of your plan.'),
                node('div', {class: 'lens'}, text('strong', horizons.find(h => h[0] === state.horizon)[1]),
                    text('span', state.date ? `Exact date: ${state.date}` : 'A flexible time frame')),
                options(horizons, 'horizon', 'toolbar'), text('h3', 'What will you work towards?'), sportOptions(), goalOptions());
        } else if(id === 8) {
            add(text('h2', 'Your goal brief', {class: 'canvas-title'}),
                text('p', 'Keep the goal, timing and importance together while you decide. Use the fields alongside to edit the brief.'),
                node('div', {class: 'path'},
                    node('div', {class: 'stop'}, node('div', {}, text('strong', 'Destination'), text('span', currentGoal()))),
                    node('div', {class: 'stop'}, node('div', {}, text('strong', 'Time frame'), text('span', state.date || horizons.find(h => h[0] === state.horizon)[1]))),
                    node('div', {class: 'stop'}, node('div', {}, text('strong', 'Priority'), text('span', priorities.find(p => p[0] === state.priority)[1])))),
                text('p', 'Next in the real Coach: athlete profile, availability and plan review.', {class: 'note'}));
        } else if(id === 9) {
            add(text('h2', 'Begin at the finish', {class: 'canvas-title'}), text('p', 'First choose what you are working towards.'), sportOptions(), goalOptions(),
                text('h3', 'Then decide how far ahead'), timing());
        } else if(id === 10) {
            const list = goals[state.sport];
            const other = list[state.compare % list.length];
            add(text('h2', 'Compare two directions', {class: 'canvas-title'}), text('p', 'These descriptions distinguish goals; they do not predict your results.'), sportOptions(),
                node('div', {class: 'compare'},
                    node('section', {}, text('strong', goal()[1]), text('span', goal()[2]), text('p', 'Currently selected')),
                    node('section', {}, text('strong', other[1]), text('span', other[2]),
                        button('Choose this goal', () => update('goal', other[0])))),
                node('div', {class: 'toolbar'}, button('Show another goal', () => {state.compare++; render();})),
                node('details', {}, text('summary', 'See all goals'), goalOptions()));
        } else if(id === 11) {
            add(text('h2', 'Make it yours', {class: 'canvas-title'}),
                node('p', {class: 'sentence'}, 'I want to work towards ', text('strong', goal()[1]),
                    state.date ? ' by ' : ' in ',
                    text('strong', state.date || horizons.find(h => h[0] === state.horizon)[1].toLowerCase()), '.'),
                text('p', 'Choose the pieces of your statement below, or adjust the full brief alongside.'), sportOptions(), goalOptions(), timing());
        } else if(id === 12) {
            add(text('h2', 'How important is this goal?', {class: 'canvas-title'}), text('p', 'Priority changes the taper length, not a promise of performance.'), priority(),
                text('h3', 'What are you preparing for?'), sportOptions(), goalOptions());
        } else {
            add(text('h2', 'Make a shortlist', {class: 'canvas-title'}), text('p', 'Filter by the kind of goal, then select a specific destination.'),
                sportOptions(), chooseCategory(),
                node('div', {class: 'shortlist'}, text('h3', 'Matching goals'), shortlist()),
                node('details', {}, text('summary', 'Browse the full library'), goalOptions()));
        }
        add(text('p', 'Illustrative interaction only. This is not a training plan or a prediction.', {class: 'footnote'}));
        return box;
    };
    const field = (label, key, choices, help) => {
        const select = node('select', {'data-field': key});
        for(const [value, name] of choices) {
            const option = node('option', {value}, name);
            option.selected = state[key] === value;
            select.append(option);
        }
        select.addEventListener('change', () => update(key, select.value));
        return node('label', {class: 'field'}, label, select, help ? text('small', help) : null);
    };
    const editor = () => {
        const name = node('input', {type: 'text', maxlength: '80', placeholder: 'Optional: name your goal', value: state.name});
        name.addEventListener('change', () => update('name', name.value));
        const date = node('input', {type: 'date', min: '2026-12-02', max: '2027-12-02', value: state.date});
        date.addEventListener('change', () => update('date', date.value));
        const summary = node('div', {class: 'summary', id: 'summary', tabindex: '-1'},
            text('h3', 'Your goal'),
            node('dl', {}, text('dt', 'Name'), text('dd', state.name.trim() || goal()[1]),
                text('dt', 'Sport and goal'), text('dd', currentGoal()),
                text('dt', 'When'), text('dd', state.date || horizons.find(h => h[0] === state.horizon)[1]),
                text('dt', 'Priority'), text('dd', priorities.find(p => p[0] === state.priority)[1])));
        const status = text('p', '', {class: 'status', role: 'status', id: 'status'});
        const review = button('Review example', () => {
            if(state.date && (state.date < '2026-12-02' || state.date > '2027-12-02')) {
                status.textContent = 'Choose a date from 2 Dec 2026 to 2 Dec 2027, or clear the date.';
                date.focus();
                return;
            }
            status.textContent = 'Example reviewed. No data was saved and no plan was created.';
        }, {class: 'button primary'});
        return node('aside', {class: 'editor'}, text('h2', 'Adjust the example'),
            field('Sport', 'sport', [['cycling', 'Cycling'], ['running', 'Running']]),
            field('Goal type', 'goal', goals[state.sport]),
            node('label', {class: 'field'}, 'Goal name', name, text('small', 'Leave blank to use the goal type.')),
            field('Time frame', 'horizon', horizons),
            node('label', {class: 'field'}, 'Exact event date (optional)', date, text('small', 'Overrides the time frame. Example start: 1 Dec 2026.')),
            field('Priority', 'priority', priorities), summary, node('div', {class: 'toolbar'}, review), status);
    };
    function render() {
        app.replaceChildren(header());
        const main = node('main', {class: 'wrap'});
        app.append(main);
        if(document.body.dataset.page === 'gallery') {
            main.append(node('div', {class: 'intro'}, text('h1', 'A better beginning for your Coach'),
                text('p', 'Thirteen ways to help an athlete describe what they are training for. Explore each interactive example and compare the guidance, not the training outcomes.'),
                text('p', 'Examples use synthetic inputs. Nothing is saved or sent to the Coach.', {class: 'note'})),
            node('div', {class: 'gallery'}, concepts.map(([name, thesis, description], index) =>
                node('article', {class: 'gallery-card'},
                    node('a', {href: `concept.html?id=${index + 1}`, tabindex: '-1', 'aria-hidden': 'true'},
                        node('img', {src: `screenshots/${index + 1}-desktop.png`, alt: '', loading: index < 3 ? 'eager' : 'lazy'})),
                    node('div', {class: 'card-body'}, text('h2', name), text('p', thesis),
                        text('p', description), node('a', {href: `concept.html?id=${index + 1}`}, 'Explore concept'),
                        index === 2 ? node('a', {href: 'one-question.html'}, 'Open detailed prototype') : null)))));
            return;
        }
        const [name, thesis, description] = concepts[id - 1];
        document.title = `${name} - Coach goal setup`;
        main.append(node('div', {class: 'lab-heading'},
            node('div', {}, text('h1', name), text('p', description, {class: 'description'})),
            node('nav', {class: 'pager', 'aria-label': 'Explore concepts'},
                node('a', {class: 'button', href: `concept.html?id=${id === 1 ? concepts.length : id - 1}`}, 'Previous'),
                node('a', {class: 'button', href: `concept.html?id=${id === concepts.length ? 1 : id + 1}`}, 'Next'))),
        text('p', 'Synthetic example · Changes stay on this page and do not create a plan.', {class: 'note'}),
        id === 3 ? node('p', {}, node('a', {href: 'one-question.html'}, 'Open the detailed one-question prototype')) : null,
        node('div', {class: 'layout'}, visual(), editor()));
    }
    render();
})();
