/**
 * Checks the ride-screen readouts and controls from src/views/data-views.js in a simulated page:
 * each custom element is mounted, fed through xf messages (the same db:<field> events the live
 * state proxy dispatches), and its visible text, classes or outgoing action requests are asserted.
 * A disabled readout freezes updates, and textContent keeps imported strings literal rather than
 * executable markup.
 */

/**
 * @jest-environment jsdom
 */

import { xf } from '../../src/functions.js';
import { models } from '../../src/models/models.js';
import '../../src/views/data-views.js';

/** Mount an HTML fragment into the page so connectedCallback runs, and return its container. */
const mount = html => {
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.append(container);
    return container;
};

/** Dispatch a db:<field> event the way a top-level state assignment does: payload carries the field. */
const dbEvent = (field, value) => xf.dispatch(`db:${field}`, {[field]: value});

/** Record every payload sent to an app event until the returned collector is cleared. */
const record = event => {
    const seen = [];
    const wrapper = xf.sub(event, value => seen.push(value));
    subscriptions.push([event, wrapper]);
    return seen;
};

let subscriptions = [];

beforeEach(() => {
    subscriptions = [];
});

afterEach(() => {
    for(const [event, wrapper] of subscriptions) xf.unsub(event, wrapper);
    subscriptions = [];
    document.body.replaceChildren();
    document.body.classList.remove('dark-theme', 'white-theme', 'auto-theme');
    jest.restoreAllMocks();
});

describe('DataView base readout', () => {
    test('renders the subscribed db value and ignores unchanged values', () => {
        const root = mount('<data-view prop="db:power"></data-view>');
        const el = root.querySelector('data-view');
        dbEvent('power', 100);
        expect(el.textContent).toBe('100');
        dbEvent('power', 100);
        expect(el.textContent).toBe('100');
        dbEvent('power', 250);
        expect(el.textContent).toBe('250');
    });

    test('a disabled readout freezes updates until re-enabled', () => {
        const root = mount('<data-view prop="db:power" disabled></data-view>');
        const el = root.querySelector('data-view');
        dbEvent('power', 100);
        expect(el.textContent).toBe('');
        el.removeAttribute('disabled');
        dbEvent('power', 100);
        expect(el.textContent).toBe('100');
        el.setAttribute('disabled', '');
        dbEvent('power', 300);
        expect(el.textContent).toBe('100');
    });
});

describe('time readouts', () => {
    test('timer-time shows hh:mm:ss and interval-time mm:ss, both including hours past an hour', () => {
        const root = mount('<timer-time></timer-time><interval-time></interval-time>');
        const [timer, interval] = root.querySelectorAll('timer-time, interval-time');
        dbEvent('elapsed', 3661);
        expect(timer.textContent).toBe('01:01:01');
        dbEvent('lapTime', 75);
        expect(interval.textContent).toBe('01:15');
        dbEvent('lapTime', 3661);
        expect(interval.textContent).toBe('01:01:01');
    });

    test('the format attribute overrides the clock format', () => {
        const root = mount('<timer-time format="mm:ss"></timer-time>');
        dbEvent('elapsed', 75);
        expect(root.querySelector('timer-time').textContent).toBe('01:15');
    });
});

