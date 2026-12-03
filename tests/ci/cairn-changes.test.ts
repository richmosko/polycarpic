// POLY-143 ruling D1: the cairn job's path detector moves out of ci.yml into infra/ci/cairn-changes.sh, and a workflow_dispatch with a `base`
// diffs base..HEAD like a pull request does.
// Contract: run from the repository root, env EVENT_NAME (pull_request | workflow_dispatch | other), BASE (40-hex sha, or empty on a
// dispatch), ANCHOR=1|0 (1 asks infra/ci/anchor.mjs whether the push is ledger-only; the pre-PR check passes 0), GITHUB_OUTPUT (file).
// Appends exactly one line `run=true|false|ledger` to GITHUB_OUTPUT and exits 0. A dispatch with an empty BASE gives run=true (today's behaviour).
// A BASE that is not 40-hex, or a diff that errors, exits 1 and writes nothing (fail closed).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, steps, wf } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'cairn-changes.sh');
const git = (cwd: string, ...a: string[]) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
/** A repository with one base commit, then a head commit that adds `paths`. Returns the dir and the base sha. */
function repo(paths: string[]): { dir: string; base: string } {
  const dir = mkdtempSync(join(tmpdir(), 'poly143-cairn-'));
  git(dir, 'init', '-q'); git(dir, 'config', 'user.email', 'a@b.c'); git(dir, 'config', 'user.name', 'qa');
  writeFileSync(join(dir, 'README.md'), 'x\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'base');
  const base = git(dir, 'rev-parse', 'HEAD');
  for (const p of paths) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), 'y\n'); }
  git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'head');
  return { dir, base };
}
function detect(dir: string, env: Record<string, string>) {
  if (!existsSync(SCRIPT)) throw new Error('infra/ci/cairn-changes.sh does not exist');
  const out = join(dir, '.gh-output');
  writeFileSync(out, '');
  const r = spawnSync('bash', [SCRIPT], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ANCHOR: '0', GITHUB_OUTPUT: out, ...env } });
  return { code: r.status, err: r.stderr, wrote: readFileSync(out, 'utf8').trim() };
}

describe('cairn-changes.sh (D1)', () => {
  it('a dispatch with an empty base runs the suite, as today  [red if: an empty base is diffed or fails]', () => {
    const { dir } = repo(['apps/web/a.ts']);
    expect(detect(dir, { EVENT_NAME: 'workflow_dispatch', BASE: '' })).toMatchObject({ code: 0, wrote: 'run=true' });
  });
  it('a dispatch with a base whose diff touches only apps/ gives run=false  [red on today\'s logic, which gives run=true for every dispatch]', () => {
    const { dir, base } = repo(['apps/web/a.ts']);
    expect(detect(dir, { EVENT_NAME: 'workflow_dispatch', BASE: base })).toMatchObject({ code: 0, wrote: 'run=false' });
  });
  it('a dispatch with a base whose diff touches scripts/cairn/ gives run=true  [red if: the dispatch never runs the suite]', () => {
    const { dir, base } = repo(['scripts/cairn/x.py']);
    expect(detect(dir, { EVENT_NAME: 'workflow_dispatch', BASE: base })).toMatchObject({ code: 0, wrote: 'run=true' });
  });
  it('a dispatch with a base whose diff touches only tracker records gives run=ledger  [red if: the ledger leg is dropped]', () => {
    const { dir, base } = repo(['process/cairn/issues/POLY-1.md']);
    expect(detect(dir, { EVENT_NAME: 'workflow_dispatch', BASE: base })).toMatchObject({ code: 0, wrote: 'run=ledger' });
  });
  it('a pull request reads the same way: apps only is false, scripts/cairn is true, .claude is true  [red if: the pull-request path changed]', () => {
    for (const [p, want] of [['apps/web/a.ts', 'false'], ['scripts/cairn/x.py', 'true'], ['.claude/agents/x.md', 'true']] as const) {
      const { dir, base } = repo([p]);
      expect(detect(dir, { EVENT_NAME: 'pull_request', BASE: base }), p).toMatchObject({ code: 0, wrote: `run=${want}` });
    }
  });
  it('a base that is not 40-hex exits 1 and writes nothing, on a dispatch and on a pull request  [red if: a branch name or a short sha is passed to git]', () => {
    const { dir } = repo(['apps/web/a.ts']);
    for (const ev of ['workflow_dispatch', 'pull_request']) for (const bad of ['main', 'abc123', 'HEAD~1', 'g'.repeat(40)]) {
      const r = detect(dir, { EVENT_NAME: ev, BASE: bad });
      expect(r.code, `${ev} ${bad}`).toBe(1);
      expect(r.wrote, `${ev} ${bad}`).toBe('');
      expect(r.err).toMatch(/base/i);
    }
  });
  it('a dispatch base that is an unrelated commit (not an ancestor of HEAD) exits 1 and writes nothing, never run=false  [red if: any 40-hex sha that exists is accepted (seceng 8)]', () => {
    const { dir, base } = repo(['apps/web/a.ts']);
    const unrelated = git(dir, 'commit-tree', '4b825dc642cb6eb9a060e54bf8d69288fbee4904', '-m', 'unrelated'); // a root commit on no branch: exists, not an ancestor of HEAD
    const r = detect(dir, { EVENT_NAME: 'workflow_dispatch', BASE: unrelated });
    expect(r.code).toBe(1);
    expect(r.wrote).toBe('');
    expect(r.err).toMatch(/ancestor|base/i);
    expect(detect(dir, { EVENT_NAME: 'workflow_dispatch', BASE: base }).wrote, 'control: a true ancestor still works').toBe('run=false');
  });
  it('a 40-hex base that is not in the repository exits 1, never run=false  [red if: a failed diff falls through to false]', () => {
    const { dir } = repo(['apps/web/a.ts']);
    const r = detect(dir, { EVENT_NAME: 'workflow_dispatch', BASE: 'e'.repeat(40) });
    expect(r.code).toBe(1);
    expect(r.wrote).toBe('');
  });
});

describe('ci.yml: the cairn job calls the script (D1)', () => {
  const step = () => steps(wf('ci.yml').jobs.cairn!).find((s) => s.id === 'changes')!;
  it('the detect step runs infra/ci/cairn-changes.sh and holds no inline PATTERN  [red if: the logic stays inline, so CI and the pre-PR check can differ]', () => {
    expect(step().run).toMatch(/infra\/ci\/cairn-changes\.sh/);
    expect(step().run).not.toMatch(/PATTERN=/);
  });
  it('a dispatch passes its base input to the script  [red if: the dispatch base is not wired, so it still pays the full suite]', () => {
    const env = JSON.stringify(step().env ?? {});
    expect(env).toMatch(/inputs\.base/);
    expect(env).toMatch(/BASE/);
  });
});
