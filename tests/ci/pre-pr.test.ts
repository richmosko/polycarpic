// POLY-143 ruling §1 (the pre-PR check), tests P1 to P6, written first and red until infra/ci/pre-pr.mjs exists.
// The contract these tests pin (the builder implements to it; any change of it is a ruling change):
//   node infra/ci/pre-pr.mjs --plan [--keys <csv of true keys>] [--cairn-run true|false|ledger] [--workflow <file>] [--jobs <csv>]
//     prints one line per step of the listed jobs (default lint,cairn,guard), in order: `<run|skip|refuse>\t<job>\t<step name>`.
//     Exit 0 when nothing is refused; exit 2 when any step is refused (a `uses:` step not in SKIP, an `if:` the evaluator cannot read,
//     a `${{ }}` in env: it cannot resolve) or when a SKIP name is not a step of the workflow. The message on stderr names the step or entry.
//     A step whose `if:` is false for the keys is printed `skip` (not run); `--keys` absent means every key false.
//   node infra/ci/pre-pr.mjs --repo <dir> --workflow <file> --keys <csv> --cairn-run <v> --no-install
//     runs the planned steps in a clean `git worktree add --detach` checkout of <dir>'s HEAD (no pnpm install with --no-install),
//     removes the worktree on exit, and prints a first line naming uncommitted changes when the tree is dirty. Exit 0 all green, 1 a step failed.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { ROOT, steps, wf, wfPath, type Workflow } from './helpers.ts';
import { evalIf } from '../../infra/ci/pre-pr.mjs';

const SCRIPT = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const ALL = 'node,layers,db,image,ci,e2e,backup,provision,deploy';
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `poly143-${p}-`));
const exec = (args: string[], cwd = ROOT, env: Record<string, string> = {}) => {
  if (!existsSync(SCRIPT)) throw new Error('infra/ci/pre-pr.mjs does not exist');
  const r = spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', ...env } });
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
};
const plan = (args: string[] = []) => {
  const r = exec(['--plan', '--keys', ALL, '--cairn-run', 'true', ...args]);
  const rows = r.out.split('\n').filter(Boolean).map((l) => l.split('\t') as [string, string, string]);
  return { ...r, rows };
};
/** A copy of ci.yml with `edit` applied to the parsed workflow, written to a temp file. */
const fixture = (edit: (w: Workflow) => void): string => {
  const w = parse(readFileSync(wfPath('ci.yml'), 'utf8')) as Workflow;
  edit(w);
  const f = join(tmp('wf'), 'ci.yml');
  writeFileSync(f, stringify(w));
  return f;
};

