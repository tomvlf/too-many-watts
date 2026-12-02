/**
 * Per-file coverage ratchet for the key modules listed in scripts/coverage-ratchet.json. Reads the
 * lcov report that jest --coverage writes to coverage/lcov.info, computes each file's line coverage
 * percentage, and fails when any listed file falls below its floor. Run npm run test:coverage
 * first; a missing report exits 2. Floors only go up: raise them when coverage improves.
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const root = process.cwd();
const lcovPath = resolve(root, 'coverage', 'lcov.info');
const ratchetPath = resolve(root, 'scripts', 'coverage-ratchet.json');

if(!existsSync(lcovPath)) {
    console.error(`No coverage report at ${lcovPath.replace(root + sep, '')} - run npm run test:coverage first.`);
    process.exit(2);
}

const floors = JSON.parse(readFileSync(ratchetPath, 'utf8')).floors;

/**
 * Parse an lcov report into a map of repo-relative file path to {lines, hits}. Only SF records
 * whose path is relative to the repository root are kept, matching how jest writes them.
 */
function parseLcov(text) {
    const files = new Map();
    let current = null;
    for(const line of text.split('\n')) {
        if(line.startsWith('SF:')) {
            const rootPath = root.replaceAll('\\', '/');
            const sourcePath = line.slice(3).replaceAll('\\', '/');
            const prefix = `${rootPath.replace(/\/$/, '')}/`;
            const path = sourcePath.toLowerCase().startsWith(prefix.toLowerCase())
                ? sourcePath.slice(prefix.length)
                : sourcePath.replace(/^\.\//, '');
            current = {lines: 0, hits: 0};
            files.set(path, current);
        } else if(line.startsWith('LF:') && current) {
            current.lines = Number(line.slice(3));
        } else if(line.startsWith('LH:') && current) {
            current.hits = Number(line.slice(3));
        } else if(line === 'end_of_record') {
            current = null;
        }
    }
    return files;
}

const covered = parseLcov(readFileSync(lcovPath, 'utf8'));

/** Whole-percent line coverage for a file; missing reports are distinct from real 100% coverage. */
function linePercent(entry) {
    if(!entry) return null;
    if(entry.lines === 0) return 100;
    return entry.hits * 100 / entry.lines;
}

const rows = [];
const failures = [];
for(const [file, floor] of Object.entries(floors)) {
    const percent = linePercent(covered.get(file));
    const status = percent === null ? 'MISSING' : percent >= floor ? 'ok' : 'BELOW FLOOR';
    rows.push({file, percent, floor, status});
    if(percent === null || percent < floor) failures.push(file);
}

const width = Math.max(...rows.map(row => row.file.length));
console.log('Per-file line-coverage ratchet (floors from scripts/coverage-ratchet.json):');
for(const row of rows) {
    const percent = row.percent === null ? 'missing' : `${row.percent.toFixed(2)}%`;
    console.log(`  ${row.file.padEnd(width)}  ${percent.padStart(7)}  floor ${String(row.floor).padStart(3)}%  ${row.status}`);
}

if(failures.length) {
    console.error(`\nCoverage ratchet failed for ${failures.length} file(s): ${failures.join(', ')}`);
    console.error('Add tests or raise coverage; do not lower the floors in scripts/coverage-ratchet.json.');
    process.exit(1);
}
console.log('\nCoverage ratchet passed.');
