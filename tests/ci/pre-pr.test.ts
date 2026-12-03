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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { ROOT, steps, wf, wfPath, type Workflow } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const ALL = 'node,layers,db,image,ci,e2e,backup,provision,deploy';
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `poly143-${p}-`));
const exec = (args: string[], cwd = ROOT) => {
  if (!existsSync(SCRIPT)) throw new Error('infra/ci/pre-pr.mjs does not exist');
  const r = spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' } });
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
  it('P1 the guard job\'s node checks are run steps, gitleaks is not  [red if: guard steps are not derived, or gitleaks is run locally]', () => {
    const p = plan();
    const guard = p.rows.filter((r) => r[1] === 'guard');
    const runs = guard.filter((r) => r[0] === 'run').map((r) => r[2]).join('|');
    expect(runs).toMatch(/pins|check-pins/i);
    expect(guard.filter((r) => /gitleaks/i.test(r[2])).every((r) => r[0] === 'skip')).toBe(true);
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
      const r = spawnSync('node', [SCRIPT, '--plan', '--keys', ALL, '--cairn-run', 'true', '--workflow', f], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', DEPLOY_KEY: 'LEAKED', GITHUB_TOKEN: 'LEAKED', GH_TOKEN: 'LEAKED' } });
      expect([what, r.status]).toEqual([what, 2]);
      expect(r.stderr).toContain(step.name);
      expect(r.stdout + r.stderr).not.toContain('LEAKED');
    }
  });
  it('P7 the gitleaks step is listed as skip with the reason "CI runs it over the PR range"; its step in ci.yml is untouched  [red if: the SKIP entry is dropped, or the reason changes (seceng 6)]', () => {
    const p = plan();
    const row = p.out.split('\n').map((l) => l.split('\t')).find((r) => r[1] === 'guard' && /gitleaks/i.test(r[2] ?? ''));
    expect(row, 'a gitleaks row in the guard plan').toBeDefined();
    expect(row![0]).toBe('skip');
    expect(row![3]).toContain('CI runs it over the PR range');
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
