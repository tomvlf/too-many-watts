/**
 * Local coordinator for parallel agent work. A task gets one branch, one isolated worktree,
 * and one branch-local claim. Claims declare exclusive write paths so another coordinator can
 * reject overlap before a second agent starts editing.
 */

import { execFileSync } from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {
    commandInvocation,
    normalizePath,
    planAffectedChecks,
} from './affected-checks.js';

const root = process.cwd();
const manifestPath = path.join(root, '.github', 'agents', 'routing.json');
const claimDirectory = path.join('.github', 'agent-work', 'claims');

function git(args, cwd = root) {
    return execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
}

export function normalizeScope(value) {
    const normalized = normalizePath(value).replace(/\/$/, '');
    if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)
        || normalized.split('/').includes('..')) {
        throw new Error(`Owned and read-only paths must be repository-relative: ${value}`);
    }
    if (/[*?[\]{}!]/.test(normalized)) {
        throw new Error(`Claim scopes must use literal files or directories, not globs: ${value}`);
    }
    return normalized;
}

export function scopesOverlap(left, right) {
    const a = normalizeScope(left);
    const b = normalizeScope(right);
    return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

export function findClaimOverlaps(candidate, claims) {
    const overlaps = [];
    if (candidate.status === 'completed' || candidate.released) return overlaps;
    for (const existing of claims) {
        if (existing.status === 'completed' || existing.released
            || existing.taskId === candidate.taskId) continue;
        for (const ownedPath of candidate.ownedPaths) {
            for (const existingPath of existing.ownedPaths) {
                if (scopesOverlap(ownedPath, existingPath)) {
                    overlaps.push({
                        taskId: existing.taskId,
                        existingPath,
                        ownedPath,
                    });
                }
            }
        }
    }
    return overlaps;
}

/**
 * A claim whose branch is already merged into the base branch is always released,
 * whatever its recorded status: merged work can never block new claims, even when
 * `agent:task complete` was never run before the merge.
 */
export function markReleasedClaims(claims, {
    base = 'master',
    cwd = root,
    isMerged,
} = {}) {
    const mergedBranches = new Map();
    const merged = isMerged || ((branch) => {
        if (!mergedBranches.has(branch)) {
            mergedBranches.set(branch, isAncestor(branch, base, cwd));
        }
        return mergedBranches.get(branch);
    });
    for (const claim of claims) {
        if (claim.released || !claim.branch) continue;
        const locatedOnBase = claim.worktreeBranch === base ||
            claim.claimRef === base || claim.claimRef === `origin/${base}`;
        if (locatedOnBase || merged(claim.branch)) claim.released = true;
    }
    return claims;
}

export function worktrees(cwd = root) {
    const output = git(['worktree', 'list', '--porcelain'], cwd);
    const entries = [];
    let current = null;
    for (const line of output.split(/\r?\n/)) {
        if (line.startsWith('worktree ')) {
            if (current) entries.push(current);
            current = {path: line.slice('worktree '.length)};
        } else if (line.startsWith('branch ') && current) {
            current.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '');
        }
    }
    if (current) entries.push(current);
    return entries;
}

