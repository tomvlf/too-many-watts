(() => {
    'use strict';
    const {goals, horizons, priorities} = window.TMW_GOAL_EXAMPLES;
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const phases = ['Your goal', 'Your profile', 'Your week', 'Review'];
    const root = document.querySelector('#wizard');
    const state = {
        step: 0, sport: 'cycling', goal: 'general_fitness', name: 'General fitness',
        horizon: '91', date: '', priority: 'A', distance: '', elevation: '', terrain: '', objective: '',
        weight: '', ftp: '', pace: '', minutes: ['0', '60', '60', '0', '60', '120', '0'],
        environments: days.map(() => 'either'), hours: '5', maxHours: '8', longDay: '5',
        experience: 'intermediate', adult: false, reviewed: false,
    };
    const steps = [
        {phase: 0, title: 'What are you training for?', help: 'Choose the sport for this goal. You can set up another goal separately.'},
        {phase: 0, title: 'What would you like to work towards?', help: 'Pick the closest fit. You can give it a more personal name next.'},
        {phase: 0, title: 'What should we call your goal?', help: 'Use a name you will recognize in your training calendar.'},
        {phase: 0, title: 'When would you like to be ready?', help: 'Choose a rough horizon, or add an exact date if you have one.'},
        {phase: 0, title: 'How important is this goal?', help: 'Priority helps distinguish your main goal from other events. Event details are optional.'},
        {phase: 1, title: 'What should Coach know about you?', help: 'This example uses metric units. In the real app, body weight comes from Settings.'},
        {phase: 2, title: 'What does your week look like?', help: 'Enter the longest session you could do each day. Use 0 for a rest day. The starting values are examples.'},
        {phase: 2, title: 'How much time is sustainable?', help: 'Set your usual and maximum weekly time, experience and preferred long-session day.'},
        {phase: 3, title: 'Review your answers', help: 'Check the example before continuing. Nothing here is saved or sent anywhere.'},
    ];
    function el(tag, attrs = {}, ...children) {
        const element = document.createElement(tag);
        for(const [key, value] of Object.entries(attrs)) {
            if(key.startsWith('on')) element.addEventListener(key.slice(2).toLowerCase(), value);
            else if(key === 'class') element.className = value;
            else if(key === 'value') element.value = value;
            else if(key === 'checked') element.checked = value;
            else element.setAttribute(key, value);
        }
        for(const child of children.flat()) {
            if(child != null) element.append(child instanceof Node ? child : document.createTextNode(String(child)));
        }
        return element;
    }
    const labelOf = (items, value) => items.find(item => item[0] === value)?.[1] || value;
    const goalName = () => labelOf(goals[state.sport], state.goal);
    const positive = value => value !== '' && Number.isFinite(Number(value)) && Number(value) > 0;
    function field(label, key, options = {}) {
        const input = el('input', {
            id: `field-${key}`, type: options.type || 'text', value: state[key],
            ...(options.min != null ? {min: options.min} : {}),
            ...(options.step ? {step: options.step} : {}),
            ...(options.placeholder ? {placeholder: options.placeholder} : {}),
            oninput: event => {state[key] = event.target.value; state.reviewed = false;},
        });
        return el('label', {class: 'wizard-field', for: `field-${key}`}, label, input,
            options.help ? el('small', {}, options.help) : null);
    }
    function select(label, key, choices, help) {
        const control = el('select', {
            id: `field-${key}`,
            onchange: event => {state[key] = event.target.value; state.reviewed = false;},
        }, choices.map(([value, name]) => el('option', {value}, name)));
        control.value = state[key];
        return el('label', {class: 'wizard-field', for: `field-${key}`}, label, control,
            help ? el('small', {}, help) : null);
    }
    function choices(items, key, onChange) {
        return el('div', {class: 'choice-grid'}, items.map(([value, name, description]) =>
            el('button', {type: 'button', class: 'choice', 'aria-pressed': state[key] === value,
                onclick: () => {
                    if(state[key] === value) return;
                    state[key] = value;
                    state.reviewed = false;
                    if(onChange) onChange(value);
                    render(false);
                    root.querySelector(`[data-choice="${value}"]`)?.focus();
                }, 'data-choice': value},
            el('strong', {}, name), description ? el('small', {}, description) : null)));
    }
    function content() {
        switch(state.step) {
        case 0:
            return choices([['cycling', 'Cycling', 'Indoor or outdoor riding'], ['running', 'Running', 'Road, trail or treadmill']], 'sport', sport => {
                state.goal = goals[sport][0][0];
                state.name = goals[sport][0][1];
            });
        case 1:
            return choices(goals[state.sport], 'goal', () => {state.name = goalName();});
        case 2:
            return field('Goal name', 'name', {help: 'Required. You can change this example name.'});
        case 3:
            return el('div', {}, choices(horizons, 'horizon'),
                field('Exact date (optional)', 'date', {type: 'date', min: '2026-12-02',
                    help: 'For this example the plan starts 1 December 2026. A date through 2 December 2027 overrides the horizon.'}));
        case 4:
            return el('div', {}, choices(priorities.map(([value, name]) => [value, name,
                {A: 'The goal you want to prioritize.', B: 'Important, but not your main goal.', C: 'A lower-priority event or milestone.'}[value]]), 'priority'),
            el('details', {class: 'wizard-detail'}, el('summary', {}, 'Add optional goal details'),
                field('Distance (km)', 'distance', {type: 'number', min: '0', step: 'any'}),
                field('Elevation (m)', 'elevation', {type: 'number', min: '0', step: 'any'}),
                field('Terrain', 'terrain', {placeholder: 'For example, rolling roads'}),
                field('Objective', 'objective', {placeholder: 'For example, finish comfortably'})));
        case 5:
            return el('div', {}, field('Body weight (kg)', 'weight', {type: 'number', min: '0', step: 'any',
                help: 'Required for the example. This does not change Settings.'}),
            state.sport === 'cycling'
                ? field('FTP (watts, optional)', 'ftp', {type: 'number', min: '0', step: 'any',
                    help: 'Leave blank if unknown; the real Coach can use effort guidance instead.'})
                : field('Threshold pace (min:sec per km, optional)', 'pace', {placeholder: '5:00',
                    help: 'Leave blank if unknown; the real Coach can use effort guidance instead.'}));
        case 6:
            return el('div', {class: 'day-table'},
            el('div', {class: 'day-row day-head', 'aria-hidden': 'true'},
                el('span', {}, 'Day'), el('span', {}, 'Minutes'), el('span', {}, 'Where')),
            days.map((day, index) => {
                const minutes = el('input', {type: 'number', min: '0', max: '1440', step: '1', value: state.minutes[index],
                    'aria-label': `${day} minutes`, oninput: event => {state.minutes[index] = event.target.value; state.reviewed = false;}});
                const environment = el('select', {'aria-label': `${day} environment`,
                    onchange: event => {state.environments[index] = event.target.value; state.reviewed = false;}},
                [['either', 'Either'], ['indoor', 'Indoor'], ['outdoor', 'Outdoor']].map(([value, name]) => el('option', {value}, name)));
                environment.value = state.environments[index];
                return el('div', {class: 'day-row'}, el('strong', {}, day), minutes, environment);
            }));
        case 7:
            return el('div', {},
                field('Usual weekly hours', 'hours', {type: 'number', min: '0', step: 'any'}),
                field('Maximum weekly hours', 'maxHours', {type: 'number', min: '0', step: 'any'}),
                select('Experience', 'experience', [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']]),
                select('Long-session day', 'longDay', [['', 'No preference'], ...days.map((day, i) => [String(i), day])],
                    'If selected, this day must have available minutes.'));
        case 8:
            return review();
        default:
            return null;
        }
    }
    function section(title, target, pairs) {
        return el('section', {class: 'review-section'},
            el('div', {class: 'review-head'}, el('h3', {}, title),
                el('button', {class: 'button', type: 'button', onclick: () => go(target)}, `Edit ${title.toLowerCase()}`)),
            el('dl', {}, pairs.flatMap(([label, value]) => [el('dt', {}, label), el('dd', {}, value)])));
    }
    function review() {
        const selectedDays = days.flatMap((day, i) => Number(state.minutes[i]) > 0
            ? [`${day}: ${state.minutes[i]} min, ${state.environments[i]}`] : []);
        const details = [
            state.distance && `${state.distance} km`, state.elevation && `${state.elevation} m elevation`,
            state.terrain, state.objective,
        ].filter(Boolean).join('; ') || 'None added';
        return el('div', {},
            section('Goal', 0, [
                ['Sport', state.sport === 'cycling' ? 'Cycling' : 'Running'],
                ['Goal', `${state.name} (${goalName()})`],
                ['Ready', state.date ? `${state.date} (exact date)` : labelOf(horizons, state.horizon)],
                ['Priority', `${state.priority} - ${labelOf(priorities, state.priority)}`],
                ['Details', details],
            ]),
            section('Profile', 5, [['Body weight', `${state.weight} kg`],
                [state.sport === 'cycling' ? 'FTP' : 'Threshold pace',
                    state.sport === 'cycling' ? (state.ftp ? `${state.ftp} W` : 'Not provided') : (state.pace ? `${state.pace} / km` : 'Not provided')]]),
            section('Availability', 6, [['Available days', selectedDays.join('; ')],
                ['Weekly hours', `${state.hours} usual / ${state.maxHours} maximum`],
                ['Long-session day', state.longDay === '' ? 'No preference' : days[Number(state.longDay)]],
                ['Experience', state.experience]]),
            el('label', {class: 'confirm'}, el('input', {type: 'checkbox', checked: state.adult,
                onchange: event => {state.adult = event.target.checked; state.reviewed = false;}}),
            el('span', {}, 'I confirm I am 18 or older. No date of birth is collected.')),
            state.reviewed ? el('div', {class: 'result', role: 'status'},
                el('h3', {}, 'Example review complete'),
                el('p', {}, 'No data was saved, no information was sent and no plan was created.')) : null);
    }
    function errorFor(step) {
        if(step === 2 && !state.name.trim()) return 'Enter a name for your goal.';
        if(step === 3 && state.date && (state.date < '2026-12-02' || state.date > '2027-12-02'))
            return 'Choose an exact date from 2 December 2026 through 2 December 2027.';
        if(step === 4 && [state.distance, state.elevation].some(value => value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0)))
            return 'Distance and elevation must be zero or greater.';
        if(step === 5) {
            if(!positive(state.weight)) return 'Enter a body weight greater than zero.';
            if(state.sport === 'cycling' && state.ftp !== '' && !positive(state.ftp)) return 'Enter an FTP greater than zero, or leave it blank.';
            if(state.sport === 'running' && state.pace) {
                const match = /^(\d+):([0-5]\d)$/.exec(state.pace);
                const seconds = match ? Number(match[1]) * 60 + Number(match[2]) : 0;
                if(seconds < 120 || seconds > 900) return 'Enter threshold pace between 2:00 and 15:00 per km, or leave it blank.';
            }
        }
        if(step === 6) {
            if(state.minutes.some(value => value === '' || !Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) > 1440))
                return 'Enter whole minutes from 0 to 1440 for each day.';
            if(!state.minutes.some(value => Number(value) > 0)) return 'Make at least one day available.';
        }
        if(step === 7) {
            if(!positive(state.hours) || !positive(state.maxHours)) return 'Enter usual and maximum weekly hours greater than zero.';
            if(Number(state.hours) > Number(state.maxHours)) return 'Usual weekly hours cannot exceed maximum weekly hours.';
            if(state.longDay !== '' && Number(state.minutes[Number(state.longDay)]) <= 0) return 'Choose an available long-session day, or select no preference.';
        }
        if(step === 8 && !state.adult) return 'Confirm that you are 18 or older to complete this example.';
        return '';
    }
    function go(step) {
        state.step = step;
        state.reviewed = false;
        render(true);
    }
    function next() {
        const error = errorFor(state.step);
        const message = root.querySelector('#wizard-error');
        if(error) {
            message.textContent = error;
            message.focus();
            return;
        }
        if(state.step === 8) {
            state.reviewed = true;
            render(false);
            root.querySelector('.result').scrollIntoView({block: 'nearest'});
        } else go(state.step + 1);
    }
    function render(focusHeading = false) {
        const step = steps[state.step];
        const rail = el('aside', {class: 'wizard-rail', 'aria-label': 'Setup sections'},
            el('h2', {}, 'Your setup'),
            el('ol', {class: 'rail-list'}, phases.map((name, i) =>
                el('li', {class: i === step.phase ? 'current' : i < step.phase ? 'done' : '',
                    ...(i === step.phase ? {'aria-current': 'step'} : {})}, name))),
            el('p', {class: 'rail-note'}, 'An interactive proposal. Your answers exist only on this page.'));
        const main = el('main', {class: 'wizard-main'},
            el('div', {class: 'wizard-meta'}, el('span', {}, phases[step.phase]), el('span', {}, `Question ${state.step + 1} of ${steps.length}`)),
            el('div', {class: 'wizard-bar', role: 'progressbar', 'aria-label': 'Setup progress',
                'aria-valuemin': '1', 'aria-valuemax': String(steps.length), 'aria-valuenow': String(state.step + 1)},
            el('span', {style: `width:${(state.step + 1) / steps.length * 100}%`})),
            el('h2', {id: 'question-title', tabindex: '-1'}, step.title),
            el('p', {class: 'wizard-help'}, step.help),
            el('div', {class: 'wizard-content'}, content()),
            el('p', {id: 'wizard-error', class: 'wizard-error', role: 'alert', tabindex: '-1'}),
            el('div', {class: 'wizard-actions'},
                state.step > 0 ? el('button', {class: 'button', type: 'button', onclick: () => go(state.step - 1)}, 'Back') : el('span'),
                el('div', {class: 'right'}, el('button', {class: 'button primary', type: 'button', onclick: next},
                    state.step === 8 ? 'Complete example review' : state.step === 7 ? 'Review answers' : 'Continue'))));
        root.replaceChildren(el('div', {class: 'wizard-shell'},
            el('div', {class: 'wizard-intro'}, el('div', {}, el('h1', {}, 'Set up a goal'),
                el('p', {}, 'A little at a time, from your goal to the week you have available.')),
            el('span', {class: 'prototype-label'}, 'Interactive example · no saving')),
            el('div', {class: 'wizard-layout'}, rail, main)));
        if(focusHeading) root.querySelector('#question-title').focus();
    }
    render();
})();
