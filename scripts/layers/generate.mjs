// Generates the ESLint flat config for the layer map from layers.json (ARCH §2.1).
// Nothing here is a hand-copied list of packages: every per-package block is derived from the file.
import boundaries from 'eslint-plugin-boundaries';
import importX from 'eslint-plugin-import-x';
import comments from '@eslint-community/eslint-plugin-eslint-comments';
import tseslint from 'typescript-eslint';
import svelte from 'eslint-plugin-svelte';
import svelteParser from 'svelte-eslint-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import poly from './plugin.mjs';

const RESOLVER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'resolver.cjs');
const SRC = '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,svelte}';
// Repo-root test code a colocated test or a package's tests/ dir may import by path (POLY-140 condition 5).
const OUTSIDE_ROOTS = ['tests'];

const PG_DRIVERS = ['pg', 'pg-pool', 'postgres', '@neondatabase/serverless'];
const DRIZZLE_PG = ['node-postgres', 'postgres-js', 'neon-serverless', 'neon-http', 'pg-proxy'].map((s) => `drizzle-orm/${s}`);
const CRYPTO_NAMES = ['createCipheriv', 'createDecipheriv', 'publicEncrypt', 'privateDecrypt', 'subtle', 'webcrypto'];
const HPKE = ['@hpke/*', 'hpke-js'];
const SVELTEKIT = ['@sveltejs/kit', '$app/*', '$env/*'];
// Declared so no-implied-eval and no-eval resolve setTimeout(...) and globalThis.eval(...) to the real globals (POLY-87 S7).
// C-41: bind:innerHTML is a template directive, so it stays a selector in the svelte block. Every other HTML-injection form is the
// poly/no-html-sink rule (POLY-131), enabled in the layers block and the svelte block.
const HTML_INJECTION_SELECTORS = [
  { selector: 'SvelteDirective[kind="Binding"][key.name.name=/^(innerHTML|outerHTML)$/]', message: 'bind:innerHTML writes unsanitised HTML (C-41).' },
];
const GLOBALS = Object.fromEntries(['setTimeout', 'setInterval', 'setImmediate', 'execScript', 'globalThis', 'window', 'global', 'self'].map((g) => [g, 'readonly']));
const DISABLE_PROOFED = ['boundaries/*', 'no-restricted-imports', 'poly/*', 'import-x/*', 'eslint-comments/*'];

