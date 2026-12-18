// POLY-196 (ruling.md @ 954a64fd §5, §8): static guards on the parser seam.
//  - only packages/import/src/writer.ts inserts into raw_transaction or raw_transaction_payload (C3);
//  - @poly/parse imports node built-ins only, and no node:net / node:child_process / node:fs outside src/testing.ts;
//  - apps/parser imports @poly/parse and node built-ins only, never @poly/db, @poly/secrets or @poly/config;
//  - the child is spawned with the ruled flags and an empty environment;
//  - layers.json carries `parse` and `parser` as ruled.
// Each scanner is shown able to see its fault on planted text. Titles end [red if: <wrong build>]. Red today: none of the files exist.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const walk = (d: string): string[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])) : []);
const isTest = (f: string) => /\.(test|spec)\.[tj]s$/.test(f);
const rel = (f: string) => f.slice(root.length + 1);
const src = (d: string) => walk(join(root, d)).filter((f) => /\.(ts|js|mjs)$/.test(f) && !isTest(f));

/** Statement-level writes to the two raw tables, comment-stripped, any case and spacing. */
const RAW_INSERT = /\binsert\s+into\s+(?:"?public"?\s*\.\s*)?"?raw_transaction(?:_payload)?"?\b/i;
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
/** Every module specifier a source imports: static, side-effect, dynamic, and re-export. */
function specifiers(text: string): string[] {
  const t = stripComments(text);
  const out: string[] = [];
  for (const m of t.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g)) out.push(m[1]!);
  for (const m of t.matchAll(/import\s*['"]([^'"]+)['"]/g)) out.push(m[1]!);
  for (const m of t.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]!);
  for (const m of t.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]!);
  return out;
}
const isBuiltin = (s: string) => s.startsWith('node:') || builtinModules.includes(s);
const isRelative = (s: string) => s.startsWith('./') || s.startsWith('../');

describe('the scanners see their faults', () => {
  it('RAW_INSERT sees each spelling, and not a SELECT [red if: the scanner is blind]', () => {
    for (const s of ['INSERT INTO public.raw_transaction (', 'insert into raw_transaction_payload', 'INSERT  INTO "public"."raw_transaction"', 'INSERT INTO public . raw_transaction\n']) expect(RAW_INSERT.test(s), s).toBe(true);
    expect(RAW_INSERT.test('SELECT * FROM public.raw_transaction')).toBe(false);
    expect(RAW_INSERT.test('INSERT INTO public.raw_transaction_category')).toBe(false);
  });
  it('specifiers sees static, dynamic, side-effect and re-export imports', () => {
    expect(specifiers(`import { a } from '@poly/db';\nimport 'node:net';\nconst x = await import("node:child_process");\nexport * from '@poly/secrets';`).sort()).toEqual(['@poly/db', '@poly/secrets', 'node:child_process', 'node:net'].sort());
  });
});

describe('C3: one writer', () => {
  it('only packages/import/src/writer.ts inserts into raw_transaction or raw_transaction_payload [red if: ingest.ts or any other source writes a row]', () => {
    const files = [...src('packages'), ...src('apps')].filter((f) => !f.includes('/migrations/') && !f.includes('/tests/')); // test fixtures seed rows directly
    expect(files.length).toBeGreaterThan(100);
    const hits = files.filter((f) => RAW_INSERT.test(stripComments(readFileSync(f, 'utf8')))).map(rel);
    expect(hits).toEqual(['packages/import/src/writer.ts']);
  });
});

