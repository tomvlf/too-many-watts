export function uniqueClimbActivityIds(...sources) {
    const ids = new Set();
    for(const source of sources) {
        for(const value of Array.isArray(source) ? source : []) {
            if(typeof value === 'string' && value) ids.add(value);
        }
    }
    return [...ids];
}

export function climbConfidenceFor(count, days) {
    if(count >= 3 && days >= 2) return 'automatic';
    if(count >= 2) return 'suggested';
    return 'provisional';
}

export function climbRideCount(segment, efforts = null) {
    if(segment?.enabled === false) return 0;
    const evidenceIds = uniqueClimbActivityIds(segment?.activityIds);
    const effortIds = uniqueClimbActivityIds(
        (Array.isArray(efforts) ? efforts : []).map(effort => effort?.activityId));
    const knownIds = uniqueClimbActivityIds(evidenceIds, effortIds);
    if(segment?.source === 'auto') {
        if(evidenceIds.length) return knownIds.length;
        const legacyCount = Number.isInteger(segment.evidenceCount) &&
            segment.evidenceCount > 0 ? segment.evidenceCount : 0;
        if(legacyCount || knownIds.length) return Math.max(legacyCount, knownIds.length);
        return efforts == null ? null : 0;
    }
    return efforts == null ? null : knownIds.length;
}