describe('speed and distance readouts', () => {
    test('speed-value converts m/s to km/h or mph after a measurement change', () => {
        const root = mount('<speed-value></speed-value>');
        const el = root.querySelector('speed-value');
        dbEvent('speed', 10);
        expect(el.textContent).toBe('36.0');
        dbEvent('measurement', 'imperial');
        // A repeated value does not re-render, so the unit change shows on the next new reading.
        dbEvent('speed', 20);
        expect(el.textContent).toBe('44.7');
    });

    test('speed-virtual reads the calculated speed topic', () => {
        const root = mount('<speed-virtual></speed-virtual>');
        dbEvent('speedVirtual', 8.333);
        expect(root.querySelector('speed-virtual').textContent).toBe('30.0');
    });

    test('speed-switch shows only the source selected in db:sources', () => {
        const root = mount('<speed-switch></speed-switch>');
        const el = root.querySelector('speed-switch');
        dbEvent('sources', {virtualState: 'speed'});
        dbEvent('speed', 10);
        expect(el.textContent).toBe('36.0');
        dbEvent('speedVirtual', 5);
        expect(el.textContent).toBe('36.0');
        dbEvent('sources', {virtualState: 'power'});
        dbEvent('speedVirtual', 5);
        expect(el.textContent).toBe('18.0');
    });

    test('distance-value shows whole metres below 1 km, km above, yards/miles when imperial', () => {
        const root = mount('<distance-value></distance-value>');
        const el = root.querySelector('distance-value');
        dbEvent('distance', 500);
        expect(el.textContent).toBe('500');
        dbEvent('distance', 12500);
        expect(el.textContent).toBe('12.50');
        dbEvent('measurement', 'imperial');
        dbEvent('distance', 500);
        expect(el.textContent).toBe('547');
        dbEvent('distance', 5000);
        expect(el.textContent).toBe('3.11');
    });
});

describe('ride metric readouts', () => {
    test('altitude, ascent, cadence and heart-rate values round for display', () => {
        const root = mount(`<altitude-value></altitude-value><ascent-value></ascent-value>
            <cadence-value></cadence-value><cadence-lap-value></cadence-lap-value>
            <cadence-avg-value></cadence-avg-value><heart-rate-value></heart-rate-value>
            <heart-rate-lap-value></heart-rate-lap-value><heart-rate-avg-value></heart-rate-avg-value>
            <heart-rate-max-value></heart-rate-max-value>`);
        dbEvent('altitude', 123.456);
        dbEvent('ascent', 10.24);
        dbEvent('cadence', 89.6);
        dbEvent('cadenceLap', 91.2);
        dbEvent('cadenceAvg', 88.5);
        dbEvent('heartRate', 140.4);
        dbEvent('heartRateLap', 141.6);
        dbEvent('heartRateAvg', 139.5);
        dbEvent('heartRateMax', 182.9);
        expect(root.querySelector('altitude-value').textContent).toBe('123.5');
        expect(root.querySelector('ascent-value').textContent).toBe('10.2');
        expect(root.querySelector('cadence-value').textContent).toBe('90');
        expect(root.querySelector('cadence-lap-value').textContent).toBe('91');
        expect(root.querySelector('cadence-avg-value').textContent).toBe('89');
        expect(root.querySelector('heart-rate-value').textContent).toBe('140');
        expect(root.querySelector('heart-rate-lap-value').textContent).toBe('142');
        expect(root.querySelector('heart-rate-avg-value').textContent).toBe('140');
        expect(root.querySelector('heart-rate-max-value').textContent).toBe('183');
    });

    test('heart-rate-value is coloured red to match its chart', () => {
        const root = mount('<heart-rate-value></heart-rate-value>');
        dbEvent('heartRate', 140);
        expect(root.querySelector('heart-rate-value').style.color).toBe('rgb(254, 52, 11)');
    });

    test('cadence-target shows nothing for a zero target and cadence-group highlights only with a target', () => {
        const root = mount(`<cadence-target></cadence-target>
            <cadence-group><cadence-value></cadence-value><cadence-target></cadence-target></cadence-group>`);
        const target = root.querySelector('cadence-target');
        dbEvent('cadenceTarget', 0);
        expect(target.textContent).toBe('');
        dbEvent('cadenceTarget', 90);
        expect(target.textContent).toBe('90');
        const group = root.querySelector('cadence-group');
        expect(group.querySelector('cadence-value').classList.contains('active')).toBe(true);
        expect(group.querySelector('cadence-target').classList.contains('active')).toBe(true);
        dbEvent('cadenceTarget', 0);
        expect(group.querySelector('cadence-value').classList.contains('active')).toBe(false);
        expect(group.querySelector('cadence-target').classList.contains('active')).toBe(false);
    });

    test('smo2, thb, skin and core temperature values use their fixed decimal places and units', () => {
        const root = mount(`<smo2-value></smo2-value><thb-value></thb-value>
            <skin-temperature-value></skin-temperature-value><core-body-temperature-value></core-body-temperature-value>`);
        dbEvent('smo2', 71.17);
        dbEvent('thb', 11.144);
        dbEvent('skinTemperature', 38.471);
        dbEvent('coreBodyTemperature', 38.123);
        expect(root.querySelector('smo2-value').textContent).toBe('71.2');
        expect(root.querySelector('thb-value').textContent).toBe('11.14');
        expect(root.querySelector('skin-temperature-value').textContent).toBe('38.47');
        expect(root.querySelector('core-body-temperature-value').textContent).toBe('38.12');
        dbEvent('measurement', 'imperial');
        dbEvent('coreBodyTemperature', 38);
        expect(root.querySelector('core-body-temperature-value').textContent).toBe('100.4');
    });
});

