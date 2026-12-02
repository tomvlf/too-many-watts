/** @jest-environment node */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = path.resolve('scripts/check-coverage-ratchet.mjs');

function runRatchet(lcov) {
    const workspace = mkdtempSync(path.join(tmpdir(), 'too-many-watts-ratchet-'));
    mkdirSync(path.join(workspace, 'coverage'));
    mkdirSync(path.join(workspace, 'scripts'));
    writeFileSync(path.join(workspace, 'coverage/lcov.info'), lcov);
    writeFileSync(path.join(workspace, 'scripts/coverage-ratchet.json'), JSON.stringify({
        floors: {'src/platform/ui.js': 80},
    }));
    try {
        return {status: 0, output: execFileSync(process.execPath, [script],
            {cwd: workspace, encoding: 'utf8', stdio: 'pipe'})};
    } catch(error) {
        return {status: error.status, output: `${error.stdout ?? ''}${error.stderr ?? ''}`};
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

test('normalizes Windows LCOV separators before enforcing a floor', () => {
    const result = runRatchet('SF:src\\platform\\ui.js\nLF:4\nLH:3\nend_of_record\n');
    expect(result.status).toBe(1);
    expect(result.output).toContain('75.00%  floor  80%  BELOW FLOOR');
});

test('fails when a configured file is absent from the coverage report', () => {
    const result = runRatchet('SF:src/platform/start.js\nLF:4\nLH:4\nend_of_record\n');
    expect(result.status).toBe(1);
    expect(result.output).toContain('missing  floor  80%  MISSING');
});
