import {haversineDistance, sanitize} from '../activity/route-signature.js';

export const CLIMB_CATEGORY_VERSION = 1;

/**
 * Minimum net grade for a sustained ascent to count as a climb, shared by the direct per-activity
 * scan below and aligned with the repeated-route classifier (classifyCandidate in
 * segment-discovery.js). 3% over the 200 m minimum is the floor where a smoothed altitude profile
 * is still a real ascent rather than GPS/DEM noise; gentler rolling terrain stays unclassified.
 */
export const MIN_CLIMB_NET_GRADE = 0.03;

// A climb is elevation over distance, nothing else: no directness or progression gate. A loop
// or out-and-back cannot fake one because it ends where it started, so its net grade is ~0 and
// the net-grade / non-negative-share gates below reject it. Switchback pass roads (directness
// ~0.3-0.5) are climbs like any other.

const RANGES = Object.freeze([
    {key: 'hc', name: 'HC', cycling: true,
        matches: ({distanceMeters, gradePct, elevationGainMeters}) =>
            (elevationGainMeters >= 1000 && gradePct >= 5) ||
            (distanceMeters >= 20000 && gradePct >= 6)},
    {key: 'cat-1', name: 'Category 1', cycling: true,
        matches: ({distanceMeters, gradePct}) => distanceMeters >= 12000 &&
            distanceMeters <= 20000 && gradePct >= 5 && gradePct <= 10},
    {key: 'cat-2', name: 'Category 2', cycling: true,
        matches: ({distanceMeters, gradePct}) => distanceMeters >= 8000 &&
            distanceMeters <= 12000 && gradePct >= 5 && gradePct <= 9},
    {key: 'cat-3', name: 'Category 3', cycling: true,
        matches: ({distanceMeters, gradePct}) => distanceMeters >= 4000 &&
            distanceMeters <= 8000 && gradePct >= 5 && gradePct <= 8},
    {key: 'cat-4', name: 'Category 4', cycling: true,
        matches: ({distanceMeters, gradePct}) =>
            (distanceMeters >= 2000 && distanceMeters <= 5000 &&
                gradePct >= 4 && gradePct <= 8) ||
            (distanceMeters < 2000 && gradePct > 8)},
    {key: 'mountain-pass', name: 'Mountain pass',
        matches: ({distanceMeters, gradePct}) => distanceMeters >= 5000 &&
            gradePct >= 4 && gradePct <= 10},
    {key: 'standard-climb', name: 'Standard climb',
        matches: ({distanceMeters, gradePct}) => distanceMeters >= 1000 &&
            distanceMeters <= 3000 && gradePct >= 4 && gradePct <= 8},
    {key: 'short-hill', name: 'Short hill',
        matches: ({distanceMeters, gradePct}) => distanceMeters >= 200 &&
            distanceMeters <= 750 && gradePct >= 4 && gradePct <= 15},
]);

export const CLIMB_CATEGORIES = Object.freeze(Object.fromEntries(
    RANGES.map(({key, name}) => [key, name])));

const validMeasurement = value => Number.isFinite(value) && value >= 0;

