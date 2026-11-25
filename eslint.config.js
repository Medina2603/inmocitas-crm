/**
 * ESLint (flat config). Prettier se encarga del formato; ESLint de los errores.
 */
const js = require('@eslint/js');
const globals = require('globals');
const prettier = require('eslint-config-prettier');

module.exports = [
  { ignores: ['node_modules/', 'data/', 'coverage/'] },
  js.configs.recommended,
  {
    rules: {
      'no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_|^next$|^req$',
          // API y UI se declaran en un script y se usan desde los demás
          varsIgnorePattern: '^(API|UI)$',
          caughtErrors: 'none',
        },
      ],
    },
  },
  {
    // Backend y tests: Node.js con CommonJS
    files: ['**/*.js'],
    ignores: ['public/**'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  {
    // Frontend: scripts clásicos del navegador, cargados en orden api → ui → app
    files: ['public/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser },
    },
  },
  {
    files: ['public/js/api.js'],
    languageOptions: { globals: { UI: 'readonly' } },
  },
  {
    files: ['public/js/app.js'],
    languageOptions: { globals: { API: 'readonly', UI: 'readonly' } },
  },
  prettier,
];
