/**
 * Proposal artifact for proposals/agentic-coding-review/.
 * Re-runnable from the repository root:
 *
 *   node proposals/agentic-coding-review/probe-module-map.mjs
 *
 * Prints a machine- and agent-readable map of src/: lines, fan-in (how many modules import it),
 * whether a same-named test exists under test/, and line/branch coverage when coverage/lcov.info
 * is present (run `npm run test:coverage` first). Exits non-zero on internal errors only; the
 * output is meant to be committed as a snapshot next to this script.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p, out);
        else out.push(p);
    }
    return out;
}

const srcFiles = walk(path.join(root, 'src')).filter(f => f.endsWith('.js'));
const testFiles = walk(path.join(root, 'test')).filter(f => f.endsWith('.test.js'));
const testNames = new Set(testFiles.map(t => path.basename(t, '.test.js')));

const importRe = /from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]/g;
const importers = new Map(srcFiles.map(f => [f, new Set()]));
for (const f of srcFiles) {
    const code = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = importRe.exec(code))) {
        const spec = m[1] || m[2];
        if (!spec.startsWith('.')) continue;
        let target = path.normalize(path.join(path.dirname(f), spec));
        if (!target.endsWith('.js')) target += '.js';
        if (importers.has(target)) importers.get(target).add(f);
    }
}

const coverage = new Map();
const lcovPath = path.join(root, 'coverage', 'lcov.info');
if (fs.existsSync(lcovPath)) {
    let cur = null;
    const data = new Map();
    for (const line of fs.readFileSync(lcovPath, 'utf8').split('\n')) {
        if (line.startsWith('SF:')) { cur = line.slice(3); data.set(cur, {}); }
        else if (line.startsWith('LF:')) data.get(cur).lf = +line.slice(3);
        else if (line.startsWith('LH:')) data.get(cur).lh = +line.slice(3);
        else if (line.startsWith('BRF:')) data.get(cur).brf = +line.slice(4);
        else if (line.startsWith('BRH:')) data.get(cur).brh = +line.slice(4);
    }
    for (const [f, v] of data) {
        if (!f.startsWith('src/')) continue;
        coverage.set(f, {
            lines: v.lf ? Math.round(100 * v.lh / v.lf) : 100,
            branches: v.brf ? Math.round(100 * v.brh / v.brf) : 100,
        });
    }
}

const rows = srcFiles.map(f => {
    const rel = path.relative(root, f);
    return {
        file: rel,
        lines: fs.readFileSync(f, 'utf8').split('\n').length,
        fanIn: importers.get(f).size,
        test: testNames.has(path.basename(f, '.js')) ? 'yes' : 'no',
        cov: coverage.get(rel) || null,
    };
});

const fmt = r => [
    String(r.lines).padStart(6) + 'L',
    ('fanIn=' + r.fanIn).padStart(9),
    ('test=' + r.test).padStart(8),
    r.cov ? (`cov=${r.cov.lines}%/${r.cov.branches}%`) : 'cov=n/a',
    r.file,
].join('  ');

console.log(`# module map — ${rows.length} src JS files, ${testFiles.length} test files, coverage: ${coverage.size ? 'loaded' : 'missing (run npm run test:coverage)'}`);
console.log('\n## highest fan-in (change with care)');
[...rows].sort((a, b) => b.fanIn - a.fanIn || b.lines - a.lines).slice(0, 15).forEach(r => console.log(fmt(r)));
console.log('\n## largest files');
[...rows].sort((a, b) => b.lines - a.lines).slice(0, 15).forEach(r => console.log(fmt(r)));
console.log('\n## no same-named test, >300 lines');
rows.filter(r => r.test === 'no' && r.lines > 300).sort((a, b) => b.lines - a.lines).forEach(r => console.log(fmt(r)));
console.log(`\n## no same-named test: ${rows.filter(r => r.test === 'no').length} of ${rows.length} files`);
if (coverage.size) {
    console.log('\n## lowest line coverage, >=100 coverable lines');
    rows.filter(r => r.cov && r.lines >= 100).sort((a, b) => a.cov.lines - b.cov.lines).slice(0, 15).forEach(r => console.log(fmt(r)));
}
console.log('\n## per-directory totals');
const dirs = new Map();
for (const r of rows) {
    const dir = path.dirname(r.file);
    const d = dirs.get(dir) || { files: 0, lines: 0, noTest: 0 };
    d.files++; d.lines += r.lines; if (r.test === 'no') d.noTest++;
    dirs.set(dir, d);
}
for (const [dir, d] of [...dirs.entries()].sort((a, b) => b[1].lines - a[1].lines)) {
    console.log(`${dir.padEnd(24)} ${String(d.files).padStart(3)} files  ${String(d.lines).padStart(6)}L  noTest=${d.noTest}`);
}
