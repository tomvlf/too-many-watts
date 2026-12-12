/** @jest-environment node */

import { readFileSync } from 'node:fs';

const dockerfile = readFileSync('Dockerfile', 'utf8');
const workflow = readFileSync('.github/workflows/publish-image.yml', 'utf8');

test('container base images are digest pinned and runtime packages are fully refreshed', () => {
    const stages = [...dockerfile.matchAll(/^FROM\s+\S+/gm)].map(match => match[0]);
    expect(stages.length).toBeGreaterThanOrEqual(2);
    for(const stage of stages) {
        expect(stage).toMatch(/@sha256:[0-9a-f]{64}$/);
    }
    expect(dockerfile).toMatch(/^RUN apk upgrade --no-cache$/m);
    expect(dockerfile).not.toMatch(/^RUN apk upgrade --no-cache[ \t]+\S+/m);
});

test('release validation scans the exact image artifact and blocks fixed HIGH findings', () => {
    expect(workflow).toContain('docker save --output "$PWD/too-many-watts.tar" too-many-watts:scan');
    expect(workflow).toContain('--input /workspace/too-many-watts.tar');
    expect(workflow).toContain('--ignore-unfixed \\');
    expect(workflow).toContain('--exit-code 1 \\');
    expect(workflow).toContain('--severity HIGH,CRITICAL \\');
});

test('timezone Jest matrix preserves normal suite discovery exclusions', () => {
    expect(workflow).toContain('--testPathIgnorePatterns');
    for(const pattern of [
        '/node_modules/',
        '<rootDir>/server/',
        '<rootDir>/test/e2e/',
        '<rootDir>/test/e2e-pwa/',
        'test/platform/sw-build-output.test.js',
        'test/platform/version-build.test.js',
    ]) {
        expect(workflow).toContain(pattern);
    }
});

test('container build provides the agent task tests with an isolated Git repository', () => {
    const dockerignore = readFileSync('.dockerignore', 'utf8');

    expect(dockerignore).toMatch(/^\.git$/m);
    expect(dockerignore).toMatch(/^!\.github\/agent-work\/\*\*$/m);
    expect(dockerfile).toMatch(/^RUN apk add --no-cache git$/m);
    expect(dockerfile).toMatch(/git init -q[\s\\]+&& npm test -- --runInBand/);
    expect(dockerfile).toMatch(/&& rm -rf \.git/);
});