export function readClaims(cwd = root) {
    const claims = [];
    const seen = new Set();
    for (const tree of worktrees(cwd)) {
        const claimsDir = path.join(tree.path, claimDirectory);
        if (!existsSync(claimsDir)) continue;
        for (const entry of readdirSync(claimsDir, {withFileTypes: true})) {
            if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
            const file = path.join(claimsDir, entry.name);
            const claim = JSON.parse(readFileSync(file, 'utf8'));
            claim.claimFile = file;
            claim.worktreeBranch = tree.branch || null;
            claims.push(claim);
            seen.add(`${claim.branch}\0${claim.taskId}`);
        }
    }
    const refs = git(
        ['for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/remotes/origin'],
        cwd,
    ).split(/\r?\n/).filter(ref => ref && !ref.endsWith('/HEAD'));
    for (const ref of refs) {
        const files = git(
            ['ls-tree', '-r', '--name-only', ref, '--', normalizePath(claimDirectory)],
            cwd,
        ).split(/\r?\n/).filter(Boolean);
        for (const file of files) {
            const claim = JSON.parse(git(['show', `${ref}:${file}`], cwd));
            const key = `${claim.branch}\0${claim.taskId}`;
            if (seen.has(key)) continue;
            claim.claimRef = ref;
            claim.worktreeBranch = ref.replace(/^origin\//, '');
            claims.push(claim);
            seen.add(key);
        }
    }
    return deduplicateClaims(markReleasedClaims(claims))
        .sort((left, right) => left.taskId.localeCompare(right.taskId));
}

export function deduplicateClaims(claims) {
    const byBranchAndTask = new Map();
    for (const claim of claims) {
        const key = `${claim.branch}\0${claim.taskId}`;
        const current = byBranchAndTask.get(key);
        if (!current || (current.status === 'completed' && claim.status === 'claimed')) {
            byBranchAndTask.set(key, claim);
        }
    }
    return [...byBranchAndTask.values()];
}

export function validateClaim(claim, manifest) {
    const routeIds = new Set((manifest.routes || []).map(route => route.id));
    if (claim.version !== 1) throw new Error(`Unsupported task claim version: ${claim.version}`);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(claim.taskId || '')) {
        throw new Error(`Invalid task id: ${claim.taskId}`);
    }
    if (!claim.routeIds?.length || claim.routeIds.some(routeId => !routeIds.has(routeId))) {
        throw new Error(`Task "${claim.taskId}" references an unknown route.`);
    }
    if (!claim.branch || !claim.worktree || !claim.title) {
        throw new Error(`Task "${claim.taskId}" is missing branch, worktree, or title.`);
    }
    if (!Array.isArray(claim.ownedPaths) || claim.ownedPaths.length === 0) {
        throw new Error(`Task "${claim.taskId}" must declare at least one owned path.`);
    }
    if (!['claimed', 'completed'].includes(claim.status)) {
        throw new Error(`Task "${claim.taskId}" has an invalid status: ${claim.status}`);
    }
    claim.ownedPaths.forEach(normalizeScope);
    (claim.readOnlyPaths || []).forEach(normalizeScope);
    for (const readOnlyPath of claim.readOnlyPaths || []) {
        for (const ownedPath of claim.ownedPaths) {
            if (scopesOverlap(readOnlyPath, ownedPath)) {
                throw new Error(
                    `Task "${claim.taskId}" declares ${readOnlyPath} as both read-only and owned.`,
                );
            }
        }
    }
    return claim;
}

function parseList(args, index) {
    const values = [];
    while (args[index + 1] && !args[index + 1].startsWith('--')) values.push(args[++index]);
    return {values, index};
}

function parseCreateArgs(args) {
    const options = {
        routeIds: [],
        ownedPaths: [],
        readOnlyPaths: [],
        dependencies: [],
        acceptanceCriteria: [],
        base: 'origin/master',
    };
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (arg === '--id') {
            options.taskId = args[++index];
        } else if (arg === '--title') {
            options.title = args[++index];
        } else if (arg === '--route') {
            const parsed = parseList(args, index);
            options.routeIds.push(...parsed.values);
            index = parsed.index;
        } else if (arg === '--owned') {
            const parsed = parseList(args, index);
            options.ownedPaths.push(...parsed.values);
            index = parsed.index;
        } else if (arg === '--read-only') {
            const parsed = parseList(args, index);
            options.readOnlyPaths.push(...parsed.values);
            index = parsed.index;
        } else if (arg === '--depends-on') {
            const parsed = parseList(args, index);
            options.dependencies.push(...parsed.values);
            index = parsed.index;
        } else if (arg === '--acceptance') {
            const parsed = parseList(args, index);
            options.acceptanceCriteria.push(...parsed.values);
            index = parsed.index;
        } else if (arg === '--base') {
            options.base = args[++index];
        } else if (arg === '--branch') {
            options.branch = args[++index];
        } else if (arg === '--worktree') {
            options.worktree = args[++index];
        } else {
            throw new Error(`Unknown task argument: ${arg}`);
        }
    }
    return options;
}

