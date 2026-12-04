// POLY-131 N3 (security N3-1, N3-R; architect R1 to R4): the pool settings (configure, close, PoolConfig) are reachable only
// through db/startup, which only the three apps may import. No container. Identity based, not name based: an alias, a wrapper
// object or a re-export under another name is still caught. Red on c7314bc7: index, db/auth and db/operator export both.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as pool from '../../packages/db/src/pool.ts';
import * as startup from '../../packages/db/src/startup.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const layers = JSON.parse(readFileSync(join(root, 'layers.json'), 'utf8')) as { packages: Record<string, { dir: string; allow: string[] }> };

// every db entry a non-app package may load, plus the other apps-only entry that is not startup
const ENTRIES = ['index', 'auth', 'operator', 'jobs', 'migrate'] as const;
const levers = new Set<unknown>([pool.configure, pool.close]);

function leaks(mod: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(mod)) {
    if (levers.has(v)) out.push(k);
    if (v !== null && (typeof v === 'object' || typeof v === 'function')) {
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) if (levers.has(v2)) out.push(`${k}.${k2}`);
    }
  }
  return out;
}

describe('no db entry a library package may load carries a pool lever (by identity)', () => {
  it.each(ENTRIES)('%s exports neither configure nor close, under any name or one level down', async (name) => {
    const mod = (await import(`../../packages/db/src/${name}.ts`)) as Record<string, unknown>;
    expect(leaks(mod)).toEqual([]);
  });
  it('the index has neither name as a key either (type-level and runtime)', async () => {
    const mod = (await import('../../packages/db/src/index.ts')) as Record<string, unknown>;
    expect('configure' in mod).toBe(false);
    expect('close' in mod).toBe(false);
  });
  it('the leak check itself sees an alias and a wrapper (guard against a blind check)', () => {
    expect(leaks({ setup: pool.configure })).toEqual(['setup']);
    expect(leaks({ pools: { shut: pool.close } })).toEqual(['pools.shut']);
    expect(leaks({ fine: () => 1 })).toEqual([]);
  });
});

describe('positive: db/startup carries them, and they are the pool.ts functions', () => {
  it('configure and close are exported by identity', () => {
    expect(startup.configure).toBe(pool.configure);
    expect(startup.close).toBe(pool.close);
  });
  it('configureAuthPool and closePools are still there for apps/auth', () => {
    expect(typeof startup.configureAuthPool).toBe('function');
    expect(startup.closePools).toBe(pool.close);
  });
});

describe('only apps may allow db/startup or db/migrate (architect R4a, seceng N3-R)', () => {
  it.each(['db/startup', 'db/migrate'])('every package whose allow list names %s lives under apps/', (sub) => {
    const holders = Object.entries(layers.packages).filter(([, p]) => p.allow.includes(sub));
    expect(holders.length).toBeGreaterThan(0);
    for (const [n, p] of holders) expect(p.dir.startsWith('apps/'), `${n} (${p.dir}) allows ${sub}`).toBe(true);
  });
});

describe('the type surface (tsc probe tests/layers/tsc/db-index.ts)', () => {
  it('the probe asserts configure, close and PoolConfig are not keys of the @poly/db index, and compiles', () => {
    const probe = readFileSync(join(here, 'tsc', 'db-index.ts'), 'utf8');
    for (const k of ['configure', 'close', 'PoolConfig']) expect(probe, k).toContain(`'${k}'`);
    const r = spawnSync('node', [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(here, 'tsc', 'tsconfig.db-index.json')], { cwd: root, encoding: 'utf8' });
    expect(r.status, r.stdout).toBe(0);
  });
});

describe('every caller moved: no test, app or package file reaches a lever through the index, db/auth or db/operator', () => {
  // A static scan: files that import the index, db/auth or db/operator (by path or @poly name) and then name configure or close.
  // Exact paths only (F9): a prefix would also skip any future pool* file. Each is skipped for a stated reason.
  const SKIP = new Set([
    'packages/db/src/pool.ts', // defines the levers
    'packages/db/src/startup.ts', // the one subpath that carries them
    'tests/layers/n3-surface.test.ts', // its probe strings
    'tests/layers/tsc/db-index.ts', // imports them on purpose, behind @ts-expect-error
  ]);
  const listFiles = () =>
    execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'tests', 'apps', 'packages'], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter((f) => /\.(ts|mts|js|mjs)$/.test(f) && !SKIP.has(f));
  const IMPORTS_INDEX = /(?:from|import\()\s*['"](?:[^'"]*packages\/db\/src\/(?:index|auth|operator)\.ts|\.{1,2}\/(?:index|auth|operator)\.ts|@poly\/db(?:\/auth|\/operator)?)['"]/;
  const spec = String.raw`['"](?:[^'"]*packages\/db\/src\/(?:index|auth|operator)\.ts|\.{1,2}\/(?:index|auth|operator)\.ts|@poly\/db(?:\/auth|\/operator)?)['"]`;
  const callers = (files: string[], read: (f: string) => string = (f) => readFileSync(join(root, f), 'utf8')): string[] => {
    const bad: string[] = [];
    for (const f of files) {
      const src = read(f);
      if (!IMPORTS_INDEX.test(src)) continue;
      // (1) a named import or a destructuring of the module that names a lever
      const named = new RegExp(String.raw`\{[^}]*\b(?:configure|close)\b[^}]*\}\s*(?:=\s*\(?\s*await\s+import\(\s*|from\s*)${spec}`);
      // (2) a binding assigned from the module (const x = await import(..), x = await import(..), import * as x from ..), then x.configure or x?.close
      const names = new Set<string>();
      for (const m of src.matchAll(new RegExp(String.raw`\b([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*\(?\s*await\s+import\(\s*${spec}`, 'g'))) names.add(m[1]!);
      for (const m of src.matchAll(new RegExp(String.raw`import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*${spec}`, 'g'))) names.add(m[1]!);
      const viaBinding = [...names].some((n) => new RegExp(String.raw`(?:^|[^\w$])${n.replace(/\$/g, '\\$')}\??\.\??(?:configure|close)\b`).test(src));
      if (named.test(src) || viaBinding) bad.push(f);
    }
    return bad;
  };
  it('the scan sees the files that import them', () => {
    expect(listFiles().filter((f) => IMPORTS_INDEX.test(readFileSync(join(root, f), 'utf8'))).length).toBeGreaterThan(5);
  });
  it('none of them calls or destructures configure or close from what it imported', () => {
    expect(callers(listFiles())).toEqual([]);
  });
  it('no path prefix is skipped: the skip list is exact files that exist', () => {
    for (const f of SKIP) expect(existsSync(join(root, f)), f).toBe(true);
  });
  it('a caller in a new packages/db/src/pool-other.ts is found (a virtual file: nothing is written to the tree)', () => {
    const virtual = 'packages/db/src/pool-other.ts';
    const text = `import * as db from './index.ts';\nexport const stop = () => db.close();\n`;
    const files = [...listFiles(), virtual];
    expect(callers(files, (f) => (f === virtual ? text : readFileSync(join(root, f), 'utf8')))).toEqual([virtual]);
    // and the same file with no lever call is not reported
    expect(callers([virtual], () => `import * as db from './index.ts';\nexport const w = db.withSession;\n`)).toEqual([]);
  });
  it('the scan finds the known forms (guard against a blind scan)', () => {
    const probe = `const m0 = await import('../../packages/db/src/index.ts');\nawait m0.close();\n`;
    expect(IMPORTS_INDEX.test(probe)).toBe(true);
  });
});