describe('workout and target readouts', () => {
    test('workout-text-event toggles its active class with the message and workout-name shows meta.name', () => {
        const root = mount('<workout-text-event></workout-text-event><workout-name></workout-name>');
        const event = root.querySelector('workout-text-event');
        dbEvent('workoutTextEvent', 'Steady <b>now</b>');
        expect(event.textContent).toBe('Steady <b>now</b>');
        expect(event.querySelector('b')).toBeNull();
        expect(event.classList.contains('active')).toBe(true);
        dbEvent('workoutTextEvent', '');
        expect(event.textContent).toBe('');
        expect(event.classList.contains('active')).toBe(false);
        dbEvent('workout', {meta: {name: 'Tempo Block'}});
        expect(root.querySelector('workout-name').textContent).toBe('Tempo Block');
    });

    test('power-target shows watts and power-target-ftp the percentage of ftp', () => {
        const root = mount('<power-target></power-target><power-target-ftp></power-target-ftp><slope-target></slope-target>');
        dbEvent('powerTarget', 250);
        expect(root.querySelector('power-target').textContent).toBe('250');
        dbEvent('ftp', 250);
        dbEvent('powerTarget', 200);
        expect(root.querySelector('power-target-ftp').textContent).toBe('80%');
        dbEvent('slopeTarget', 4.25);
        expect(root.querySelector('slope-target').textContent).toBe('4.3');
    });

    test('power, average, lap, kcal and virtual-gear values round as designed, gear zero shows --', () => {
        const root = mount(`<power-value></power-value><power-avg></power-avg><power-lap></power-lap>
            <kcal-avg></kcal-avg><virtual-gear></virtual-gear>`);
        dbEvent('power', 180.6);
        dbEvent('powerAvg', 180.2);
        dbEvent('powerLap', 179.1);
        dbEvent('kcal', 512.4);
        dbEvent('virtualGear', 0);
        expect(root.querySelector('power-value').textContent).toBe('181');
        expect(root.querySelector('power-value').style.color).toBe('rgb(248, 199, 58)');
        expect(root.querySelector('power-avg').textContent).toBe('181');
        expect(root.querySelector('power-lap').textContent).toBe('180');
        expect(root.querySelector('kcal-avg').textContent).toBe('512');
        expect(root.querySelector('virtual-gear').textContent).toBe('--');
        dbEvent('virtualGear', 5);
        expect(root.querySelector('virtual-gear').textContent).toBe('5');
    });
});

