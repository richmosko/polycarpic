// POLY-143 devops build, the review batch at 7d4c85e3 (seceng 143d, architect findings 7 to 10, ruling item 1 P8 and P9).
// Each test is written first and shown red on the parent. Titles end [red if: ...]. P9 (every step runs, every failure reported) is in
// pre-pr-continue.test.ts.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ROOT, steps, wf } from './helpers.ts';

const PRE_PR = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `poly143b-${p}-`));
const sh = (cmd: string, args: string[], cwd?: string) => spawnSync(cmd, args, { cwd, encoding: 'utf8' });

describe('P8 the cairn suite runs at the finish tier, and nothing else about its command changes', () => {
  const plan = (workflow?: string) => {
    const args = ['--plan', '--keys', 'node', '--cairn-run', 'true'];
    if (workflow) args.push('--workflow', workflow);
    const r = sh('node', [PRE_PR, ...args]);
    return { code: r.status, rows: r.stdout.split('\n').filter(Boolean).map((l) => l.split('\t')), err: r.stderr };
  };
  it('the plan marks "Run cairn Python suite" as a substitution whose command is the workflow\'s run plus " --gate finish"  [red if: the command is bare, or anything else about it changes]', () => {
    const real = steps(wf('ci.yml').jobs.cairn!).find((s) => s.name === 'Run cairn Python suite')!.run!.trim();
    const p = plan();
    expect(p.code, p.err).toBe(0);
    const row = p.rows.find((r) => r[1] === 'cairn' && r[2] === 'Run cairn Python suite');
    expect(row?.[0]).toBe('run');
    expect(row?.[3]).toBe(`sub: ${real} --gate finish`);
  });
  it('no other step carries a command substitution but actionlint and the secret scan  [red if: the finish tier leaks to the ledger-only step or to another run_tests.py call]', () => {
    const p = plan();
    const subs = p.rows.filter((r) => (r[3] ?? '').startsWith('sub: ')).map((r) => `${r[1]}:${r[2]}`).sort();
    expect(subs).toEqual(['cairn:Run cairn Python suite', 'guard:gitleaks over the PR range (C-82)']); // actionlint is off here: the ci key is not on; the secret scan is the other substitute
  });
  it('a changed command for that step is refused with exit 2  [red if: any run: body is rewritten, so a new flag would be swallowed]', () => {
    const w = JSON.parse(JSON.stringify(wf('ci.yml')));
    w.jobs.cairn.steps.find((s: { name?: string }) => s.name === 'Run cairn Python suite').run = 'python3 scripts/cairn/run_tests.py --serial';
    const f = join(tmp('wf'), 'ci.yml');
    writeFileSync(f, stringify(w));
    const p = plan(f);
    expect(p.code).toBe(2);
    expect(p.err).toMatch(/Run cairn Python suite/);
  });
});

