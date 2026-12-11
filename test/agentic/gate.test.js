/** @jest-environment node */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
    readGateCache,
    runGate,
    stageDefinitions,
    stageInputMatches,
    stageKey,
} from '../../scripts/gate.js';

const stages = stageDefinitions();

function temporaryRepository(files) {
    const cwd = mkdtempSync(path.join(tmpdir(), 'gate-'));
    for (const [file, content] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(cwd, file)), {recursive: true});
        writeFileSync(path.join(cwd, file), content);
    }
    return cwd;
}

function disposeRepository(cwd) {
    rmSync(cwd, {recursive: true, force: true});
}

function recordingRunner(log, results) {
    return stage => {
        log.push(stage.id);
        return {status: results[stage.id] === undefined ? 0 : results[stage.id]};
    };
}

test('gate stages mirror the pre-push chain in order', () => {
    expect(stages.map(stage => stage.id)).toEqual([
        'lint',
        'important',
        'coverage',
        'build-tests',
        'ratchet',
        'build',
        'links',
    ]);
    expect(stages.map(stage => stage.script.join(' '))).toEqual([
        'run lint',
        'run check:important',
        'run test:coverage',
        'run test:build',
        'run check:ratchet',
        'run build',
        'run check:links',
    ]);
});

test('coverage inputs include src and jest config but exclude test/e2e', () => {
    const coverage = stages.find(stage => stage.id === 'coverage');
    expect(stageInputMatches(coverage, 'src/platform/ui.js')).toBe(true);
    expect(stageInputMatches(coverage, 'test/platform/ui.test.js')).toBe(true);
    expect(stageInputMatches(coverage, 'test/e2e/app.spec.js')).toBe(false);
    expect(stageInputMatches(coverage, 'test/e2e/visual-matrix.spec.js-snapshots/baseline.png')).toBe(false);
    expect(stageInputMatches(coverage, 'doc/code-guide.md')).toBe(false);
    expect(coverage.files).toContain('.babelrc');
    expect(coverage.files).toContain('jest.config.js');
    expect(coverage.files).toContain('package-lock.json');
    expect(stageInputMatches(coverage, 'test/platform/sw-build-output.test.js')).toBe(false);
    expect(stageInputMatches(coverage, 'test/platform/version-build.test.js')).toBe(false);
});

test('lint inputs cover linted directories and configs but not documentation', () => {
    const lint = stages.find(stage => stage.id === 'lint');
    expect(stageInputMatches(lint, 'scripts/gate.js')).toBe(true);
    expect(stageInputMatches(lint, 'src/css/base.css')).toBe(true);
    expect(stageInputMatches(lint, 'doc/code-guide.md')).toBe(false);
    expect(stageInputMatches(lint, 'proposals/topic/run.mjs')).toBe(false);
});

test('link inputs cover every markdown and html file', () => {
    const links = stages.find(stage => stage.id === 'links');
    expect(stageInputMatches(links, 'doc/code-guide.md')).toBe(true);
    expect(stageInputMatches(links, 'proposals/topic/README.md')).toBe(true);
    expect(stageInputMatches(links, 'src/index.html')).toBe(true);
    expect(stageInputMatches(links, 'src/platform/ui.js')).toBe(false);
});

test('stage keys change with consumed input content, not with unrelated files', () => {
    const coverage = stages.find(stage => stage.id === 'coverage');
    const files = {
        'src/app.js': 'export const answer = 1;\n',
        'test/app.test.js': "test('answer', () => {});\n",
    };
    const cwd = temporaryRepository(files);
    const options = {listRepositoryFiles: () => Object.keys(files).sort()};
    try {
        const before = stageKey(coverage, cwd, options);
        expect(stageKey(coverage, cwd, options)).toBe(before);
        files['doc/README.md'] = 'documentation change\n';
        expect(stageKey(coverage, cwd, options)).toBe(before);
        files['src/app.js'] = 'export const answer = 2;\n';
        writeFileSync(path.join(cwd, 'src', 'app.js'), files['src/app.js']);
        expect(stageKey(coverage, cwd, options)).not.toBe(before);
    } finally {
        disposeRepository(cwd);
    }
});

test('ratchet keys change when the consumed lcov report changes', () => {
    const ratchet = stages.find(stage => stage.id === 'ratchet');
    const cwd = temporaryRepository({'coverage/lcov.info': 'SF:src/app.js\n'});
    const options = {listRepositoryFiles: () => []};
    try {
        const before = stageKey(ratchet, cwd, options);
        writeFileSync(path.join(cwd, 'coverage', 'lcov.info'), 'SF:src/app.js\nDA:1,1\n');
        expect(stageKey(ratchet, cwd, options)).not.toBe(before);
    } finally {
        disposeRepository(cwd);
    }
});

test('runGate runs every stage once, then skips all stages on an unchanged tree', () => {
    const cwd = temporaryRepository({
        'src/app.js': 'export const answer = 1;\n',
        'test/app.test.js': "test('answer', () => {});\n",
        'coverage/lcov.info': 'SF:src/app.js\n',
        'dist/index.html': '<!doctype html>\n',
    });
    const firstRun = [];
    const secondRun = [];
    const options = {listRepositoryFiles: () => ['src/app.js', 'test/app.test.js']};
    try {
        expect(runGate({cwd, runStage: recordingRunner(firstRun, {}), ...options})).toBe(0);
        expect(firstRun).toEqual([
            'lint',
            'important',
            'coverage',
            'build-tests',
            'ratchet',
            'build',
            'links',
        ]);
        expect(runGate({cwd, runStage: recordingRunner(secondRun, {}), ...options})).toBe(0);
        expect(secondRun).toEqual([]);
        expect(Object.keys(readGateCache(cwd).stages)).toEqual([
            'lint',
            'important',
            'coverage',
            'build-tests',
            'ratchet',
            'build',
            'links',
        ]);
    } finally {
        disposeRepository(cwd);
    }
});