describe('ride controls', () => {
    test('auto-start-counter hides on -1 and shows other countdown values', () => {
        const root = mount('<auto-start-counter></auto-start-counter>');
        const el = root.querySelector('auto-start-counter');
        xf.dispatch('ui:autoStartCounter', 3);
        expect(el.textContent).toBe('3');
        expect(el.classList.contains('active')).toBe(true);
        xf.dispatch('ui:autoStartCounter', -1);
        expect(el.classList.contains('active')).toBe(false);
    });

    test('mode-lock-toggle swaps the lock icon with db:lock and requests a toggle on tap', () => {
        const root = mount(`<mode-lock-toggle>
            <svg class="mode-lock--toggle--icon"><use href="#icon--lock--open"></use></svg>
        </mode-lock-toggle>`);
        const el = root.querySelector('mode-lock-toggle');
        const use = el.querySelector('use');
        const locks = record('ui:lock-set');
        dbEvent('lock', true);
        expect(use.getAttribute('href')).toBe('#icon--lock--close');
        dbEvent('lock', false);
        expect(use.getAttribute('href')).toBe('#icon--lock--open');
        el.dispatchEvent(new Event('pointerup'));
        expect(locks).toHaveLength(1);
    });

    test('z-stack cycles items on tap, wraps around, persists its key and follows db:sources', () => {
        const root = mount(`<z-stack data-key="virtualState">
            <z-stack-item>one</z-stack-item><z-stack-item>two</z-stack-item><z-stack-item>three</z-stack-item>
        </z-stack>`);
        const el = root.querySelector('z-stack');
        const items = el.querySelectorAll('z-stack-item');
        const backups = record('sources');
        el.dispatchEvent(new Event('pointerup'));
        expect(items[1].classList.contains('active')).toBe(true);
        expect(items[0].classList.contains('active')).toBe(false);
        expect(backups).toEqual([{virtualState: 1}]);
        el.dispatchEvent(new Event('pointerup'));
        el.dispatchEvent(new Event('pointerup'));
        expect(items[0].classList.contains('active')).toBe(true);
        expect(backups).toEqual([{virtualState: 1}, {virtualState: 2}, {virtualState: 0}]);
        dbEvent('sources', {virtualState: 2});
        expect(items[2].classList.contains('active')).toBe(true);
        expect(items[0].classList.contains('active')).toBe(false);
    });

    test('companion-group toggles the active styling of its main/aux pair on tap', () => {
        const root = mount(`<companion-group>
            <span class="companion-main"></span><span class="companion-aux"></span>
        </companion-group>`);
        const el = root.querySelector('companion-group');
        el.dispatchEvent(new Event('pointerup'));
        expect(el.querySelector('.companion-main').classList.contains('active')).toBe(true);
        expect(el.querySelector('.companion-aux').classList.contains('active')).toBe(true);
        el.dispatchEvent(new Event('pointerup'));
        expect(el.querySelector('.companion-main').classList.contains('active')).toBe(false);
    });

    test('power-target-control parses typed input and sends set/inc/dec requests, then renders db state', () => {
        const root = mount(`<input id="power-target-input"><button id="power-target-inc"></button>
            <button id="power-target-dec"></button><power-target-control></power-target-control>`);
        const input = root.querySelector('#power-target-input');
        const sets = record('ui:power-target-set');
        const incs = record('ui:power-target-inc');
        const decs = record('ui:power-target-dec');
        dbEvent('powerTarget', 200);
        expect(input.value).toBe('200');
        input.value = '300';
        input.dispatchEvent(new Event('change'));
        expect(sets).toEqual([300]);
        root.querySelector('#power-target-inc').dispatchEvent(new Event('pointerup'));
        root.querySelector('#power-target-dec').dispatchEvent(new Event('pointerup'));
        expect(incs).toHaveLength(1);
        expect(decs).toHaveLength(1);
    });

    test('slope-target-control parses decimals and displays one decimal place', () => {
        const root = mount(`<input id="slope-target-input"><button id="slope-target-inc"></button>
            <button id="slope-target-dec"></button><slope-target-control></slope-target-control>`);
        const input = root.querySelector('#slope-target-input');
        const sets = record('ui:slope-target-set');
        dbEvent('slopeTarget', 4.25);
        expect(input.value).toBe('4.3');
        input.value = '2.75';
        input.dispatchEvent(new Event('change'));
        expect(sets).toEqual([2.75]);
    });

    test('resistance-target-control reuses the recipe for the resistance topic', () => {
        const root = mount(`<input id="resistance-target-input"><button id="resistance-target-inc"></button>
            <button id="resistance-target-dec"></button><resistance-target-control></resistance-target-control>`);
        const sets = record('ui:resistance-target-set');
        dbEvent('resistanceTarget', 40);
        expect(root.querySelector('#resistance-target-input').value).toBe('40');
        root.querySelector('#resistance-target-input').value = '55';
        root.querySelector('#resistance-target-input').dispatchEvent(new Event('change'));
        expect(sets).toEqual([55]);
    });
});

