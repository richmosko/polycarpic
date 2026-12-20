// POLY-141 C1-C6 (ruling R1, R2): the db harness lock, the cluster-write fence around the parallel project, and the vitest
// config shape. No Docker, no database. Contract the builder implements (pinned here):
//   tests/db/helpers/bootstrap-lock.ts  export function withBootstrapLock<T>(fn: () => T): T   (synchronous)
//     - POLY_TEST_LOCK_DIR unset -> throws before fn runs; POLY_TEST_LOCK_TIMEOUT_MS (default 120000) elapsed -> throws
//       `bootstrap lock timeout`, fn never runs; acquire = mkdirSync(<dir>/bootstrap.lock), release = rmdirSync in finally.
//   tests/db/global-setup.ts            mkdtemp's a per-run directory and sets process.env.POLY_TEST_LOCK_DIR before returning
//   tests/db/vitest.config.ts           `export const SERIAL: string[]` (repo-relative paths) + projects db-parallel / db-serial
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { psqlMajor, requirePsql16 } from '../db/helpers/psql-version.ts';
import { ROOT } from './helpers.ts';

const LOCK_MOD = join(ROOT, 'tests/db/helpers/bootstrap-lock.ts');
const API = join(ROOT, 'tests/db/helpers/api.ts');
const GLOBAL_SETUP = join(ROOT, 'tests/db/global-setup.ts');
const CONFIG = join(ROOT, 'tests/db/vitest.config.ts');
const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const lockMod = async (): Promise<{ withBootstrapLock: <T>(fn: () => T) => T }> => {
  if (!existsSync(LOCK_MOD)) throw new Error('tests/db/helpers/bootstrap-lock.ts does not exist');
  return import(pathToFileURL(LOCK_MOD).href);
};
const withEnv = <T>(env: Record<string, string | undefined>, fn: () => T): T => {
  const old = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try { return fn(); } finally { for (const [k, v] of Object.entries(old)) v === undefined ? delete process.env[k] : (process.env[k] = v); }
};
const scratchDir = () => mkdtempSync(join(tmpdir(), 'poly141-lock-'));