describe('@poly/parse holds no reach', () => {
  it('imports only node built-ins and its own files [red if: it imports any @poly package or a dependency]', () => {
    const files = src('packages/parse/src');
    expect(files.map(rel)).toEqual(expect.arrayContaining(['packages/parse/src/contract.ts', 'packages/parse/src/frame.ts', 'packages/parse/src/parse.ts', 'packages/parse/src/limits.ts', 'packages/parse/src/testing.ts']));
    const bad = files.flatMap((f) => specifiers(readFileSync(f, 'utf8')).filter((s) => !isBuiltin(s) && !isRelative(s)).map((s) => `${rel(f)}: ${s}`));
    expect(bad).toEqual([]);
  });
  it('no node:net, node:child_process or node:fs outside src/testing.ts [red if: the parse code can open a socket, a process or a file]', () => {
    const banned = /^(node:)?(net|child_process|fs|fs\/promises|dgram|http|https|http2|tls|dns|worker_threads|vm|inspector)$/;
    const bad = src('packages/parse/src').filter((f) => !f.endsWith('/testing.ts')).flatMap((f) => specifiers(readFileSync(f, 'utf8')).filter((s) => banned.test(s)).map((s) => `${rel(f)}: ${s}`));
    expect(bad).toEqual([]);
  });
  it('package.json has no dependencies [red if: a parser library arrives without a ruling]', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'packages/parse/package.json'), 'utf8'));
    expect(pkg.name).toBe('@poly/parse');
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
  });
});