export function climbFingerprint(candidate) {
    const parts = [
        3, candidate.sport, 'climb',
        Math.round(candidate.points[0][0] * 100000),
        Math.round(candidate.points[0][1] * 100000),
        Math.round(candidate.points.at(-1)[0] * 100000),
        Math.round(candidate.points.at(-1)[1] * 100000),
        Math.round(cumulativePoints(candidate.points).at(-1)),
        ...candidate.points.filter((_, index) => index % 5 === 0).flatMap(point =>
            [Math.round(point[0] * 100000), Math.round(point[1] * 100000)]),
    ];
    let hash = 0x811c9dc5;
    for(const character of parts.join(':')) {
        hash ^= character.charCodeAt(0);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return `3-${hash.toString(16).padStart(8, '0')}`;
}

/** Return the hardest requested cycling category, or a descriptive/uncategorized climb. */
export function classifyClimb({
    distanceMeters, elevationGainMeters, gradePct, sport = 'cycling',
}) {
    if(!validMeasurement(distanceMeters) || !validMeasurement(elevationGainMeters) ||
        !Number.isFinite(gradePct) || gradePct < 0) return null;
    const match = RANGES.find(range =>
        (!range.cycling || sport === 'cycling') &&
        range.matches({distanceMeters, elevationGainMeters, gradePct}));
    return match ? {key: match.key, name: match.name} : null;
}

function smooth(values, window = 5) {
    return values.map((_, index) => {
        const from = Math.max(0, index - window);
        const to = Math.min(values.length - 1, index + window);
        let sum = 0;
        for(let sample = from; sample <= to; sample++) sum += values[sample];
        return sum / (to - from + 1);
    });
}

function cumulativePoints(points) {
    const output = [0];
    for(let index = 1; index < points.length; index++) {
        output.push(output[index - 1] + haversineDistance(
            points[index - 1][0], points[index - 1][1],
            points[index][0], points[index][1]));
    }
    return output;
}

function hundredMeterGrade(distance, altitude, index) {
    let before = null;
    for(let prior = index - 1; prior >= 0; prior--) {
        if(distance[prior] <= distance[index] - 100) {
            before = prior;
            break;
        }
    }
    if(before == null || distance[index] <= distance[before]) return null;
    return (altitude[index] - altitude[before]) / (distance[index] - distance[before]);
}

function splitClimbRuns(points, altitude) {
    const distance = cumulativePoints(points);
    const smoothed = smooth(altitude);
    const grades = distance.map((_, index) => hundredMeterGrade(distance, smoothed, index));
    const runs = [];
    let start = null;
    let climbConfirmed = false;
    let lowGradeMeters = 0;
    for(let index = 0; index < points.length; index++) {
        const grade = grades[index];
        if(!Number.isFinite(grade)) continue;
        const step = index > 0 ? distance[index] - distance[index - 1] : 0;
        if(start == null && grade >= 0.02) start = index - 5;
        if(start == null) continue;
        const climbedDistance = Math.max(0, distance[index] - distance[Math.max(0, start)]);
        if(climbedDistance >= 60 && grade >= 0.01) climbConfirmed = true;
        // A steep 100 m-window descent ends the run immediately. A flat shelf or shallow dip
        // (grade below 1%) is tolerated for up to 300 m so a mid-climb flat on a mountain road
        // does not fragment the climb; only a long low-grade stretch ends the run.
        if(grade >= 0.01) lowGradeMeters = 0; else lowGradeMeters += step;
        if(grade <= -0.02 || lowGradeMeters > 300) {
            if(climbConfirmed) runs.push([Math.max(0, start), index - 1]);
            start = null;
            climbConfirmed = false;
            lowGradeMeters = 0;
        }
    }
    if(start != null && climbConfirmed) runs.push([Math.max(0, start), points.length - 1]);
    return runs.map(([from, to]) => ({from, to, distance, smoothed}));
}

function geometryFor(points) {
    const distance = cumulativePoints(points);
    const direct = haversineDistance(...points[0], ...points.at(-1));
    const midpoint = (points[0][0] + points.at(-1)[0]) / 2 * Math.PI / 180;
    const dx = (points.at(-1)[1] - points[0][1]) * Math.PI / 180 * Math.cos(midpoint);
    const dy = (points.at(-1)[0] - points[0][0]) * Math.PI / 180;
    const axis = Math.hypot(dx, dy);
    let forward = 0;
    let total = 0;
    for(let index = 1; index < points.length; index++) {
        const step = haversineDistance(...points[index - 1], ...points[index]);
        const stepX = (points[index][1] - points[index - 1][1]) * Math.PI / 180 * Math.cos(midpoint);
        const stepY = (points[index][0] - points[index - 1][0]) * Math.PI / 180;
        if(axis > 0 && (stepX * dx + stepY * dy) / axis > 0) forward += step;
        total += step;
    }
    return {
        distance: distance.at(-1),
        direct,
        directness: distance.at(-1) > 0 ? direct / distance.at(-1) : 0,
        progression: total > 0 ? forward / total : 0,
    };
}

function climbMetrics(points, altitude) {
    const distance = cumulativePoints(points);
    let gain = 0;
    let nonNegative = 0;
    let minHundredMeterGrade = 0;
    for(let index = 1; index < points.length; index++) {
        const delta = altitude[index] - altitude[index - 1];
        if(delta > 0) gain += delta;
        if(delta >= 0) nonNegative++;
        const grade = hundredMeterGrade(distance, altitude, index);
        if(grade != null) minHundredMeterGrade = Math.min(minHundredMeterGrade, grade);
    }
    return {
        gain,
        netGrade: distance.at(-1) > 0
            ? (altitude.at(-1) - altitude[0]) / distance.at(-1)
            : 0,
        nonNegativeShare: points.length > 1 ? nonNegative / (points.length - 1) : 0,
        minHundredMeterGrade,
    };
}

/**
 * Detect sustained climbing atoms from one aligned activity. Missing altitude is unavailable;
 * no synthetic 0 m profile is accepted here.
 */
export function detectClimbs(sampledRoute, sport = 'cycling') {
    if(!['cycling', 'running'].includes(sport) || !Array.isArray(sampledRoute) ||
        sampledRoute.length < 2) return [];
    const points = sanitize(sampledRoute.map(sample => sample?.point));
    const altitude = sampledRoute.map(sample => sample?.altitude);
    if(points.length !== sampledRoute.length ||
        altitude.some(value => !Number.isFinite(value))) return [];
    const materialize = ({from, to}, smoothed) => {
        const latlngs = points.slice(from, to + 1);
        if(latlngs.length < 2) return [];
        const routeAltitude = smoothed.slice(from, to + 1);
        routeAltitude[0] = altitude[from];
        routeAltitude[routeAltitude.length - 1] = altitude[to];
        const geometry = geometryFor(latlngs);
        const elevation = climbMetrics(latlngs, routeAltitude);
        if(geometry.distance < 200 || elevation.netGrade < MIN_CLIMB_NET_GRADE ||
            elevation.nonNegativeShare < 0.8 || elevation.minHundredMeterGrade < -0.02) return [];
        const category = classifyClimb({
            distanceMeters: geometry.distance,
            elevationGainMeters: elevation.gain,
            gradePct: elevation.netGrade * 100,
            sport,
        });
        return [{
            sport,
            classification: 'climb',
            category: category?.key ?? null,
            categoryName: category?.name ?? 'Unclassified climb',
            points: latlngs,
            altitude: routeAltitude,
            geometry,
            elevation,
            evidenceCount: 1,
            evidenceDays: 1,
            confidence: 'provisional',
        }];
    };
    return splitClimbRuns(points, altitude).flatMap(run => {
        const original = materialize(run, run.smoothed);
        if(original.length) return original;
        for(let from = run.from; from <= run.to - 1; from++) {
            const distance = run.distance[run.to] - run.distance[from];
            if(distance < 200) break;
            const grade = (altitude[run.to] - altitude[from]) / distance;
            if(grade < MIN_CLIMB_NET_GRADE) continue;
            const candidate = materialize({from, to: run.to}, run.smoothed);
            return candidate;
        }
        return [];
    });
}

function corridorCoverage(shorter, longer) {
    if(shorter.length < 2 || longer.length < 2) return 0;
    const cellSize = 0.001;
    const byCell = new Map();
    const key = point => `${Math.floor(point[0] / cellSize)}:${Math.floor(point[1] / cellSize)}`;
    for(const point of longer) {
        const cell = key(point);
        const points = byCell.get(cell) ?? [];
        points.push(point);
        byCell.set(cell, points);
    }
    const sampled = sampleCoveragePoints(shorter);
    const covered = sampled.filter(point => {
        const [latCell, lonCell] = key(point).split(':').map(Number);
        for(let latOffset = -1; latOffset <= 1; latOffset++) {
            for(let lonOffset = -1; lonOffset <= 1; lonOffset++) {
                const points = byCell.get(
                    `${latCell + latOffset}:${lonCell + lonOffset}`) ?? [];
                if(points.some(other => haversineDistance(...point, ...other) <= 90)) return true;
            }
        }
        return false;
    }).length;
    return sampled.length ? covered / sampled.length : 0;
}

const sampleCoveragePoints = points => {
    if(points.length <= 200) return points;
    const step = (points.length - 1) / 199;
    return Array.from({length: 200}, (_, index) => points[Math.round(index * step)]);
};

export function sameClimb(a, b) {
    if(a?.sport !== b?.sport || a?.classification !== 'climb' ||
        b?.classification !== 'climb' || !Array.isArray(a.points) || !Array.isArray(b.points) ||
        a.points.length < 2 || b.points.length < 2) return false;
    const aDistance = cumulativePoints(a.points).at(-1);
    const bDistance = cumulativePoints(b.points).at(-1);
    const shorter = aDistance <= bDistance ? a.points : b.points;
    const longer = shorter === a.points ? b.points : a.points;
    const coverage = corridorCoverage(shorter, longer);
    const startDistance = haversineDistance(...a.points[0], ...b.points[0]);
    const endDistance = haversineDistance(...a.points.at(-1), ...b.points.at(-1));
    const sharedEvidence = (a.activityIds ?? []).some(id =>
        (b.activityIds ?? []).includes(id));
    if(sharedEvidence && coverage >= 0.85) return true;
    // Rides of one hill turn off at different extents, so the same climb can share a
    // start or summit rather than matching both endpoints. GPS anchors can be offset
    // by roughly a road width, while corridor coverage proves the detections share it.
    if((startDistance <= 90 || endDistance <= 90) && coverage >= 0.85) return true;
    if(startDistance > 90 || endDistance > 90) return false;
    return Math.min(aDistance, bDistance) / Math.max(aDistance, bDistance) >= 0.75 &&
        coverage >= 0.80;
}

/** Deterministically consolidate same-direction climb atoms and their activity evidence. */
export function mergeSimilarClimbs(candidates) {
    const sorted = [...(Array.isArray(candidates) ? candidates : [])].sort((a, b) =>
        (b.evidenceCount ?? 0) - (a.evidenceCount ?? 0) ||
        (b.geometry?.distance ?? 0) - (a.geometry?.distance ?? 0) ||
        JSON.stringify(a.points?.[0]).localeCompare(JSON.stringify(b.points?.[0])));
    const merged = [];
    const byStartCell = new Map();
    const byActivity = new Map();
    const startCell = point => `${Math.floor(point[0] * 100000 / 50)}` +
        `:${Math.floor(point[1] * 100000 / 50)}`;
    const indexCandidate = candidate => {
        const key = startCell(candidate.points[0]);
        const starts = byStartCell.get(key) ?? [];
        if(!starts.includes(candidate)) starts.push(candidate);
        byStartCell.set(key, starts);
        for(const id of candidate.activityIds ?? []) {
            const activities = byActivity.get(id) ?? [];
            if(!activities.includes(candidate)) activities.push(candidate);
            byActivity.set(id, activities);
        }
    };
    const possibleMatches = candidate => {
        const possible = new Set();
        const [lat, lon] = candidate.points[0];
        const latCell = Math.floor(lat * 100000 / 50);
        const lonCell = Math.floor(lon * 100000 / 50);
        for(let latOffset = -1; latOffset <= 1; latOffset++) {
            for(let lonOffset = -1; lonOffset <= 1; lonOffset++) {
                for(const item of byStartCell.get(
                    `${latCell + latOffset}:${lonCell + lonOffset}`) ?? []) possible.add(item);
            }
        }
        for(const id of candidate.activityIds ?? []) {
            for(const item of byActivity.get(id) ?? []) possible.add(item);
        }
        return possible;
    };
    for(const candidate of sorted) {
        const existing = [...possibleMatches(candidate)].find(item => sameClimb(item, candidate));
        if(!existing) {
            const copy = {...candidate,
                activityIds: [...new Set(candidate.activityIds ?? [])],
                activityDays: [...new Set(candidate.activityDays ?? [])],
                evidenceDays: new Set(candidate.activityDays ?? []).size};
            merged.push(copy);
            indexCandidate(copy);
            continue;
        }
        existing.activityIds = [...new Set([...(existing.activityIds ?? []),
            ...(candidate.activityIds ?? [])])];
        existing.evidenceCount = Math.max(existing.evidenceCount ?? 0,
            existing.activityIds.length);
        existing.activityDays = [...new Set([...(existing.activityDays ?? []),
            ...(candidate.activityDays ?? [])])];
        existing.evidenceDays = existing.activityDays.length;
        existing.confidence = existing.evidenceCount >= 3 && existing.evidenceDays >= 2
            ? 'automatic' : existing.evidenceCount >= 2 ? 'suggested' : 'provisional';
        existing.geometry = existing.geometry.distance >= candidate.geometry.distance
            ? existing.geometry : candidate.geometry;
        existing.elevation = existing.geometry === candidate.geometry
            ? candidate.elevation : existing.elevation;
        if(existing.geometry === candidate.geometry) {
            existing.points = candidate.points;
            existing.altitude = candidate.altitude;
            existing.category = candidate.category;
            existing.categoryName = candidate.categoryName;
        }
        indexCandidate(existing);
    }
    return merged.sort((a, b) => String(a.category ?? '').localeCompare(String(b.category ?? '')) ||
        a.geometry.distance - b.geometry.distance);
}
