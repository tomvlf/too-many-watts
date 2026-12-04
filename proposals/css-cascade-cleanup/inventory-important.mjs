#!/usr/bin/env node
/**
 * Inventory of every `!important` declaration in the app stylesheets.
 *
 * Re-runnable from the repo root:
 *
 *     node proposals/css-cascade-cleanup/inventory-important.mjs
 *
 * Prints one line per declaration as `file:line  selector { property: value !important }`
 * and exits 1 when the total is non-zero, so it can double as a ratchet once the
 * cleanup lands. Exits 0 with a summary when no `!important` remains.
 */
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = ['base.css', 'platform.css', 'cyberpunk.css', 'schemes.css'];

let total = 0;

for (const file of files) {
    const path = join(root, 'src', 'css', file);
    const lines = readFileSync(path, 'utf8').split(/\r?\n/);
    lines.forEach((line, index) => {
        const matches = line.matchAll(/([a-z-]+)\s*:\s*([^;]+?)\s*!important/gi);
        for (const match of matches) {
            const selector = line.replace(/\{[^}]*$/, '').trim() || '(inline)';
            console.log(`${file}:${index + 1}  ${selector} { ${match[1]}: ${match[2]} !important }`);
            total += 1;
        }
    });
}

console.log(`\nTotal !important declarations: ${total}`);
process.exit(total === 0 ? 0 : 1);
