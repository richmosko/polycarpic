// POLY-143 ruling item 1, "The secret scan runs locally", tests P11. `pre-pr` runs CI's gitleaks step with the operator's own gitleaks on PATH,
// checked against the pin in ci.yml's own `V=` line, with the same arguments CI passes, in the clean checkout. These tests use a stand-in
// `gitleaks` that records its arguments, working directory and GITLEAKS_* environment, so nothing here scans anything or downloads anything.
// The real-binary positive case (a dummy key in a scratch repository) is run by hand and recorded in red-run.md without quoting the key.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse, stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { ROOT, steps, wf, wfPath, type Workflow } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const STEP = 'gitleaks over the PR range (C-82)';
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `poly143-${p}-`));
const git = (cwd: string, ...a: string[]) => spawnSync('git', a, { cwd, encoding: 'utf8' });

/** The real gitleaks step of ci.yml, as the parsed step object. */
const realStep = () => {
  const s = steps(wf('ci.yml').jobs.guard!).find((x) => x.name === STEP);
  if (!s) throw new Error(`ci.yml has no step named "${STEP}"`);
  return JSON.parse(JSON.stringify(s)) as { name: string; run: string; env?: Record<string, string> };
};

/** The pin, read from the step's own V= line. */
const PIN = /^\s*V=(\d+\.\d+\.\d+)\s*$/m.exec(realStep().run)?.[1] ?? '';

const exec = (args: string[], cwd: string, env: Record<string, string>) =>
  { const r = spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8', env: { HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', XDG_CACHE_HOME: join(cwd, '.cache'), ...env } }); return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }; };

/** A directory of fake tools. `gitleaks` reports `version` and exits `exitCode`; every call is recorded under `rec`. `curl` and `wget` only record that they were called. */
function fakeTools(opts: { version: string | null; exitCode?: number }) {
  const bin = tmp('bin'); const rec = tmp('rec');
  const put = (name: string, body: string) => { const p = join(bin, name); writeFileSync(p, `#!/bin/sh\n${body}`); chmodSync(p, 0o755); };
  if (opts.version !== null) {
    put('gitleaks', `rec='${rec}'
if [ "$1" = version ]; then echo '${opts.version}'; exit 0; fi
printf '%s\\n' "$@" > "$rec/args"
pwd -P > "$rec/cwd"
env | grep '^GITLEAKS_' > "$rec/env" || true
: > "$rec/called"
exit ${opts.exitCode ?? 0}
`);
  }
  for (const n of ['curl', 'wget']) put(n, `: > '${rec}/${n}-called'\nexit 1\n`);
  return { bin, rec };
}

/** PATH holding the fakes, then node, git and the system tools, and no real gitleaks. */
function pathWith(bin: string): string {
  const links = tmp('links');
  for (const t of ['node', 'git']) {
    const p = spawnSync('sh', ['-c', `command -v ${t}`], { encoding: 'utf8' }).stdout.trim();
    symlinkSync(p, join(links, t));
  }
  return `${bin}:${links}:/usr/bin:/bin`;
}

type Fx = { d: string; wfFile: string; mergeBase: string };
/** A throwaway repository: commit 1 is origin/main, commit 2 is HEAD; the workflow has the real gitleaks step (edited by `edit`) and a step after it. */
function repo(rec: string, edit: (run: string) => string = (r) => r): Fx {
  const d = tmp('repo');
  git(d, 'init', '-q'); git(d, 'config', 'user.email', 'a@b.c'); git(d, 'config', 'user.name', 'qa');
  const s = realStep(); s.run = edit(s.run);
  mkdirSync(join(d, '.github', 'workflows'), { recursive: true });
  const wfFile = join(d, '.github', 'workflows', 'ci.yml');
  writeFileSync(wfFile, stringify({
    on: ['push'],
    jobs: {
      lint: { steps: [{ name: 'Nothing', run: 'true' }] },
      cairn: { steps: [{ name: 'Nothing', run: 'true' }] },
      guard: { steps: [s, { name: 'After the scan', run: `: > '${rec}/after'` }] },
    },
  }));
  writeFileSync(join(d, 'a.txt'), 'one\n');
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'one');
  const mergeBase = git(d, 'rev-parse', 'HEAD').stdout.trim();
  git(d, 'update-ref', 'refs/remotes/origin/main', mergeBase);
  writeFileSync(join(d, 'a.txt'), 'two\n');
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'two');
  return { d, wfFile, mergeBase };
}
const runArgs = (f: Fx) => ['--repo', f.d, '--workflow', f.wfFile, '--keys', 'node', '--cairn-run', 'false', '--no-install'];
const runWith = (version: string | null, o: { exitCode?: number; edit?: (r: string) => string; env?: Record<string, string> } = {}) => {
  const t = fakeTools({ version, exitCode: o.exitCode });
  const f = repo(t.rec, o.edit);
  const r = exec(runArgs(f), f.d, { PATH: pathWith(t.bin), ...(o.env ?? {}) });
  return { ...r, ...f, ...t, called: existsSync(join(t.rec, 'called')) };
};
const text = (r: { out: string; err: string }) => `${r.out}\n${r.err}`;

