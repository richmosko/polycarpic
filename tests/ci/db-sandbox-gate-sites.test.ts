// POLY-224 ruling Addendum 5 (tests/db E1-E3): each site (the socket files, found by grep, plus S3 and S7) skips locally only on its own fault, with CI unset and the
// sandbox seen; in every other state the fault fails the file and names the cause. One pin per site, plus gateFile run for real.
//
// gateFile: a throwaway vitest project under temp/ gates one test on a planted fault; a child vitest runs it with CI set, CI unset
// and no fault, and its exit code and output are read. The sites: each file's gate is read from its source (the db files need
// containers, so they cannot run here); every case names the line shape the ruling's form needs, and a site planted out reads red.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { psRefusal, refusalMessage, sandboxOn } from '../db/helpers/sandbox-gate';

const ROOT = resolve(__dirname, '..', '..');
const GATE = join(ROOT, 'tests/db/helpers/sandbox-gate.ts');
const db = (name: string): string => readFileSync(join(ROOT, 'tests/db', `${name}.test.ts`), 'utf8');
const NOT_ALLOWED = 'the sandbox fault is not allowed to skip here';

afterEach(() => vi.unstubAllEnvs());

describe('gateFile, run in a child vitest', () => {
  const scratch = join(ROOT, 'temp');
  mkdirSync(scratch, { recursive: true });
  const dir = mkdtempSync(join(scratch, 'poly224-gate-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'vitest.config.mjs'), "export default { test: { include: ['*.test.ts'] } };\n");
  writeFileSync(join(dir, 'gate.test.ts'), [
    "import { expect, it } from 'vitest';",
    `import { gateFile } from ${JSON.stringify(GATE)};`,
    "const gate = gateFile(process.env.POLY224_PLANTED_FAULT || null);",
    "it.skipIf(gate.skip)('the gated body', () => { expect(1).toBe(1); });",
    '',
  ].join('\n'));
  const vitest = join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs');

  const child = (env: Record<string, string | undefined>) => {
    const e: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...process.env, ...env })) if (v !== undefined && k !== 'VITEST' && !k.startsWith('VITEST_')) e[k] = v;
    if (env.CI === undefined) delete e.CI;
    const r = spawnSync(process.execPath, [vitest, 'run', '--configLoader', 'runner', '-c', join(dir, 'vitest.config.mjs'), '--root', dir],
      { cwd: dir, env: e, encoding: 'utf8', timeout: 60_000 });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const FAULT = 'listen EPERM (a Unix socket bind)';

  it('a fault with CI set fails the file, naming the cause and CI  [red if: CI lets a fault skip]', () => {
    const r = child({ CI: 'true', POLY224_PLANTED_FAULT: FAULT });
    expect(r.status, r.out).toBe(1);
    expect(r.out).toContain(NOT_ALLOWED);
    expect(r.out).toContain(`${FAULT}: the sandbox refused it, and this is not a local sandboxed shell (CI=true)`);
  });

  it('a fault with CI unset skips only where the sandbox is on, and fails elsewhere  [red if: a fault skips on an unsandboxed machine]', () => {
    const r = child({ CI: undefined, POLY224_PLANTED_FAULT: FAULT });
    if (sandboxOn()) {
      expect(r.status, r.out).toBe(0);
      expect(r.out).not.toContain(NOT_ALLOWED);
      expect(r.out).toMatch(/1 skipped/);
    } else {
      expect(r.status, r.out).toBe(1);
      expect(r.out).toContain(`${FAULT}: the sandbox refused it, and this is not a local sandboxed shell (CI=unset)`);
    }
  });

  it('no fault: the body runs and passes, with CI set or not (control)', () => {
    for (const CI of ['true', undefined]) {
      const r = child({ CI, POLY224_PLANTED_FAULT: undefined });
      expect(r.status, r.out).toBe(0);
      expect(r.out).toMatch(/1 passed/);
      expect(r.out).not.toContain(NOT_ALLOWED);
    }
  });
});

describe('the detectors', () => {
  it('psRefusal names a ps that cannot be started', () => {
    vi.stubEnv('PATH', '/nonexistent-poly224');
    expect(psRefusal()).toBe('ps refused');
  });
  it('refusalMessage says CI=unset when CI is unset', () => {
    vi.stubEnv('CI', undefined);
    expect(refusalMessage('ps refused')).toContain('(CI=unset)');
  });
});

