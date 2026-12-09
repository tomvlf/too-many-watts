/** @jest-environment jsdom */

import { MoxyGraph } from '../../src/views/moxy-graph.js';

function graphAt(width) {
    const graph = new MoxyGraph();
    graph.innerHTML = `<svg id="moxy-svg">
        <polyline id="moxy-path-smo2"></polyline>
        <polyline id="moxy-path-thb"></polyline>
        <polyline id="moxy-path-hr"></polyline>
        <polyline id="moxy-path-power"></polyline>
    </svg>`;
    document.body.append(graph);
    graph.width = width;
    return graph;
}

const y = watts => 100 - watts * 100 / 600;
const add = (graph, watts) => {
    graph.handlers.power(watts);
    graph.onElapsed();
};

afterEach(() => document.body.replaceChildren());

test('power window fills, shifts and expands without order-dependent graph state', () => {
    const graph = graphAt(8);
    for(let watts = 100; watts <= 170; watts += 10) add(graph, watts);

    expect(graph.path.power).toEqual([
        0, y(100), 1, y(110), 2, y(120), 3, y(130),
        4, y(140), 5, y(150), 6, y(160), 7, y(170),
    ]);

    add(graph, 180);
    expect(graph.path.power.map((_, index) => index % 2 ? undefined : graph.path.power[index])
        .filter(value => value != null)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(graph.path.power[1]).toBeCloseTo(y(110));
    expect(graph.path.power.at(-1)).toBeCloseTo(y(180));

    graph.width = 12;
    for(let watts = 190; watts <= 220; watts += 10) add(graph, watts);
    expect(graph.path.power).toHaveLength(24);
    expect(graph.path.power[0]).toBe(0);
    expect(graph.path.power.at(-2)).toBe(11);
    expect(graph.path.power.at(-1)).toBeCloseTo(y(220));

    add(graph, 230);
    expect(graph.x).toBe(12);
    expect(graph.path.power[1]).toBeCloseTo(y(120));
    expect(graph.path.power.at(-1)).toBeCloseTo(y(230));
});

test('power window shrinks and reindexes recent readings independently', () => {
    const graph = graphAt(12);
    for(let watts = 100; watts <= 230; watts += 10) add(graph, watts);

    graph.width = 8;
    add(graph, 240);

    expect(graph.x).toBe(8);
    expect(graph.path.power).toHaveLength(16);
    expect(graph.path.power).toEqual([
        0, y(170), 1, y(180), 2, y(190), 3, y(200),
        4, y(210), 5, y(220), 6, y(230), 7, y(240),
    ]);
    expect(graph.querySelector('#moxy-path-power').getAttribute('points'))
        .toBe(graph.path.power.join(','));
});