export function generateConfig(layers, opts = {}) {
  const root = opts.root ?? process.cwd();
  const pk = layers.packages;
  const names = Object.keys(pk);
  const base = (n) => `${pk[n].dir}/**/${SRC}`;
  // Exact paths only, in the two mode-'all' packages; anything else fails closed here rather than widening the exemption.
  const dynamicExecuteExempt = layers.dynamicExecuteExempt ?? [];
  if (!Array.isArray(dynamicExecuteExempt)) throw new Error('layers.json dynamicExecuteExempt must be an array of exact paths.');
  // Seceng ruling Addendum 1: form first, then scope; the first message that applies is thrown.
  for (const f of dynamicExecuteExempt) {
    const e = JSON.stringify(f);
    const exact = typeof f === 'string' && f !== '' && !/[*?[\]{}!\\]/.test(f) && !f.startsWith('/') && f.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
    if (!exact) throw new Error(`layers.json dynamicExecuteExempt: ${e} is not an exact repo-relative path (no glob, no backslash, no leading /, no . or .. or empty segment).`);
    if (!f.startsWith('packages/db/') && !f.startsWith('packages/auth/')) throw new Error(`layers.json dynamicExecuteExempt: ${e} is outside packages/db/ and packages/auth/.`);
  }

  const elements = names.map((n) => ({ type: n, pattern: `${pk[n].dir}/**`, partialMatch: false }));
  const policies = names.map((n) => ({
    from: { element: { type: n } },
    allow: { to: { element: { type: [n, ...new Set(pk[n].allow.map((a) => a.split('/')[0]))] } } },
  }));

  const cfg = [
    {
      name: 'poly/layers',
      files: names.map(base),
      languageOptions: { parser: tseslint.parser, globals: GLOBALS },
      plugins: { boundaries, poly, 'import-x': importX, 'eslint-comments': comments },
      settings: {
        'boundaries/elements': elements,
        'import/resolver': { [RESOLVER]: { root, layers: opts.layersFile } },
        'import-x/resolver': { [RESOLVER]: { root, layers: opts.layersFile } },
      },
      // noInlineConfig: an inline disable cannot silence a layer rule; the eslint-comments rules still report the comment.
      linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
      rules: {
        'boundaries/dependencies': [2, { default: 'disallow', policies }],
        'poly/no-computed-import': 2,
        'poly/no-html-sink': 2,
        ...(layers.confined ? { 'poly/confined-module': [2, { root, confined: layers.confined, packages: Object.fromEntries(names.map((x) => [x, pk[x].dir])) }] } : {}),
        ...(layers.reservedLiterals ? { 'poly/reserved-literal': [2, { root, reserved: layers.reservedLiterals }] } : {}),
        ...(layers.journalSql ? { 'poly/journal-sql-in-ledger': [2, { root, ...layers.journalSql }] } : {}),
        ...(layers.confinedMembers ? { 'poly/confined-member': [2, { root, members: layers.confinedMembers }] } : {}),
        // POLY-87 S7: nothing builds code from a string, so a reserved definer name cannot be assembled at run time.
        'no-eval': 2,
        'no-implied-eval': 2,
        'no-new-func': 2,
        'eslint-comments/no-unlimited-disable': 2,
        'eslint-comments/no-use': [2, { allow: ['eslint-disable', 'eslint-disable-line', 'eslint-disable-next-line', 'eslint-enable'] }],
        'eslint-comments/no-restricted-disable': [2, ...DISABLE_PROOFED],
      },
    },
  ];

  for (const n of names) {
    const e = pk[n];
    const isDb = n === 'db';
    const isSecrets = n === 'secrets';
    const inPackages = e.dir.startsWith('packages/');
    const allowedSubs = e.allow.filter((a) => a.includes('/')).map((a) => `@poly/${a}`);
    // A subpath-only allow ('auth/web' without 'auth') means "not the index": the package's root specifier is refused (POLY-152, f16e92d1).
    const subOnly = [...new Set(e.allow.filter((a) => a.includes('/')).map((a) => a.split('/')[0]))].filter((b) => !e.allow.includes(b));

    const paths = [];
    const patterns = [];
    const banned = [];
    for (const b of subOnly) paths.push({ name: `@poly/${b}`, message: `${e.dir} may import @poly/${b} only through its allowed subpaths, never the index (layers.json).` });
    if (!isDb) {
      for (const d of PG_DRIVERS) paths.push({ name: d, message: 'Only packages/db opens a Postgres connection (ARCH §2.1).' });
      patterns.push({ group: DRIZZLE_PG, message: 'Only packages/db imports a Postgres driver (ARCH §2.1).' });
      paths.push({ name: 'kysely', importNames: ['PostgresDialect'], message: 'PostgresDialect is for packages/db only (ARCH §2.1).' });
      banned.push(...PG_DRIVERS, ...DRIZZLE_PG);
    }
    if (n === 'auth') {
      // POLY-86 criterion 2: BetterAuth runs on its Kysely path over the routing pool, never a Drizzle adapter (ARCH §2.2).
      paths.push({ name: 'better-auth/adapters/drizzle', message: 'drizzleAdapter is refused in packages/auth: BetterAuth uses its Kysely path (ARCH §2.2).' });
      banned.push('better-auth/adapters/drizzle');
      // POLY-101 B4: the adapter's own package too, so a direct dependency does not bring it back.
      const adapter = '@better-auth/drizzle-adapter';
      const message = 'drizzleAdapter is refused in packages/auth: BetterAuth uses its Kysely path (ARCH §2.2).';
      paths.push({ name: adapter, message });
      patterns.push({ group: [`${adapter}/*`], message });
      banned.push(adapter, `${adapter}/*`);
    }
    if (!isSecrets) {
      for (const c of ['crypto', 'node:crypto']) {
        paths.push({ name: c, importNames: CRYPTO_NAMES, message: `Sealing primitives are for packages/secrets only (SECURITY A-39).` });
      }
      patterns.push({ group: HPKE, message: 'The HPKE library is for packages/secrets only (SECURITY A-39).' });
      banned.push(...HPKE);
    }
    if (inPackages) {
      for (const s of SVELTEKIT.filter((x) => !x.endsWith('*'))) paths.push({ name: s, message: 'Nothing under packages/ imports SvelteKit (ARCH §2.1).' });
      patterns.push({ group: SVELTEKIT.filter((x) => x.endsWith('*')), message: 'Nothing under packages/ imports SvelteKit (ARCH §2.1).' });
    }
    // POLY-140 condition 15(b): nothing builds a require function, so `module` is imported nowhere.
    for (const m of ['module', 'node:module']) paths.push({ name: m, message: 'node:module builds require functions that hide imports from the layer lint (POLY-140).' });
    banned.push('module', 'node:module');
    // POLY-153 R7.3 (and POLY-152's N3): web enters by withSession alone and holds no BetterAuth. The same refusals cover the web-side
    // files of packages/auth.
    const webSide = [
      { name: 'better-auth', message: 'Web holds no BetterAuth: the sign-in service is a separate process (POLY-152 N3, POLY-153 R7.3).' },
    ];
    const webSidePatterns = [{ group: ['better-auth/*', '@better-auth/*'], message: 'Web holds no BetterAuth: the sign-in service is a separate process (POLY-152 N3, POLY-153 R7.3).' }];
    if (n === 'web') {
      paths.push(...webSide);
      patterns.push(...webSidePatterns);
      banned.push('better-auth', 'better-auth/*', '@better-auth/*');
    }
    // Every subpath is restricted by construction: only an explicit allow entry (db/auth) grants it.
    patterns.push({
      group: ['@poly/*/*', ...allowedSubs.map((s) => `!${s}`)],
      message: 'Deep or restricted @poly subpath: not on this package\'s allow-list in layers.json.',
    });

    // import() and require() bypass no-restricted-imports, so the subpath and SvelteKit bans repeat there.
    banned.push('@poly/*/*', ...allowedSubs.map((x) => `!${x}`), ...subOnly.map((b) => `@poly/${b}`));
    if (inPackages) banned.push(...SVELTEKIT);
    const rules = {
      'no-restricted-imports': [2, { paths, patterns }],
      // 'all' is keyed on the names db and auth: a rename would weaken it to 'sql' rather than fail closed.
      'poly/no-session-set': [2, { mode: n === 'db' || n === 'auth' ? 'all' : 'sql' }],
    };
    const namedOnly = [...(isDb ? [] : ['kysely']), ...(isSecrets ? [] : ['crypto', 'node:crypto'])];
    if (namedOnly.length) rules['poly/named-imports-only'] = [2, { specifiers: namedOnly }];
    if (banned.length) rules['poly/no-banned-specifier'] = [2, { specifiers: banned, message: 'not allowed in this package (dynamic import or require).' }];
    if (!isSecrets) rules['poly/no-webcrypto-members'] = 2;
    // POLY-140: relative path imports never reach another package; derived from layers.json only.
    rules['poly/no-relative-cross-package'] = [2, {
      root,
      dir: e.dir,
      packages: Object.fromEntries(names.map((x) => [x, pk[x].dir])),
      outsideRoots: OUTSIDE_ROOTS,
    }];
    rules['poly/no-require-factory'] = 2;
    rules['import-x/no-extraneous-dependencies'] = [2, { packageDir: [path.join(root, e.dir), root], devDependencies: true }];
    cfg.push({ name: `poly/restrictions/${n}`, files: [base(n)], plugins: { poly }, rules });
    // POLY-191 D56: a package's root named in `serverOnly` is for the listed server files alone, so client code can load only its pure subpath.
    // A later block replaces a rule whole, so it repeats this package's lists and adds the root.
    for (const [root_, importers] of Object.entries(layers.serverOnly?.[n] ?? {})) {
      const message = `${root_} is for server files only (${importers.join(', ')}); anything a browser may load imports its checks subpath (layers.json serverOnly).`;
      cfg.push({
        name: `poly/server-only/${n}/${root_}`,
        files: [base(n)],
        ignores: importers,
        plugins: { poly },
        rules: {
          'no-restricted-imports': [2, { paths: [...paths, { name: root_, message }], patterns }],
          'poly/no-banned-specifier': [2, { specifiers: [...banned, root_], message: 'not allowed in this package (dynamic import or require).' }],
        },
      });
    }
    if (n === 'auth') {
      // A later block replaces the rule whole, so it repeats the auth lists and adds web's refusals for packages/auth/src/web*.
      cfg.push({
        name: 'poly/restrictions/auth-web',
        files: [`${e.dir}/src/web.ts`, `${e.dir}/src/web/**/*.ts`],
        plugins: { poly },
        rules: { 'no-restricted-imports': [2, { paths: [...paths, ...webSide], patterns: [...patterns, ...webSidePatterns] }] },
      });
    }
  }

  // POLY-188 (seceng ruling §1): the exact paths in layers.json dynamicExecuteExempt skip the EXECUTE check only; SET checks stay on.
  // Pushed after every package's restrictions block, so a packages/auth entry is not overridden by auth's block. Adding one is a SECURITY change.
  if (dynamicExecuteExempt.length) {
    cfg.push({ name: 'poly/dynamic-execute-exempt', files: dynamicExecuteExempt, plugins: { poly }, rules: { 'poly/no-session-set': [2, { mode: 'all', dynamicExecute: false }] } });
  }

  // POLY-128 R7 (SECURITY C-41, A-39): {@html} is refused in every .svelte file. noInlineConfig makes every inline
  // directive inert in these files, so no eslint-disable comment can lift it. The one sanitizing component, when it
  // lands, is exempted by a block that names its single path; there is none now.
  cfg.push({
    name: 'poly/svelte',
    files: ['**/*.svelte'],
    languageOptions: { parser: svelteParser, parserOptions: { parser: tseslint.parser } },
    plugins: { svelte, poly },
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
    rules: {
      'svelte/no-at-html-tags': 2,
      'poly/no-html-sink': 2,
      ...(layers.journalSql ? { 'poly/journal-sql-in-ledger': [2, { root, ...layers.journalSql }] } : {}),
      'no-restricted-syntax': [2, ...HTML_INJECTION_SELECTORS],
    },
  });

  // Exceptions, each one named in layers.json or fixed by the rule itself.
  if (layers.sessionSetExempt) {
    cfg.push({ name: 'poly/session-set-exempt', files: [layers.sessionSetExempt], plugins: { poly }, rules: { 'poly/no-session-set': 0 } });
  }
  return cfg;
}
