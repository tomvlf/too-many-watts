import { rmSync } from 'node:fs';

// Retries keep the clean step from failing with ENOTEMPTY on Windows when a dev server or
// antivirus briefly holds a file in dist while it is being removed.
rmSync('dist', {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
