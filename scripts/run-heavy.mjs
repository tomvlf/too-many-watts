#!/usr/bin/env node

import {spawn} from 'node:child_process';
import path from 'node:path';

import {
    acquireHeavyLease,
    activeLeaseMatchesToken,
    releaseHeavyLease,
    startHeavyLeaseHeartbeat,
} from './heavy-job.js';

function childInvocation(rawArgs) {
    const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs;
    if (args.length === 0) throw new Error('A command is required after run-heavy.mjs --');
    const [command, ...commandArgs] = args;
    if (command === 'npm') {
        if (!process.env.npm_execpath) {
            throw new Error('Run package-manager commands through npm.');
        }
        const npmArgs = [...commandArgs];
        if (npmArgs[0] === 'run' && !npmArgs.includes('--')) {
            npmArgs.splice(2, 0, '--');
        }
        return {executable: process.execPath, args: [process.env.npm_execpath, ...npmArgs]};
    }
    if (command === 'npx') {
        if (!process.env.npm_execpath) {
            throw new Error('Run npx through npm.');
        }
        const cli = path.join(path.dirname(process.env.npm_execpath), 'npx-cli.js');
        return {executable: process.execPath, args: [cli, ...commandArgs]};
    }
    return {executable: command, args: commandArgs};
}

function run(rawArgs) {
    const invocation = childInvocation(rawArgs);
    const stage = rawArgs.filter(arg => arg !== '--').join(' ');
    const inherited = activeLeaseMatchesToken(
        process.cwd(),
        process.env.TMW_HEAVY_LEASE_TOKEN,
    );
    const lease = inherited ? null : acquireHeavyLease({stage});
    const heartbeat = lease ? startHeavyLeaseHeartbeat(lease) : null;
    const env = {
        ...process.env,
        ...(lease ? {TMW_HEAVY_LEASE_TOKEN: lease.token} : {}),
    };
    const child = spawn(invocation.executable, invocation.args, {
        env,
        stdio: 'inherit',
        windowsHide: true,
    });
    let terminating = null;
    for (const signal of ['SIGINT', 'SIGTERM']) {
        process.on(signal, () => {
            terminating = signal;
            child.kill(signal);
        });
    }
    child.on('error', error => {
        if (heartbeat) clearInterval(heartbeat);
        releaseHeavyLease(lease);
        throw error;
    });
    child.on('exit', (status, signal) => {
        if (heartbeat) clearInterval(heartbeat);
        releaseHeavyLease(lease);
        if (signal || terminating) {
            const terminal = signal || terminating;
            console.error(`[validation] ${stage}: ${terminal === 'SIGKILL' ? 'RESOURCE-KILLED' : 'INTERRUPTED'} (${terminal}).`);
            process.exitCode = 1;
            return;
        }
        process.exitCode = status === null ? 1 : status;
    });
}

run(process.argv.slice(2));
