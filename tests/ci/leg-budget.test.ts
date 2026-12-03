// POLY-143 ruling §2 (the leg guard), L1: infra/ci/leg-budget.mjs fails an e2e leg whose e2e step ran past 80% of its 10-minute cap.
// Contract: env E2E_STEP_START and E2E_STEP_END (epoch seconds, written to $GITHUB_ENV around the e2e command), optional BUDGETS_FILE
// (default infra/ci/budgets.json, key `e2eLeg: {cap, warn, fail}`; cap in seconds). Elapsed = END - START.
//   elapsed > fail*cap  -> exit 1, message on stderr naming the leg budget, the elapsed seconds and the limit
//   elapsed > warn*cap  -> exit 0, a `::warning::` line on stdout with the elapsed seconds
//   otherwise           -> exit 0 and no output
// A missing, empty or non-numeric START or END, END < START, or a missing/invalid e2eLeg entry exits 1 (fail closed).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ci, ROOT } from './helpers.ts';

const run = (env: Record<string, string>, budgets?: unknown) => {
  if (!existsSync(ci('leg-budget.mjs'))) throw new Error('infra/ci/leg-budget.mjs does not exist');
  const e: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env };
  if (budgets !== undefined) { const f = join(mkdtempSync(join(tmpdir(), 'poly143-bud-')), 'b.json'); writeFileSync(f, JSON.stringify(budgets)); e.BUDGETS_FILE = f; }
  const r = spawnSync('node', [ci('leg-budget.mjs')], { cwd: ROOT, encoding: 'utf8', env: e });
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
};
const at = (secs: number) => ({ E2E_STEP_START: '1000', E2E_STEP_END: String(1000 + secs) });
const B = { jobs: {}, e2eLeg: { cap: 600, warn: 0.6, fail: 0.8 } };

describe('leg-budget.mjs (L1)', () => {
  it('481 s fails the leg and says so  [red if: the comparison is inverted or the limit is the cap itself]', () => {
    const r = run(at(481), B);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/481/);
    expect(r.err).toMatch(/480/);
  });
  it('480 s does not fail (the limit is exceeded, not met), and warns  [red if: >= is used]', () => {
    const r = run(at(480), B);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/::warning::/);
  });
  it('479 s exits 0 with a warning carrying the elapsed seconds  [red if: no warning above 60%]', () => {
    const r = run(at(479), B);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/::warning::.*479/);
  });
  it('361 s warns, 360 s and 359 s are silent  [red if: the warn limit is off by one or inclusive]', () => {
    expect(run(at(361), B).out).toMatch(/::warning::/);
    for (const s of [360, 359, 100, 0]) { const r = run(at(s), B); expect([s, r.code, r.out, r.err]).toEqual([s, 0, '', '']); }
  });
  it('a missing start, a missing end, an empty value, text, and an end before the start each exit 1  [red if: a missing value defaults to 0 and passes]', () => {
    for (const env of [{ E2E_STEP_END: '2000' }, { E2E_STEP_START: '1000' }, { E2E_STEP_START: '', E2E_STEP_END: '2000' }, { E2E_STEP_START: 'x', E2E_STEP_END: '2000' }, { E2E_STEP_START: '2000', E2E_STEP_END: '1000' }, {}]) {
      const r = run(env, B);
      expect(r.code, JSON.stringify(env)).toBe(1);
      expect(r.err, JSON.stringify(env)).toMatch(/\S/);
    }
  });
  it('a budgets file without an e2eLeg entry, or with fail above 1, exits 1  [red if: a missing entry means no limit]', () => {
    expect(run(at(10), { jobs: {} }).code).toBe(1);
    expect(run(at(10), { jobs: {}, e2eLeg: { cap: 600, warn: 0.6, fail: 1.5 } }).code).toBe(1);
  });
  it('the limits come from the file: a cap of 100 fails at 81 s  [red if: 600 and 0.8 are hard-coded]', () => {
    expect(run(at(81), { jobs: {}, e2eLeg: { cap: 100, warn: 0.6, fail: 0.8 } }).code).toBe(1);
    expect(run(at(79), { jobs: {}, e2eLeg: { cap: 100, warn: 0.6, fail: 0.8 } }).code).toBe(0);
  });
  it('the shipped budgets.json holds e2eLeg {cap 600, warn 0.6, fail 0.8}  [red if: the entry is missing, or fail is raised above 0.8]', () => {
    const b = JSON.parse(readFileSync(join(ROOT, 'infra', 'ci', 'budgets.json'), 'utf8'));
    expect(b.e2eLeg).toEqual({ cap: 600, warn: 0.6, fail: 0.8 });
  });
});