describe('finding 7 and 8: the leg guard and its clock', () => {
  const guard = (env: Record<string, string>) => {
    const r = spawnSync('node', [join(ROOT, 'infra', 'ci', 'leg-budget.mjs')], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', ...env } });
    return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
  };
  it('the skip marker with no end passes silently, with or without a start  [red if: a leg where no e2e test is affected goes red]', () => {
    for (const env of [{ E2E_STEP_SKIPPED: '1' }, { E2E_STEP_SKIPPED: '1', E2E_STEP_START: '1000' }]) {
      const r = guard(env);
      expect([JSON.stringify(env), r.code, r.out, r.err]).toEqual([JSON.stringify(env), 0, '', '']);
    }
  });
  it('the marker together with a complete clock that is over budget still fails  [red if: the marker switches the guard off]', () => {
    expect(guard({ E2E_STEP_SKIPPED: '1', E2E_STEP_START: '1000', E2E_STEP_END: '1481' }).code).toBe(1);
  });
  it('the marker at any value but exactly 1 does not excuse a missing clock  [red if: a truthy value passes]', () => {
    for (const v of ['true', '0', ' 1', '', 'yes']) expect(guard({ E2E_STEP_SKIPPED: v }).code, JSON.stringify(v)).toBe(1);
  });
  const e2e = () => steps(wf('ci.yml').jobs.e2e!).find((s) => /turbo run e2e/.test(s.run ?? ''))!;
  it('the e2e step writes E2E_STEP_START on its first line, before the browser install  [red if: the clock starts after the install the cap also covers]', () => {
    const first = (e2e().run ?? '').split('\n').find((l) => l.trim() && !l.trim().startsWith('#'))!;
    expect(first).toMatch(/E2E_STEP_START=\$\(date \+%s\)"? >> "?\$GITHUB_ENV/);
  });
  it('the affected-only early exit writes E2E_STEP_SKIPPED=1 first  [red if: the guard cannot tell a skipped leg from a lost clock]', () => {
    const lines = (e2e().run ?? '').split('\n');
    const marker = lines.findIndex((l) => /E2E_STEP_SKIPPED=1"? >> "?\$GITHUB_ENV/.test(l));
    const exit0 = lines.findIndex((l) => /exit 0/.test(l) && /@poly\/web/.test(l));
    expect(marker, 'a line writing the marker').toBeGreaterThanOrEqual(0);
    expect(marker).toBeLessThanOrEqual(exit0);
    expect(lines[marker].indexOf('E2E_STEP_SKIPPED')).toBeLessThan(lines[marker].indexOf('exit 0'));
    expect(lines[marker]).toMatch(/@poly\/web/);
    expect(lines[marker]).toMatch(/E2E_FORCE/);
  });
});

describe('seceng: the F10 control reads the web bundle', () => {
  const src = () => readFileSync(join(ROOT, 'infra', 'ci', 'image.sh'), 'utf8');
  it('image.sh check must find x-sveltekit-version under /app/apps/web/build/server, or fail  [red if: an unreadable bundle passes the e2e search blind]', () => {
    const lines = src().split('\n').filter((l) => /x-sveltekit-version/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).toMatch(/\/app\/apps\/web\/build\/server/);
    expect(lines.join('\n')).toMatch(/exit 1/);
  });
});

describe('architect 9 and 10: the actionlint cache and the missing run= line', () => {
  const load = async () => (await import(PRE_PR)) as {
    prepareActionlint: (pinFile: string, o: { cacheDir: string; scratch: string; download: (url: string, dest: string) => void; platformKey: string }) => string;
    actionlintCacheDir: () => string;
    readCairnRun: (text: string) => string;
  };
  const fakeTarball = (dir: string, marker: string) => {
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src', 'actionlint'), `#!/bin/sh\necho ${marker}\n`, { mode: 0o755 });
    const tgz = join(dir, `${marker}.tgz`);
    expect(sh('tar', ['-czf', tgz, '-C', join(dir, 'src'), 'actionlint']).status).toBe(0);
    return { tgz, sha: createHash('sha256').update(readFileSync(tgz)).digest('hex') };
  };
  it('the cache directory is not the shared temporary directory  [red if: another local user can plant a file where the check looks]', async () => {
    const m = await load();
    const dir = m.actionlintCacheDir();
    expect(dir.startsWith(tmpdir())).toBe(false);
    expect(dir.startsWith('/tmp')).toBe(false);
    expect(dir.startsWith('/var/tmp')).toBe(false);
  });
  it('a cached tarball that does not match the pin is replaced by a fresh download and its binary is never run  [red if: the cache is trusted without a sha256 check]', async () => {
    const m = await load();
    const work = tmp('al');
    const good = fakeTarball(join(work, 'good'), 'GENUINE');
    const evil = fakeTarball(join(work, 'evil'), 'PLANTED');
    const key = 'testos_testarch';
    const pin = join(work, 'actionlint.json');
    writeFileSync(pin, JSON.stringify({ version: '9.9.9', sha256: { [key]: good.sha } }));
    const cacheDir = join(work, 'cache');
    mkdirSync(cacheDir, { recursive: true });
    copyFileSync(evil.tgz, join(cacheDir, 'actionlint-9.9.9-testos_testarch.tgz'));
    let downloads = 0;
    const bin = m.prepareActionlint(pin, { cacheDir, scratch: join(work, 'scratch'), platformKey: key, download: (_url, dest) => { downloads += 1; copyFileSync(good.tgz, dest); } });
    expect(downloads).toBe(1);
    expect(sh(bin, []).stdout.trim()).toBe('GENUINE');
  });
  it('a download that does not match the pin is refused, never unpacked  [red if: a wrong download is run]', async () => {
    const m = await load();
    const work = tmp('al2');
    const good = fakeTarball(join(work, 'good'), 'GENUINE');
    const evil = fakeTarball(join(work, 'evil'), 'PLANTED');
    const key = 'testos_testarch';
    const pin = join(work, 'actionlint.json');
    writeFileSync(pin, JSON.stringify({ version: '9.9.9', sha256: { [key]: good.sha } }));
    expect(() => m.prepareActionlint(pin, { cacheDir: join(work, 'cache'), scratch: join(work, 'scratch'), platformKey: key, download: (_u, dest) => copyFileSync(evil.tgz, dest) })).toThrow(/sha256/);
    expect(existsSync(join(work, 'scratch', 'actionlint'))).toBe(false);
  });
  it('a matching cached tarball is reused without a download and unpacked into the run\'s own scratch  [red if: the cache is never used]', async () => {
    const m = await load();
    const work = tmp('al3');
    const good = fakeTarball(join(work, 'good'), 'GENUINE');
    const key = 'testos_testarch';
    const pin = join(work, 'actionlint.json');
    writeFileSync(pin, JSON.stringify({ version: '9.9.9', sha256: { [key]: good.sha } }));
    const cacheDir = join(work, 'cache');
    mkdirSync(cacheDir, { recursive: true });
    copyFileSync(good.tgz, join(cacheDir, 'actionlint-9.9.9-testos_testarch.tgz'));
    const scratch = join(work, 'scratch');
    const bin = m.prepareActionlint(pin, { cacheDir, scratch, platformKey: key, download: () => { throw new Error('should not download'); } });
    expect(bin.startsWith(scratch)).toBe(true);
    expect(sh(bin, []).stdout.trim()).toBe('GENUINE');
  });
  it('readCairnRun refuses a detector output with no run= line  [red if: a missing line reads as false]', async () => {
    const m = await load();
    expect(m.readCairnRun('run=true\n')).toBe('true');
    expect(m.readCairnRun('x=1\nrun=ledger\n')).toBe('ledger');
    for (const bad of ['', 'x=1\n', 'run=maybe\n', 'run=\n']) expect(() => m.readCairnRun(bad), JSON.stringify(bad)).toThrow(/run=/);
  });
});
