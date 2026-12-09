import { haversineDistance, sanitize } from '../activity/route-signature.js';

export const SEGMENT_DISCOVERY_VERSION = 4;
export const DISCOVERY_LIMITS = Object.freeze({
    maxActivities: 500,
    sampleMeters: 20,
    cellMeters: 100,
    seedCells: 3,
    smoothSamples: 10, // altitude moving-average half-window in samples; ~200 m at 20 m sampling
    corridorMeters: 30,
    endpointMeters: 50,
    minAltitudeCoverage: 0.95,
    maxSeedOccurrences: 25,   // cap per seed window; bounds the pairing work per window
    maxPairEvaluations: 3000, // hard budget on corridor walks, in sorted seed order
    maxTerrainClusters: 750,
    maxTerrainAtoms: 5000,
    maxCandidates: 200,
    prepareYieldEvery: 10,
    matchingYieldEvery: 10,
    finalizeYieldEvery: 5,
});

const CLASS_RULES = Object.freeze({
    cycling: {
        // A sprint is a straight flat road, so it keeps the geometry gates. A climb is
        // elevation over distance: loops fail its net-grade gate on their own, so no
        // directness/progression requirement (switchback pass roads would fail those).
        sprint: {minimumMeters: 1000, minimumDirectness: 0.9, minimumProgression: 0.9},
        climb: {minimumMeters: 200, minimumGain: 30},
    },
    running: {
        sprint: {minimumMeters: 400, minimumDirectness: 0.9, minimumProgression: 0.9},
        climb: {minimumMeters: 300, minimumGain: 20},
    },
});

const cumulativeRoute = points => {
    const distance = [0];
    for(let index = 1; index < points.length; index++) {
        distance.push(distance[index - 1] + haversineDistance(
            points[index - 1][0], points[index - 1][1], points[index][0], points[index][1]));
    }
    return distance;
};

function interpolateByDistance(values, sourceDistance, target) {
    if(!Array.isArray(values) || !Array.isArray(sourceDistance) ||
        values.length !== sourceDistance.length || values.length < 2 ||
        !Number.isFinite(target)) return null;
    const first = sourceDistance[0];
    const last = sourceDistance.at(-1);
    if(!Number.isFinite(first) || !Number.isFinite(last) || last <= first) return null;
    const position = Math.max(first, Math.min(last, target));
    let low = 1;
    let high = sourceDistance.length - 1;
    while(low < high) {
        const middle = Math.floor((low + high) / 2);
        if(sourceDistance[middle] < position) low = middle + 1;
        else high = middle;
    }
    const right = Math.max(1, low);
    const left = right - 1;
    const span = sourceDistance[right] - sourceDistance[left];
    const weight = span > 0 ? (position - sourceDistance[left]) / span : 0;
    const a = values[left], b = values[right];
    return Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * weight : null;
}

export function sampleRouteForDiscovery(latlngs, altitudes, spacingMeters = DISCOVERY_LIMITS.sampleMeters) {
    const points = sanitize(latlngs ?? []);
    if(points.length < 2) return null;
    // Routes without per-point altitude still qualify; they are sampled as flat (0 m) so
    // geometry-only sprint segments can be detected from them. Climbs require real altitude,
    // which arrives as exactly one value per route point (null where the point has none).
    const aligned = Array.isArray(altitudes) && altitudes.length === (latlngs?.length ?? 0);
    const sourceDistance = cumulativeRoute(points);
    const total = sourceDistance.at(-1);
    if(!(total > 0)) return null;
    // sanitize() drops invalid locations without reordering, so the surviving altitude
    // values stay matched to their own route points one to one.
    const pointAltitudes = [];
    if(aligned) {
        latlngs.forEach((point, index) => {
            if(Number.isFinite(point[0]) && Number.isFinite(point[1]) && Math.abs(point[0]) <= 90) {
                pointAltitudes.push(altitudes[index]);
            }
        });
    }
    const hasAltitude = aligned && pointAltitudes.length === points.length;
    if(hasAltitude && pointAltitudes.filter(Number.isFinite).length / pointAltitudes.length <
        DISCOVERY_LIMITS.minAltitudeCoverage) return null;
    const stations = Math.max(1, Math.ceil(total / spacingMeters));
    const sampled = [];
    const sourceIndex = ratio => {
        const target = ratio * total;
        let low = 1;
        let high = sourceDistance.length - 1;
        while(low < high) {
            const middle = Math.floor((low + high) / 2);
            if(sourceDistance[middle] < target) low = middle + 1;
            else high = middle;
        }
        const right = Math.max(1, low);
        const left = right - 1;
        const span = sourceDistance[right] - sourceDistance[left];
        const weight = span > 0 ? (target - sourceDistance[left]) / span : 0;
        return [
            points[left][0] + (points[right][0] - points[left][0]) * weight,
            points[left][1] + (points[right][1] - points[left][1]) * weight,
        ];
    };
    for(let index = 0; index <= stations; index++) {
        const ratio = index / stations;
        sampled.push({point: sourceIndex(ratio),
            altitude: hasAltitude ? interpolateByDistance(
                pointAltitudes, sourceDistance,
                ratio * total) : 0,
            ratio, distance: ratio * total});
    }
    if(hasAltitude) {
        const validAltitude = sampled.filter(item => Number.isFinite(item.altitude)).length / sampled.length;
        if(validAltitude < DISCOVERY_LIMITS.minAltitudeCoverage) return null;
        for(let index = 0; index < sampled.length; index++) {
            if(Number.isFinite(sampled[index].altitude)) continue;
            const left = index - 1;
            let right = index;
            while(right < sampled.length && !Number.isFinite(sampled[right].altitude)) right++;
            if(left >= 0 && Number.isFinite(sampled[left].altitude) &&
                right < sampled.length && right - index <= 5) {
                const span = right - left;
                for(let missing = index; missing < right; missing++) {
                    const ratio = (missing - left) / span;
                    sampled[missing].altitude = sampled[left].altitude +
                        (sampled[right].altitude - sampled[left].altitude) * ratio;
                }
            }
            index = right - 1;
        }
    }
    return {points: sampled, total, hasAltitude};
}

