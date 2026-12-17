import fs from 'node:fs';
import tseslint from 'typescript-eslint';
import { generateConfig } from './scripts/layers/generate.mjs';
import poly from './scripts/layers/plugin.mjs';

// NOTE: root package.json pins typescript to 6.x because typescript-eslint (the parser this config
// loads) refuses TypeScript 7. Lift the pin when typescript-eslint supports TS >= 7.1.
// The layer rules are generated from layers.json; there is nothing to edit here (ARCH §2.1).
const layers = JSON.parse(fs.readFileSync(new URL('./layers.json', import.meta.url), 'utf8'));

export default [
  {
    ignores: ['**/.svelte-kit/**', 'apps/web/build/**', 'apps/web/playwright-report/**', 'apps/web/test-results/**'],
  },
  { ignores: ['**/node_modules/**', '**/.turbo/**', 'temp/**', 'tests/layers/fixtures/**', 'docs/**'] },
  ...generateConfig(layers, { root: new URL('.', import.meta.url).pathname.replace(/\/$/, '') }),
  // POLY-108 U5: the journal-SQL rule also covers the repo's own scripts and infra sources; packages/ and apps/ get it from the layer blocks above.
  ...(layers.journalSql
    ? [{
        name: 'poly/journal-sql-scripts',
        files: ['scripts/**/*.{js,mjs,cjs}', 'infra/**/*.{js,mjs,cjs}'],
        plugins: { poly },
        rules: { 'poly/journal-sql-in-ledger': [2, { root: new URL('.', import.meta.url).pathname.replace(/\/$/, ''), ...layers.journalSql }] },
      }]
    : []),
  // POLY-85 S-7(c): app sources log through @poly/config/log; console is for the CLI and check-config output alone
  {
    name: 'poly/no-console',
    files: ['apps/web/src/**/*.ts', 'apps/worker/src/**/*.ts'],
    ignores: ['**/cli*.ts', '**/check-config*.ts', '**/*.test.ts'],
    rules: { 'no-console': 2 },
  },
  // POLY-184 A5 (and POLY-190 C5 for tests/infra/backup): the CI, database and backup test directories are linted too. The code-from-string bans of the layer config (POLY-87 S7) apply to them as to
  // every package; no security rule is turned off here, and a disable comment in them names its rule and its reason (tests/ci/lint-scope.test.ts).
  {
    name: 'poly/tests-ci-db',
    files: ['tests/ci/**/*.{ts,mjs,js}', 'tests/db/**/*.{ts,mjs,js}', 'tests/infra/backup/**/*.{ts,mjs,js}'],
    languageOptions: { parser: tseslint.parser },
    rules: { 'no-eval': 2, 'no-implied-eval': 2, 'no-new-func': 2 },
  },
];
