import { execFileSync } from 'node:child_process';
import { readClaims, scopesOverlap } from './agent-task.js';
import { normalizePath } from './affected-checks.js';

const root = process.cwd();
const protectedBranches = new Set(['master', 'main']);

function claimFile(taskId) {
    return `.github/agent-work/claims/${taskId}.json`;
}

export function pathCoveredByClaim(file, claim) {
    const normalized = normalizePath(file);
    if (normalized === claimFile(claim.taskId)) return true;
    return claim.ownedPaths.some(scope => scopesOverlap(file, scope));
}

export function validateVisualSnapshots(files) {
    const snapshots = files.filter(file =>
        /^test\/e2e\/.*snapshots\/.*\.png$/i.test(normalizePath(file)));
    if (snapshots.length === 0) return;
    const sourceFiles = files.filter(file =>
        /^src\/.*\.(?:css|html|js|mjs)$/i.test(normalizePath(file)));
    if (sourceFiles.length === 0) {
        throw new Error(
            'Visual snapshot updates require a staged src/ UI change in the same commit.',
        );
    }
}

export function validateCommitScope({
    branch,
    files,
    claims,
    mergeInProgress = false,
    allowCompletedSource = false,
}) {
    if (mergeInProgress) return;
    if (protectedBranches.has(branch)) {
        throw new Error(`Direct commits to ${branch} are blocked; commit on a task branch first.`);
    }
    const matching = claims.filter(claim => claim.branch === branch);
    if (matching.length !== 1) {
        throw new Error(
            `Expected one task claim for branch "${branch}", found ${matching.length}. ` +
            'Create the task with npm run agent:task -- create.',
        );
    }
    const claim = matching[0];
    if (!['claimed', 'completed'].includes(claim.status)) {
        throw new Error(`Task claim "${claim.taskId}" has invalid status "${claim.status}".`);
    }
    validateVisualSnapshots(files);
    const outside = files.filter(file => !pathCoveredByClaim(file, claim));
    if (outside.length > 0) {
        throw new Error(
            `Task "${claim.taskId}" does not own staged paths: ${outside.join(', ')}`,
        );
    }
    if (claim.status === 'completed' && !allowCompletedSource) {
        const expected = claimFile(claim.taskId);
        const unexpected = files.filter(file => normalizePath(file) !== expected);
        if (unexpected.length > 0) {
            throw new Error(
                `Completed task "${claim.taskId}" may only commit its completion claim: ` +
                unexpected.join(', '),
            );
        }
    }
}

export function stagedFiles(cwd = root) {
    return execFileSync('git', [
        'diff', '--cached', '--name-only', '--diff-filter=ACMR',
    ], {cwd, encoding: 'utf8'})
        .split(/\r?\n/)
        .map(normalizePath)
        .filter(Boolean)
        .sort();
}

export function changedFilesFrom(base, cwd = root) {
    return execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], {
        cwd,
        encoding: 'utf8',
    }).split(/\r?\n/)
        .map(normalizePath)
        .filter(Boolean)
        .sort();
}

function mergeInProgress(cwd = root) {
    try {
        execFileSync('git', ['rev-parse', '--verify', '-q', 'MERGE_HEAD'], {
            cwd,
            stdio: 'ignore',
        });
        return true;
    } catch {
        return false;
    }
}

export function runAgentGuardCli(rawArgs = process.argv.slice(2)) {
    const baseIndex = rawArgs.indexOf('--base');
    const base = baseIndex >= 0 ? rawArgs[baseIndex + 1] : null;
    const branch = process.env.GITHUB_HEAD_REF || execFileSync('git', ['branch', '--show-current'], {
        cwd: root,
        encoding: 'utf8',
    }).trim();
    const files = base ? changedFilesFrom(base, root) : stagedFiles(root);
    if (files.length === 0) return;
    validateCommitScope({
        branch,
        files,
        claims: readClaims(root),
        mergeInProgress: !base && mergeInProgress(root),
        allowCompletedSource: Boolean(base),
    });
    console.log(`${base ? 'Integration' : 'Commit'} scope is valid (${files.length} changed file(s)).`);
}