function percentile(values, ratio) {
    if(!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))];
}

function routeGeometry(points) {
    const distance = points.at(-1).distance - points[0].distance;
    const start = points[0].point;
    const finish = points.at(-1).point;
    const direct = haversineDistance(start[0], start[1], finish[0], finish[1]);
    let progression = 0;
    let length = 0;
    const lat = (start[0] + finish[0]) / 2 * Math.PI / 180;
    const dx = (finish[1] - start[1]) * Math.PI / 180 * Math.cos(lat);
    const dy = (finish[0] - start[0]) * Math.PI / 180;
    const axisLength = Math.hypot(dx, dy);
    for(let index = 1; index < points.length; index++) {
        const step = haversineDistance(points[index - 1].point[0], points[index - 1].point[1],
            points[index].point[0], points[index].point[1]);
        const x = (points[index].point[1] - points[index - 1].point[1]) * Math.PI / 180 * Math.cos(lat);
        const y = (points[index].point[0] - points[index - 1].point[0]) * Math.PI / 180;
        if(axisLength > 0 && (x * dx + y * dy) / axisLength > 0) progression += step;
        length += step;
    }
    return {distance, direct, directness: distance > 0 ? direct / distance : 0,
        progression: length > 0 ? progression / length : 0};
}

function elevationMetrics(points) {
    const grades = [];
    let gain = 0;
    let nonNegative = 0;
    let maxHundredMeterGrade = 0;
    let minHundredMeterGrade = 0;
    for(let index = 1; index < points.length; index++) {
        const distance = points[index].distance - points[index - 1].distance;
        if(!(distance > 0)) continue;
        const delta = points[index].altitude - points[index - 1].altitude;
        const grade = delta / distance;
        grades.push(grade);
        if(delta > 0) gain += delta;
        if(delta >= 0) nonNegative++;
        let before = null;
        for(let prior = index - 1; prior >= 0; prior--) {
            if(points[prior].distance <= points[index].distance - 100) {
                before = points[prior];
                break;
            }
        }
        if(before) {
            const span = points[index].distance - before.distance;
            const windowGrade = (points[index].altitude - before.altitude) / span;
            maxHundredMeterGrade = Math.max(maxHundredMeterGrade, windowGrade);
            minHundredMeterGrade = Math.min(minHundredMeterGrade, windowGrade);
        }
    }
    const distance = points.at(-1).distance - points[0].distance;
    return {
        gain,
        netGrade: distance > 0 ? (points.at(-1).altitude - points[0].altitude) / distance : 0,
        positiveGrade: distance > 0 ? gain / distance : 0,
        nonNegativeShare: grades.length ? nonNegative / grades.length : 0,
        percentilePositiveGrade: percentile(grades.filter(grade => grade > 0), 0.9),
        maxHundredMeterGrade,
        minHundredMeterGrade,
    };
}

export function classifyCandidate(points, sport) {
    const rules = CLASS_RULES[sport];
    if(!rules || points.length < 2 || points.some(point => !Number.isFinite(point.altitude))) return null;
    const geometry = routeGeometry(points);
    const elevation = elevationMetrics(points);
    if(geometry.distance >= rules.sprint.minimumMeters &&
        geometry.progression >= rules.sprint.minimumProgression &&
        geometry.directness >= rules.sprint.minimumDirectness &&
        Math.abs(elevation.netGrade) <= 0.01 &&
        elevation.positiveGrade <= 0.015 &&
        elevation.percentilePositiveGrade <= 0.03 &&
        elevation.maxHundredMeterGrade <= 0.04) {
        return {classification: 'sprint', geometry, elevation};
    }
    if(geometry.distance >= rules.climb.minimumMeters &&
        elevation.gain >= rules.climb.minimumGain &&
        elevation.netGrade >= 0.03 &&
        elevation.nonNegativeShare >= 0.8 &&
        elevation.maxHundredMeterGrade >= 0 &&
        elevation.minHundredMeterGrade >= -0.02) {
        return {classification: 'climb', geometry, elevation};
    }
    return null;
}