export function buildClaim(options, manifest) {
    const routeById = new Map((manifest.routes || []).map(route => [route.id, route]));
    const routes = options.routeIds.map(routeId => {
        const route = routeById.get(routeId);
        if (!route) throw new Error(`Unknown route: ${routeId}`);
        return route;
    });
    if (routes.length === 0) throw new Error('At least one --route is required.');
    const taskId = options.taskId;
    if (!taskId || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(taskId)) {
        throw new Error('A lowercase hyphenated --id is required.');
    }
    if (!options.title) throw new Error('A --title is required.');
    if (options.ownedPaths.length === 0) throw new Error('At least one --owned path is required.');
    const commonGitDir = path.resolve(root, git(['rev-parse', '--git-common-dir']));
    const checkoutRoot = path.dirname(commonGitDir);
    const absoluteWorktree = options.worktree
        ? path.resolve(root, options.worktree)
        : path.resolve(checkoutRoot, '..', 'too-many-watts-worktrees', taskId);
    const worktree = normalizePath(path.relative(root, absoluteWorktree)) || '.';
    const claim = {
        version: 1,
        taskId,
        title: options.title,
        routeIds: routes.map(route => route.id),
        agent: routes[0].agent,
        base: options.base,
        branch: options.branch || `${routes[0].branchPrefix}/${taskId}`,
        worktree,
        status: 'claimed',
        claimedAt: new Date().toISOString(),
        ownedPaths: [...new Set(options.ownedPaths.map(normalizeScope))].sort(),
        readOnlyPaths: [...new Set(options.readOnlyPaths.map(normalizeScope))].sort(),
        dependencies: [...new Set(options.dependencies)].sort(),
        acceptanceCriteria: [...new Set(options.acceptanceCriteria)],
        developmentChecks: [],
        handoff: {
            requires: ['diff summary', 'exact command results', 'known limitations'],
            finalGate: 'integration-only',
        },
    };
    const plan = planAffectedChecks(claim.ownedPaths, manifest, {
        assumeFilesExist: true,
        relatedTestsProvider: () => [],
    });
    claim.developmentChecks = plan.commands.map(step => ({
        type: step.id,
        reason: step.reason,
        command: step.command,
    }));
    return validateClaim(claim, manifest);
}

function assertNoConflicts(candidate, claims) {
    const overlaps = findClaimOverlaps(candidate, claims);
    if (overlaps.length > 0) {
        const details = overlaps.map(overlap =>
            `${overlap.taskId}: ${overlap.existingPath} overlaps ${overlap.ownedPath}`).join('; ');
        throw new Error(`Task claim overlaps active work: ${details}`);
    }
}

function createTask(options, manifest) {
    const claim = buildClaim(options, manifest);
    const claims = readClaims();
    if (claims.some(existing => existing.taskId === claim.taskId)) {
        throw new Error(`Task claim already exists: ${claim.taskId}`);
    }
    assertNoConflicts(claim, claims);
    claim.base = git(['rev-parse', '--verify', `${claim.base}^{commit}`]);
    const worktreePath = path.resolve(root, claim.worktree);
    if (existsSync(worktreePath)) throw new Error(`Worktree path already exists: ${worktreePath}`);
    mkdirSync(path.dirname(worktreePath), {recursive: true});
    git(['worktree', 'add', '-b', claim.branch, worktreePath, claim.base]);
    const claimsDir = path.join(worktreePath, claimDirectory);
    mkdirSync(claimsDir, {recursive: true});
    const claimFile = path.join(claimsDir, `${claim.taskId}.json`);
    writeFileSync(claimFile, `${JSON.stringify(claim, null, 2)}\n`);
    return {claim, claimFile};
}

function isAncestor(ancestor, descendant, cwd) {
    try {
        execFileSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], {
            cwd,
            stdio: 'ignore',
        });
        return true;
    } catch {
        return false;
    }
}

export function assertTaskCompletable(claim, {
    cwd = root,
    runPrepush = true,
} = {}) {
    const branch = git(['branch', '--show-current'], cwd);
    if (claim.branch !== branch) {
        throw new Error(
            `Task "${claim.taskId}" belongs to ${claim.branch}, but current branch is ${branch}.`,
        );
    }
    if (git(['status', '--porcelain'], cwd)) {
        throw new Error(
            `Task "${claim.taskId}" must have a clean worktree before completion. ` +
            'Commit all source and test changes first.',
        );
    }
    if (!isAncestor(claim.base, 'HEAD', cwd)) {
        throw new Error(`Task "${claim.taskId}" no longer contains its recorded base commit.`);
    }
    if (Number(git(['rev-list', '--count', `${claim.base}..HEAD`], cwd)) < 1) {
        throw new Error(`Task "${claim.taskId}" has no commits after its recorded base.`);
    }
    if (!isAncestor('master', 'HEAD', cwd)) {
        throw new Error(
            `Task "${claim.taskId}" is stale: merge or rebase the current master before completion.`,
        );
    }
    if (runPrepush) {
        const invocation = commandInvocation({
            executable: 'npm',
            args: ['run', 'check:prepush'],
        });
        execFileSync(invocation.executable, invocation.args, {
            cwd,
            stdio: 'inherit',
            windowsHide: true,
        });
    }
}