describe('C1 the lock excludes: two processes contend, the second enters after the first leaves', () => {
  it('intervals of two concurrent holders never overlap  [red if: withBootstrapLock is a no-op]', async () => {
    const dir = scratchDir();
    const log = join(dir, 'log');
    const script = join(dir, 'holder.mts');
    writeFileSync(script, `
      import { appendFileSync } from 'node:fs';
      import { withBootstrapLock } from ${JSON.stringify(pathToFileURL(LOCK_MOD).href)};
      const [log, tag] = process.argv.slice(2);
      withBootstrapLock(() => {
        appendFileSync(log, tag + ' in ' + Date.now() + '\\n');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
        appendFileSync(log, tag + ' out ' + Date.now() + '\\n');
      });
    `);
    const run = (tag: string) => new Promise<{ code: number | null; err: string }>((res) => {
      const c = spawn('node', [script, log, tag], { env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', POLY_TEST_LOCK_DIR: dir }, stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      c.stderr.on('data', (d) => (err += d));
      c.on('close', (code) => res({ code, err }));
    });
    const [a, b] = await Promise.all([run('a'), run('b')]);
    expect(a.err + b.err).toBe('');
    expect([a.code, b.code]).toEqual([0, 0]);
    const ev = readFileSync(log, 'utf8').trim().split('\n').map((l) => { const [tag, kind, t] = l.split(' '); return { tag, kind, t: Number(t) }; });
    expect(ev).toHaveLength(4);
    const [first, second] = [ev[0]!, ev[2]!];
    expect(ev[1]).toMatchObject({ tag: first.tag, kind: 'out' });   // the holder leaves before the next one enters
    expect(second).toMatchObject({ kind: 'in' });
    expect(second.tag).not.toBe(first.tag);
    expect(second.t).toBeGreaterThanOrEqual(ev[1]!.t);
  }, 30_000);
  it('the lock is released after fn returns and after fn throws (a second call succeeds)', async () => {
    const { withBootstrapLock } = await lockMod();
    const dir = scratchDir();
    withEnv({ POLY_TEST_LOCK_DIR: dir }, () => {
      expect(withBootstrapLock(() => 7)).toBe(7);
      expect(() => withBootstrapLock(() => { throw new Error('inner'); })).toThrow('inner');
      expect(withBootstrapLock(() => 8)).toBe(8);
      expect(existsSync(join(dir, 'bootstrap.lock'))).toBe(false);
    });
  });
});

describe('C2 the lock fails loudly and never runs fn unlocked', () => {
  it('POLY_TEST_LOCK_DIR unset -> throws and fn does not run', async () => {
    const { withBootstrapLock } = await lockMod();
    let ran = false;
    withEnv({ POLY_TEST_LOCK_DIR: undefined }, () => expect(() => withBootstrapLock(() => { ran = true; })).toThrow());
    expect(ran).toBe(false);
  });
  it('a lock held past POLY_TEST_LOCK_TIMEOUT_MS -> throws `bootstrap lock timeout`, fn does not run, the holder\'s lock is untouched', async () => {
    const { withBootstrapLock } = await lockMod();
    const dir = scratchDir();
    mkdirSync(join(dir, 'bootstrap.lock'));
    let ran = false;
    const t0 = Date.now();
    withEnv({ POLY_TEST_LOCK_DIR: dir, POLY_TEST_LOCK_TIMEOUT_MS: '300' }, () => expect(() => withBootstrapLock(() => { ran = true; })).toThrow(/bootstrap lock timeout/));
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
    expect(Date.now() - t0).toBeLessThan(10_000);
    expect(ran).toBe(false);
    expect(existsSync(join(dir, 'bootstrap.lock'))).toBe(true);
  });
  it('acquires with mkdirSync and waits with Atomics.wait; the default timeout is 120000 ms  [source pins]', () => {
    const src = read(LOCK_MOD);
    expect(src).toContain('mkdirSync');
    expect(src).toContain('rmdirSync');
    expect(src).toContain('Atomics.wait');
    expect(src).toContain('bootstrap.lock');
    expect(src).toMatch(/120[_]?000/);
    expect(src).not.toMatch(/pg_advisory/);
  });
});

// Return the text of `function <name>(...) { ... }` up to the closing brace at column 0.
const fnBody = (src: string, name: string): string => new RegExp(`function ${name}\\([^)]*\\)[^{]*\\{[\\s\\S]*?\\n\\}`).exec(src)?.[0] ?? '';
// Text inside the parentheses of the first `withBootstrapLock(` call in `s`, or ''.
function lockedSpan(s: string): string {
  const i = s.indexOf('withBootstrapLock(');
  if (i < 0) return '';
  let depth = 0;
  for (let k = i + 'withBootstrapLock'.length; k < s.length; k++) {
    if (s[k] === '(') depth++;
    else if (s[k] === ')' && --depth === 0) return s.slice(i, k + 1);
  }
  return '';
}

describe('C3 every psql call that sends the bootstrap text is inside the lock, except setRolePasswords', () => {
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.(ts|mjs)$/.test(e.name) ? [join(d, e.name)] : []));
  const code = (s: string) => s.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');

  for (const fn of ['freshDb', 'cloneMigrated']) {
    it(`${fn}() reads BOOTSTRAP only inside withBootstrapLock(...)  [red if: the wrapper is removed]`, () => {
      const body = fnBody(read(API), fn);
      expect(body, `${fn} found in helpers/api.ts`).not.toBe('');
      const reads = [...body.matchAll(/readFileSync\(BOOTSTRAP/g)];
      expect(reads.length, 'a BOOTSTRAP read').toBeGreaterThan(0);
      const span = lockedSpan(body);
      expect(span, `${fn} calls withBootstrapLock`).not.toBe('');
      expect([...span.matchAll(/readFileSync\(BOOTSTRAP/g)].length).toBe(reads.length);
      expect(body).toMatch(/\bmust\(/);
      expect(span).toMatch(/\bmust\(/);                     // the psql call itself is inside, not just the file read
    });
  }
  it('setRolePasswords() is the one unwrapped reader (it runs once, in globalSetup, before any worker)', () => {
    const body = fnBody(read(API), 'setRolePasswords');
    expect(body).toMatch(/readFileSync\(BOOTSTRAP/);
    expect(body).not.toContain('withBootstrapLock');
  });
  it('api.ts imports withBootstrapLock from ./bootstrap-lock.ts', () => {
    expect(read(API)).toMatch(/import\s*\{[^}]*\bwithBootstrapLock\b[^}]*\}\s*from\s*['"]\.\/bootstrap-lock\.ts['"]/);
  });
  it('no other file under tests/db reads roles.sql or BOOTSTRAP', () => {
    const offenders = walk(join(ROOT, 'tests/db')).filter((f) => f !== API && !f.endsWith('bootstrap-lock.ts') && /\bBOOTSTRAP\b|['"`]roles\.sql['"`]/.test(code(read(f))));
    expect(offenders.map((f) => f.replace(ROOT + '/', ''))).toEqual([]);
  });
});

describe('C4 globalSetup creates the lock directory before any worker starts', () => {
  it('global-setup.ts imports ensureBootstrapLockDir from ./helpers/bootstrap-lock.ts and calls it before returning  [red while absent]', () => {
    const src = read(GLOBAL_SETUP);
    expect(src).toMatch(/import\s*\{[^}]*\bensureBootstrapLockDir\b[^}]*\}\s*from\s*['"]\.\/helpers\/bootstrap-lock(?:\.ts)?['"]/);
    const call = src.search(/\bensureBootstrapLockDir\s*\(/);
    expect(call, 'a call to ensureBootstrapLockDir()').toBeGreaterThan(-1);
    expect(call).toBeLessThan(src.indexOf('return stop'));
    expect(call, 'before setRolePasswords, which runs the bootstrap').toBeLessThan(src.search(/\bsetRolePasswords\s*\(\)/));
  });
  it('the shared helper does the mkdtemp and the export (one implementation)', () => {
    const src = read(LOCK_MOD);
    expect(src).toMatch(/mkdtempSync\(/);
    expect(src).toMatch(/process\.env\.POLY_TEST_LOCK_DIR\s*=/);
  });
});

// --- C5 and C6 need SERIAL from the config --------------------------------------------------------------------------
type Cfg = { test?: Record<string, any> };
async function config(): Promise<{ SERIAL: string[]; cfg: Cfg }> {
  const m = (await import(pathToFileURL(CONFIG).href)) as { SERIAL?: string[]; default: Cfg };
  if (!Array.isArray(m.SERIAL)) throw new Error('tests/db/vitest.config.ts does not export SERIAL');
  return { SERIAL: m.SERIAL, cfg: m.default };
}
const FILES = readdirSync(join(ROOT, 'tests/db')).filter((f) => f.endsWith('.test.ts')).map((f) => `tests/db/${f}`).sort();

// A cluster-wide write or read: role DDL, role membership, ALTER SYSTEM, anything that looks across databases.
export function clusterWrites(text: string): string[] {
  const body = text.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const hits: string[] = [];
  for (const m of body.matchAll(/\bCREATE\s+ROLE\b|\bDROP\s+ROLE\b|\bALTER\s+SYSTEM\b|\bpg_locks\b|\bpg_stat_activity\b|\bpg_terminate_backend\b/gi)) hits.push(m[0]);
  for (const m of body.matchAll(/\bALTER\s+ROLE\b[^;`'"\n]*/gi)) if (!/\bIN\s+DATABASE\b/i.test(m[0])) hits.push(m[0]);
  for (const m of body.matchAll(/\b(?:GRANT|REVOKE)\s+(?![^;\n]*\bON\b)[a-z_]+(?:\s*,\s*[a-z_]+)*\s+(?:TO|FROM)\s/g)) hits.push(m[0]);
  return hits;
}

describe('C5 no test outside the serial project writes cluster-wide state', () => {
  it('the detector can fail: runner.test.ts trips it, and so do fixtures for each class', () => {
    expect(clusterWrites(read(join(ROOT, 'tests/db/runner.test.ts'))).length).toBeGreaterThan(0);
    for (const s of ['CREATE ROLE x', 'DROP ROLE x', 'ALTER ROLE x PASSWORD 1', 'ALTER SYSTEM SET a = 1', 'select * from pg_locks', 'pg_stat_activity', 'select pg_terminate_backend(1)', 'GRANT poly_owner TO poly_migrator;', 'REVOKE poly_owner FROM poly_migrator;']) {
      expect(clusterWrites(s), s).not.toEqual([]);
    }
    for (const s of ['ALTER ROLE poly_app IN DATABASE d SET a = 1', 'GRANT SELECT, INSERT ON public.t TO poly_app;', 'REVOKE EXECUTE ON FUNCTION f() FROM PUBLIC;']) expect(clusterWrites(s), s).toEqual([]);
  });
  it('every file outside SERIAL is clean  [red if: runner moves to the parallel project, or a parallel file gains a cluster write]', async () => {
    const { SERIAL } = await config();
    const parallel = FILES.filter((f) => !SERIAL.includes(f));
    expect(parallel.length).toBeGreaterThan(10);
    for (const f of parallel) expect(clusterWrites(read(join(ROOT, f))), f).toEqual([]);
  });
});

describe('C6 the vitest config shape', () => {
  const projectOf = (cfg: Cfg, name: string) => (cfg.test?.projects ?? []).find((p: any) => p?.test?.name === name);
  it('SERIAL is exactly runner, template-clone, ops-hardening, web-server, web-server-start and locked-routes (they bind the fixed port 3000), pgtap-membership, gate-check-membership (the role-membership plants) gate-check-role-setting (poly_auth cluster-wide setting, restored) account-inactive-race (reads pg_stat_activity to build a lock cycle) dashboard-timing (POLY-63: the 2-second render, timed without contention) contra-race (POLY-215 S6: reads pg_stat_activity, as account-inactive-race) and manual-entry-disabled (POLY-211: it drops ledger triggers inside rolled-back superuser transactions), as repo-relative paths that exist', async () => {
    const { SERIAL } = await config();
    // POLY-212: account-move-race reads pg_stat_activity to build the move's lock orders, as contra-race does
    // POLY-225 (ruling §6): search-timing (SC6 plan shape and timing) and search-cost (SC5 process-wide caps), ops area, serial
    // POLY-238: page-reads-plan (page plans over bulk fixtures, and the shared pool's settings after every page), ops area, serial
    expect([...SERIAL].sort()).toEqual(['tests/db/account-inactive-race.test.ts', 'tests/db/account-move-race.test.ts', 'tests/db/contra-race.test.ts', 'tests/db/dashboard-timing.test.ts', 'tests/db/gate-check-membership.test.ts', 'tests/db/gate-check-role-setting.test.ts', 'tests/db/locked-routes.test.ts', 'tests/db/manual-entry-disabled.test.ts', 'tests/db/ops-hardening.test.ts', 'tests/db/page-reads-plan.test.ts', 'tests/db/pgtap-membership.test.ts', 'tests/db/runner.test.ts', 'tests/db/search-cost.test.ts', 'tests/db/search-timing.test.ts', 'tests/db/template-clone.test.ts', 'tests/db/web-server-limits.test.ts', 'tests/db/web-server-start.test.ts', 'tests/db/web-server.test.ts']);
    for (const f of SERIAL) expect(existsSync(join(ROOT, f)), f).toBe(true);
  });
  it('projects db-parallel (groupOrder 0, fileParallelism true) and db-serial (groupOrder 1, fileParallelism false)', async () => {
    const { cfg, SERIAL } = await config();
    const par = projectOf(cfg, 'db-parallel');
    const ser = projectOf(cfg, 'db-serial');
    expect(par, 'project db-parallel').toBeDefined();
    expect(ser, 'project db-serial').toBeDefined();
    expect(par.test.sequence?.groupOrder).toBe(0);
    expect(par.test.fileParallelism).toBe(true);
    expect(ser.test.sequence?.groupOrder).toBe(1);
    expect(ser.test.fileParallelism).toBe(false);
    expect([...ser.test.include].sort()).toEqual([...SERIAL].sort());
    expect(par.test.include).toEqual(['tests/db/**/*.test.ts']);
    expect(par.test.exclude).toEqual(expect.arrayContaining(SERIAL));
  });
  it('globalSetup is at the root only (one container); maxWorkers is 3; hook and test timeouts are kept', async () => {
    const { cfg } = await config();
    expect(cfg.test?.globalSetup).toEqual(['tests/db/global-setup.ts']);
    for (const name of ['db-parallel', 'db-serial']) expect(projectOf(cfg, name)?.test?.globalSetup, name).toBeUndefined();
    expect(cfg.test?.maxWorkers).toBe(3);
    expect(cfg.test?.testTimeout).toBe(60_000);
    expect(cfg.test?.hookTimeout).toBe(300_000);
  });
  it('the two projects together select every tests/db/*.test.ts exactly once', async () => {
    const { SERIAL } = await config();
    const parallel = FILES.filter((f) => !SERIAL.includes(f));
    expect(new Set([...parallel, ...SERIAL]).size).toBe(FILES.length);
    expect(parallel.length + SERIAL.length).toBe(FILES.length);
  });
});

// POLY-141 T1/T4: one owner for the image tag and the build arguments.
describe('T1 pgtap-image.mjs owns PG_BASE, IMAGE and the build argv; pg.ts keeps no copy', () => {
  const HELPER = join(ROOT, 'tests/db/helpers/pgtap-image.mjs');
  const PG = join(ROOT, 'tests/db/helpers/pg.ts');
  it('pg.ts imports IMAGE, PG_BASE and buildArgv from ./pgtap-image.mjs  [red while pg.ts parses the FROM line itself]', () => {
    const src = read(PG);
    for (const name of ['IMAGE', 'PG_BASE', 'buildArgv']) {
      expect(src, name).toMatch(new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"]\\./pgtap-image\\.mjs['"]`));
    }
  });
  it('pg.ts has no FROM-line parsing, no Dockerfile read and no docker build argv of its own', () => {
    const src = read(PG).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    expect(src).not.toMatch(/startsWith\(['"]FROM /);
    expect(src).not.toContain('infra/postgres/Dockerfile');
    expect(src).not.toMatch(/'infra',\s*'postgres'/);
    expect(src).not.toMatch(/\['build'/);
    expect(src).not.toContain('--build-arg');
    expect(src).not.toMatch(/polycarpic-pgtap:/);
  });
  it('the helper is plain JS on node built-ins only, has a --build mode, and exports IMAGE, PG_BASE and buildArgv', async () => {
    expect(existsSync(HELPER), 'tests/db/helpers/pgtap-image.mjs').toBe(true);
    const src = read(HELPER);
    for (const m of src.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) expect(m[1], m[1]).toMatch(/^node:/);
    expect(src).toContain('--build');
    const m: any = await import(pathToFileURL(HELPER).href);
    expect(m.PG_BASE).toMatch(/^postgres:\d+\.\d+@sha256:[0-9a-f]{64}$/);
    expect(m.IMAGE).toBe(`polycarpic-pgtap:${m.PG_BASE.split('@sha256:')[1].slice(0, 12)}`);
    const argv: string[] = m.buildArgv();
    expect(Array.isArray(argv)).toBe(true);
    expect(argv).toContain('build');
    expect(argv).toContain(`PG_BASE=${m.PG_BASE}`);
    expect(argv).toContain(m.IMAGE);
    expect(argv[argv.length - 1]).toBe(join(ROOT, 'tests', 'db', 'docker'));
  });
  it('the helper reads the FROM line of infra/postgres/Dockerfile and checks the pin', () => {
    const src = read(HELPER);
    expect(src).toContain('infra');
    expect(src).toMatch(/FROM /);
    expect(src).toMatch(/sha256/);
  });
});

// Callers of the bootstrap outside vitest's globalSetup (the Web e2e server) have no POLY_TEST_LOCK_DIR unless they set it.
describe('every harness caller outside tests/db/*.test.ts sets the lock dir through ensureBootstrapLockDir() first', () => {
  const tracked = () => spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).stdout.split('\0').filter(Boolean);
  const callers = () => tracked().filter((f) =>
    /\.(ts|mjs|js|svelte)$/.test(f)
    && !f.startsWith('tests/db/') && !f.startsWith('tests/ci/') && !f.startsWith('.claude/')
    && /\b(?:freshDb|cloneMigrated)\s*\(/.test(read(join(ROOT, f)).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')));

  it('the search finds the e2e server (not vacuous)', () => {
    expect(callers()).toContain('apps/web/tests/e2e/serve.ts');
  });
  it('each caller imports ensureBootstrapLockDir from tests/db/helpers/bootstrap-lock.ts and calls it before the first freshDb/cloneMigrated call  [red while serve.ts leaves the dir unset]', () => {
    for (const f of callers()) {
      const src = read(join(ROOT, f));
      expect(src, f).toMatch(/import\s*\{[^}]*\bensureBootstrapLockDir\b[^}]*\}\s*from\s*['"][./]*tests\/db\/helpers\/bootstrap-lock\.ts['"]/);
      const ensure = src.search(/\bensureBootstrapLockDir\s*\(/);
      const first = src.search(/\b(?:freshDb|cloneMigrated)\s*\(/);
      expect(ensure, `${f}: a call to ensureBootstrapLockDir()`).toBeGreaterThan(-1);
      expect(ensure, `${f}: before the first bootstrap call`).toBeLessThan(first);
    }
  });
  it('ensureBootstrapLockDir() creates and exports a directory when unset, and keeps an existing value', async () => {
    if (!existsSync(LOCK_MOD)) throw new Error('tests/db/helpers/bootstrap-lock.ts does not exist');
    const m: any = await import(pathToFileURL(LOCK_MOD).href);
    expect(typeof m.ensureBootstrapLockDir, 'ensureBootstrapLockDir exported').toBe('function');
    withEnv({ POLY_TEST_LOCK_DIR: undefined }, () => {
      const d = m.ensureBootstrapLockDir();
      expect(existsSync(d)).toBe(true);
      expect(process.env.POLY_TEST_LOCK_DIR).toBe(d);
      expect(m.ensureBootstrapLockDir()).toBe(d);
      expect(m.withBootstrapLock(() => 3)).toBe(3);
    });
    const keep = scratchDir();
    withEnv({ POLY_TEST_LOCK_DIR: keep }, () => expect(m.ensureBootstrapLockDir()).toBe(keep));
  });
});

// POLY-143 item 4c (ruling §4c, R1): a port in tests/db is never derived from the pid. Two of those collided with a live socket on CI
// (EADDRINUSE 0.0.0.0:41620, :41368, :42508), because the range sits inside Linux's ephemeral range; the OS picks it now.
describe('POLY-143 R1: no tests/db port is derived from process.pid', () => {
  const PID_PORT = /\b\w*port\w*\s*(?::\s*[\w<>[\]| ]+)?=[^;\n]*process\.pid/i; // a name matching /port/i assigned an expression with process.pid
  const files = (d: string): string[] => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${d}/${e.name}`) : /\.(ts|mjs)$/.test(e.name) ? [`${d}/${e.name}`] : []));
  it('the detector can fail: it flags the old forms and leaves id arithmetic alone  [red if: the pattern matches nothing, so the test below is vacuous]', () => {
    for (const s of ['let port = 41000 + (process.pid % 500) * 4;', 'let port = 42100 + (process.pid % 300);', 'const authPort: number = 40000 + process.pid % 99;']) expect(PID_PORT.test(s), s).toBe(true);
    for (const s of ['const uid = 1000 + (process.pid % 90);', 'const port = await freePort("0.0.0.0");', 'const seed = process.pid; const x = report(seed)']) expect(PID_PORT.test(s), s).toBe(false);
  });
  it('no file under tests/db assigns process.pid arithmetic to a port name  [red on auth-service-main.test.ts and second-step-screens.test.ts before the fix]', () => {
    const bad = files('tests/db').filter((f) => PID_PORT.test(readFileSync(join(ROOT, f), 'utf8')));
    expect(bad).toEqual([]);
  });
  it('helpers/free-port.ts takes a free port on the address the service binds, not only on 127.0.0.1  [red if: the helper probes loopback only, which is not where the service listens]', async () => {
    const f = join(ROOT, 'tests/db/helpers/free-port.ts');
    if (!existsSync(f)) throw new Error('tests/db/helpers/free-port.ts does not exist');
    const m = (await import(pathToFileURL(f).href)) as { freePort: (host?: string) => Promise<number> };
    const net = await import('node:net');
    const p = await m.freePort('0.0.0.0');
    expect(p).toBeGreaterThan(1023);
    // a port held on 0.0.0.0 must not be handed out: hold one, ask for many, and bind each answer on 0.0.0.0
    const held = net.createServer(); await new Promise<void>((r) => held.listen(0, '0.0.0.0', () => r()));
    const heldPort = (held.address() as import('node:net').AddressInfo).port;
    try {
      const got = await Promise.all(Array.from({ length: 20 }, () => m.freePort('0.0.0.0')));
      expect(got).not.toContain(heldPort);
      for (const g of got) await new Promise<void>((r, j) => { const s = net.createServer().once('error', j).listen(g, '0.0.0.0', () => s.close(() => r())); });
    } finally { await new Promise<void>((r) => held.close(() => r())); }
  });
});

const psqlDir = mkdtempSync(join(tmpdir(), 'poly187-psql-'));
afterAll(() => rmSync(psqlDir, { recursive: true, force: true }));
let psqlN = 0;
/** A stand-in psql that prints `out` for --version and exits `code`. */
const fakePsql = (out: string, code = 0): string => {
  const f = join(psqlDir, `psql-${psqlN++}`);
  writeFileSync(f, `#!/bin/sh\n[ "$1" = --version ] || exit 99\nprintf '%s\\n' '${out}'\nexit ${code}\n`);
  chmodSync(f, 0o755);
  return f;
};

describe('POLY-187 row 2: the psql the harness runs must be 16 or later (POLY-147 R6, \\bind); stand-in psql scripts', () => {
  it.each([['psql (PostgreSQL) 14.10 (Homebrew)'], ['psql (PostgreSQL) 15.8'], ['psql (PostgreSQL) 9.6.24']])('%s is refused, naming the version  [red if: the check is removed or the bound lowered]', (out) => {
    expect(() => requirePsql16(null, fakePsql(out))).toThrow(`psql >= 16 is required for \\bind (found: ${out})`);
  });
  it.each([['psql (PostgreSQL) 16.0'], ['psql (PostgreSQL) 17.2'], ['psql (PostgreSQL) 18.1 (Homebrew)']])('%s is admitted  [red if: the bound is raised past 16, or the parse misreads the version]', (out) => {
    expect(() => requirePsql16(null, fakePsql(out))).not.toThrow();
  });
  it('a psql that fails, prints no version, or is missing is refused  [red if: an unreadable version passes]', () => {
    expect(() => requirePsql16(null, fakePsql('psql (PostgreSQL) 17.2', 1))).toThrow(/psql >= 16 is required/);
    expect(() => requirePsql16(null, fakePsql(''))).toThrow(/psql >= 16 is required for \\bind \(found: /);
    expect(() => requirePsql16(null, join(psqlDir, 'no-such-psql'))).toThrow(/psql >= 16 is required for \\bind \(found: .*ENOENT/);
  });
  it('the parse reads the major, not a minor or the build number', () => {
    expect(psqlMajor('psql (PostgreSQL) 14.10 (Homebrew)')).toBe(14);
    expect(psqlMajor('psql (PostgreSQL) 17.2 (Debian 17.2-1.pgdg120+1)')).toBe(17);
    expect(psqlMajor('psql (PostgreSQL) 16beta1')).toBe(16);
    expect(psqlMajor('')).toBe(0);
  });
  it('global-setup runs the check on the server it started, before anything else  [red if: the call is removed]', async () => {
    const src = read(GLOBAL_SETUP);
    expect(src).toMatch(/import \{ requirePsql16 \} from '\.\/helpers\/psql-version'/);
    expect(src).toMatch(/startServer\(\);\n\s*try \{ requirePsql16\(server\.container\); \} catch \(e\) \{ stopServer\(\); throw e; \}/);
  });
});