const cellFor = point => `${Math.floor(point[0] * 100000 / DISCOVERY_LIMITS.cellMeters)}` +
    `:${Math.floor(point[1] * 100000 / DISCOVERY_LIMITS.cellMeters)}`;

export function prepareRouteForDiscovery(activity) {
    if(activity?.indoor || !CLASS_RULES[activity?.sport]) return null;
    if(activity.sampled === null) return activity;
    const sampled = activity.sampled ?? sampleRouteForDiscovery(
        activity.latlngs, activity.routeAltitudes, DISCOVERY_LIMITS.sampleMeters);
    if(!sampled) return null;
    const cells = Array.isArray(activity.cells) ? activity.cells
        : sampled.points.reduce((result, sample, index) => {
        const key = cellFor(sample.point);
        if(!result.length || result.at(-1).key !== key) result.push({key, index});
        return result;
    }, []);
    if(cells.length < DISCOVERY_LIMITS.seedCells) return null;
    return {
        id: activity.id,
        day: activity.day ?? null,
        sport: activity.sport,
        altitudeSource: activity.altitudeSource ?? null,
        sampled,
        cells,
    };
}

function nearestCompatibleEnd(candidate, reference) {
    return haversineDistance(...candidate.point, ...reference.point);
}

function pairCandidate(a, ai, b, bi) {
    let startA = a.cells[ai].index;
    let startB = b.cells[bi].index;
    let endA = startA;
    let endB = startB;
    while(startA > 0 && startB > 0 &&
        nearestCompatibleEnd(a.sampled.points[startA - 1], b.sampled.points[startB - 1]) <=
            DISCOVERY_LIMITS.corridorMeters) {
        startA--; startB--;
    }
    while(endA < a.sampled.points.length - 1 && endB < b.sampled.points.length - 1 &&
        nearestCompatibleEnd(a.sampled.points[endA + 1], b.sampled.points[endB + 1]) <=
            DISCOVERY_LIMITS.corridorMeters) {
        endA++; endB++;
    }
    const routeA = a.sampled.points.slice(startA, endA + 1);
    const routeB = b.sampled.points.slice(startB, endB + 1);
    return {
        sport: a.sport,
        evidence: new Map([[String(a.id), {
            activityId: String(a.id), day: a.day ?? null, points: routeA,
            altitudeSource: a.altitudeSource ?? null, hasAltitude: a.sampled.hasAltitude,
        }], [String(b.id), {
            activityId: String(b.id), day: b.day ?? null, points: routeB,
            altitudeSource: b.altitudeSource ?? null, hasAltitude: b.sampled.hasAltitude,
        }]]),
        geometry: routeGeometry(routeA),
        points: routeA.map(entry => entry.point),
        walk: {
            a: {id: String(a.id), start: startA, end: endA},
            b: {id: String(b.id), start: startB, end: endB},
        },
    };
}

function sameCluster(a, b) {
    return a.sport === b.sport &&
        haversineDistance(...a.points[0], ...b.points[0]) <= DISCOVERY_LIMITS.endpointMeters &&
        haversineDistance(...a.points.at(-1), ...b.points.at(-1)) <= DISCOVERY_LIMITS.endpointMeters;
}

// Cluster lookup by the start endpoint's quantized cell (50 m, same scale as endpointMeters):
// candidates within endpointMeters of a cluster start land in the 3x3 cell neighbourhood, so
// merging is O(1) per candidate instead of a linear scan over all clusters.
const clusterCell = point => `${Math.floor(point[0] * 100000 / 50)}:${Math.floor(point[1] * 100000 / 50)}`;

function clusterIndex() {
    const byStartCell = new Map();
    return {
        add(cluster) {
            const key = clusterCell(cluster.points[0]);
            const list = byStartCell.get(key);
            if(list) list.push(cluster); else byStartCell.set(key, [cluster]);
        },
        find(candidate) {
            const [lat, lon] = candidate.points[0];
            const latCell = Math.floor(lat * 100000 / 50);
            const lonCell = Math.floor(lon * 100000 / 50);
            for(let dLat = -1; dLat <= 1; dLat++) {
                for(let dLon = -1; dLon <= 1; dLon++) {
                    for(const cluster of byStartCell.get(`${latCell + dLat}:${lonCell + dLon}`) ?? []) {
                        if(sameCluster(cluster, candidate)) return cluster;
                    }
                }
            }
            return null;
        },
    };
}

// Cheap reject before the full pairCandidate walk: seed windows sharing a coarse cell key can
// still start far apart, and those pairs can never grow a corridor.
function seedsCompatible(left, right) {
    const a = left.activity.sampled.points[left.activity.cells[left.index].index].point;
    const b = right.activity.sampled.points[right.activity.cells[right.index].index].point;
    return haversineDistance(...a, ...b) <= DISCOVERY_LIMITS.cellMeters + DISCOVERY_LIMITS.corridorMeters;
}

