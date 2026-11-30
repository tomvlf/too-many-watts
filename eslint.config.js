import globals from 'globals';

/**
 * Security-critical syntax is banned by lint, not only by prose. Direct HTML/XML DOM sinks must
 * stay behind the Trusted Types wrappers in src/html.js, dynamic code evaluation is banned
 * everywhere, and worker entry points must wrap their URL in trustedScriptURL. The same
 * boundary is guarded at source level by test/platform/html-sinks.test.js.
 */

// Direct DOM sinks, banned in application code; src/html.js is the only sanctioned sink module.
const domSinkSyntax = [
    {
        selector: 'MemberExpression[property.name="innerHTML"], MemberExpression[property.value="innerHTML"]',
        message: 'innerHTML is banned outside src/html.js; use setHTML/insertHTML (Trusted Types).',
    },
    {
        selector: 'MemberExpression[property.name="outerHTML"], MemberExpression[property.value="outerHTML"]',
        message: 'outerHTML is banned outside src/html.js; use setHTML/insertHTML (Trusted Types).',
    },
    {
        selector: 'MemberExpression[property.name="insertAdjacentHTML"], MemberExpression[property.value="insertAdjacentHTML"]',
        message: 'insertAdjacentHTML is banned outside src/html.js; use insertHTML (Trusted Types).',
    },
    {
        selector: 'MemberExpression[object.name="document"][property.name="write"], MemberExpression[object.name="document"][property.name="writeln"]',
        message: 'document.write/writeln is banned.',
    },
    {
        selector: 'NewExpression[callee.name="DOMParser"]',
        message: 'DOMParser is banned outside src/html.js; use parseXML from src/html.js.',
    },
    {
        selector: 'CallExpression[callee.property.name="parseFromString"], CallExpression[callee.property.value="parseFromString"]',
        message: 'parseFromString is banned outside src/html.js; use parseXML from src/html.js.',
    },
];

// Worker and service-worker entry points must pass a trustedScriptURL-wrapped URL.
const workerSyntax = [
    {
        selector: 'NewExpression[callee.name="Worker"]:not([arguments.0.callee.name="trustedScriptURL"]), NewExpression[callee.name="SharedWorker"]:not([arguments.0.callee.name="trustedScriptURL"])',
        message: 'Worker URLs must be wrapped in trustedScriptURL from src/html.js.',
    },
    {
        selector: 'CallExpression[callee.object.name="serviceWorker"][callee.property.name="register"]:not([arguments.0.callee.name="trustedScriptURL"])',
        message: 'serviceWorker.register must be called with trustedScriptURL from src/html.js.',
    },
];

const languageOptions = {
    ecmaVersion: 'latest',
    sourceType: 'module',
    globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.jest,
    },
};

const baseRules = {
    'no-unused-vars': 'off',
    'no-empty': 'off',
    'no-prototype-builtins': 'off',
    'no-undef': 'error',
    'no-unreachable': 'error',
    'no-dupe-keys': 'error',
    'no-redeclare': 'error',
    'valid-typeof': 'error',
    'no-constant-binary-expression': 'error',
    'no-self-assign': 'error',
};

export default [
    {
        ignores: [
            'dist/**',
            'coverage/**',
            'node_modules/**',
            '.parcel-cache/**',
            'brand-kit-production/**',
            'brand-kit-reference/**',
            'test-results/**',
            'playwright-report/**',
            'doc/**',
            // Vendored third-party code (patched Leaflet, see src/vendor/leaflet-src.js header):
            // lint rules for application code do not apply, the patch keeps it Trusted-Types-safe.
            'src/vendor/**',
        ],
    },
    {
        // Application code: DOM sinks, dynamic code and untrusted worker URLs are all banned.
        files: ['src/**/*.js'],
        languageOptions,
        rules: {
            ...baseRules,
            'no-eval': 'error',
            'no-new-func': 'error',
            'no-implied-eval': 'error',
            'no-restricted-syntax': ['error', ...domSinkSyntax, ...workerSyntax],
        },
    },
    {
        // Tests, build scripts and config run in Node/jsdom and may mount rendered fragments with
        // innerHTML, but dynamic code, document.write and untrusted worker URLs are still banned.
        files: ['test/**/*.js', 'scripts/**/*.js', 'scripts/**/*.mjs', '*.mjs', 'jest.config.js', 'eslint.config.js', 'playwright.config.js'],
        languageOptions,
        rules: {
            ...baseRules,
            'no-eval': 'error',
            'no-new-func': 'error',
            'no-implied-eval': 'error',
            'no-restricted-syntax': ['error',
                {
                    selector: 'MemberExpression[object.name="document"][property.name="write"], MemberExpression[object.name="document"][property.name="writeln"]',
                    message: 'document.write/writeln is banned.',
                },
                ...workerSyntax,
            ],
        },
    },
    {
        // src/html.js owns the Trusted Types policy and the only direct sink usage.
        files: ['src/html.js'],
        rules: {
            'no-eval': 'off',
            'no-new-func': 'off',
            'no-implied-eval': 'off',
            'no-restricted-syntax': 'off',
        },
    },
];