describe('zone, lap and graph widgets', () => {
    const zoneBars = Array.from({length: 7},
        () => '<div class="power--zone-value"></div><div class="power--zone-bar"></div>').join('');

    test('power-in-zone renders percentages, switches to time labels and back', () => {
        const root = mount(`<power-in-zone><button class="power--unit">%</button>${zoneBars}</power-in-zone>`);
        const el = root.querySelector('power-in-zone');
        const values = el.querySelectorAll('.power--zone-value');
        const bars = el.querySelectorAll('.power--zone-bar');
        const btn = el.querySelector('.power--unit');
        dbEvent('powerInZone', [[0.5, 300], [0.25, 150], [0, 0], [0, 0], [0, 0], [0, 0], [0.25, 150]]);
        expect(values[0].textContent).toBe('50');
        expect(values[1].textContent).toBe('25');
        expect(bars[0].style.height).toBe('50%');
        expect(bars[2].style.height).toBe('0%');
        btn.dispatchEvent(new Event('pointerup'));
        expect(btn.textContent).toBe('min');
        expect(values[0].textContent).toBe('05:00');
        expect(values[1].textContent).toBe('02:30');
        expect(bars[0].style.height).toBe('50%');
        btn.dispatchEvent(new Event('pointerup'));
        expect(btn.textContent).toBe('%');
        expect(values[0].textContent).toBe('50');
    });

    test('laps-list restores the lap history once and prepends newer laps, ignoring empty state', () => {
        const root = mount('<laps-list><div class="laps--cont"></div></laps-list>');
        const el = root.querySelector('laps-list');
        const lap = (seconds, power) => ({
            totalElapsedTime: seconds, avgPower: power, avgCadence: 90, avgHeartRate: 140,
            saturated_hemoglobin_percent: 71.17, total_hemoglobin_conc: 11.14,
            core_temperature: 38.1, skin_temperature: 38.47,
        });
        xf.create({laps: []});
        xf.dispatch('db:lap', null);
        expect(el.querySelectorAll('.lap--item')).toHaveLength(0);
        xf.create({laps: [lap(60, 180)]});
        xf.dispatch('db:lap', null);
        let rows = el.querySelectorAll('.lap--item');
        expect(rows).toHaveLength(1);
        expect(rows[0].textContent).toContain('01:00');
        expect(rows[0].textContent).toContain('180 W');
        expect(rows[0].querySelector('.lap--power').className).toContain('zone-four-color');
        expect(rows[0].textContent).toContain('71.17');
        xf.create({laps: [lap(120, 250)]});
        xf.dispatch('db:lap', null);
        rows = el.querySelectorAll('.lap--item');
        expect(rows).toHaveLength(2);
        expect(rows[0].textContent).toContain('02:00');
        expect(rows[0].textContent).toContain('250 W');
    });

    test('instant-power-graph appends zone-coloured bars and shifts out the oldest when full', () => {
        const el = document.createElement('instant-power-graph');
        // jsdom reports zero width; stub the measured width before connecting so the graph fills.
        el.getBoundingClientRect = () => ({width: 3});
        document.body.append(el);
        dbEvent('ftp', 200);
        dbEvent('power', 100);
        expect(el.childNodes).toHaveLength(1);
        expect(el.childNodes[0].className).toBe('graph-bar zone-one');
        expect(el.childNodes[0].style.height).toBe('31.25%');
        dbEvent('power', 250);
        expect(el.childNodes[1].className).toBe('graph-bar zone-seven');
        dbEvent('power', 100);
        dbEvent('power', 100);
        dbEvent('power', 100);
        expect(el.childNodes).toHaveLength(3);
        dbEvent('ftp', 400);
        dbEvent('power', 320);
        expect(el.childNodes[2].className).toBe('graph-bar zone-three');
        expect(el.childNodes[2].style.height).toBe('50%');
    });
});