/**
 * Star pairing with a covered-range memo, shared by the sync and async discovery paths.
 *
 * Each seed window's occurrences are paired against the window's anchor (its first
 * occurrence) instead of against each other: a 25-activity window costs 24 corridor walks
 * instead of 300. The memo then skips pairCandidate calls for an activity pair whose
 * corridor around this window was already walked from an earlier window of the same shared
 * corridor, so a popular road costs one walk per anchor-partner pair instead of one walk per
 * window per pair. Without both, a 200-ride history demands ~O(activities^2) walks and the
 * maxPairEvaluations budget starves after a small prefix of seed keys, which is how repeated
 * routes went undetected.
 *
 * Seed keys are visited in sorted (roughly geographic) order so a budget cut still spreads
 * over the whole area instead of only the newest activities' routes. Iteration is
 * deterministic either way. The generator yields bounded progress after each key and returns
 * clusters plus the matching work counters.
 */
function* pairingSteps(seeds) {
    const clusters = [];
    const index = clusterIndex();
    const covered = new Map(); // pair id key -> walked sample ranges
    let walks = 0;
    const keys = [...seeds.keys()].sort();
    let seedNumber = 0;
    for(; seedNumber < keys.length; seedNumber++) {
        const occurrences = seeds.get(keys[seedNumber]);
        const anchor = occurrences[0];
        for(let b = 1; b < occurrences.length; b++) {
            if(walks >= DISCOVERY_LIMITS.maxPairEvaluations) {
                return {
                    clusters,
                    seedsProcessed: seedNumber,
                    seedsTotal: keys.length,
                    pairEvaluations: walks,
                    pairLimitReached: true,
                };
            }
            const left = anchor;
            const right = occurrences[b];
            if(left.activity.id === right.activity.id ||
                left.activity.sport !== right.activity.sport) continue;
            const leftIndex = left.activity.cells[left.index].index;
            const rightIndex = right.activity.cells[right.index].index;
            if(alreadyWalked(covered, left.activity, right.activity, leftIndex, rightIndex)) continue;
            if(!seedsCompatible(left, right)) continue;
            walks++;
            const candidate = pairCandidate(left.activity, left.index, right.activity, right.index);
            rememberWalk(covered, candidate);
            const minimumMeters = Math.min(
                CLASS_RULES[candidate.sport].sprint.minimumMeters,
                CLASS_RULES[candidate.sport].climb.minimumMeters,
            );
            if(candidate.geometry.distance < minimumMeters) continue;
            delete candidate.walk;
            const cluster = index.find(candidate);
            if(cluster) for(const [id, support] of candidate.evidence) cluster.evidence.set(id, support);
            else {
                clusters.push(candidate);
                index.add(candidate);
            }
        }
        yield {processed: seedNumber + 1, total: keys.length, pairEvaluations: walks};
    }
    return {
        clusters,
        seedsProcessed: seedNumber,
        seedsTotal: keys.length,
        pairEvaluations: walks,
        pairLimitReached: false,
    };
}

const pairId = (a, b) => {
    const first = String(a.id), second = String(b.id);
    return first < second ? `${first}|${second}` : `${second}|${first}`;
};

function rememberWalk(covered, candidate) {
    const walk = candidate?.walk;
    if(!walk) return;
    const key = pairId(walk.a, walk.b);
    const first = String(walk.a.id) < String(walk.b.id) ? walk.a : walk.b;
    const second = first === walk.a ? walk.b : walk.a;
    const ranges = covered.get(key) ?? [];
    ranges.push({firstStart: first.start, firstEnd: first.end,
        secondStart: second.start, secondEnd: second.end});
    covered.set(key, ranges);
}

function alreadyWalked(covered, leftActivity, rightActivity, leftIndex, rightIndex) {
    const ranges = covered.get(pairId(leftActivity, rightActivity));
    if(!ranges) return false;
    const leftFirst = String(leftActivity.id) < String(rightActivity.id);
    const firstIndex = leftFirst ? leftIndex : rightIndex;
    const secondIndex = leftFirst ? rightIndex : leftIndex;
    return ranges.some(range => firstIndex >= range.firstStart && firstIndex <= range.firstEnd &&
        secondIndex >= range.secondStart && secondIndex <= range.secondEnd);
}

function clustersFromSeeds(seeds) {
    const steps = pairingSteps(seeds);
    let step = steps.next();
    while(!step.done) step = steps.next();
    return step.value;
}