function completeTask(taskId) {
    const matches = readClaims().filter(claim => claim.taskId === taskId && claim.claimFile);
    if (matches.length !== 1) {
        throw new Error(`Expected one local worktree claim for "${taskId}", found ${matches.length}.`);
    }
    const claim = matches[0];
    const claimFile = claim.claimFile;
    const claimWorktree = path.resolve(path.dirname(claimFile), '..', '..', '..');
    assertTaskCompletable(claim, {cwd: claimWorktree});
    claim.status = 'completed';
    claim.completedAt = new Date().toISOString();
    delete claim.claimFile;
    delete claim.worktreeBranch;
    writeFileSync(claimFile, `${JSON.stringify(claim, null, 2)}\n`);
    return claim;
}

function printClaims(claims) {
    if (claims.length === 0) {
        console.log('No agent task claims found.');
        return;
    }
    console.log('Task claims:');
    for (const claim of claims) {
        const routes = claim.routeIds.join(',');
        console.log(`  ${claim.taskId} [${claim.status}] ${claim.branch} routes=${routes}`);
        console.log(`    worktree: ${claim.worktree}`);
        console.log(`    owns: ${claim.ownedPaths.join(', ')}`);
    }
}

function parseId(args) {
    const index = args.indexOf('--id');
    return index >= 0 ? args[index + 1] : null;
}

export function runAgentTaskCli(rawArgs = process.argv.slice(2)) {
    const [command, ...args] = rawArgs;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (command === 'plan' || command === 'create') {
        const options = parseCreateArgs(args);
        const claim = command === 'plan'
            ? buildClaim(options, manifest)
            : createTask(options, manifest).claim;
        if (command === 'plan') {
            const claims = readClaims();
            if (claims.some(existing => existing.taskId === claim.taskId)) {
                throw new Error(`Task claim already exists: ${claim.taskId}`);
            }
            assertNoConflicts(claim, claims);
        }
        if (command === 'plan') {
            console.log(JSON.stringify(claim, null, 2));
            console.log('\nDry run only. Use "npm run agent:task -- create ..." to create the worktree.');
        } else {
            console.log(`Created ${claim.branch} in ${claim.worktree}`);
            console.log(`Claim: ${path.join(claim.worktree, claimDirectory, `${claim.taskId}.json`)}`);
        }
    } else if (command === 'list') {
        printClaims(readClaims());
    } else if (command === 'check') {
        const claims = readClaims();
        claims.forEach(claim => validateClaim(claim, manifest));
        const taskIds = claims.map(claim => claim.taskId);
        const duplicateIds = [...new Set(
            taskIds.filter((taskId, index) => taskIds.indexOf(taskId) !== index),
        )];
        if (duplicateIds.length > 0) {
            throw new Error(`Task IDs are claimed by multiple branches: ${duplicateIds.join(', ')}`);
        }
        for (const claim of claims) assertNoConflicts(claim, claims);
        console.log(`Agent task claims are valid (${claims.length} claim(s), no active overlap).`);
        printClaims(claims);
    } else if (command === 'doctor') {
        const claims = readClaims();
        const active = claims.filter(claim =>
            claim.status === 'claimed' && !claim.released);
        const overlaps = active.flatMap(claim => findClaimOverlaps(claim, active));
        const released = claims.length - active.length;
        console.log(`Agent task doctor: ${active.length} active, ${released} completed/released.`);
        if (overlaps.length === 0) {
            console.log('No active claim overlaps.');
        } else {
            console.log('Active claim overlaps:');
            for (const overlap of overlaps) {
                console.log(`  ${overlap.taskId}: ${overlap.existingPath} overlaps ${overlap.ownedPath}`);
            }
        }
        console.log('Diagnostic only; create/check continue to enforce active ownership.');
    } else if (command === 'complete') {
        const taskId = parseId(args);
        if (!taskId) throw new Error('--id is required.');
        const claim = completeTask(taskId);
        console.log(`Completed task claim ${claim.taskId} at ${claim.completedAt}`);
    } else {
        throw new Error(
            'Usage: node scripts/agent-task.mjs plan|create|list|check|doctor|complete ...',
        );
    }
}