describe('pre-pr --plan: derived from ci.yml, never listed (P1 to P3)', () => {
  it('P1 every step of lint, cairn and guard is listed once, in order, as run or skip, and nothing is refused  [red if: the list is hard-coded, so a step added to ci.yml drops out]', () => {
    const p = plan();
    expect(p.code, p.err).toBe(0);
    for (const job of ['lint', 'cairn', 'guard']) {
      const want = steps(wf('ci.yml').jobs[job]!).map((s, i) => s.name ?? `#${i}`);
      const got = p.rows.filter((r) => r[1] === job);
      expect(got.map((r) => r[2]), job).toEqual(want);
      for (const r of got) expect(['run', 'skip'], `${job}: ${r[2]}`).toContain(r[0]);
    }
  });
  it('P1 a step added to a copy of ci.yml shows up as `run`  [red if: the list ignores the file it is given]', () => {
    const f = fixture((w) => { w.jobs.lint!.steps!.push({ name: 'Brand new check', run: 'echo hi' }); });
    const p = plan(['--workflow', f]);
    expect(p.code, p.err).toBe(0);
    expect(p.rows).toContainEqual(['run', 'lint', 'Brand new check']);
  });
  it('P1 the guard job\'s node checks and its gitleaks step are run steps, and there is exactly one gitleaks row  [red if: guard steps are not derived, or the secret scan is skipped (ruling item 1: it runs locally with the pinned gitleaks)]', () => {
    const p = plan();
    const guard = p.rows.filter((r) => r[1] === 'guard');
    const runs = guard.filter((r) => r[0] === 'run').map((r) => r[2]).join('|');
    expect(runs).toMatch(/pins|check-pins/i);
    const gl = guard.filter((r) => /gitleaks/i.test(r[2]));
    expect(gl, 'one gitleaks row in the guard plan').toHaveLength(1);
    expect(gl.every((r) => r[0] === 'run'), JSON.stringify(gl)).toBe(true);
  });
  it('P1 a step whose `if:` is false for the keys is skipped; with the key on it runs  [red if: `if:` is ignored]', () => {
    const f = fixture((w) => { w.jobs.lint!.steps!.push({ name: 'Layers only', if: "needs.changes.outputs.layers == 'true'", run: 'echo l' }); });
    const off = exec(['--plan', '--keys', 'node', '--cairn-run', 'true', '--workflow', f]);
    const on = exec(['--plan', '--keys', 'layers', '--cairn-run', 'true', '--workflow', f]);
    expect(off.out).toContain('skip\tlint\tLayers only');
    expect(on.out).toContain('run\tlint\tLayers only');
  });
  it('P2 a SKIP name that is not in ci.yml exits 2 and names the entry  [red if: a stale SKIP entry is ignored]', () => {
    // rename a step the real SKIP table names (the first uses: step of lint is Checkout)
    const f = fixture((w) => { const s = w.jobs.lint!.steps!.find((x) => x.name === 'Checkout')!; s.name = 'Fetch the sources'; });
    const r = exec(['--plan', '--keys', ALL, '--cairn-run', 'true', '--workflow', f]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/Checkout/);
  });
  it('P3 an `if:` outside the grammar is refused with exit 2 naming the step  [red if: the evaluator defaults to false and the step drops silently]', () => {
    const f = fixture((w) => { w.jobs.lint!.steps!.push({ name: 'Actor gated', if: "github.actor == 'x'", run: 'echo a' }); });
    const r = exec(['--plan', '--keys', ALL, '--cairn-run', 'true', '--workflow', f]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/Actor gated/);
  });
  it("P3 `!=` and `&&` read as GitHub reads them, and an unreadable term refuses even beside a false one  [red if: != is read as ==, && binds looser than ||, or evaluation stops before the bad term]", () => {
    const n = (k: string, op = '==') => `needs.changes.outputs.${k} ${op} 'true'`;
    const expr = `${n('node')} && ${n('ci', '!=')} || ${n('image')} && ${n('ci', '!=')}`;
    const at = (...k: string[]) => evalIf(expr, new Set(k), 'true');
    expect([at('node'), at('image'), at('node', 'ci'), at('image', 'ci'), at()]).toEqual([true, true, false, false, false]);
    expect(evalIf(`${n('node')} || ${n('image')} && ${n('db')}`, new Set(['node']), 'true')).toBe(true);
    expect(() => evalIf(`${n('nope')} && github.actor == 'x'`, new Set(), 'true')).toThrow(/cannot read/);
  });
  it('P3 a `uses:` step that is not in SKIP is refused with exit 2 naming the step  [red if: unknown actions pass]', () => {
    const f = fixture((w) => { w.jobs.lint!.steps!.push({ name: 'Some new action', uses: 'actions/example@0000000000000000000000000000000000000000' }); });
    const r = exec(['--plan', '--keys', ALL, '--cairn-run', 'true', '--workflow', f]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/Some new action/);
  });
  it('P3 a step whose env or run holds a secret or the github token is refused by name, never filled from the local environment (seceng 7)  [red if: the secret is taken from process.env, or the step runs]', () => {
    for (const [what, step] of [
      ['env secret', { name: 'Uses a secret', env: { T: '${{ secrets.DEPLOY_KEY }}' }, run: 'echo s' }],
      ['run secret', { name: 'Run secret', run: 'echo ${{ secrets.DEPLOY_KEY }}' }],
      ['env github.token', { name: 'Token env', env: { GH_TOKEN: '${{ github.token }}' }, run: 'echo t' }],
      ['run github.token', { name: 'Token run', run: 'curl -H "Authorization: ${{ github.token }}" x' }],
    ] as const) {
      const f = fixture((w) => { w.jobs.lint!.steps!.push({ ...step }); });
      const r = spawnSync('node', [SCRIPT, '--plan', '--keys', ALL, '--cairn-run', 'true', '--workflow', f], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', DEPLOY_KEY: 'LEAKED', GITHUB_TOKEN: 'LEAKED', GH_TOKEN: 'LEAKED' } });
      expect([what, r.status]).toEqual([what, 2]);
      expect(r.stderr).toContain(step.name);
      expect(r.stdout + r.stderr).not.toContain('LEAKED');
    }
  });
  it('P7 the gitleaks step is listed as run (the local pinned gitleaks, with --redact), never skip; its step in ci.yml is untouched  [red if: the step stays in SKIP, or is dropped from the plan]', () => {
    const p = plan();
    const row = p.out.split('\n').map((l) => l.split('\t')).find((r) => r[1] === 'guard' && /gitleaks/i.test(r[2] ?? ''));
    expect(row, 'a gitleaks row in the guard plan').toBeDefined();
    expect(row![0]).toBe('run');
    expect(row![3]).toMatch(/--redact/);
    expect(row![3]).not.toContain('CI runs it over the PR range');
  });
  it('P3 an unresolvable `${{ }}` in a step env is refused  [red if: the expression is passed through as text]', () => {
    const f = fixture((w) => { w.jobs.lint!.steps!.push({ name: 'Secret env', env: { X: '${{ secrets.NOPE }}' }, run: 'echo s' }); });
    const r = exec(['--plan', '--keys', ALL, '--cairn-run', 'true', '--workflow', f]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/Secret env/);
  });
});

describe('pre-pr runs in a clean checkout of HEAD (P4)', () => {
  const git = (cwd: string, ...a: string[]) => spawnSync('git', a, { cwd, encoding: 'utf8' });
  function repo(): string {
    const d = tmp('repo');
    git(d, 'init', '-q'); git(d, 'config', 'user.email', 'a@b.c'); git(d, 'config', 'user.name', 'qa');
    mkdirSync(join(d, '.github', 'workflows'), { recursive: true });
    writeFileSync(join(d, 'check.mjs'), "import './untracked.mjs';\n");
    writeFileSync(join(d, '.github', 'workflows', 'ci.yml'), stringify({
      on: ['push'],
      jobs: { lint: { steps: [{ name: 'Check imports', run: 'node check.mjs' }] }, cairn: { steps: [{ name: 'Nothing', run: 'true' }] }, guard: { steps: [{ name: 'Nothing', run: 'true' }] } },
    }));
    git(d, 'add', '-A'); git(d, 'commit', '-qm', 'x');
    writeFileSync(join(d, 'untracked.mjs'), 'export {};\n'); // present in the working tree only
    return d;
  }
  const args = (d: string) => ['--repo', d, '--workflow', join(d, '.github', 'workflows', 'ci.yml'), '--keys', 'node', '--cairn-run', 'false', '--no-install'];
  it('P4 control: the step passes in the working tree  [red if: the fixture is broken, so the next test proves nothing]', () => {
    const d = repo();
    expect(spawnSync('node', ['check.mjs'], { cwd: d }).status).toBe(0);
  });
  it('P4 a file that exists only in the working tree fails the step under pre-pr, names it, and the first line says the tree is dirty  [red if: the check runs in place]', () => {
    const d = repo();
    const r = exec(args(d), d);
    expect(r.code, r.out + r.err).toBe(1);
    expect(r.out + r.err).toMatch(/Check imports/);
    expect(r.out.split('\n')[0]).toMatch(/uncommitted|dirty|untracked/i);
  });
  it('P4 the temporary checkout is removed afterwards, pass or fail  [red if: the worktree is left behind]', () => {
    const d = repo();
    exec(args(d), d);
    const list = git(d, 'worktree', 'list', '--porcelain').stdout.split('\n').filter((l) => l.startsWith('worktree '));
    expect(list).toHaveLength(1);
  });
});

describe('a failed step\'s full output is kept and named (P8: pre-pr printed only the last 60 lines, then removed its checkout, so a first failure was lost)', () => {
  const git = (cwd: string, ...a: string[]) => spawnSync('git', a, { cwd, encoding: 'utf8' });
  // Each step prints a marker on its first line, then 120 more lines, then a last line. Only the last 60 lines are shown on the console.
  const noisy = (id: string) => `node -e "console.log('FIRST-${id}'); for (let i = 0; i < 120; i++) console.log('line ' + i); console.log('LAST-${id}'); process.exit(1)"`;
  function repo(steps: { name: string; run: string }[]): string {
    const d = mkdtempSync(join(tmpdir(), 'poly143-p8-'));
    git(d, 'init', '-q'); git(d, 'config', 'user.email', 'a@b.c'); git(d, 'config', 'user.name', 'qa');
    mkdirSync(join(d, '.github', 'workflows'), { recursive: true });
    writeFileSync(join(d, '.github', 'workflows', 'ci.yml'), stringify({
      on: ['push'],
      jobs: { lint: { steps }, cairn: { steps: [{ name: 'Nothing', run: 'true' }] }, guard: { steps: [{ name: 'Nothing', run: 'true' }] } },
    }));
    git(d, 'add', '-A'); git(d, 'commit', '-qm', 'x');
    return d;
  }
  const args = (d: string) => ['--repo', d, '--workflow', join(d, '.github', 'workflows', 'ci.yml'), '--keys', 'node', '--cairn-run', 'false', '--no-install'];
  // The kept logs go under the user's cache directory (XDG_CACHE_HOME, else ~/Library/Caches): every run here points it at a temp directory
  // that is removed afterwards, so the tests never write into a real cache.
  const caches: string[] = [];
  const cacheEnv = () => { const c = mkdtempSync(join(tmpdir(), 'poly143-cache-')); caches.push(c); return { XDG_CACHE_HOME: c }; };
  afterEach(() => { for (const c of caches.splice(0)) rmSync(c, { recursive: true, force: true }); });
  /** Every absolute path to a `.log` file the output names. */
  const logPaths = (out: string) => [...out.matchAll(/(\/[^\s'"`:]+\.log)\b/g)].map((m) => m[1]);

  it('a failed step names its full log, the file exists after pre-pr exits, and it holds line 1 and the last line  [red if: only a tail is shown, or the log goes with the scratch directory]', () => {
    const d = repo([{ name: 'Noisy A', run: noisy('A') }]);
    const env = cacheEnv();
    const r = exec(args(d), d, env);
    expect(r.code, r.out + r.err).toBe(1);
    expect(r.out, 'the console shows only the tail').not.toContain('FIRST-A');
    expect(r.out).toContain('LAST-A');
    const paths = logPaths(r.out);
    expect(paths.length, `a .log path in the output:\n${r.out.slice(-600)}`).toBeGreaterThan(0);
    for (const p of paths) expect(p.startsWith(env.XDG_CACHE_HOME + '/'), `${p} sits under XDG_CACHE_HOME ${env.XDG_CACHE_HOME}`).toBe(true);
    const kept = paths.filter((p) => existsSync(p) && readFileSync(p, 'utf8').includes('FIRST-A'));
    expect(kept.length, `none of ${JSON.stringify(paths)} exists and holds line 1`).toBeGreaterThan(0);
    const body = readFileSync(kept[0], 'utf8');
    expect(body).toContain('LAST-A');
    expect(body.split('\n').length, 'the whole output, not a tail').toBeGreaterThan(120);
  });
  it('two failed steps each name their own log, and the logs are different files  [red if: one shared log, or only the first failure is kept]', () => {
    const d = repo([{ name: 'Noisy A', run: noisy('A') }, { name: 'Noisy B', run: noisy('B') }]);
    const env = cacheEnv();
    const r = exec(args(d), d, env);
    expect(r.code, r.out + r.err).toBe(1);
    const paths = [...new Set(logPaths(r.out))];
    for (const p of paths) expect(p.startsWith(env.XDG_CACHE_HOME + '/'), `${p} sits under XDG_CACHE_HOME`).toBe(true);
    paths.splice(0, paths.length, ...paths.filter((p) => existsSync(p)));
    const a = paths.find((p) => readFileSync(p, 'utf8').includes('FIRST-A'));
    const b = paths.find((p) => readFileSync(p, 'utf8').includes('FIRST-B'));
    expect(a, `a kept log with step A's line 1 among ${JSON.stringify(paths)}`).toBeDefined();
    expect(b, `a kept log with step B's line 1 among ${JSON.stringify(paths)}`).toBeDefined();
    expect(a).not.toBe(b);
    expect(readFileSync(a!, 'utf8')).not.toContain('FIRST-B');
  });
  it('a run where every step passes prints no log path and leaves nothing to clean up  [control: the path is for failures only]', () => {
    const d = repo([{ name: 'Quiet', run: 'true' }]);
    const env = cacheEnv();
    const r = exec(args(d), d, env);
    expect(r.code, r.out + r.err).toBe(0);
    expect(logPaths(r.out)).toEqual([]);
    expect(existsSync(join(env.XDG_CACHE_HOME, 'polycarpic', 'pre-pr-logs')), 'a passing run leaves no log directory').toBe(false);
  });
});

describe('the pins the check reads (P5, P6)', () => {
  const pin = () => JSON.parse(readFileSync(join(ROOT, 'infra', 'ci', 'actionlint.json'), 'utf8')) as { version: string; sha256: Record<string, string> };
  const actionlintStep = () => steps(wf('ci.yml').jobs.lint!).find((s) => /actionlint/i.test(`${s.name} ${s.run ?? ''}`));
  it('P5 actionlint.json holds a version and a sha256 for linux_amd64 and darwin_arm64  [red if: the pin file is missing or lacks a platform]', () => {
    const p = pin();
    expect(p.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['linux_amd64', 'darwin_arm64']) expect(p.sha256[k], k).toMatch(/^[0-9a-f]{64}$/);
  });
  it('P5 the CI step reads the pin file and carries no version literal of its own  [red if: the step keeps its own version, so the two can drift]', () => {
    const s = actionlintStep();
    expect(s, 'an actionlint step in lint').toBeDefined();
    expect(s!.run).toMatch(/infra\/ci\/actionlint\.json/);
    expect(s!.run).not.toMatch(/\b\d+\.\d+\.\d+\b/);
  });
  it('P6 image.sh compares the route count with nothing hand-written  [red if: a numeric literal is put back, as `!== 54` was]', () => {
    const src = readFileSync(join(ROOT, 'infra', 'ci', 'image.sh'), 'utf8');
    expect(src).toMatch(/AUTH_ROUTES/);
    expect(src).not.toMatch(/AUTH_ROUTES\)\.length\s*(!==?|===?|<|>)\s*\d+/);
  });
});
