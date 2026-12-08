#!/usr/bin/env node
/*
 * Serves the repository root over HTTP so the mockup pages can be previewed in
 * a browser (the app CSS references background images, which file:// blocks
 * via CORS). Serves every file with a correct content type and forbids nothing
 * inside the repository; bind 0.0.0.0 so code-server's port proxy reaches it.
 *
 *   node proposals/activity-detail-redesign/mockups/serve.mjs [port]
 *
 * Then open, next to your editor URL:
 *   /proxy/<port>/proposals/activity-detail-redesign/mockups/index.html
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { dirname, join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = joinPath(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const port = Number(process.argv[2]) || 4173;

const TYPES = {'.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript',
    '.mjs': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json', '.json': 'application/json'};

createServer(async (request, response) => {
    try {
        const requested = decodeURIComponent((request.url || '').split('?')[0]);
        const file = normalize(join(repoRoot, requested.replace(/^\/+/, '')));
        if(!file.startsWith(repoRoot)) throw new Error('outside repository');
        const body = await readFile(file);
        response.writeHead(200, {'content-type': TYPES[extname(file)] || 'application/octet-stream'});
        response.end(body);
    } catch {
        response.writeHead(404, {'content-type': 'text/plain'});
        response.end('not found');
    }
}).listen(port, '0.0.0.0', () => {
    console.log(`Serving ${repoRoot} on http://0.0.0.0:${port}`);
    console.log(`Mockups: /proposals/activity-detail-redesign/mockups/index.html`);
});
