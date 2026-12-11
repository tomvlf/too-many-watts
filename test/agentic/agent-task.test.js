/** @jest-environment node */

import {
    buildClaim,
    deduplicateClaims,
    findClaimOverlaps,
    markReleasedClaims,
    normalizeScope,
    scopesOverlap,
} from '../../scripts/agent-task.js';

const manifest = {
    routes: [
        {
            id: 'analysis-reports',
            agent: 'app-engineer',
            branchPrefix: 'fix',
            paths: ['src/analysis/'],
            tests: ['test/analysis/'],
        },
    ],
    affectedPlanning: {},
};

function options(overrides = {}) {
    return {
        taskId: 'analysis-result',
        title: 'Improve an analysis result',
        routeIds: ['analysis-reports'],
        base: 'origin/master',
        ownedPaths: ['src/analysis/result.js'],
        readOnlyPaths: ['doc/code-guide.md'],
        dependencies: [],
        acceptanceCriteria: [],
        ...overrides,
    };
}

test('scopes detect exact, parent, and child overlap', () => {
    expect(scopesOverlap('src/analysis/eddington.js', 'src/analysis/eddington.js')).toBe(true);
    expect(scopesOverlap('src/analysis/', 'src/analysis/eddington.js')).toBe(true);
    expect(scopesOverlap('src/analysis/eddington.js', 'src/coaching/')).toBe(false);
});

test('claim scopes reject absolute, escaping, and glob values', () => {
    expect(() => normalizeScope('../src/analysis')).toThrow('repository-relative');
    expect(() => normalizeScope('C:/src/analysis')).toThrow('repository-relative');
    expect(() => normalizeScope('src/**/*.js')).toThrow('not globs');
});

test('buildClaim derives route tests and a task branch', () => {
    const claim = buildClaim(options(), manifest);

    expect(claim.branch).toBe('fix/analysis-result');
    expect(claim.agent).toBe('app-engineer');
    expect(claim.ownedPaths).toEqual(['src/analysis/result.js']);
    expect(claim.developmentChecks.find(check => check.type === 'jest').command)
        .toContain('test/analysis/');
});

test('owned paths cannot also be declared read-only', () => {
    expect(() => buildClaim(options({
        readOnlyPaths: ['src/analysis/'],
    }), manifest)).toThrow('both read-only and owned');
});

test('active claims block owned path overlap while completed claims do not', () => {
    const candidate = buildClaim(options(), manifest);
    const other = {
        taskId: 'other-analysis-task',
        status: 'claimed',
        ownedPaths: ['src/analysis/'],
    };

    expect(findClaimOverlaps(candidate, [other])).toEqual([
        {
            taskId: 'other-analysis-task',
            existingPath: 'src/analysis/',
            ownedPath: 'src/analysis/result.js',
        },
    ]);
    expect(findClaimOverlaps(candidate, [{...other, status: 'completed'}])).toEqual([]);
    expect(findClaimOverlaps({...candidate, released: true}, [other])).toEqual([]);
});

test('claim discovery deduplicates the same task branch while preferring active state', () => {
    const completed = {
        taskId: 'calendar',
        branch: 'feat/calendar',
        status: 'completed',
        claimRef: 'master',
    };
    const active = {
        ...completed,
        status: 'claimed',
        claimFile: 'worktree/.github/agent-work/claims/calendar.json',
    };

    expect(deduplicateClaims([completed, active, completed])).toEqual([active]);
});

test('a claimed task found in the master worktree is released', () => {
    const claim = {
        taskId: 'merged-task',
        branch: 'feat/merged-task',
        status: 'claimed',
        worktreeBranch: 'master',
        ownedPaths: ['src/platform/ui.js'],
    };

    expect(markReleasedClaims([claim], {base: 'master', isMerged: () => false})[0].released)
        .toBe(true);
});
