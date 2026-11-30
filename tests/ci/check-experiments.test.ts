// POLY-172: experiment code is never committed -- infra/ci/check-experiments.mjs.
// Contract: `experimentPaths(paths)` takes repo-relative tracked paths and returns the offenders: anything under a
// TOP-LEVEL `spikes/` or `prototype/` directory. Only the two directories are refused: a top-level FILE named
// `spikes` or `prototype` passes, as do look-alikes and the same names nested deeper.
// As a CLI it reads `git ls-files -z` in the cwd repo: exit 1 naming the offenders, exit 0 with none.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ci, node, runBodies, steps, wf } from './helpers.ts';

// Imported per test, so a missing module turns each test red on its own rather than failing the file at load.
const experimentPaths = async (paths: string[]): Promise<string[]> => {
  const mod = (await import(ci('check-experiments.mjs'))) as { experimentPaths: (p: string[]) => string[] };
  return mod.experimentPaths(paths);
};

describe('experimentPaths', () => {
  for (const p of ['spikes/a/b.ts', 'spikes/x', 'prototype/x.html', 'prototype/src/routes/+page.svelte']) {
    it(`refuses ${p}  [red if: that directory is allowed]`, async () => {
      expect(await experimentPaths([p])).toEqual([p]);
    });
  }
  for (const p of [
    'docs/spikes/x',
    'packages/a/prototype/y',
    'spikesx/a',
    'prototypes/a',
    'temp/spikes/a',
    'spikes',
    'prototype',
    'spikes.md',
    'prototype.md',
  ]) {
    it(`accepts ${p}  [red if: the match is not anchored to a top-level directory]`, async () => {
      expect(await experimentPaths([p])).toEqual([]);
    });
  }
  it('returns every offender and only the offenders', async () => {
    expect(await experimentPaths(['README.md', 'spikes/a', 'docs/spikes/x', 'prototype/b'])).toEqual([
      'spikes/a',
      'prototype/b',
    ]);
  });
});

describe('check-experiments.mjs CLI', () => {
  const made: string[] = [];
  afterEach(() => {
    for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
    });
    expect(r.status, r.stderr).toBe(0);
  };
  const repo = (files: string[], { tracked = true } = {}) => {
    const d = mkdtempSync(join(tmpdir(), 'experiments-'));
    made.push(d);
    git(d, 'init', '-q');
    for (const f of files) {
      mkdirSync(dirname(join(d, f)), { recursive: true });
      writeFileSync(join(d, f), 'x\n');
    }
    if (tracked) git(d, 'add', '-f', '--', ...files);
    return d;
  };

  it('this repository tracks no experiment directory  [red if: spikes/ or prototype/ is tracked]', () => {
    const r = node('check-experiments.mjs');
    expect(r.code, r.stdout + r.stderr).toBe(0);
  });
  for (const f of ['spikes/x', 'prototype/x']) {
    it(`a repo tracking ${f} exits 1 and names it  [red if: tracked experiment files pass]`, () => {
      const r = node('check-experiments.mjs', { cwd: repo(['README.md', f]) });
      expect(r.code, r.stdout + r.stderr).toBe(1);
      expect(r.stdout + r.stderr).toContain(f);
      expect(r.stdout + r.stderr).not.toContain('README.md');
    });
  }
  it('an untracked spikes/ directory passes  [red if: the check walks the filesystem]', () => {
    const d = repo(['spikes/x'], { tracked: false });
    const r = node('check-experiments.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).toBe(0);
  });
  it('outside a git repository it fails  [red if: a failed git ls-files reads as no offenders]', () => {
    const d = mkdtempSync(join(tmpdir(), 'experiments-norepo-'));
    made.push(d);
    const r = node('check-experiments.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).not.toBe(0);
  });
});

describe('ci.yml runs the experiments check on every PR', () => {
  it('the always-on guard job runs it, unconditionally  [red if: the step is missing, gated, or in a path-filtered job]', () => {
    const w = wf('ci.yml');
    const guard = w.jobs.guard!;
    expect(guard.if).toBeUndefined();
    const found = steps(guard).filter((s) => s.run?.includes('node infra/ci/check-experiments.mjs'));
    expect(found).toHaveLength(1);
    expect(found[0]!.if).toBeUndefined();
    expect(found[0]!.run).not.toMatch(/\|\|\s*(true|:)/);
    expect(runBodies(w).join('\n')).toContain('check-experiments.mjs');
  });
});
