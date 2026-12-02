/** @jest-environment jsdom */

import { alignGpxAltitude } from '../../src/models/gpx.js';

const gpx = elevations => `<?xml version="1.0"?>
<gpx><trk><trkseg>${elevations.map((elevation, index) =>
    `<trkpt lat="${52 + index * 0.001}" lon="4"><ele>${elevation}</ele></trkpt>`).join('')}</trkseg></trk></gpx>`;

test('alignGpxAltitude resamples a matching route and rejects unrelated routes', () => {
    const route = [[52, 4], [52.0005, 4], [52.001, 4], [52.002, 4]];
    const aligned = alignGpxAltitude(gpx([10, 20, 30]), route);
    expect(aligned.altitude).toHaveLength(route.length);
    expect(aligned.altitude[0]).toBe(10);
    expect(aligned.altitude.at(-1)).toBe(30);
    expect(() => alignGpxAltitude(gpx([10, 20, 30]), [[53, 5], [53.001, 5]])).toThrow('does not align');
});

test('alignGpxAltitude rejects incomplete or malformed altitude', () => {
    expect(() => alignGpxAltitude('<gpx>', [[52, 4], [52.001, 4]])).toThrow();
    expect(() => alignGpxAltitude(`<?xml version="1.0"?><gpx><trk><trkseg>
        <trkpt lat="52" lon="4"><ele>10</ele></trkpt>
        <trkpt lat="52.001" lon="4"></trkpt>
        </trkseg></trk></gpx>`, [[52, 4], [52.001, 4]])).toThrow('incomplete');
    expect(() => alignGpxAltitude('<!DOCTYPE gpx [<!ENTITY x "bad">]><gpx/>',
        [[52, 4], [52.001, 4]])).toThrow('unsafe');
});
