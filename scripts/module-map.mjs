/**
 * Module map for src/ — implements proposal P3 (proposals/agentic-coding-review/README.md).
 *
 * Walks src/** /*.js and prints a markdown report: per file lines, fan-in (how many src modules
 * import it), whether a same-named test exists under test/, and line/branch coverage from
 * coverage/lcov.info when that file has a parseable record. When lcov yields zero src files the
 * report says coverage is unavailable instead of crashing. Summary sections: highest fan-in,
 * largest files, files >300 lines without a same-named test, lowest coverage (>=100 coverable
 * lines), and per-directory totals.
 *
 * Drift check: every top-level src/ directory that contains JS modules must be mentioned in
 * AGENTS.md as `src/<dir>/`; the script exits 1 listing any missing directory.
 *
 * Usage from the repository root (only node:fs and node:path are used):
 *
 *   node scripts/module-map.mjs               print the report to stdout
 *   node scripts/module-map.mjs --update-doc  write the report to doc/module-map.md
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const updateDoc = process.argv.includes('--update-doc');
const srcDir = path.join(root, 'src');
const testDir = path.join(root, 'test');

/** Recursively collect all files under dir. */
function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p, out);
        else out.push(p);
    }
    return out;
}

/** Count lines the way editors do: a trailing newline does not add an empty line. */
function countLines(text) {
    if (text.length === 0) return 0;
    return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

/** Percentage hit/found, or null when there is nothing coverable. */
function pct(hit, found) {
    if (!Number.isFinite(hit) || !Number.isFinite(found) || found <= 0) return null;
    return Math.round((100 * hit) / found);
}

/** Render a markdown table; aligns is 'l' or 'r' per column. */
function mdTable(headers, aligns, cells) {
    const lines = [
        `| ${headers.join(' | ')} |`,
        `|${aligns.map(a => (a === 'r' ? ' ---:' : ' ---')).join('|')}|`,
    ];
    for (const row of cells) lines.push(`| ${row.join(' | ')} |`);
    return lines;
}

const srcFiles = walk(srcDir).filter(f => f.endsWith('.js')).sort();
const srcSet = new Set(srcFiles);
const testFiles = fs.existsSync(testDir) ? walk(testDir).filter(f => f.endsWith('.test.js')) : [];
const testNames = new Set(testFiles.map(t => path.basename(t, '.test.js')));

// Fan-in: which src modules import which. Matches `from '...'`, bare `import '...'` and dynamic
// `import('...')`; only relative specifiers resolving to a src JS file count as an import.
const importRe = /from\s+['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]/g;
const importers = new Map(srcFiles.map(f => [f, new Set()]));
for (const f of srcFiles) {
    const code = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = importRe.exec(code))) {
        const spec = m[1] || m[2] || m[3];
        if (!spec || !spec.startsWith('.')) continue;
        const base = path.normalize(path.join(path.dirname(f), spec));
        const target = [base, `${base}.js`, path.join(base, 'index.js')].find(c => srcSet.has(c));
        if (target) importers.get(target).add(f);
    }
}

/** Parse coverage/lcov.info into a map of repo-relative src path -> raw lcov counters. */
function loadCoverage() {
    const lcovPath = path.join(root, 'coverage', 'lcov.info');
    if (!fs.existsSync(lcovPath)) {
        return { map: new Map(), available: false, reason: 'coverage/lcov.info not found; run npm run test:coverage first' };
    }
    const records = new Map();
    let cur = null;
    for (const line of fs.readFileSync(lcovPath, 'utf8').split('\n')) {
        if (line.startsWith('SF:')) {
            cur = line.slice(3).trim();
            records.set(cur, {});
        } else if (cur === null) {
            continue;
        } else if (line.startsWith('LF:')) {
            records.get(cur).lf = Number(line.slice(3));
        } else if (line.startsWith('LH:')) {
            records.get(cur).lh = Number(line.slice(3));
        } else if (line.startsWith('BRF:')) {
            records.get(cur).brf = Number(line.slice(4));
        } else if (line.startsWith('BRH:')) {
            records.get(cur).brh = Number(line.slice(4));
        }
    }
    const map = new Map();
    for (const [file, v] of records) {
        const rel = (path.isAbsolute(file) ? path.relative(root, file) : file).split(path.sep).join('/');
        if (rel.startsWith('src/')) map.set(rel, v);
    }
    if (map.size === 0) {
        return { map, available: false, reason: 'coverage/lcov.info has no src/ records; run npm run test:coverage first' };
    }
    return { map, available: true, reason: '' };
}

const coverage = loadCoverage();

const rows = srcFiles.map(f => {
    const rel = path.relative(root, f).split(path.sep).join('/');
    const cov = coverage.map.get(rel) || null;
    return {
        file: rel,
        lines: countLines(fs.readFileSync(f, 'utf8')),
        fanIn: importers.get(f).size,
        hasTest: testNames.has(path.basename(f, '.js')),
        linePct: cov ? pct(cov.lh, cov.lf) : null,
        branchPct: cov ? pct(cov.brh, cov.brf) : null,
        coverable: cov && Number.isFinite(cov.lf) ? cov.lf : 0,
    };
});

const testCell = r => (r.hasTest ? 'yes' : 'no');
const lineCell = r => (r.linePct === null ? 'n/a' : `${r.linePct}%`);
const branchCell = r => (r.branchPct === null ? 'n/a' : `${r.branchPct}%`);

const report = [];
report.push('# Module Map');
report.push('');
report.push(`Generated by scripts/module-map.mjs on ${new Date().toISOString()}; rerun with: node scripts/module-map.mjs --update-doc`);
report.push('');
const coverageNote = coverage.available
    ? `loaded from coverage/lcov.info (${coverage.map.size} src files)`
    : `unavailable: ${coverage.reason}`;
