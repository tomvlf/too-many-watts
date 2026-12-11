/**
 * Stage-cached integration gate behind `npm run check:prepush`. The gate runs the same
 * npm stages as the previous fixed chain — lint, the `!important` inventory, Jest
 * coverage, serialized build integration tests, the per-file coverage ratchet, the
 * Parcel build, and the internal link
 * check — but caches each stage result against the content of everything the stage
 * consumes. A stage is skipped only when its previous run passed, its inputs are
 * byte-identical, and the artifacts it produced still exist; unchanged inputs cannot
 * produce a new failure. `--fresh` re-runs every stage and repopulates the cache.
 *
 * Receipts and output artifacts live in the common Git directory so isolated
 * worktrees can reuse byte-identical passes. CI repeats the stages uncached on
 * pull requests and master.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    cpSync,
    existsSync,
    mkdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { commandInvocation, normalizePath, pathMatches } from './affected-checks.js';

const cacheVersion = 2;
const receiptLimit = 8;

export function stageDefinitions() {
    return [
        {
            // `npm run lint` lints src, test and scripts plus the linted config files;
            // eslint.config.js changes lint behavior.
            id: 'lint',
            script: ['run', 'lint'],
            prefixes: ['src', 'test', 'scripts'],
            files: ['eslint.config.js', 'jest.config.js', 'playwright.config.js', 'package-lock.json'],
        },
        {
            // `npm run check:important` inventories !important in the stylesheets it lists.
            id: 'important',
            script: ['run', 'check:important'],
            prefixes: ['src/css'],
            files: ['scripts/inventory-important.mjs'],
        },
        {
            // Build-emitting suites run separately so Parcel cannot fan out beneath
            // several Jest workers or collide with another validation build.
            id: 'coverage',
            script: ['run', 'test:coverage'],
            prefixes: ['src', 'test'],
            excludePrefixes: [
                'test/e2e',
                'test/platform/sw-build-output.test.js',
                'test/platform/version-build.test.js',
            ],
            files: ['.babelrc', 'jest.config.js', 'package.json', 'package-lock.json'],
            outputs: ['coverage/lcov.info'],
        },
        {
            id: 'build-tests',
            script: ['run', 'test:build'],
            prefixes: ['src', 'scripts'],
            files: [
                '.babelrc',
                'jest.config.js',
                'package.json',
                'package-lock.json',
                'test/platform/sw-build-output.test.js',
                'test/platform/version-build.test.js',
            ],
        },
        {
            // `npm run check:ratchet` reads the lcov report produced by the coverage stage;
            // the report content is part of this stage key, and the report must exist.
            id: 'ratchet',
            script: ['run', 'check:ratchet'],
            files: ['scripts/check-coverage-ratchet.mjs', 'scripts/coverage-ratchet.json'],
            consumed: ['coverage/lcov.info'],
        },
        {
            // `npm run build` bundles the src entry points with the five build scripts.
            id: 'build',
            script: ['run', 'build'],
            prefixes: ['src'],
            files: [
                'package.json',
                'package-lock.json',
                'scripts/clean-build-output.mjs',
                'scripts/copy-service-worker.mjs',
                'scripts/rename-build-output.mjs',
                'scripts/strip-source-maps.mjs',
                'scripts/write-offline-manifest.mjs',
            ],
            outputs: ['dist'],
        },
        {
            // `npm run check:links` scans every Markdown and HTML file in the repository.
            id: 'links',
            script: ['run', 'check:links'],
            extensions: ['.md', '.html'],
            files: ['scripts/check-internal-links.mjs'],
        },
    ];
}

export function stageInputMatches(stage, file) {
    const normalized = normalizePath(file);
    if ((stage.excludePrefixes || []).some(prefix => pathMatches(normalized, prefix))) {
        return false;
    }
    if ((stage.prefixes || []).some(prefix => pathMatches(normalized, prefix))) {
        return true;
    }
    if ((stage.files || []).includes(normalized)) {
        return true;
    }
    if ((stage.extensions || []).some(extension => normalized.toLowerCase().endsWith(extension))) {
        return true;
    }
    return false;
}

export function listRepositoryFiles(cwd) {
    const result = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
    });
    if (result.status !== 0) {
        throw new Error(`Could not list repository files in ${cwd}: ${result.stderr || result.stdout}`);
    }
    return result.stdout.split(/\r?\n/).map(normalizePath).filter(Boolean).sort();
}

export function collectStageInputs(stage, cwd, options = {}) {
    const listFiles = options.listRepositoryFiles || listRepositoryFiles;
    const tracked = listFiles(cwd);
    const files = new Set(tracked.filter(file => stageInputMatches(stage, file)));
    for (const file of stage.files || []) files.add(normalizePath(file));
    return [...files].sort();
}

function hashContent(content) {
    return `sha256:${createHash('sha256').update(content).digest('hex')}`;
}

function runtimeFingerprint(options = {}) {
    if (options.runtimeFingerprint) return options.runtimeFingerprint;
    const environment = [
        'NODE_ENV',
        'BABEL_ENV',
        'PARCEL_WORKERS',
        'TOO_MANY_WATTS_BUILD_VERSION',
        'TOO_MANY_WATTS_BUILD_REVISION',
    ].map(name => `${name}=${process.env[name] || ''}`).join('\n');
    return `${process.version}|${process.platform}|${process.arch}\n${environment}`;
}

export function stageKey(stage, cwd, options = {}) {
    const readInput = options.readInput || (file => (existsSync(file) ? readFileSync(file) : null));
    const hash = createHash('sha256');
    hash.update(`gate-stage-v${cacheVersion}:${stage.id}:npm ${stage.script.join(' ')}\n`);
    hash.update(`${runtimeFingerprint(options)}\n`);
    for (const file of collectStageInputs(stage, cwd, options)) {
        const content = readInput(path.join(cwd, file));
        hash.update(`${file}\0${content === null ? 'missing' : hashContent(content)}\n`);
    }
    for (const artifact of stage.consumed || []) {
        const content = readInput(path.join(cwd, artifact));
        hash.update(`${artifact}\0${content === null ? 'missing' : hashContent(content)}\n`);
    }
    return hash.digest('hex');
}

export function cacheFilePath(cwd) {
    const common = spawnSync('git', ['rev-parse', '--git-common-dir'], {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
    });
    const root = common.status === 0
        ? path.resolve(cwd, common.stdout.trim())
        : cwd;
    return path.join(
        root,
        common.status === 0 ? '.too-many-watts-validation' : '.cache',
        'gate.json',
    );
}

function artifactDirectory(cwd, stage, key) {
    return path.join(path.dirname(cacheFilePath(cwd)), 'artifacts', stage.id, key);
}

export function readGateCache(cwd) {
    try {
        const cache = JSON.parse(readFileSync(cacheFilePath(cwd), 'utf8'));
        if (cache && cache.version === cacheVersion && cache.stages) {
            return {...cache, receipts: cache.receipts || {}};
        }
    } catch {
        // A missing or unreadable cache is simply a cold gate.
    }
    return {version: cacheVersion, stages: {}, receipts: {}};
}

export function writeGateCache(cwd, cache) {
    mkdirSync(path.dirname(cacheFilePath(cwd)), {recursive: true});
    const file = cacheFilePath(cwd);
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(cache, null, 2)}\n`);
    renameSync(temporary, file);
}

function stageOutputsPresent(stage, cwd) {
    return (stage.outputs || []).every(output => existsSync(path.join(cwd, output)));
}

function stageArtifactsPresent(stage, key, cwd) {
    return (stage.outputs || []).every(output =>
        existsSync(path.join(artifactDirectory(cwd, stage, key), output)));
}

function archiveStageArtifacts(stage, key, cwd) {
    for (const output of stage.outputs || []) {
        const source = path.join(cwd, output);
        if (!existsSync(source)) continue;
        const destination = path.join(artifactDirectory(cwd, stage, key), output);
        mkdirSync(path.dirname(destination), {recursive: true});
        rmSync(destination, {recursive: true, force: true});
        cpSync(source, destination, {recursive: true});
    }
    return stageArtifactsPresent(stage, key, cwd);
}

function restoreStageArtifacts(stage, key, cwd) {
    if (!stageArtifactsPresent(stage, key, cwd)) return false;
    for (const output of stage.outputs || []) {
        const destination = path.join(cwd, output);
        const source = path.join(artifactDirectory(cwd, stage, key), output);
        mkdirSync(path.dirname(destination), {recursive: true});
        rmSync(destination, {recursive: true, force: true});
        cpSync(source, destination, {recursive: true});
    }
    return true;
}

function cachedReceipt(cache, stage, key) {
    return cache.receipts?.[stage.id]?.[key]
        || (cache.stages[stage.id]?.key === key ? cache.stages[stage.id] : null);
}

function rememberReceipt(cache, stage, key, receipt, cwd) {
    cache.receipts ||= {};
    cache.receipts[stage.id] ||= {};
    cache.receipts[stage.id][key] = receipt;
    cache.stages[stage.id] = receipt;
    const receipts = Object.entries(cache.receipts[stage.id])
        .sort((left, right) => (right[1].at || '').localeCompare(left[1].at || ''));
    for (const [oldKey] of receipts.slice(receiptLimit)) {
        delete cache.receipts[stage.id][oldKey];
        rmSync(artifactDirectory(cwd, stage, oldKey), {
            recursive: true,
            force: true,
        });
    }
}

function defaultRunStage(stage) {
    const invocation = commandInvocation({executable: 'npm', args: stage.script});
    const result = spawnSync(invocation.executable, invocation.args, {
        stdio: 'inherit',
        windowsHide: true,
    });
    if (result.error) throw result.error;
    return {
        status: result.status === null ? 1 : result.status,
        signal: result.signal,
    };
}

/**
 * Run the integration gate. Returns 0 when every stage passed or was skipped from cache.
 * `options.runStage` overrides stage execution (tests) and `options.fresh` ignores and
 * repopulates cached results. The cache is written after every stage pass, so a failed
 * later stage keeps the earlier passes for the next run.
 */