describe('switch, navigation and device widgets', () => {
    test('data-tile-switch-group activates the selected tile set and sends the tapped index', () => {
        const root = mount(`<div id="data-tile--speed"></div><div id="data-tile--distance"></div>
            <div id="data-tile--power-avg"></div><div id="data-tile--slope"></div>
            <div id="data-tile--smo2"></div><div id="data-tile--thb"></div>
            <div id="data-tile--core-body-temperature"></div><div id="data-tile--skin-temperature"></div>
            <data-tile-switch-group>
                <div class="switch-item" index="0"></div>
                <div class="switch-item" index="1"></div>
                <div class="switch-item" index="2"></div>
            </data-tile-switch-group>`);
        const group = root.querySelector('data-tile-switch-group');
        const items = group.querySelectorAll('.switch-item');
        const effects = record('ui:data-tile-switch-set');
        dbEvent('dataTileSwitch', 0);
        expect(items[0].classList.contains('active')).toBe(true);
        expect(root.querySelector('#data-tile--speed').classList.contains('active')).toBe(true);
        expect(root.querySelector('#data-tile--smo2').classList.contains('active')).toBe(false);
        items[1].dispatchEvent(new MouseEvent('pointerup', {bubbles: true, composed: true}));
        expect(effects).toEqual([1]);
        items[0].dispatchEvent(new MouseEvent('pointerup', {bubbles: true, composed: true}));
        dbEvent('dataTileSwitch', 1);
        expect(items[1].classList.contains('active')).toBe(true);
        expect(root.querySelector('#data-tile--smo2').classList.contains('active')).toBe(true);
        expect(root.querySelector('#data-tile--speed').classList.contains('active')).toBe(false);
        // Tapping the already-selected index sends nothing.
        items[1].dispatchEvent(new MouseEvent('pointerup', {bubbles: true, composed: true}));
        expect(effects).toEqual([1]);
    });

    test('view-action dispatches action<topic> with its action on the configured event', () => {
        const root = mount('<view-action action="save" topic=":nav">Save</view-action>');
        const navs = record('action:nav');
        root.querySelector('view-action').dispatchEvent(new Event('pointerup'));
        expect(navs).toEqual(['save']);
    });

    test('view-action requires a non-empty action attribute', () => {
        const el = document.createElement('view-action');
        el.setAttribute('action', '');
        expect(() => el.connectedCallback()).toThrow('need to setup action attribute');
    });

    test('navigation-action also fires on Enter and Space keys', () => {
        const root = mount('<navigation-action action="home"></navigation-action>');
        const el = root.querySelector('navigation-action');
        const navs = record('action:nav');
        el.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
        el.dispatchEvent(new KeyboardEvent('keydown', {key: ' '}));
        el.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab'}));
        expect(navs).toEqual(['home', 'home']);
    });

    test('battery-level fills the bar and flags ok, low and critical charge', () => {
        const root = mount('<battery-level for="ble:controllable"><div class="battery--level"></div></battery-level>');
        const el = root.querySelector('battery-level');
        const level = el.querySelector('.battery--level');
        xf.dispatch('ble:controllable:batteryLevel', 50);
        expect(level.style.width).toBe('50%');
        expect(el.classList.contains('ok')).toBe(true);
        xf.dispatch('ble:controllable:batteryLevel', 15);
        expect(el.classList.contains('low')).toBe(true);
        expect(el.classList.contains('ok')).toBe(false);
        xf.dispatch('ble:controllable:batteryLevel', 5);
        expect(el.classList.contains('critical')).toBe(true);
        expect(el.classList.contains('low')).toBe(false);
    });
});

