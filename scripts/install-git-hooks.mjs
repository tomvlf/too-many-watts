import { chmodSync, copyFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const hooksDirectory = path.resolve(root, execFileSync(
    'git', ['rev-parse', '--git-path', 'hooks'], {encoding: 'utf8'},
).trim());
mkdirSync(hooksDirectory, {recursive: true});
for (const name of ['pre-commit', 'pre-push']) {
    const source = path.join(root, '.githooks', name);
    const destination = path.join(hooksDirectory, name);
    copyFileSync(source, destination);
    chmodSync(destination, 0o755);
    console.log(`Installed ${name} hook at ${path.relative(root, destination)}.`);
}
