#!/usr/bin/env node

import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import {planAffectedChecks} from '../../scripts/affected-checks.js';
import {findClaimOverlaps, readClaims} from '../../scripts/agent-task.js';

const root = process.cwd();
const manifest = JSON.parse(readFileSync(
    path.join(root, '.github', 'agents', 'routing.json'),
    'utf8',
));
const cacheRoot = process.env.TMW_GATE_CACHE_REPO
    ? path.resolve(process.env.TMW_GATE_CACHE_REPO)
    : root;
const cachePath = path.join(cacheRoot, '.cache', 'gate.json');
const gateCache = existsSync(cachePath)
    ? JSON.parse(readFileSync(cachePath, 'utf8'))
    : null;
const claims = readClaims(root);
const activeClaims = claims.filter(claim =>
    claim.status === 'claimed' && !claim.released);
const canDiscoverRelatedTests = existsSync(path.join(root, 'node_modules', 'jest', 'bin', 'jest.js'));
const uiPlan = planAffectedChecks(['src/platform/ui.js'], manifest, {
    root,
    ...(canDiscoverRelatedTests
        ? {}
        : {
            assumeFilesExist: true,
            relatedTestsProvider: () => [],
        }),
});
const overlaps = new Map();
for (const claim of claims) {
    for (const overlap of findClaimOverlaps(claim, claims)) {
        const pair = [claim.taskId, overlap.taskId].sort();
        const key = `${pair.join(':')}:${[overlap.ownedPath, overlap.existingPath].sort().join(':')}`;
        overlaps.set(key, {
            tasks: pair,
            paths: [overlap.ownedPath, overlap.existingPath].sort(),
        });
    }
}
const buildEmittingJestSuites = [
    'test/platform/sw-build-output.test.js',
    'test/platform/version-build.test.js',
].filter(file => {
    const source = readFileSync(path.join(root, file), 'utf8');
    return /npm.+run.+build|parcel.+bin/u.test(source);
});
const playwrightConfig = readFileSync(path.join(root, 'playwright.config.js'), 'utf8');

console.log(JSON.stringify({
    gateCache: gateCache ? {
        path: cachePath,
        stages: Object.fromEntries(Object.entries(gateCache.stages || {})
            .map(([id, result]) => [id, {
                status: result.status,
                durationMs: result.durationMs,
                at: result.at,
            }])),
    } : {
        path: cachePath,
        stages: null,
    },
    representativeUiChange: {
        jestRelationshipDiscovery: canDiscoverRelatedTests ? 'enabled' : 'manifest-only',
        matchedRoutes: uiPlan.matchedRoutes,
        jestTargets: uiPlan.tests,
        e2eSpecs: uiPlan.commands
            .find(command => command.id === 'e2e')?.args.slice(3) || [],
        commandIds: uiPlan.commands.map(command => command.id),
    },
    claims: {
        total: claims.length,
        active: activeClaims.length,
        completedOrReleased: claims.length - activeClaims.length,
        overlapCount: overlaps.size,
        overlaps: [...overlaps.values()].sort((left, right) =>
            left.tasks.join(':').localeCompare(right.tasks.join(':'))),
    },
    resourcePressure: {
        buildEmittingJestSuites,
        playwrightUsesFixedPort: /127\.0\.0\.1:4174/u.test(playwrightConfig),
        playwrightReusesLocalServer: /reuseExistingServer:\s*!process\.env\.CI/u.test(playwrightConfig),
        playwrightWorkers: Number(playwrightConfig.match(/workers:\s*(\d+)/u)?.[1] || 0),
    },
}, null, 2));
