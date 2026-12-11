import { defineConfig, devices } from '@playwright/test';
import {createHash} from 'node:crypto';

const worktreePort = 4200 + createHash('sha256').update(process.cwd()).digest().readUInt16BE(0) % 1000;
const requestedPort = Number.parseInt(process.env.TMW_PLAYWRIGHT_PORT || '', 10);
const port = Number.isInteger(requestedPort) ? requestedPort : worktreePort;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
    testDir: './test/e2e',
    fullyParallel: false,
    forbidOnly: Boolean(process.env.CI),
    retries: process.env.CI ? 1 : 0,
    // The visual matrix is the slow, shared-resource baseline suite. Keep local runs on the
    // same single-worker schedule as CI so it does not starve critical browser journeys.
    workers: 1,
    reporter: process.env.CI ? [['github'], ['html', {open: 'never'}]] : [['list']],
    use: {
        baseURL,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [
        {
            name: 'chromium',
            use: {...devices['Desktop Chrome']},
        },
    ],
    webServer: {
        command: `npm start -- --port ${port}`,
        url: baseURL,
        reuseExistingServer: false,
        timeout: 120_000,
    },
});
