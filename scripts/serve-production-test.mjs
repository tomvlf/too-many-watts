import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const root = resolve(process.cwd(), 'dist');
const port = Number(process.argv[2] || 4175);
const contentTypes = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.woff2': 'font/woff2',
};

const fileInRoot = pathname => {
    let decoded;
    try { decoded = decodeURIComponent(pathname); }
    catch { return null; }
    const path = resolve(root, `.${decoded}`);
    return path === root || path.startsWith(`${root}${sep}`) ? path : null;
};

const server = createServer(async (request, response) => {
    if(!['GET', 'HEAD'].includes(request.method)) {
        response.writeHead(405).end();
        return;
    }
    const pathname = new URL(request.url, `http://127.0.0.1:${port}`).pathname;
    let path = fileInRoot(pathname);
    if(!path) {
        response.writeHead(403).end();
        return;
    }
    if(pathname.endsWith('/')) path = resolve(path, 'index.html');
    let info;
    try {
        info = await stat(path);
    } catch {
        path = resolve(root, 'index.html');
        try { info = await stat(path); }
        catch {
            response.writeHead(404).end();
            return;
        }
    }
    if(!info.isFile()) {
        response.writeHead(404).end();
        return;
    }
    response.writeHead(200, {
        'Content-Type': contentTypes[extname(path)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
    });
    if(request.method === 'HEAD') {
        response.end();
        return;
    }
    createReadStream(path).pipe(response);
});

server.listen(port, '127.0.0.1', () => {
    console.log(`Production test server listening on http://127.0.0.1:${port}`);
});