report.push(`${rows.length} src JS modules, ${testFiles.length} test files under test/. Coverage ${coverageNote}.`);
report.push('');

report.push('## All modules');
report.push('');
report.push(...mdTable(
    ['File', 'Lines', 'Fan-in', 'Same-named test', 'Line cov', 'Branch cov'],
    ['l', 'r', 'r', 'l', 'r', 'r'],
    rows.map(r => [r.file, String(r.lines), String(r.fanIn), testCell(r), lineCell(r), branchCell(r)]),
));

report.push('');
report.push('## Highest fan-in (change with care)');
report.push('');
const topFanIn = [...rows]
    .sort((a, b) => b.fanIn - a.fanIn || b.lines - a.lines || a.file.localeCompare(b.file))
    .slice(0, 15);
report.push(...mdTable(
    ['File', 'Fan-in', 'Lines', 'Same-named test', 'Line cov'],
    ['l', 'r', 'r', 'l', 'r'],
    topFanIn.map(r => [r.file, String(r.fanIn), String(r.lines), testCell(r), lineCell(r)]),
));

report.push('');
report.push('## Largest files');
report.push('');
const topLines = [...rows]
    .sort((a, b) => b.lines - a.lines || a.file.localeCompare(b.file))
    .slice(0, 15);
report.push(...mdTable(
    ['File', 'Lines', 'Fan-in', 'Same-named test', 'Line cov'],
    ['l', 'r', 'r', 'l', 'r'],
    topLines.map(r => [r.file, String(r.lines), String(r.fanIn), testCell(r), lineCell(r)]),
));

report.push('');
report.push('## Files over 300 lines without a same-named test');
report.push('');
const bigNoTest = rows
    .filter(r => !r.hasTest && r.lines > 300)
    .sort((a, b) => b.lines - a.lines || a.file.localeCompare(b.file));
if (bigNoTest.length === 0) {
    report.push('None.');
} else {
    report.push(...mdTable(
        ['File', 'Lines', 'Fan-in', 'Line cov'],
        ['l', 'r', 'r', 'r'],
        bigNoTest.map(r => [r.file, String(r.lines), String(r.fanIn), lineCell(r)]),
    ));
}

report.push('');
report.push('## Lowest line coverage (>= 100 coverable lines)');
report.push('');
if (!coverage.available) {
    report.push(`Coverage unavailable: ${coverage.reason}.`);
} else {
    const lowCov = rows
        .filter(r => r.linePct !== null && r.coverable >= 100)
        .sort((a, b) => a.linePct - b.linePct || b.coverable - a.coverable || a.file.localeCompare(b.file))
        .slice(0, 15);
    if (lowCov.length === 0) {
        report.push('No src file has >= 100 coverable lines.');
    } else {
        report.push(...mdTable(
            ['File', 'Line cov', 'Branch cov', 'Coverable lines', 'Lines', 'Fan-in'],
            ['l', 'r', 'r', 'r', 'r', 'r'],
            lowCov.map(r => [r.file, lineCell(r), branchCell(r), String(r.coverable), String(r.lines), String(r.fanIn)]),
        ));
    }
}

report.push('');
report.push('## Per-directory totals');
report.push('');
const dirTotals = new Map();
for (const r of rows) {
    const dir = r.file.split('/').slice(0, -1).join('/');
    const d = dirTotals.get(dir) || { files: 0, lines: 0, fanIn: 0, noTest: 0 };
    d.files += 1;
    d.lines += r.lines;
    d.fanIn += r.fanIn;
    if (!r.hasTest) d.noTest += 1;
    dirTotals.set(dir, d);
}
report.push(...mdTable(
    ['Directory', 'Files', 'Lines', 'Fan-in', 'No same-named test'],
    ['l', 'r', 'r', 'r', 'r'],
    [...dirTotals.entries()]
        .sort((a, b) => b[1].lines - a[1].lines || a[0].localeCompare(b[0]))
        .map(([dir, d]) => [dir, String(d.files), String(d.lines), String(d.fanIn), String(d.noTest)]),
));

report.push('');
report.push('## AGENTS.md drift check');
report.push('');
report.push('Every top-level `src/` directory that contains JS modules must be mentioned in AGENTS.md as `src/<dir>/` (Fast Repository Routing).');
report.push('');
const agentsText = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
const srcTopDirs = fs.readdirSync(srcDir, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(e => e.name)
    .sort();
const jsTopDirs = new Set();
for (const r of rows) {
    const parts = r.file.split('/');
    if (parts.length > 2) jsTopDirs.add(parts[1]);
}
const missing = [];
for (const name of srcTopDirs) {
    if (!jsTopDirs.has(name)) {
        report.push(`- src/${name}/ — skipped (no .js modules, static assets only)`);
        continue;
    }
    if (agentsText.includes(`src/${name}/`)) {
        report.push(`- src/${name}/ — ok`);
    } else {
        missing.push(name);
        report.push(`- src/${name}/ — MISSING from AGENTS.md`);
    }
}

const text = `${report.join('\n')}\n`;
if (updateDoc) {
    const docDir = path.join(root, 'doc');
    fs.mkdirSync(docDir, { recursive: true });
    fs.writeFileSync(path.join(docDir, 'module-map.md'), text);
    console.log(`Wrote doc/module-map.md (${rows.length} src modules, ${missing.length} drift finding(s), coverage ${coverage.available ? 'loaded' : 'unavailable'})`);
} else {
    process.stdout.write(text);
}
if (missing.length > 0) {
    console.error(`AGENTS.md drift check failed; missing: ${missing.map(d => `src/${d}/`).join(', ')}`);
    process.exit(1);
}