describe('settings controls', () => {
    test('modal-error opens the dialog with a plain-text message and dismisses on tap', () => {
        const root = mount(`<modal-error><dialog>
            <p class="dialog--message"></p><button class="dialog--dismiss--btn"></button>
        </dialog></modal-error>`);
        const el = root.querySelector('modal-error');
        const dialog = el.querySelector('dialog');
        dialog.showModal = jest.fn();
        dialog.close = jest.fn();
        xf.dispatch('ui:modal:error:open', 'Boom <img src=x>');
        expect(dialog.showModal).toHaveBeenCalledTimes(1);
        expect(el.querySelector('.dialog--message').textContent).toBe('Boom <img src=x>');
        expect(el.querySelector('.dialog--message').querySelector('img')).toBeNull();
        xf.dispatch('ui:modal:error:open');
        expect(el.querySelector('.dialog--message').textContent).toBe('Something went wrong.');
        el.querySelector('.dialog--dismiss--btn').dispatchEvent(new Event('pointerup'));
        expect(dialog.close).toHaveBeenCalledTimes(1);
    });

    test('measurement-unit, theme-value and measurement-value label the stored settings', () => {
        const root = mount('<measurement-unit></measurement-unit><theme-value></theme-value><measurement-value></measurement-value>');
        dbEvent('measurement', 'imperial');
        expect(root.querySelector('measurement-unit').textContent).toBe('lbs');
        expect(root.querySelector('measurement-value').textContent).toBe('imperial');
        dbEvent('measurement', 'metric');
        expect(root.querySelector('measurement-unit').textContent).toBe('kg');
        dbEvent('theme', 'DARK');
        expect(root.querySelector('theme-value').textContent).toBe('DARK');
    });

    test('virtual-state-source shows the current source and toggles it on tap', () => {
        const root = mount('<virtual-state-source></virtual-state-source>');
        const el = root.querySelector('virtual-state-source');
        const effects = record('sources');
        dbEvent('sources', {virtualState: 'power'});
        expect(el.textContent).toBe('power');
        el.dispatchEvent(new Event('pointerup'));
        expect(effects).toEqual([{virtualState: 'speed'}]);
        dbEvent('sources', {virtualState: 'speed'});
        expect(el.textContent).toBe('speed');
        el.dispatchEvent(new Event('pointerup'));
        expect(effects).toEqual([{virtualState: 'speed'}, {virtualState: 'power'}]);
    });

    test('auto-pause and auto-start show On/Off and request the opposite value on tap', () => {
        const root = mount('<auto-pause></auto-pause><auto-start></auto-start>');
        const [autoPause, autoStart] = root.querySelectorAll('auto-pause, auto-start');
        const effects = record('sources');
        dbEvent('sources', {autoPause: true, autoStart: false});
        expect(autoPause.textContent).toBe('On');
        expect(autoStart.textContent).toBe('Off');
        autoPause.dispatchEvent(new Event('pointerup'));
        autoStart.dispatchEvent(new Event('pointerup'));
        expect(effects).toEqual([{autoPause: false}, {autoStart: true}]);
    });

    test('theme-layout cycles DARK/WHITE/AUTO, labels the state and classes the body', () => {
        const root = mount('<theme-layout></theme-layout>');
        const el = root.querySelector('theme-layout');
        const effects = record('sources');
        dbEvent('sources', {theme: 'DARK'});
        expect(el.textContent).toBe('DARK');
        expect(document.body.classList.contains('dark-theme')).toBe(true);
        el.dispatchEvent(new Event('pointerup'));
        expect(effects).toEqual([{theme: 'WHITE'}]);
        dbEvent('sources', {theme: 'AUTO'});
        expect(el.textContent).toBe('AUTO');
        expect(document.body.classList.contains('auto-theme')).toBe(true);
        expect(document.body.classList.contains('dark-theme')).toBe(false);
    });

    test('dock-mode-default toggles the stored default and dock-mode-btn asks the model to open', () => {
        const root = mount('<dock-mode-default></dock-mode-default><dock-mode-btn></dock-mode-btn>');
        const [toggle, btn] = root.querySelectorAll('dock-mode-default, dock-mode-btn');
        const effects = record('dockMode');
        dbEvent('dockMode', true);
        expect(toggle.textContent).toBe('ON');
        toggle.dispatchEvent(new Event('pointerup'));
        expect(effects).toEqual([false]);
        const open = jest.spyOn(models.dockMode, 'open').mockImplementation(() => {});
        btn.dispatchEvent(new Event('pointerup'));
        expect(open).toHaveBeenCalledTimes(1);
    });

    test('sound-control shows the volume percentage and routes mute/down/up requests', () => {
        const root = mount(`<sound-control>
            <button id="sound--mute"></button><button id="sound--down"></button>
            <button id="sound--up"></button><span id="sound--volume"></span>
        </sound-control>`);
        const el = root.querySelector('sound-control');
        const mutes = record('ui:volume-mute');
        const downs = record('ui:volume-down');
        const ups = record('ui:volume-up');
        dbEvent('volume', 60);
        expect(el.querySelector('#sound--volume').textContent).toBe('60%');
        el.querySelector('#sound--mute').dispatchEvent(new Event('pointerup'));
        el.querySelector('#sound--down').dispatchEvent(new Event('pointerup'));
        el.querySelector('#sound--up').dispatchEvent(new Event('pointerup'));
        expect(mutes).toHaveLength(1);
        expect(downs).toHaveLength(1);
        expect(ups).toHaveLength(1);
    });

    test('o-auth labels provider buttons from db:services and ignores non-intervals actions', () => {
        const root = mount(`<o-auth>
            <button id="strava--connect--button"></button>
            <button id="intervals--connect--button"></button>
            <button id="tp--connect--button"></button>
        </o-auth>`);
        const el = root.querySelector('o-auth');
        dbEvent('services', {strava: true, intervals: false, tp: true});
        expect(el.querySelector('#strava--connect--button').textContent).toBe('Disconnect');
        expect(el.querySelector('#intervals--connect--button').textContent).toBe('Connect');
        expect(el.querySelector('#tp--connect--button').textContent).toBe('Disconnect');
        expect(() => xf.dispatch('action:oauth', 'connect:strava')).not.toThrow();
    });
});