async function clustersFromSeedsAsync(seeds, {
    yieldControl, checkCancelled, onProgress, activities,
}) {
    const steps = pairingSteps(seeds);
    let step = steps.next();
    while(!step.done) {
        checkCancelled();
        const progress = step.value;
        if(progress.processed % DISCOVERY_LIMITS.matchingYieldEvery === 0) {
            onProgress({phase: 'matching', activities,
                total: progress.total, processed: progress.processed});
            await yieldControl();
        }
        step = steps.next();
    }
    return step.value;
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function representative(cluster) {
    const supports = [...cluster.evidence.values()].sort((a, b) =>
        a.points.length - b.points.length || a.activityId.localeCompare(b.activityId));
    const count = supports[0].points.length;
    const points = [];
    const altitude = [];
    for(let index = 0; index < count; index++) {
        const ratio = count === 1 ? 0 : index / (count - 1);
        const samples = supports.map(support => {
            const position = Math.max(0, Math.min(support.points.length - 1,
                Math.round(ratio * (support.points.length - 1))));
            return {sample: support.points[position], support};
        });
        points.push([median(samples.map(({sample}) => sample.point[0])),
            median(samples.map(({sample}) => sample.point[1]))]);
        const altitudeSamples = samples.filter(({support}) => support.hasAltitude)
            .map(({sample}) => sample.altitude);
        altitude.push(altitudeSamples.length
            ? median(altitudeSamples)
            : 0);
    }
    return {points, altitude, hasAltitude: supports.some(support => support.hasAltitude)};
}

// Moving average over ~2*smoothSamples+1 samples (~200 m each way at 20 m sampling) so ordinary
// altitude noise cannot trip the per-sample grade thresholds in classifyCandidate.
function smoothAltitude(values, window = DISCOVERY_LIMITS.smoothSamples) {
    return values.map((_, index) => {
        const from = Math.max(0, index - window);
        const to = Math.min(values.length - 1, index + window);
        let sum = 0;
        for(let i = from; i <= to; i++) sum += values[i];
        return sum / (to - from + 1);
    });
}

const terrainLabel = grade => {
    if(grade >= 0.025) return 'climb';
    if(Math.abs(grade) <= 0.015) return 'sprint';
    return null;
};

function windowGrades(points) {
    const result = new Array(points.length).fill(null);
    for(let index = 1; index < points.length; index++) {
        let before = null;
        for(let prior = index - 1; prior >= 0; prior--) {
            if(points[prior].distance <= points[index].distance - 100) {
                before = points[prior];
                break;
            }
        }
        if(!before) continue;
        const span = points[index].distance - before.distance;
        if(span > 0) result[index] = (points[index].altitude - before.altitude) / span;
    }
    return result;
}

function runsFromLabels(labels, distances) {
    const runs = [];
    for(let index = 0; index < labels.length;) {
        const classification = labels[index];
        if(!classification) {
            index++;
            continue;
        }
        const start = index;
        let end = index;
        while(end + 1 < labels.length && labels[end + 1] === classification) end++;
        runs.push({classification, start, end});
        index = end + 1;
    }
    return runs.reduce((merged, run) => {
        const previous = merged.at(-1);
        if(previous?.classification === run.classification &&
            distances[run.start] - distances[previous.end] <= 40) {
            previous.end = run.end;
        } else merged.push(run);
        return merged;
    }, []);
}

/**
 * Split a repeated representative into contiguous terrain atoms. Entry uses a short hysteresis
 * confirmation; a climb keeps shallow positive or briefly neutral grades, while a sustained
 * 100 m descent ends it. Routes without altitude are still eligible for sprint geometry.
 */
export function splitTerrainAtoms(points, altitude, {hasAltitude = true, sport = 'cycling'} = {}) {
    const rules = CLASS_RULES[sport];
    if(!rules || points.length < 2 || altitude.length !== points.length) return [];
    const distance = cumulativeRoute(points);
    if(!hasAltitude) return [{
        classification: 'sprint', start: 0, end: points.length - 1,
    }];
    const detectionAltitude = smoothAltitude(altitude, 5);
    const sampled = points.map((point, index) => ({
        point, altitude: detectionAltitude[index], distance: distance[index],
    }));
    const grades = windowGrades(sampled);
    const labels = new Array(points.length).fill(null);
    let current = null;
    let pending = null;
    let pendingStart = -1;
    let pendingCount = 0;
    let gap = 0;
    for(let index = 0; index < points.length; index++) {
        const grade = grades[index];
        const target = Number.isFinite(grade) ? terrainLabel(grade) : null;
        if(current) {
            const remains = current === 'climb' ? grade >= 0.015 : Math.abs(grade) <= 0.015;
            if(remains) {
                labels[index] = current;
                gap = 0;
                continue;
            }
            if(grade <= -0.02 || distance[index] - distance[Math.max(0, index - gap - 1)] > 40) {
                current = null;
                gap = 0;
            } else {
                labels[index] = current;
                gap++;
                continue;
            }
        }
        if(!target) {
            pending = null;
            pendingStart = -1;
            pendingCount = 0;
            continue;
        }
        if(target === pending) pendingCount++;
        else {
            pending = target;
            pendingStart = index;
            pendingCount = 1;
        }
        if(pendingCount * DISCOVERY_LIMITS.sampleMeters >= 60) {
            current = pending;
            const start = Math.max(0, pendingStart - 5);
            labels.fill(current, start, index + 1);
            pending = null;
            pendingStart = -1;
            pendingCount = 0;
        }
    }
    return runsFromLabels(labels, distance)
        .filter(run => distance[run.end] - distance[run.start] >= rules[run.classification].minimumMeters);
}

function fingerprint(candidate) {
    const parts = [
        candidate.sport, candidate.classification,
        Math.round(candidate.points[0][0] * 100000),
        Math.round(candidate.points[0][1] * 100000),
        Math.round(candidate.points.at(-1)[0] * 100000),
        Math.round(candidate.points.at(-1)[1] * 100000),
        Math.round(cumulativeRoute(candidate.points).at(-1)),
        ...candidate.points.filter((_, index) => index % 5 === 0).flatMap(point =>
            [Math.round(point[0] * 100000), Math.round(point[1] * 100000)]),
    ];
    let hash = 0x811c9dc5;
    for(const character of parts.join(':')) {
        hash ^= character.charCodeAt(0);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return `${SEGMENT_DISCOVERY_VERSION}-${hash.toString(16).padStart(8, '0')}`;
}

/**
 * Discover repeated, directional sprint/climb subroutes from already stored route and altitude
 * samples. It is deterministic and pure; callers decide whether to persist candidates.
 */
function prepareDiscovery(activities) {
    const selected = (Array.isArray(activities) ? activities : [])
        .sort((a, b) => String(b.day ?? '').localeCompare(String(a.day ?? '')))
        .slice(0, DISCOVERY_LIMITS.maxActivities);
    return selected.map(prepareRouteForDiscovery).filter(Boolean);
}

function addSeeds(prepared) {
    const seeds = new Map();
    for(const activity of prepared) {
        for(let index = 0; index <= activity.cells.length - DISCOVERY_LIMITS.seedCells; index++) {
            const key = activity.cells.slice(index, index + DISCOVERY_LIMITS.seedCells)
                .map(cell => cell.key).join('|');
            const occurrences = seeds.get(key) ?? [];
            if(!occurrences.some(entry => entry.activity.id === activity.id)) {
                if(occurrences.length >= DISCOVERY_LIMITS.maxSeedOccurrences) continue;
                occurrences.push({activity, index});
                seeds.set(key, occurrences);
            }
        }
    }
    return seeds;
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
                if(points.some(other => haversineDistance(...point, ...other) <=
                    DISCOVERY_LIMITS.corridorMeters)) return true;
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

function duplicateGeometry(a, b) {
    if(a.sport !== b.sport || a.classification !== b.classification) return false;
    const aLength = a.geometry.distance;
    const bLength = b.geometry.distance;
    const shorter = aLength <= bLength ? a : b;
    const longer = shorter === a ? b : a;
    return shorter.geometry.distance / longer.geometry.distance >= 0.8 &&
        corridorCoverage(shorter.points, longer.points) >= 0.85;
}

function prioritizeAtoms(atoms) {
    return [...atoms].sort((a, b) => b.evidence.size - a.evidence.size ||
        (a.classification === 'climb' ? -1 : 0) - (b.classification === 'climb' ? -1 : 0) ||
        b.geometry.distance - a.geometry.distance ||
        String(a.points[0]).localeCompare(String(b.points[0])))
        .slice(0, DISCOVERY_LIMITS.maxTerrainAtoms);
}

function prioritizeClusters(clusters) {
    const sorted = [...clusters].sort((a, b) =>
        b.evidence.size - a.evidence.size ||
        b.geometry.distance - a.geometry.distance ||
        String(a.points[0]).localeCompare(String(b.points[0])));
    const selected = sorted.slice(0, DISCOVERY_LIMITS.maxTerrainClusters);
    for(const skipped of sorted.slice(DISCOVERY_LIMITS.maxTerrainClusters)) releaseCluster(skipped);
    return selected;
}

function withTerrainBudget(result, atomCount, clusterCount) {
    const skipped = Math.max(0, atomCount -
        Math.min(atomCount, DISCOVERY_LIMITS.maxTerrainAtoms));
    if(skipped) result.terrainAtomsSkipped = skipped;
    const clustersSkipped = Math.max(0, clusterCount -
        Math.min(clusterCount, DISCOVERY_LIMITS.maxTerrainClusters));
    if(clustersSkipped) result.terrainClustersSkipped = clustersSkipped;
    return result;
}

function withMatchingBudget(result, matching) {
    if(matching.pairLimitReached) {
        result.matchingPairEvaluations = matching.pairEvaluations;
        result.matchingPairLimitReached = true;
    }
    return result;
}

function nearestDistanceIndex(points, target) {
    let low = 0;
    let high = points.length - 1;
    while(low < high) {
        const middle = Math.floor((low + high) / 2);
        if(points[middle].distance < target) low = middle + 1;
        else high = middle;
    }
    return low;
}

function projectSupport(support, startRatio, endRatio, classification) {
    const firstDistance = support.points[0]?.distance ?? 0;
    const total = (support.points.at(-1)?.distance ?? 0) - firstDistance;
    if(!(total > 0)) return null;
    const start = nearestDistanceIndex(support.points, firstDistance + startRatio * total);
    const end = nearestDistanceIndex(support.points, firstDistance + endRatio * total);
    if(end <= start) return null;
    if(classification === 'climb' && !support.hasAltitude) return null;
    return {...support, points: support.points.slice(start, end + 1)};
}

function materializeAtom(cluster, atom, broadSample) {
    const broadDistance = cumulativeRoute(broadSample.points);
    const broadTotal = broadDistance.at(-1);
    const startRatio = broadDistance[atom.start] / broadTotal;
    const endRatio = broadDistance[atom.end] / broadTotal;
    const projected = new Map();
    for(const [id, support] of cluster.evidence) {
        const candidate = projectSupport(support, startRatio, endRatio, atom.classification);
        if(!candidate) continue;
        const altitude = candidate.hasAltitude
            ? smoothAltitude(candidate.points.map(point => point.altitude))
            : candidate.points.map(() => 0);
        const distances = cumulativeRoute(candidate.points.map(point => point.point));
        const classified = classifyCandidate(candidate.points.map((point, index) => ({
            point: point.point, altitude: altitude[index], distance: distances[index],
        })), cluster.sport);
        if(classified?.classification === atom.classification) projected.set(id, candidate);
    }
    if(projected.size < 2) return null;
    const projectedCluster = {...cluster, evidence: projected};
    const sample = representative(projectedCluster);
    const altitude = sample.hasAltitude ? smoothAltitude(sample.altitude) : [];
    const classificationAltitude = sample.hasAltitude ? altitude : sample.altitude;
    const distance = cumulativeRoute(sample.points);
    const classified = classifyCandidate(sample.points.map((point, index) => ({
        point, altitude: classificationAltitude[index], distance: distance[index],
    })), cluster.sport);
    if(!classified || classified.classification !== atom.classification) return null;
    const evidenceDays = new Set([...projected.values()]
        .map(support => support.day).filter(Boolean)).size;
    const evidence = new Map([...projected].map(([id, support]) => [id, {
        activityId: id, day: support.day ?? null, altitudeSource: support.altitudeSource ?? null,
        hasAltitude: support.hasAltitude === true,
    }]));
    return {
        sport: cluster.sport,
        evidence,
        points: sample.points,
        hasAltitude: sample.hasAltitude,
        classification: classified.classification,
        geometry: classified.geometry,
        elevation: classified.elevation,
        altitude,
        latlngs: sample.points,
        fingerprint: fingerprint({sport: cluster.sport, classification: classified.classification,
            points: sample.points}),
        evidenceCount: projected.size,
        evidenceDays,
        activityIds: [...projected.keys()],
        confidence: projected.size >= 3 && evidenceDays >= 2 ? 'automatic' : 'suggestion',
    };
}

function materializeCandidates(cluster) {
    const sample = representative(cluster);
    return splitTerrainAtoms(sample.points, sample.altitude, {
        hasAltitude: sample.hasAltitude, sport: cluster.sport,
    }).map(atom => materializeAtom(cluster, atom, sample)).filter(Boolean);
}

function releaseCluster(cluster) {
    cluster.evidence?.clear();
    if(Array.isArray(cluster.points)) cluster.points.length = 0;
}

/**
 * Duplicate candidates are near-identical views of the same corridor from different activity
 * pairs, so a dropped duplicate's evidence joins the kept candidate: popular roads keep their
 * full evidence count instead of splitting it across fragments, which is what decides the
 * automatic-versus-suggestion confidence.
 */
function mergeEvidence(target, source) {
    let merged = false;
    for(const [id, support] of source.evidence) {
        if(target.evidence.has(id)) continue;
        target.evidence.set(id, support);
        merged = true;
    }
    if(!merged) return;
    target.evidenceCount = target.evidence.size;
    target.evidenceDays = new Set([...target.evidence.values()]
        .map(support => support.day).filter(Boolean)).size;
    target.activityIds = [...target.evidence.keys()];
    target.confidence = target.evidenceCount >= 3 && target.evidenceDays >= 2
        ? 'automatic' : 'suggestion';
}

function selectCandidates(materialized) {
    const sorted = materialized.sort((a, b) => b.geometry.distance - a.geometry.distance ||
        b.evidenceCount - a.evidenceCount || a.fingerprint.localeCompare(b.fingerprint));
    const selected = [];
    for(const candidate of sorted) {
        const duplicate = selected.find(existing => duplicateGeometry(candidate, existing));
        if(duplicate) {
            mergeEvidence(duplicate, candidate);
            continue;
        }
        selected.push(candidate);
        if(selected.length >= DISCOVERY_LIMITS.maxCandidates) break;
    }
    return selected.sort((a, b) => b.evidenceCount - a.evidenceCount ||
        a.fingerprint.localeCompare(b.fingerprint));
}

async function selectCandidatesAsync(materialized, {
    yieldControl, checkCancelled, onProgress,
} = {}) {
    const sorted = materialized.sort((a, b) => b.geometry.distance - a.geometry.distance ||
        b.evidenceCount - a.evidenceCount || a.fingerprint.localeCompare(b.fingerprint));
    const selected = [];
    for(let index = 0; index < sorted.length; index++) {
        checkCancelled();
        const candidate = sorted[index];
        const duplicate = selected.find(existing => duplicateGeometry(candidate, existing));
        if(duplicate) mergeEvidence(duplicate, candidate);
        else {
            selected.push(candidate);
            if(selected.length >= DISCOVERY_LIMITS.maxCandidates) break;
        }
        if(index % DISCOVERY_LIMITS.finalizeYieldEvery === DISCOVERY_LIMITS.finalizeYieldEvery - 1) {
            onProgress({phase: 'deduplicating', total: sorted.length, processed: index + 1});
            await yieldControl();
        }
    }
    checkCancelled();
    return selected.sort((a, b) => b.evidenceCount - a.evidenceCount ||
        a.fingerprint.localeCompare(b.fingerprint));
}

function finalizeCandidates(clusters) {
    const clusterCount = clusters.length;
    const selectedClusters = prioritizeClusters(clusters);
    const atoms = [];
    for(const cluster of selectedClusters) {
        atoms.push(...materializeCandidates(cluster));
        releaseCluster(cluster);
    }
    return withTerrainBudget(selectCandidates(prioritizeAtoms(atoms)), atoms.length, clusterCount);
}

async function finalizeCandidatesAsync(clusters, {
    yieldControl, checkCancelled, onProgress,
} = {}) {
    const clusterCount = clusters.length;
    const selectedClusters = prioritizeClusters(clusters);
    const candidates = [];
    for(let index = 0; index < selectedClusters.length; index++) {
        checkCancelled();
        candidates.push(...materializeCandidates(selectedClusters[index]));
        releaseCluster(selectedClusters[index]);
        if(index % DISCOVERY_LIMITS.finalizeYieldEvery === DISCOVERY_LIMITS.finalizeYieldEvery - 1) {
            onProgress({phase: 'classifying', total: selectedClusters.length, processed: index + 1});
            await yieldControl();
        }
    }
    const selected = await selectCandidatesAsync(prioritizeAtoms(candidates),
        {yieldControl, checkCancelled, onProgress});
    return withTerrainBudget(selected, candidates.length, clusterCount);
}

export function discoverSegments(activities) {
    const prepared = prepareDiscovery(activities);
    const matching = clustersFromSeeds(addSeeds(prepared));
    return withMatchingBudget(finalizeCandidates(matching.clusters), matching);
}

/**
 * Cooperative version of discovery for the UI. It yields between bounded seed-index and
 * comparison chunks, so cancellation and progress can be processed before persistence begins.
 */
export async function discoverSegmentsAsync(activities, {
    signal = null, onProgress = () => {},
} = {}) {
    const yieldControl = () => new Promise(resolve => setTimeout(resolve, 0));
    const checkCancelled = () => {
        if(signal?.aborted) throw new DOMException('Automatic segment discovery was cancelled.', 'AbortError');
    };
    const pending = (Array.isArray(activities) ? activities : [])
        .sort((a, b) => String(b.day ?? '').localeCompare(String(a.day ?? '')))
        .slice(0, DISCOVERY_LIMITS.maxActivities);
    const prepared = [];
    for(let index = 0; index < pending.length; index++) {
        checkCancelled();
        const activity = prepareRouteForDiscovery(pending[index]);
        if(activity) prepared.push(activity);
        pending[index] = null;
        if(index % DISCOVERY_LIMITS.prepareYieldEvery ===
            DISCOVERY_LIMITS.prepareYieldEvery - 1) {
            onProgress({phase: 'preparing', activities: pending.length, processed: index + 1});
            await yieldControl();
        }
    }
    const seeds = new Map();
    for(let activityIndex = 0; activityIndex < prepared.length; activityIndex++) {
        checkCancelled();
        const activity = prepared[activityIndex];
        for(let index = 0; index <= activity.cells.length - DISCOVERY_LIMITS.seedCells; index++) {
            const key = activity.cells.slice(index, index + DISCOVERY_LIMITS.seedCells)
                .map(cell => cell.key).join('|');
            const occurrences = seeds.get(key) ?? [];
            if(!occurrences.some(entry => entry.activity.id === activity.id) &&
                occurrences.length < DISCOVERY_LIMITS.maxSeedOccurrences) {
                occurrences.push({activity, index});
                seeds.set(key, occurrences);
            }
        }
        if(activityIndex % DISCOVERY_LIMITS.prepareYieldEvery ===
            DISCOVERY_LIMITS.prepareYieldEvery - 1) {
            onProgress({phase: 'preparing', activities: prepared.length,
                total: prepared.length, processed: activityIndex + 1});
            await yieldControl();
        }
    }
    const matching = await clustersFromSeedsAsync(seeds, {
        yieldControl, checkCancelled, onProgress, activities: prepared.length,
    });
    checkCancelled();
    seeds.clear();
    prepared.length = 0;
    const result = await finalizeCandidatesAsync(matching.clusters, {
        yieldControl, checkCancelled, onProgress,
    });
    return withMatchingBudget(result, matching);
}