describe('pre-pr secret scan (P11): the plan', () => {
  const planRows = (workflow?: string) => {
    const r = spawnSync('node', [SCRIPT, '--plan', '--keys', 'node,layers,db,image,ci,e2e,backup,provision,deploy', '--cairn-run', 'true', ...(workflow ? ['--workflow', workflow] : [])], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp' } });
    return { r, row: (r.stdout ?? '').split('\n').map((l) => l.split('\t')).find((c) => c[1] === 'guard' && c[2] === STEP) };
  };
  const fixture = (edit: (run: string) => string): string => {
    const w = parse(readFileSync(wfPath('ci.yml'), 'utf8')) as Workflow;
    const s = steps(w.jobs.guard!).find((x) => x.name === STEP)!;
    s.run = edit(s.run!);
    const f = join(tmp('wf'), 'ci.yml'); writeFileSync(f, stringify(w)); return f;
  };
  it('the plan lists the step as run, never skip, and prints the substituted command with --redact  [red if: the step stays in SKIP]', () => {
    const { r, row } = planRows();
    expect(r.status, r.stderr).toBe(0);
    expect(row, 'a gitleaks row in the guard plan').toBeDefined();
    expect(row![0]).toBe('run');
    expect(row![3]).toMatch(/gitleaks git .*--redact/);
  });
  it('the pin is read from the step\'s V= line: a fixture with V=9.9.9 prints and requires 9.9.9  [red if: the version is restated in pre-pr]', () => {
    const { row } = planRows(fixture((run) => run.replace(/\bV=\S+/, 'V=9.9.9')));
    expect(row![3]).toContain('9.9.9');
    expect(row![3]).not.toContain(PIN);
  });
  it('a step with no V= line, or two V= lines, is refused with exit 2, naming the step  [red if: the pin is guessed or the first line wins]', () => {
    for (const [what, edit] of [['no V=', (r: string) => r.replace(/^\s*V=\S+\n/m, '')], ['two V=', (r: string) => r.replace(/^(\s*)V=(\S+)\n/m, '$1V=$2\n$1V=1.2.3\n')]] as const) {
      const r = spawnSync('node', [SCRIPT, '--plan', '--keys', 'node', '--cairn-run', 'true', '--workflow', fixture(edit)], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp' } });
      expect([what, r.status]).toEqual([what, 2]);
      expect(r.stderr, what).toContain(STEP);
    }
  });
  it('a CI invocation that drops --redact, changes --log-opts, or adds an argument is refused with exit 2  [red if: the local scan can drift from CI\'s arguments]', () => {
    for (const [what, edit] of [
      ['no --redact', (r: string) => r.replace(' --redact', '')],
      ['another range', (r: string) => r.replace('"${BASE}..HEAD"', '"${BASE}...HEAD"')],
      ['an added flag', (r: string) => r.replace(' --no-banner', ' --no-banner --report-path out.json')],
      ['no --no-banner', (r: string) => r.replace(' --no-banner', '')],
    ] as const) {
      const f = fixture(edit);
      expect(readFileSync(f, 'utf8'), `${what}: the fixture changed something`).not.toBe(readFileSync(wfPath('ci.yml'), 'utf8'));
      const r = spawnSync('node', [SCRIPT, '--plan', '--keys', 'node', '--cairn-run', 'true', '--workflow', f], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp' } });
      expect([what, r.status]).toEqual([what, 2]);
      expect(r.stderr, what).toContain(STEP);
    }
  });
});

describe('pre-pr secret scan (P11): the run, against a stand-in gitleaks', () => {
  it('control: the pin is the one in ci.yml and a stand-in at that version runs  [red if: the fixture or the stand-in is broken, so the cases below prove nothing]', () => {
    expect(PIN).toMatch(/^\d+\.\d+\.\d+$/);
    const r = runWith(PIN);
    expect(r.code, text(r)).toBe(0);
    expect(r.called, 'the stand-in was run').toBe(true);
  });
  it('no gitleaks on PATH fails the step by name, names the pin, never skips, and the next step still runs  [red if: a missing binary is a skip or a download]', () => {
    const r = runWith(null);
    expect(r.code, text(r)).toBe(1);
    expect(text(r)).toMatch(new RegExp(`FAILED[^\\n]*${STEP.replace(/[()]/g, '\\$&')}`));
    expect(text(r)).toContain(PIN);
    expect(text(r)).toMatch(/gitleaks/i);
    expect(existsSync(join(r.rec, 'after')), 'the step after it ran').toBe(true);
  });
  it('a stand-in reporting 8.30.0 fails the step and names both versions, without running a scan  [red if: any version is accepted]', () => {
    const wrong = '0.0.1';
    const r = runWith(wrong);
    expect(r.code, text(r)).toBe(1);
    expect(text(r)).toContain(PIN);
    expect(text(r)).toContain(wrong);
    expect(r.called, 'a wrong version must not scan').toBe(false);
    expect(existsSync(join(r.rec, 'after'))).toBe(true);
  });
  // POLY-187 row 18: one pre-pr run per case (about 0.45 s each on the Mac), so no case carries four runs against a 5 s default limit.
  const [pa, pb, pc] = PIN.split('.').map(Number) as [number, number, number];
  it.each([`${pa}.${pb}.${pc - 1}`, `${PIN}0`, `${PIN}-rc1`, `${pa}.${pb}.${pc + 1}`])('a one-patch-lower version fails too, and a longer version string that merely starts with the pin fails: %j  [red if: a prefix or a numeric compare is used]', (v) => {
    const r = runWith(v);
    expect([v, r.code]).toEqual([v, 1]);
    expect([v, r.called]).toEqual([v, false]);
  });
  it.each([`v${PIN}`, PIN, `${PIN}\n`])(`the pin with a leading v, and the bare pin, both run: %j  [red if: the v prefix is not removed]`, (v) => {
    const r = runWith(v);
    expect([v, r.code, text(r)]).toEqual([v, 0, text(r)]);
    expect([v, r.called]).toEqual([v, true]);
  });
  it(`two leading v are not the pin  [red if: more than one v is removed]`, () => {
    const two = runWith(`vv${PIN}`);
    expect(two.code, 'two leading v are not the pin').toBe(1);
  });
  it('the stand-in gets exactly `git --redact --no-banner --log-opts <merge-base>..HEAD .`, in the clean checkout, never the working tree  [red if: an argument is dropped, or the scan runs in the repository itself]', () => {
    const r = runWith(PIN);
    expect(r.code, text(r)).toBe(0);
    const args = readFileSync(join(r.rec, 'args'), 'utf8').split('\n').filter((l, i, all) => i < all.length - 1 || l !== '');
    expect(args).toEqual(['git', '--redact', '--no-banner', '--log-opts', `${r.mergeBase}..HEAD`, '.']);
    const cwd = readFileSync(join(r.rec, 'cwd'), 'utf8').trim();
    expect(cwd).not.toBe(realpathSync(r.d));
    expect(cwd.endsWith('/checkout'), `the working directory ${cwd} is pre-pr's clean checkout`).toBe(true);
  });
  it('no report file: no report flag is passed and the repository is left untouched  [red if: a report path is added]', () => {
    const r = runWith(PIN);
    const args = readFileSync(join(r.rec, 'args'), 'utf8');
    expect(args).not.toMatch(/report|--baseline|--config|-c\b|--verbose|--exit-code/i);
    expect(git(r.d, 'status', '--porcelain').stdout.trim(), 'nothing was written into the repository').toBe('');
  });
  it('a stand-in that exits 1 (a finding) fails this step, and the step after it and the other jobs still run  [red if: a finding stops the run, or passes]', () => {
    const r = runWith(PIN, { exitCode: 1 });
    expect(r.code, text(r)).toBe(1);
    expect(text(r)).toMatch(new RegExp(`FAILED[^\\n]*${STEP.replace(/[()]/g, '\\$&')}`));
    expect(existsSync(join(r.rec, 'after')), 'the step after the scan ran').toBe(true);
    expect(text(r)).toMatch(/ok\s+lint: Nothing/);
  });
  it('nothing is downloaded: curl and wget on PATH are never called by this step  [red if: the step keeps CI\'s curl line]', () => {
    const r = runWith(PIN);
    expect(existsSync(join(r.rec, 'curl-called')), 'curl').toBe(false);
    expect(existsSync(join(r.rec, 'wget-called')), 'wget').toBe(false);
    const w = runWith(null);
    expect(existsSync(join(w.rec, 'curl-called')), 'curl, with no binary').toBe(false);
  });
  it('a GITLEAKS_CONFIG (or any GITLEAKS_*) in pre-pr\'s own environment never reaches the stand-in  [red if: a stray config can scan with other rules and pass what CI fails (seceng)]', () => {
    const r = runWith(PIN, { env: { GITLEAKS_CONFIG: '/nonexistent/rules.toml', GITLEAKS_ENABLE_RULES: 'x', GITLEAKS_LOG_LEVEL: 'debug' } });
    expect(r.code, text(r)).toBe(0);
    expect(r.called).toBe(true);
    expect(readFileSync(join(r.rec, 'env'), 'utf8').trim(), 'GITLEAKS_* seen by the scan').toBe('');
  });
  it('control for the check above: the stand-in does record a GITLEAKS_ variable when one is passed to it directly  [red if: the recorder cannot see the variable, so the test above proves nothing]', () => {
    const t = fakeTools({ version: PIN });
    spawnSync(join(t.bin, 'gitleaks'), ['git'], { env: { PATH: '/usr/bin:/bin', GITLEAKS_CONFIG: 'seen' }, cwd: t.rec });
    expect(readFileSync(join(t.rec, 'env'), 'utf8')).toContain('GITLEAKS_CONFIG=seen');
  });
  it('the closing "left to CI" line no longer names gitleaks  [red if: the scan is reported as left to CI when it ran here]', () => {
    const r = runWith(PIN);
    const line = text(r).split('\n').find((l) => /left to CI/.test(l));
    expect(line, 'the left-to-CI line is printed').toBeDefined();
    expect(line!).not.toMatch(/gitleaks/i);
  });
});