describe('compatibility-check', () => {
    test('explains missing Web Bluetooth support on a secure page', () => {
        const root = mount('<compatibility-check></compatibility-check>');
        expect(root.textContent).toContain('Bluetooth unavailable');
        expect(root.textContent).toContain('Web Bluetooth is not available');
    });

    test('explains the HTTPS requirement on an insecure page', () => {
        const secure = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
        Object.defineProperty(window, 'isSecureContext', {configurable: true, value: false});
        try {
            const root = mount('<compatibility-check></compatibility-check>');
            expect(root.textContent).toContain('Bluetooth requires a secure connection');
            expect(root.textContent).toContain('HTTPS');
        } finally {
            if(secure) Object.defineProperty(window, 'isSecureContext', secure);
            else delete window.isSecureContext;
        }
    });

    test('stays empty when Web Bluetooth is available', () => {
        const bluetooth = Object.getOwnPropertyDescriptor(navigator, 'bluetooth');
        Object.defineProperty(navigator, 'bluetooth', {configurable: true, value: {requestDevice() {}}});
        try {
            const root = mount('<compatibility-check></compatibility-check>');
            expect(root.querySelector('#compatibility--cont')).toBeNull();
            expect(root.textContent).toBe('');
        } finally {
            if(bluetooth) Object.defineProperty(navigator, 'bluetooth', bluetooth);
            else delete navigator.bluetooth;
        }
    });
});
