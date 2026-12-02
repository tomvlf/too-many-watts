import { chmodSync, copyFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const hooksDirectory = path.resolve(root, execFileSync(
    'git', ['rev-parse', '--git-path', 'hooks'], {encoding: 'utf8'},
).trim());
const source = path.join(root, '.githooks', 'pre-push');
const destination = path.join(hooksDirectory, 'pre-push');

mkdirSync(hooksDirectory, {recursive: true});
copyFileSync(source, destination);
chmodSync(destination, 0o755);
console.log(`Installed pre-push hook at ${path.relative(root, destination)}.`);
