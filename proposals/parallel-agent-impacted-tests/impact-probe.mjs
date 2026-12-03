import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifestPath = path.join(root, '.github', 'agents', 'routing.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const samples = [
    'test/views/segments.test.js',
    'src/views/segments.js',
    'src/platform/ui.js',
];

function walk(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const fullPath = path.join(directory, entry.name);
        return entry.isDirectory() ? walk(fullPath) : [fullPath];
    });
}

function relative(filePath) {
    return path.relative(root, filePath).split(path.sep).join('/');
}

function pathMatches(file, routePath) {
    return routePath.endsWith('/') ? file.startsWith(routePath) : file === routePath;
}

function routeMatches(file) {
    return manifest.routes
        .filter(route => (route.tests || []).length > 0)
        .filter(route => (route.paths || []).some(routePath => pathMatches(file, routePath)))
        .map(route => route.id);
}

function relatedTests(file) {
    const result = spawnSync(
        process.execPath,
        [
            path.join(root, 'node_modules', 'jest', 'bin', 'jest.js'),
            '--listTests',
            '--findRelatedTests',
            file,
        ],
        { cwd: root, encoding: 'utf8' },
    );
    if (result.status !== 0) {
        throw new Error(result.stderr || result.stdout || `Jest failed for ${file}`);
    }
    return `${result.stdout}\n${result.stderr}`
        .split(/\r?\n/)
        .filter(line => /(?:^|[/\\])test[/\\].+\.test\.js$/.test(line.trim()))
        .map(line => relative(path.resolve(line.trim())))
        .filter((test, index, all) => all.indexOf(test) === index)
        .sort();
}

const sourceFiles = walk(path.join(root, 'src'))
    .map(relative)
    .filter(file => file.endsWith('.js') && !file.startsWith('src/vendor/'));
const routeMapped = sourceFiles.filter(file => routeMatches(file).length > 0);

const sampleResults = samples.map(file => {
    const tests = relatedTests(file);
    return {
        file,
        routeMatches: routeMatches(file),
        relatedTestCount: tests.length,
        relatedTests: tests,
    };
});

console.log(JSON.stringify({
    routeCoverage: {
        sourceJavaScriptFiles: sourceFiles.length,
        mapped: routeMapped.length,
        unmapped: sourceFiles.length - routeMapped.length,
    },
    samples: sampleResults,
}, null, 2));
