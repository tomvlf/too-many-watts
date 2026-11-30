/*
 * eddington.js: the Eddington number for recorded distances — the largest E such that at
 * least E days had a distance of at least E (in the chosen unit). Ported from Dreeve's
 * EddingtonCalculator (dreeveapp/dreeve), which also tracks when each E was completed and
 * how many more qualifying days the next E still needs.
 *
 * Pure functions: input is [{day: 'YYYY-MM-DD', meters}] and the output is plain data.
 */

/**
 * @param {Array<{day: string, meters: number}>} distancePerDay Dated daily distances in metres.
 * @param {number} unitDivisor Metres per displayed unit (1000 for km, 1609.344 for miles).
 * @returns {{number: number, unitDivisor: number, longest: number, history: Array<{number: number, day: string}>,
 *   next: {number: number, daysNeeded: number} | null}}
 */
export function eddington(distancePerDay, unitDivisor = 1000) {
    const rows = (Array.isArray(distancePerDay) ? distancePerDay : [])
        .filter(r => r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.day)) && Number.isFinite(r.meters) && r.meters >= 0)
        .sort((a, b) => String(a.day).localeCompare(String(b.day)));
    if(!rows.length || !(unitDivisor > 0)) return {number: 0, unitDivisor, longest: 0, history: [], next: null};

    const daysPerDistance = new Map();
    let atOrAboveNext = 0;
    let nextNumber = 1;
    let number = 0;
    let longest = 0;
    const history = [];
    for(const {day, meters} of rows) {
        const distance = Math.floor(meters / unitDivisor);
        if(distance > longest) longest = distance;
        daysPerDistance.set(distance, (daysPerDistance.get(distance) ?? 0) + 1);
        if(distance >= nextNumber) atOrAboveNext++;
        while(atOrAboveNext >= nextNumber) {
            number = nextNumber;
            history.push({number: nextNumber, day});
            atOrAboveNext -= daysPerDistance.get(nextNumber) ?? 0;
            nextNumber++;
        }
    }
    // Days still needed for the next number: next qualifying days minus those already achieved.
    let next = null;
    if(number + 1 <= longest) {
        const achieved = rows.filter(r => Math.floor(r.meters / unitDivisor) >= number + 1).length;
        next = {number: number + 1, daysNeeded: Math.max(0, number + 1 - achieved)};
    }
    return {number, unitDivisor, longest, history, next};
}
