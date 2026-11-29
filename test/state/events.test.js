/** @jest-environment node */
/**
 * Contract test for the xf event bus. Every event name passed as a string literal to
 * xf.dispatch/xf.sub/xf.reg in src/ must be registered in src/state/events.js (in one of the
 * event groups or in UNMIGRATED_EVENTS), and every dynamic template name must match a pattern in
 * DYNAMIC_EVENT_PATTERNS or be a single interpolated expression. DB_EVENTS.field('x') calls are
 * registered by construction. New event names must be added to src/state/events.js before use;
 * this test fails on unregistered names and on allowlist entries that are no longer used.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as registry from '../../src/state/events.js';

const SRC = join(process.cwd(), 'src');

function javascriptFiles(directory) {
    return readdirSync(directory).flatMap(name => {
        const path = join(directory, name);
        if (statSync(path).isDirectory()) return javascriptFiles(path);
        return name.endsWith('.js') ? [path] : [];
    });
}

const files = javascriptFiles(SRC);

const groupNames = new Set(
    Object.values(registry)
        .flatMap(group => Object.values(group))
        .filter(value => typeof value === 'string'),
);
const knownNames = new Set([...groupNames, ...registry.UNMIGRATED_EVENTS]);

// First argument of xf.dispatch/xf.sub/xf.reg: DB_EVENTS.field('x'), a quoted literal, or a
// template literal.
const callPattern = "xf\\.(?:dispatch|sub|reg)\\(\\s*(?:DB_EVENTS\\.field\\(\\s*'([^']+)'\\s*\\)|'([^']*)'|\"([^\"]*)\"|`([^`]*)`)";
const singleExpression = /^\$\{[^}]*\}$/;
const interpolation = /\$\{[^}]*\}/g;

function globToRegExp(glob) {
    return new RegExp('^' + glob.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*') + '$');
}
const dynamicPatterns = registry.DYNAMIC_EVENT_PATTERNS.map(globToRegExp);

function lineOf(code, index) {
    return code.slice(0, index).split('\n').length;
}

const unregistered = [];
const literalUses = new Map();
for (const file of files) {
    const rel = relative(process.cwd(), file);
    const code = readFileSync(file, 'utf8');
    const callRe = new RegExp(callPattern, 'g');
    let m;
    while ((m = callRe.exec(code))) {
        const at = `${rel}:${lineOf(code, m.index)}`;
        if (m[1] !== undefined) continue; // DB_EVENTS.field('x') is registered by construction
        const template = m[4];
        if (template !== undefined) {
            if (!template.includes('${')) {
                if (!literalUses.has(template)) literalUses.set(template, []);
                literalUses.get(template).push(at);
                if (!knownNames.has(template)) unregistered.push(`${at} unregistered event name '${template}'`);
            } else if (!singleExpression.test(template)) {
                const glob = template.replace(interpolation, '*');
                if (!dynamicPatterns.some(re => re.test(glob))) {
                    unregistered.push(`${at} unregistered dynamic event pattern '${template}'`);
                }
            }
        } else {
            const name = m[2] ?? m[3];
            if (!literalUses.has(name)) literalUses.set(name, []);
            literalUses.get(name).push(at);
            if (!knownNames.has(name)) unregistered.push(`${at} unregistered event name '${name}'`);
        }
    }
}

test('every event-name literal in src/ is registered in src/state/events.js', () => {
    expect(unregistered).toEqual([]);
});

test('every UNMIGRATED_EVENTS entry is still used in src/ (the allowlist only shrinks)', () => {
    const stale = registry.UNMIGRATED_EVENTS.filter(name => !literalUses.has(name));
    expect(stale).toEqual([]);
});

test('DB_EVENTS.field builds db: event names', () => {
    expect(registry.DB_EVENTS.field('page')).toBe('db:page');
});