describe('apps/parser holds no reach', () => {
  it('imports only @poly/parse, node built-ins and its own files; never @poly/db, @poly/secrets or @poly/config [red if: the parser can reach the database or a secret]', () => {
    const files = src('apps/parser/src');
    expect(files.map(rel)).toEqual(expect.arrayContaining(['apps/parser/src/main.ts', 'apps/parser/src/child.ts', 'apps/parser/src/health.ts']));
    const bad = files.flatMap((f) => specifiers(readFileSync(f, 'utf8')).filter((s) => !isBuiltin(s) && !isRelative(s) && !/^@poly\/parse(\/|$)/.test(s) && !/packages\/parse\/src\//.test(s)).map((s) => `${rel(f)}: ${s}`));
    expect(bad).toEqual([]);
    const pkg = JSON.parse(readFileSync(join(root, 'apps/parser/package.json'), 'utf8'));
    expect(Object.keys(pkg.dependencies ?? {})).toEqual(['@poly/parse']);
  });
  it('the child is spawned with --max-old-space-size=32 (Addendum 3), --disallow-code-generation-from-strings, env {} and cwd "/" [red if: a flag or the empty environment is dropped]', () => {
    const text = src('apps/parser/src').filter((f) => !f.endsWith('/child.ts')).map((f) => stripComments(readFileSync(f, 'utf8'))).join('\n');
    expect(text).toMatch(/--max-old-space-size=(\$\{\s*PARSER_CHILD_HEAP_MB\s*\}|32)/);
    expect(text).toContain('--disallow-code-generation-from-strings');
    expect(text).toMatch(/env\s*:\s*\{\s*\}/);
    expect(text).toMatch(/cwd\s*:\s*['"]\/['"]/);
  });
  it('the child writes 1000 to /proc/self/oom_score_adj [red if: an OOM could take the server instead]', () => {
    expect(stripComments(readFileSync(join(root, 'apps/parser/src/child.ts'), 'utf8'))).toMatch(/oom_score_adj/);
  });
});

describe('SC10, SC4: who may parse, and the socket mode at creation', () => {
  /** Names a source takes from a module, static or dynamic. */
  const namesFrom = (text: string, mod: RegExp) => {
    const t = stripComments(text);
    const out: string[] = [];
    for (const m of t.matchAll(/import\s+(?!type\b)\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) if (mod.test(m[2]!)) for (const p of m[1]!.split(',')) out.push(p.trim().split(/\s+as\s+/)[0]!.trim());
    for (const m of t.matchAll(/const\s*\{([^}]*)\}\s*=\s*await\s+import\(\s*['"]([^'"]+)['"]\s*\)/g)) if (mod.test(m[2]!)) for (const p of m[1]!.split(',')) out.push(p.trim().split(/\s*:\s*/)[0]!.trim());
    for (const m of t.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s*['"]([^'"]+)['"]/g)) if (mod.test(m[2]!) && new RegExp(`\\b${m[1]}\\.parseInput\\b`).test(t)) out.push('parseInput');
    return out.filter(Boolean);
  };
  const PARSE = /^@poly\/parse$|packages\/parse\/src\/(index|parse)(\.ts)?$|^\.\.?\/parse(\.ts)?$/;
  it('the scanner sees parseInput in each import shape [red if: the scanner is blind]', () => {
    expect(namesFrom(`import { parseInput } from '@poly/parse';`, PARSE)).toContain('parseInput');
    expect(namesFrom(`import { encodeFakeRows, parseInput as p } from '@poly/parse';`, PARSE)).toContain('parseInput');
    expect(namesFrom(`const { parseInput } = await import('@poly/parse');`, PARSE)).toContain('parseInput');
    expect(namesFrom(`import * as P from '@poly/parse';\nP.parseInput(f, b);`, PARSE)).toContain('parseInput');
  });
  it('outside packages/parse, only apps/parser imports parseInput [red if: ingest or any worker code parses (SC10)]', () => {
    const files = [...src('packages'), ...src('apps')].filter((f) => !f.includes('/packages/parse/') && !f.includes('/tests/'));
    const hits = files.filter((f) => namesFrom(readFileSync(f, 'utf8'), PARSE).includes('parseInput')).map(rel);
    expect(hits.every((h) => h.startsWith('apps/parser/')), hits.join(', ')).toBe(true);
  });
  it('no non-test source imports @poly/parse/testing [red if: the fake parser is reachable from shipped code]', () => {
    const files = [...src('packages'), ...src('apps')].filter((f) => !f.includes('/tests/') && !f.endsWith('/packages/parse/src/testing.ts'));
    const hits = files.filter((f) => specifiers(readFileSync(f, 'utf8')).some((s) => s === '@poly/parse/testing' || /parse\/src\/testing(\.ts)?$/.test(s))).map(rel);
    expect(hits).toEqual([]);
  });
  it('the server sets umask 0117 before it listens (SC4: the socket is 0660 from creation) [red if: the mode is set by chmod after listen]', () => {
    const text = src('apps/parser/src').map((f) => stripComments(readFileSync(f, 'utf8'))).join('\n');
    const u = text.search(/process\.umask\(\s*0o117\s*\)/);
    const l = text.search(/\.listen\(/);
    expect(u, 'umask 0o117 is set').toBeGreaterThanOrEqual(0);
    expect(l, 'listen is called').toBeGreaterThanOrEqual(0);
    expect(u).toBeLessThan(l);
  });
  it('the child and the health exec run with --v8-pool-size=1 (Addendum 2: the pids limit counts threads) [red if: the flag is dropped]', () => {
    const text = src('apps/parser/src').map((f) => stripComments(readFileSync(f, 'utf8'))).join('\n') + readFileSync(join(root, 'bin/polycarpic'), 'utf8');
    expect((text.match(/--v8-pool-size=1/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});

describe('layers.json (§8)', () => {
  it('parse allows nothing; parser allows parse only; import allows parse; worker and web do not [red if: a layer entry widens]', () => {
    const L = JSON.parse(readFileSync(join(root, 'layers.json'), 'utf8')).packages;
    expect(L.parse).toMatchObject({ dir: 'packages/parse', name: '@poly/parse', allow: [] });
    expect(L.parser).toMatchObject({ dir: 'apps/parser', allow: ['parse'] });
    expect(L.import.allow).toContain('parse');
    // the worker imports nothing from @poly/parse (it calls the socket client in @poly/import), so it does not allow parse (ruling §8: as the build makes them)
    expect(L.worker.allow).not.toContain('parse');
    expect(L.web.allow).not.toContain('parse');
  });
});

describe('bin/polycarpic', () => {
  it('dispatches `parser` to apps/parser/src/main.ts [red if: the entrypoint word is missing]', () => {
    expect(readFileSync(join(root, 'bin/polycarpic'), 'utf8')).toMatch(/^\s*parser\)\s+exec node [^\n]*"\$here\/apps\/parser\/src\/main\.ts" "\$@"\s*;;/m);
    // Addendum 3: the server itself runs with a 32 MB heap and one V8 worker thread
    const line = /^\s*parser\)\s+exec node ([^\n]*)"\$here\/apps\/parser/m.exec(readFileSync(join(root, 'bin/polycarpic'), 'utf8'))?.[1] ?? '';
    expect(line).toContain('--max-old-space-size=32');
    expect(line).toContain('--v8-pool-size=1');
  });
});
