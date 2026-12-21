'use strict';

// ESLint flat config (dev-only).
//   npm run lint         -> tests/ and config files (must stay clean)
//   npm run lint:module  -> the runtime module scripts (gate from Phase 1A)

const js = require('@eslint/js');
const globals = require('globals');
const noUnsanitized = require('eslint-plugin-no-unsanitized');

module.exports = [
    {
        ignores: [
            'node_modules/',
            'vendor/',
            'scripts/echarts-*.min.js',
            'scripts/delphi.js',
            'scripts/delphi2.js',
            'tests/oracle/**',
        ],
    },

    js.configs.recommended,
    noUnsanitized.configs.recommended,

    // Runtime module: classic browser scripts loaded by REDCap pages.
    {
        files: ['scripts/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                $: 'readonly',
                jQuery: 'readonly',
                echarts: 'readonly',
                REDCapDelphi: 'writable',
                REDCapDelphiClass: 'readonly',
            },
        },
        rules: {
            // Top-level declarations in a classic script are its public interface
            // (REDCapDelphiClass is declared in one file and used by the next).
            'no-unused-vars': ['error', { vars: 'local' }],
        },
    },
    {
        // The file that declares REDCapDelphiClass must not also see it as a predefined global.
        files: ['scripts/REDCapDelphi_Class_*.js'],
        languageOptions: {
            globals: { REDCapDelphiClass: 'off' },
        },
    },

    // Dev tooling: tests and config files run under Node (CommonJS by default).
    {
        files: ['tests/**/*.js', '*.config.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'commonjs',
            globals: { ...globals.node },
        },
    },
    {
        // Test code that also runs inside a real browser page (UMD signature()
        // shared with the oracle capture, and the DevTools fallback snippet).
        files: ['tests/js/helpers/signature.js', 'tests/capture/console-snippet.js'],
        languageOptions: {
            globals: { ...globals.browser },
        },
    },
    {
        files: ['**/*.mjs'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: { ...globals.node },
        },
    },
];
