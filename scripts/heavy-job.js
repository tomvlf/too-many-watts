import {execFileSync} from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const heartbeatMs = 30_000;
const staleAfterMs = 15 * 60_000;

function sleep(milliseconds) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function processAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

export function commonGitDirectory(cwd = process.cwd()) {
    try {
        const output = execFileSync('git', ['rev-parse', '--git-common-dir'], {
            cwd,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        }).trim();
        return path.resolve(cwd, output);
    } catch {
        return cwd;
    }
}

export function heavyLeaseDirectory(cwd = process.cwd()) {
    return path.join(commonGitDirectory(cwd), '.too-many-watts-validation', 'heavy-job');
}

export function heavyLeaseOwnerPath(cwd = process.cwd()) {
    return path.join(heavyLeaseDirectory(cwd), 'owner.json');
}

function readLease(cwd) {
    try {
        return JSON.parse(readFileSync(heavyLeaseOwnerPath(cwd), 'utf8'));
    } catch {
        return null;
    }
}

export function activeLeaseMatchesToken(cwd, token) {
    if (!token) return false;
    const lease = readLease(cwd);
    return Boolean(lease
        && lease.token === token
        && processAlive(lease.pid));
}

function leaseIsStale(lease, now) {
    if (!lease) return true;
    if (!processAlive(lease.pid)) return true;
    const heartbeat = Number.isFinite(lease.heartbeatAt)
        ? lease.heartbeatAt
        : lease.startedAt;
    return Number.isFinite(heartbeat) && now - heartbeat > staleAfterMs;
}

function describeLease(lease) {
    if (!lease) return 'the previous owner left incomplete lease data';
    return `${lease.stage || 'heavy validation'} in ${lease.cwd || 'unknown worktree'} ` +
        `(pid ${lease.pid})`;
}

export function acquireHeavyLease({
    cwd = process.cwd(),
    stage = 'heavy validation',
    timeoutMs = 10 * 60_000,
    pollMs = 500,
    now = () => Date.now(),
    isAlive = processAlive,
    delay = sleep,
} = {}) {
    const directory = heavyLeaseDirectory(cwd);
    const ownerPath = heavyLeaseOwnerPath(cwd);
    const startedWaiting = now();
    const token = randomUUID();
    while (true) {
        mkdirSync(path.dirname(directory), {recursive: true});
        try {
            mkdirSync(directory);
            const lease = {
                token,
                pid: process.pid,
                cwd,
                stage,
                startedAt: now(),
                heartbeatAt: now(),
            };
            writeFileSync(ownerPath, `${JSON.stringify(lease, null, 2)}\n`, {flag: 'wx'});
            return lease;
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
        }

        const lease = readLease(cwd);
        const stale = !lease || !isAlive(lease.pid)
            || (Number.isFinite(lease.heartbeatAt)
                && now() - lease.heartbeatAt > staleAfterMs);
        if (stale) {
            rmSync(directory, {recursive: true, force: true});
            continue;
        }
        if (now() - startedWaiting >= timeoutMs) {
            throw new Error(`Timed out waiting for the heavy validation lease; ${describeLease(lease)} is active.`);
        }
        console.log(`[validation] Waiting for ${describeLease(lease)} ...`);
        delay(pollMs);
    }
}

export function refreshHeavyLease(lease, cwd = process.cwd()) {
    if (!lease || !existsSync(heavyLeaseDirectory(cwd))) return false;
    const owner = readLease(cwd);
    if (!owner || owner.token !== lease.token || owner.pid !== lease.pid) return false;
    owner.heartbeatAt = Date.now();
    const temporary = `${heavyLeaseOwnerPath(cwd)}.${lease.token}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(owner, null, 2)}\n`);
    renameSync(temporary, heavyLeaseOwnerPath(cwd));
    return true;
}

export function releaseHeavyLease(lease, cwd = process.cwd()) {
    if (!lease) return;
    const owner = readLease(cwd);
    if (owner?.token === lease.token && owner.pid === lease.pid) {
        rmSync(heavyLeaseDirectory(cwd), {recursive: true, force: true});
    }
}

export function startHeavyLeaseHeartbeat(lease, cwd = process.cwd()) {
    return setInterval(() => refreshHeavyLease(lease, cwd), heartbeatMs);
}

export {heartbeatMs, leaseIsStale, staleAfterMs};
