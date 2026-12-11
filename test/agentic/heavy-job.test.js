/** @jest-environment node */

import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

import {
    acquireHeavyLease,
    heavyLeaseOwnerPath,
    refreshHeavyLease,
    releaseHeavyLease,
} from '../../scripts/heavy-job.js';

function temporaryRepository() {
    const cwd = mkdtempSync(path.join(tmpdir(), 'heavy-job-'));
    execFileSync('git', ['init', '--quiet'], {cwd});
    return cwd;
}

test('heavy validation leases are acquired and released exclusively', () => {
    const cwd = temporaryRepository();
    try {
        const first = acquireHeavyLease({cwd, stage: 'coverage'});
        expect(JSON.parse(readFileSync(heavyLeaseOwnerPath(cwd), 'utf8'))).toMatchObject({
            pid: process.pid,
            stage: 'coverage',
            token: first.token,
        });
        expect(refreshHeavyLease(first, cwd)).toBe(true);
        releaseHeavyLease(first, cwd);
        expect(() => readFileSync(heavyLeaseOwnerPath(cwd), 'utf8')).toThrow();
    } finally {
        rmSync(cwd, {recursive: true, force: true});
    }
});

test('a dead owner lease is replaced without waiting', () => {
    const cwd = temporaryRepository();
    try {
        const directory = path.dirname(heavyLeaseOwnerPath(cwd));
        mkdirSync(directory, {recursive: true});
        const owner = JSON.stringify({
            token: 'stale',
            pid: 999_999_999,
            cwd,
            stage: 'coverage',
            startedAt: Date.now(),
            heartbeatAt: Date.now(),
        });
        writeFileSync(heavyLeaseOwnerPath(cwd), `${owner}\n`);
        const lease = acquireHeavyLease({
            cwd,
            timeoutMs: 1,
            isAlive: () => false,
        });
        expect(lease.token).not.toBe('stale');
        releaseHeavyLease(lease, cwd);
    } finally {
        rmSync(cwd, {recursive: true, force: true});
    }
});
