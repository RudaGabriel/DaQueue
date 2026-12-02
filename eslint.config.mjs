// ProQueue — eslint.config.mjs
// Lint de todo o projeto (npm run lint). Além das regras recomendadas, proíbe
// sombrear variáveis (ex.: um parâmetro "t" escondendo a função de tradução t()).
import js from '@eslint/js';
import globals from 'globals';

const regrasComuns = {
  'no-shadow': ['error', { builtinGlobals: false, hoist: 'functions' }],
  'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none' }],
  eqeqeq: ['error', 'always', { null: 'ignore' }],
};

export default [
  { ignores: ['node_modules/**', 'docs/**'] },
  js.configs.recommended,
  {
    files: ['content/**/*.js', 'ui/**/*.js', 'popup/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.webextensions },
    },
    rules: regrasComuns,
  },
  {
    files: ['background.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: { ...globals.serviceworker, ...globals.webextensions },
    },
    rules: regrasComuns,
  },
  {
    files: ['testes/**/*.js', 'ferramentas/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: regrasComuns,
  },
  {
    // Os callbacks de page.evaluate() rodam no navegador, não no Node.
    files: ['testes/navegador/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser, ...globals.webextensions } },
  },
  {
    files: ['eslint.config.mjs'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module' },
  },
];
