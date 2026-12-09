import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './test/e2e-pwa',
    fullyParallel: false,
    retries: 0,
    workers: 1,
    reporter: [['list']],
    use: {
        baseURL: 'http://127.0.0.1:4175',
        serviceWorkers: 'allow',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [{
        name: 'chromium-production',
        use: {...devices['Desktop Chrome']},
    }],
    webServer: {
        command: 'npm run build && node scripts/serve-production-test.mjs 4175',
        url: 'http://127.0.0.1:4175',
        reuseExistingServer: false,
        timeout: 180_000,
    },
});

