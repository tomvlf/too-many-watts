/** @jest-environment node */

import {
    commandInvocation,
    pathMatches,
    planAffectedChecks,
} from '../../scripts/affected-checks.js';

const manifest = {
    routes: [
        {
            id: 'analysis-reports',
            agent: 'app-engineer',
            paths: ['src/analysis/'],
            tests: ['test/analysis/'],
        },
        {
            id: 'app-startup-routes',
            agent: 'app-engineer',
            paths: ['src/platform/ui.js'],
            tests: ['test/platform/ui.test.js'],
        },
    ],
    affectedPlanning: {
        buildPaths: ['src/platform/start.js'],
        e2ePaths: ['src/platform/ui.js', 'test/e2e/'],
        contracts: [
            {
                id: 'state-contract',
                paths: ['src/state/'],
                tests: ['test/state/events.test.js'],
            },
        ],
    },
};

test('directory patterns match descendants but not sibling prefixes', () => {
    expect(pathMatches('src/analysis/eddington.js', 'src/analysis/')).toBe(true);
    expect(pathMatches('src/analysis.js', 'src/analysis/')).toBe(false);
});

test('source changes prefer related tests over broad route fallbacks', () => {
    const plan = planAffectedChecks(['src/analysis/eddington.js'], manifest, {
        relatedTestsProvider: files => files.length > 0
            ? ['test/analysis/eddington.test.js']
            : [],
    });

    expect(plan.matchedRoutes).toEqual(['analysis-reports']);
    expect(plan.tests).toEqual([
        'test/analysis/eddington.test.js',
    ]);
    expect(plan.commands.map(step => step.id)).toEqual(['lint', 'jest']);
    expect(plan.commands.find(step => step.id === 'jest').args).toEqual([
        'test',
        '--',
        '--runInBand',
        'test/analysis/eddington.test.js',
    ]);
});

test('cross-cutting contracts are added once for affected state code', () => {
    const plan = planAffectedChecks(['src/state/events.js'], manifest, {
        relatedTestsProvider: () => [],
    });

    expect(plan.matchedContracts).toEqual(['state-contract']);
    expect(plan.tests).toContain('test/state/events.test.js');
    expect(plan.tests.filter(test => test === 'test/state/events.test.js')).toHaveLength(1);
});

test('documentation changes only select the link check', () => {
    const plan = planAffectedChecks(['proposals/topic/README.md'], manifest, {
        relatedTestsProvider: () => [],
    });

    expect(plan.matchedRoutes).toEqual([]);
    expect(plan.tests).toEqual([]);
    expect(plan.commands.map(step => step.id)).toEqual(['links']);
});

test('proposal scripts do not require Jest relationship discovery', () => {
    const plan = planAffectedChecks(['proposals/topic/probe.mjs'], manifest, {
        relatedTestsProvider: () => {
            throw new Error('proposal probes are not part of the Jest graph');
        },
        assumeFilesExist: true,
    });

    expect(plan.tests).toEqual([]);
    expect(plan.commands).toEqual([]);
});

test('deleted source paths broaden to route tests without linting a missing file', () => {
    const plan = planAffectedChecks(['src/analysis/deleted-module.js'], manifest, {
        root: 'C:/missing-workspace',
        relatedTestsProvider: () => {
            throw new Error('missing files must not be inspected');
        },
    });

    expect(plan.matchedRoutes).toEqual(['analysis-reports']);
    expect(plan.lintFiles).toEqual([]);
    expect(plan.tests).toEqual(['test/analysis/']);
    expect(plan.commands.map(step => step.id)).toEqual(['jest']);
});

test('browser hotspots add build and E2E escalation without replacing route tests', () => {
    const plan = planAffectedChecks([
        'src/platform/start.js',
        'src/platform/ui.js',
    ], manifest, {
        relatedTestsProvider: () => [],
    });

    expect(plan.commands.map(step => step.id)).toEqual(['lint', 'jest', 'build', 'e2e']);
    expect(plan.tests).toContain('test/platform/ui.test.js');
});

test('E2E spec changes select only the affected browser spec', () => {
    const plan = planAffectedChecks(['test/e2e/app.spec.js'], manifest, {
        relatedTestsProvider: () => [],
    });

    expect(plan.commands.find(step => step.id === 'e2e').args)
        .toEqual(['run', 'test:e2e', '--', 'test/e2e/app.spec.js']);
});

test('route-specific browser coverage avoids the full E2E matrix', () => {
    const scopedManifest = {
        ...manifest,
        routes: manifest.routes.map(route => route.id === 'analysis-reports'
            ? {...route, e2eTests: ['test/e2e/app.spec.js']}
            : route),
    };
    const plan = planAffectedChecks(['src/analysis/result.js'], scopedManifest, {
        relatedTestsProvider: () => [],
    });

    expect(plan.commands.find(step => step.id === 'e2e').args)
        .toEqual(['run', 'test:e2e', '--', 'test/e2e/app.spec.js']);
});

test('full browser escalation runs the e2e specs except screenshot baselines', () => {
    const plan = planAffectedChecks(['src/platform/ui.js'], manifest, {
        relatedTestsProvider: () => [],
    });

    const e2e = plan.commands.find(step => step.id === 'e2e');
    expect(e2e.args[0]).toBe('run');
    expect(e2e.args[1]).toBe('test:e2e');
    const specs = e2e.args.slice(3);
    expect(specs).toContain('test/e2e/app.spec.js');
    expect(specs).not.toContain('test/e2e/visual-matrix.spec.js');
});

test('screenshot-baseline spec changes select no browser run', () => {
    const plan = planAffectedChecks(['test/e2e/visual-matrix.spec.js'], manifest, {
        relatedTestsProvider: () => [],
    });

    expect(plan.commands.find(step => step.id === 'e2e')).toBeUndefined();
});

test('screenshot baseline PNG changes select no browser run', () => {
    const plan = planAffectedChecks(
        ['test/e2e/visual-matrix.spec.js-snapshots/dashboard-mobile.png'],
        manifest,
        {relatedTestsProvider: () => []},
    );

    expect(plan.commands.find(step => step.id === 'e2e')).toBeUndefined();
});

test('route-mapped screenshot specs are excluded from targeted browser runs', () => {
    const scopedManifest = {
        ...manifest,
        routes: manifest.routes.map(route => route.id === 'analysis-reports'
            ? {...route, e2eTests: ['test/e2e/visual-matrix.spec.js']}
            : route),
    };
    const plan = planAffectedChecks(['src/analysis/result.js'], scopedManifest, {
        relatedTestsProvider: () => [],
    });

    expect(plan.commands.find(step => step.id === 'e2e')).toBeUndefined();
});

test('package-manager commands execute through Node without a Windows shell', () => {
    const npmCli = process.argv[1];
    const invocation = commandInvocation({
        executable: 'npm',
        args: ['test', '--', '--runInBand'],
    }, {npm_execpath: npmCli});

    expect(invocation.executable).toBe(process.execPath);
    expect(invocation.args).toEqual([
        npmCli,
        'test',
        '--',
        '--runInBand',
    ]);
});