export function runGate(options = {}) {
    const cwd = options.cwd || process.cwd();
    const fresh = Boolean(options.fresh);
    const runStage = options.runStage || defaultRunStage;
    const cache = fresh
        ? {version: cacheVersion, stages: {}, receipts: {}}
        : readGateCache(cwd);
    for (const stage of stageDefinitions()) {
        const key = stageKey(stage, cwd, options);
        const cached = cachedReceipt(cache, stage, key);
        if (!fresh
            && cached
            && cached.key === key
            && cached.status === 'pass'
            && (stageOutputsPresent(stage, cwd) || restoreStageArtifacts(stage, key, cwd))) {
            console.log(`[gate] ${stage.id}: PASS (cached, inputs unchanged)`);
            continue;
        }
        const startedAt = Date.now();
        console.log(`[gate] ${stage.id}: running npm ${stage.script.join(' ')} ...`);
        const result = runStage(stage);
        if (result.status !== 0) {
            const state = result.signal === 'SIGKILL' || result.status === 137
                ? 'RESOURCE-KILLED'
                : result.signal
                    ? 'INTERRUPTED'
                    : 'FAILED';
            console.error(`[gate] ${stage.id}: ${state} (status ${result.status}${result.signal ? `, ${result.signal}` : ''}).`);
            return 1;
        }
        const durationMs = typeof result.durationMs === 'number' ? result.durationMs : Date.now() - startedAt;
        archiveStageArtifacts(stage, key, cwd);
        rememberReceipt(cache, stage, key, {
            key,
            status: 'pass',
            durationMs,
            at: new Date().toISOString(),
        }, cwd);
        writeGateCache(cwd, cache);
        console.log(`[gate] ${stage.id}: PASS (${(durationMs / 1000).toFixed(1)}s)`);
    }
    console.log('[gate] All stages passed.');
    return 0;
}

export function runGateCli(rawArgs = process.argv.slice(2)) {
    const fresh = rawArgs.includes('--fresh');
    process.exitCode = runGate({fresh});
}
