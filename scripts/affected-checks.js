/**
 * Plan and optionally run the smallest useful validation set for changed repository paths.
 * Route tests, reverse Jest dependencies, and explicit cross-cutting contracts form a union.
 * High-risk path groups add build or browser checks; uncertainty broadens validation rather than
 * silently omitting it. This is a development loop, not a replacement for `npm run check:prepush`.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const manifestPath = path.join(root, '.github', 'agents', 'routing.json');

// Screenshot-baseline browser specs are excluded from the affected-checks loop for
// now. Re-enable by emptying this list; `npm run test:e2e` always runs every spec.
const DISABLED_E2E_SPECS = ['test/e2e/visual-matrix.spec.js'];

export function normalizePath(file) {
    return file.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+/g, '/');
}

export function pathMatches(file, pattern) {
    const normalizedFile = normalizePath(file);
    const normalizedPattern = normalizePath(pattern).replace(/\/$/, '');
    return normalizedFile === normalizedPattern || normalizedFile.startsWith(`${normalizedPattern}/`);
}

export function routeMatchesPath(route, file) {
    return [...(route.paths || []), ...(route.tests || [])].some(pattern => pathMatches(file, pattern));
}

export function collectChangedFiles(base = 'origin/master', cwd = root) {
    const commands = [
        ['diff', '--name-only', `${base}...HEAD`],
        ['diff', '--name-only'],
        ['diff', '--cached', '--name-only'],
        ['ls-files', '--others', '--exclude-standard'],
    ];
    const files = new Set();
    for (const args of commands) {
        const output = execFileSync('git', args, {
            cwd,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        for (const file of output.split(/\r?\n/).map(normalizePath).filter(Boolean)) files.add(file);
    }
    return [...files].sort();
}

export function discoverRelatedTests(sourceFiles, cwd = root) {
    if (sourceFiles.length === 0) return [];
    const jestBin = path.join(cwd, 'node_modules', 'jest', 'bin', 'jest.js');
    if (!existsSync(jestBin)) {
        throw new Error('Jest is not installed; run npm ci before planning source-file checks.');
    }
    const result = spawnSync(process.execPath, [
        jestBin,
        '--listTests',
        '--findRelatedTests',
        ...sourceFiles,
    ], {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
    });
    if (result.status !== 0) {
        throw new Error(`Jest could not discover related tests:\n${result.stderr || result.stdout}`);
    }
    return result.stdout.split(/\r?\n/)
        .map(file => path.relative(cwd, file))
        .map(normalizePath)
        .filter(Boolean)
        .sort();
}

function unique(values) {
    return [...new Set(values)].sort();
}

// Every e2e spec on disk except the disabled screenshot-baseline ones, or null when
// the directory cannot be read (the caller then falls back to the full Playwright run).
function enabledE2eSpecs(rootDir) {
    let entries;
    try {
        entries = readdirSync(path.join(rootDir, 'test', 'e2e'), {withFileTypes: true});
    } catch {
        return null;
    }
    return entries
        .filter(entry => entry.isFile() && /\.spec\.js$/i.test(entry.name))
        .map(entry => `test/e2e/${entry.name}`)
        .filter(spec => !DISABLED_E2E_SPECS.includes(spec))
        .sort();
}

function displayCommand(executable, args) {
    return [executable, ...args].map(value => /\s/.test(value) ? `"${value}"` : value).join(' ');
}

function commandStep(id, reason, executable, args) {
    return {id, reason, executable, args, command: displayCommand(executable, args)};
}

export function planAffectedChecks(files, manifest, options = {}) {
    const changedFiles = unique(files.map(normalizePath).filter(Boolean));
    const planning = manifest.affectedPlanning || {};
    const routes = manifest.routes || [];
    const matchedRoutes = routes.filter(route =>
        changedFiles.some(file => routeMatchesPath(route, file)));
    const routeTests = matchedRoutes.flatMap(route => route.tests || []);
    const pathExists = file => options.assumeFilesExist
        || existsSync(path.join(options.root || root, file));
    const directTests = changedFiles.filter(file =>
        /^test\/.*\.test\.js$/.test(file) && pathExists(file));
    const sourceFiles = changedFiles.filter(file =>
        (/^(?:src|scripts|test)\/.+\.m?js$/.test(file)
            || /^(?:eslint|jest|playwright)\.config\.js$/.test(file))
        && pathExists(file));
    const lintFiles = sourceFiles.filter(file =>
        /^(src|test|scripts)\//.test(file) || /^(eslint|jest|playwright)\.config\.js$/.test(file));
    const relatedTests = sourceFiles.length === 0
        ? []
        : options.relatedTestsProvider
            ? options.relatedTestsProvider(sourceFiles)
            : discoverRelatedTests(sourceFiles, options.root || root);
    const contracts = (planning.contracts || []).filter(rule =>
        changedFiles.some(file => rule.paths.some(pattern => pathMatches(file, pattern))));
    const contractTests = contracts.flatMap(rule => rule.tests || []);
    const routeFallbackTests = directTests.length > 0 || relatedTests.length > 0
        ? []
        : routeTests;
    const tests = unique([...routeFallbackTests, ...directTests, ...relatedTests, ...contractTests]);
    const buildMatches = (planning.buildPaths || []).filter(pattern =>
        changedFiles.some(file => pathMatches(file, pattern)));
    const isDisabledE2eSpec = file => DISABLED_E2E_SPECS.includes(normalizePath(file));
    const e2eMatches = (planning.e2ePaths || []).filter(pattern =>
        changedFiles.some(file => pathMatches(file, pattern)));
    const changedE2eFiles = changedFiles.filter(file => /^test\/e2e\//i.test(file));
    const directE2eTests = changedE2eFiles.filter(file =>
        /\.spec\.js$/i.test(file) && pathExists(file) && !isDisabledE2eSpec(file));
    const routeE2eTests = matchedRoutes.flatMap(route => route.e2eTests || [])
        .filter(spec => !isDisabledE2eSpec(spec));
    const targetedE2eTests = unique([...directE2eTests, ...routeE2eTests]);
    const fullE2eRequired = e2eMatches.some(pattern =>
        changedFiles.some(file =>
            pathMatches(file, pattern) && !/^test\/e2e\//i.test(file)));
    // Shared e2e helpers under test/e2e/ (not a spec, not a snapshot baseline) still
    // warrant the enabled browser suite; disabled specs and their baselines select nothing.
    const sharedE2eChange = changedE2eFiles.some(file =>
        !/\.spec\.js$/i.test(file) && !/snapshots\/.*\.png$/i.test(file));
    const linkMatches = changedFiles.filter(file => /\.md$/i.test(file));
    const commands = [];

    if (lintFiles.length > 0) {
        commands.push({
            ...commandStep(
                'lint',
                `Lint ${lintFiles.length} changed JavaScript module(s).`,
                'npx',
                ['eslint', ...lintFiles],
            ),
        });
    }
    if (tests.length > 0) {
        commands.push(commandStep(
            'jest',
            contracts.length > 0
                ? `Run related, route, changed, and ${contracts.length} contract test group(s).`
                : 'Run the union of related, route, and changed tests.',
            'npm',
            ['test', '--', '--runInBand', ...tests],
        ));
    }
    if (linkMatches.length > 0) {
        commands.push(commandStep(
            'links',
            `Check links after ${linkMatches.length} Markdown file change(s).`,
            'npm',
            ['run', 'check:links'],
        ));
    }
    if (buildMatches.length > 0) {
        commands.push(commandStep(
            'build',
            `Build because a bundling/runtime path changed: ${buildMatches.join(', ')}`,
            'npm',
            ['run', 'build'],
        ));
    }
    if (fullE2eRequired || sharedE2eChange) {
        const reason = fullE2eRequired
            ? `Run browser journeys because a route or E2E path changed: ${e2eMatches.join(', ')}`
            : 'Run browser journeys because a shared E2E helper changed.';
        const specs = enabledE2eSpecs(options.root || root);
        if (specs === null) {
            // The spec directory is unreadable; fall back to the full Playwright run
            // rather than silently skipping browser coverage.
            commands.push(commandStep('e2e', reason, 'npm', ['run', 'test:e2e']));
        } else if (specs.length > 0) {
            commands.push(commandStep(
                'e2e',
                `${reason} Screenshot-baseline specs excluded.`,
                'npm',
                ['run', 'test:e2e', '--', ...specs],
            ));
        }
    } else if (targetedE2eTests.length > 0) {
        commands.push(commandStep(
            'e2e',
            `Run affected browser specs: ${targetedE2eTests.join(', ')}`,
            'npm',
            ['run', 'test:e2e', '--', ...targetedE2eTests],
        ));
    }

    return {
        changedFiles,
        matchedRoutes: matchedRoutes.map(route => route.id),
        matchedContracts: contracts.map(rule => rule.id),
        lintFiles,
        tests,
        commands,
    };
}

export function executePlan(plan, cwd = root) {
    for (const step of plan.commands) {
        console.log(`\n[${step.id}] ${step.reason}`);
        const invocation = commandInvocation(step);
        const result = spawnSync(invocation.executable, invocation.args, {
            cwd,
            stdio: 'inherit',
            windowsHide: true,
        });
        if (result.error) throw result.error;
        if (result.status !== 0) {
            throw new Error(`Affected check "${step.id}" failed with status ${result.status}.`);
        }
    }
}

export function commandInvocation(step, env = process.env) {
    if (!['npm', 'npx'].includes(step.executable)) {
        return {executable: step.executable, args: step.args};
    }
    if (!env.npm_execpath || !existsSync(env.npm_execpath)) {
        throw new Error(`Run affected checks through npm so ${step.executable} can be executed safely.`);
    }
    const cliPath = step.executable === 'npm'
        ? env.npm_execpath
        : path.join(path.dirname(env.npm_execpath), 'npx-cli.js');
    if (!existsSync(cliPath)) throw new Error(`Package manager CLI not found: ${cliPath}`);
    return {executable: process.execPath, args: [cliPath, ...step.args]};
}

function parseArgs(args) {
    let base = 'origin/master';
    let dryRun = false;
    const paths = [];
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (arg === '--dry-run') {
            dryRun = true;
        } else if (arg === '--base') {
            base = args[++index];
        } else if (arg === '--paths') {
            while (args[index + 1] && !args[index + 1].startsWith('--')) paths.push(args[++index]);
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return { base, dryRun, paths };
}

export function formatPlan(plan) {
    const lines = ['Affected-check plan:'];
    lines.push(`  Changed files: ${plan.changedFiles.length ? plan.changedFiles.join(', ') : '(none)'}`);
    lines.push(`  Routes: ${plan.matchedRoutes.length ? plan.matchedRoutes.join(', ') : '(none)'}`);
    lines.push(`  Contracts: ${plan.matchedContracts.length ? plan.matchedContracts.join(', ') : '(none)'}`);
    lines.push(`  Jest tests: ${plan.tests.length ? plan.tests.join(', ') : '(none)'}`);
    for (const step of plan.commands) {
        lines.push(`\n[${step.id}] ${step.reason}`);
        lines.push(`  ${step.command}`);
    }
    if (plan.commands.length === 0) lines.push('\nNo development checks selected.');
    lines.push('\nThis plan does not replace npm run check:prepush at integration.');
    return lines.join('\n');
}

export function runAffectedChecksCli(rawArgs = process.argv.slice(2)) {
    const args = parseArgs(rawArgs);
    if (!existsSync(manifestPath)) throw new Error(`Routing manifest not found: ${manifestPath}`);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const files = args.paths.length > 0 ? args.paths : collectChangedFiles(args.base);
    const plan = planAffectedChecks(files, manifest);
    console.log(formatPlan(plan));
    if (!args.dryRun) executePlan(plan);
}
