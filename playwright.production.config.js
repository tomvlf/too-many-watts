import { defineConfig, devices } from '@playwright/test';
import {createHash} from 'node:crypto';

const worktreePort = 5200 + createHash('sha256').update(process.cwd()).digest().readUInt16BE(0) % 1000;
const requestedPort = Number.parseInt(process.env.TMW_PWA_PLAYWRIGHT_PORT || '', 10);
const port = Number.isInteger(requestedPort) ? requestedPort : worktreePort;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
    testDir: './test/e2e-pwa',
    fullyParallel: false,
    retries: 0,
    workers: 1,
    reporter: [['list']],
    use: {
        baseURL,
        serviceWorkers: 'allow',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [{
        name: 'chromium-production',
        use: {...devices['Desktop Chrome']},
    }],
    webServer: {
        command: `npm run build && node scripts/serve-production-test.mjs ${port}`,
        url: baseURL,
        reuseExistingServer: false,
        timeout: 180_000,
    },
});