const SOCKET_SITES = ['chart-provider-ingest', 'import-couple-staging', 'import-first-range', 'import-poll', 'import-schedule-due', 'import-writer', 'per-entity-lock'];
const HOOK = /^(beforeAll|afterAll|beforeEach|afterEach)\(/;
const BINDS = /startTestParser|startFakeParser|helpers\/parser/;

describe('E1: the socket list is complete', () => {
  it('every tests/db file that starts the parser fake is a gated site, and no other helper reaches parser.ts  [red if: a new file binds a Unix socket ungated]', () => {
    const dir = join(ROOT, 'tests/db');
    const binding = readdirSync(dir).filter((f) => f.endsWith('.test.ts') && BINDS.test(readFileSync(join(dir, f), 'utf8'))).map((f) => f.replace(/\.test\.ts$/, ''));
    expect(binding.sort()).toEqual([...SOCKET_SITES].sort());
    const helpers = readdirSync(join(dir, 'helpers')).filter((f) => f.endsWith('.ts') && f !== 'parser.ts');
    expect(helpers.filter((f) => /from '\.\/parser(\.ts)?'|startTestParser|startFakeParser/.test(readFileSync(join(dir, 'helpers', f), 'utf8')))).toEqual([]);
  });
});

describe('E1: the socket files gate at file top', () => {
  for (const name of SOCKET_SITES) {
    it(`${name}: gateFile(await socketRefusal()) before any hook; every top-level describe/it skips on it; every hook returns on it  [red if: a block or hook runs past a refused bind]`, () => {
      const src = db(name);
      const lines = src.split('\n');
      expect(src).toMatch(/^import \{[^}]*\bgateFile\b[^}]*\bsocketRefusal\b[^}]*\} from '\.\/helpers\/sandbox-gate';$/m);
      const gateAt = lines.findIndex((l) => /^const gate = gateFile\(await socketRefusal\(\)\);/.test(l));
      expect(gateAt, 'one file-top gate').toBeGreaterThanOrEqual(0);
      expect(lines.filter((l) => /^const gate = /.test(l))).toHaveLength(1);
      const firstUse = lines.findIndex((l) => HOOK.test(l) || /^(describe|it|test)\b/.test(l));
      expect(gateAt).toBeLessThan(firstUse);

      const ungated = lines.filter((l) => /^(describe|it|test)\b/.test(l) && !/^(describe|it|test)\.skipIf\(gate\.skip\)\(/.test(l));
      expect(ungated, 'a top-level block not gated').toEqual([]);
      expect(lines.filter((l) => /^(describe|it|test)\.skipIf\(gate\.skip\)\(/.test(l)).length).toBeGreaterThan(0);

      // each hook's first statement is the early return (on its own line or the hook's)
      const hooks = lines.map((l, i) => (HOOK.test(l) ? lines.slice(i, i + 3).join('\n') : null)).filter((h): h is string => h !== null);
      expect(hooks.length).toBeGreaterThan(0);
      expect(hooks.filter((h) => !/^\w+\((async )?\(\) => \{\s*if \(gate\.skip\) return;/.test(h)).map((h) => h.split('\n')[0]), 'a hook that runs on a gated file').toEqual([]);

      expect(src.match(/skipIf\(/g)?.length).toBe(src.match(/skipIf\(gate\.skip\)/g)?.length);
      expect(src).not.toMatch(/\b(it|describe|test)\.skip\(|ctx\.skip\(|\bmayskip\(/);
    });
  }
});

describe('E2: web-server-start skips S3 only on the Mach refusal', () => {
  it('chromium.launch catches: a non-Mach error rethrows, a Mach refusal throws the named cause unless mayskip, then the one ctx.skip  [red if: any launch error skips, or CI skips]', () => {
    const src = db('web-server-start');
    const at = src.indexOf('await chromium.launch(');
    expect(at).toBeGreaterThan(0);
    const block = src.slice(at, src.indexOf('if (browser === null) { ctx.skip(); return; }', at) + 1);
    expect(block.length, 'the skip follows the launch').toBeGreaterThan(1);
    const order = ['.catch((e: unknown) => {', 'if (!isMachRefusal(m)) throw e;', "if (!mayskip()) throw new Error(refusalMessage('Chromium Mach rendezvous refused'));", 'return null;'];
    let pos = 0;
    for (const s of order) { const i = block.indexOf(s, pos); expect(i, `in order: ${s}`).toBeGreaterThanOrEqual(0); pos = i; }
    expect(src.match(/ctx\.skip\(/g)).toHaveLength(1);
  });
});

describe('E3: web-server-limits checks ps before it reads any RSS', () => {
  it('S7 asks psRefusal before the first rssMiB, throws the named cause unless mayskip; rssMiB throws a named error on a failed ps  [red if: a refused ps skips in CI or reads as 0 MiB]', () => {
    const src = db('web-server-limits');
    const psAt = src.indexOf('const ps = psRefusal();');
    expect(psAt).toBeGreaterThan(0);
    expect(src.slice(psAt)).toMatch(/^const ps = psRefusal\(\);[^\n]*\n\s*if \(ps !== null\) \{ if \(!mayskip\(\)\) throw new Error\(refusalMessage\(ps\)\); ctx\.skip\(\); \}/);
    const calls = [...src.matchAll(/rssMiB\(pid\)/g)].map((m) => m.index ?? 0);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((i) => i < psAt), 'an RSS read before the ps check').toEqual([]);
    const def = src.slice(src.indexOf('const rssMiB = '), src.indexOf('return kib / 1024;'));
    expect(def).toContain("throw new Error(`ps could not read the server's RSS");
    expect(def).toMatch(/r\.error !== undefined \|\| r\.status !== 0 \|\| !Number\.isFinite\(kib\) \|\| kib <= 0/);
  });
});
