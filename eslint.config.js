import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', '.vercel/'] },
  js.configs.recommended,
  {
    files: ['home/**/*.js', 'shared/**/*.js', 'games/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    // The rules must stay free of browser code so they can be tested in Node.
    files: ['games/*/engine.js', 'games/registry.js'],
    languageOptions: { globals: globals['shared-node-browser'] },
    rules: { 'no-restricted-globals': ['error', 'document', 'window', 'localStorage'] },
  },
  {
    files: ['scripts/**/*.js', 'tests/**/*.js', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
  {
    rules: {
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
];
