import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = 'dist';

function files(directory) {
    return readdirSync(directory).flatMap(name => {
        const path = join(directory, name);
        return statSync(path).isDirectory() ? files(path) : [path];
    });
}

const allowed = /\.(?:html|js|css|png|jpe?g|webp|svg|webmanifest)$/i;

// The lazy Leaflet chunk (~160 kB) is only needed when interactive maps are enabled; precaching it
// would download it for every visitor at service-worker install, so it stays runtime-fetched.
const runtimeOnly = /^\/?leaflet[^/]*\.(?:js|css)$/i;
const assets = ['/', '/mobile', '/offline-assets.json'];
for(const path of files(root)) {
    if(!allowed.test(path)) continue;
    const url = `/${relative(root, path).split(sep).join('/')}`;
    if(runtimeOnly.test(url)) continue;
    assets.push(url);
}

writeFileSync(join(root, 'offline-assets.json'), `${JSON.stringify({cacheName: 'too-many-watts-shell-v4', assets}, null, 2)}\n`);
