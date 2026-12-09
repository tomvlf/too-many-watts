/**
 * Configures Jest, the program that runs automated checks. jsdom imitates a browser page without
 * opening a real window; shared setup supplies missing browser features. Babel translates
 * JavaScript imports for the test runner. The retired top-level server directory is excluded, but
 * current browser-only tests in test/server still run.
 */

export default {
    testEnvironment: 'jsdom',
    testPathIgnorePatterns: ['/node_modules/', '<rootDir>/server/',
        '<rootDir>/test/e2e/', '<rootDir>/test/e2e-pwa/'],
    globalSetup: '<rootDir>/test/jest-global-setup.js',
    setupFiles: ['<rootDir>/test/jest-setup.js'],
    coverageThreshold: {
        global: {
            statements: 68,
            branches: 68,
            functions: 65,
            lines: 69,
        },
    },
    transform: {
        '^.+\\.js$': 'babel-jest',
    },
    moduleNameMapper: {
        // Stylesheets (for example the lazily imported leaflet.css) are build-time only in tests.
        '\\.css$': '<rootDir>/test/css-stub.js',
    },
};