test('a changed input re-runs only the stages that consume it', () => {
    const files = {
        'src/app.js': 'export const answer = 1;\n',
        'test/app.test.js': "test('answer', () => {});\n",
        'coverage/lcov.info': 'SF:src/app.js\n',
        'dist/index.html': '<!doctype html>\n',
    };
    const cwd = temporaryRepository(files);
    const firstRun = [];
    const secondRun = [];
    const options = {listRepositoryFiles: () => ['src/app.js', 'test/app.test.js']};
    try {
        runGate({cwd, runStage: recordingRunner(firstRun, {}), ...options});
        files['src/app.js'] = 'export const answer = 2;\n';
        writeFileSync(path.join(cwd, 'src', 'app.js'), files['src/app.js']);
        runGate({cwd, runStage: recordingRunner(secondRun, {}), ...options});
        expect(secondRun).toEqual(['lint', 'coverage', 'build-tests', 'build']);
    } finally {
        disposeRepository(cwd);
    }
});

test('cached output artifacts are restored without rerunning the stage', () => {
    const cwd = temporaryRepository({
        'src/app.js': 'export const answer = 1;\n',
        'coverage/lcov.info': 'SF:src/app.js\n',
        'dist/index.html': '<!doctype html>\n',
    });
    const firstRun = [];
    const secondRun = [];
    const options = {listRepositoryFiles: () => ['src/app.js']};
    try {
        runGate({cwd, runStage: recordingRunner(firstRun, {}), ...options});
        rmSync(path.join(cwd, 'coverage'), {recursive: true});
        rmSync(path.join(cwd, 'dist'), {recursive: true});

        expect(runGate({cwd, runStage: recordingRunner(secondRun, {}), ...options})).toBe(0);
        expect(secondRun).toEqual([]);
        expect(readFileSync(path.join(cwd, 'coverage', 'lcov.info'), 'utf8'))
            .toBe('SF:src/app.js\n');
        expect(readFileSync(path.join(cwd, 'dist', 'index.html'), 'utf8'))
            .toBe('<!doctype html>\n');
    } finally {
        disposeRepository(cwd);
    }
});

test('a failed stage stops the gate and keeps earlier passes cached', () => {
    const cwd = temporaryRepository({
        'src/app.js': 'export const answer = 1;\n',
        'test/app.test.js': "test('answer', () => {});\n",
        'coverage/lcov.info': 'SF:src/app.js\n',
    });
    const firstRun = [];
    const secondRun = [];
    const options = {listRepositoryFiles: () => ['src/app.js', 'test/app.test.js']};
    try {
        expect(runGate({
            cwd,
            runStage: recordingRunner(firstRun, {coverage: 1}),
            ...options,
        })).toBe(1);
        expect(firstRun).toEqual(['lint', 'important', 'coverage']);
        expect(Object.keys(readGateCache(cwd).stages)).toEqual(['lint', 'important']);
        expect(runGate({cwd, runStage: recordingRunner(secondRun, {}), ...options})).toBe(0);
        expect(secondRun).toEqual(['coverage', 'build-tests', 'ratchet', 'build', 'links']);
    } finally {
        disposeRepository(cwd);
    }
});

test('a missing stage output is restored from the cached artifact', () => {
    const cwd = temporaryRepository({
        'src/app.js': 'export const answer = 1;\n',
        'coverage/lcov.info': 'SF:src/app.js\n',
        'dist/index.html': '<!doctype html>\n',
    });
    const firstRun = [];
    const secondRun = [];
    const options = {listRepositoryFiles: () => ['src/app.js']};
    try {
        runGate({cwd, runStage: recordingRunner(firstRun, {}), ...options});
        rmSync(path.join(cwd, 'coverage', 'lcov.info'));
        runGate({cwd, runStage: recordingRunner(secondRun, {}), ...options});
        expect(secondRun).toEqual([]);
        expect(readFileSync(path.join(cwd, 'coverage', 'lcov.info'), 'utf8'))
            .toBe('SF:src/app.js\n');
    } finally {
        disposeRepository(cwd);
    }
});

test('fresh mode ignores cached results and repopulates them', () => {
    const cwd = temporaryRepository({
        'src/app.js': 'export const answer = 1;\n',
        'coverage/lcov.info': 'SF:src/app.js\n',
        'dist/index.html': '<!doctype html>\n',
    });
    const firstRun = [];
    const secondRun = [];
    const options = {listRepositoryFiles: () => ['src/app.js']};
    try {
        runGate({cwd, runStage: recordingRunner(firstRun, {}), ...options});
        runGate({cwd, fresh: true, runStage: recordingRunner(secondRun, {}), ...options});
        expect(secondRun).toEqual([
            'lint',
            'important',
            'coverage',
            'build-tests',
            'ratchet',
            'build',
            'links',
        ]);
    } finally {
        disposeRepository(cwd);
    }
});
