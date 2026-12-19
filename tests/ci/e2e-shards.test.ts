// POLY-256 (lead's ruling, issue comment 1): the chromium project runs in at least three Playwright shards so no leg's
// e2e step passes 5.6 min (70% of the leg guard's 8.0-min fail line). One rule over the e2e matrix, so a move to four
// shards needs no edit here: every chromium leg is `--project=chromium --shard=k/N` with one N, k covers 1..N once,
// the leg is named `chromium-k`, every leg's artifacts carry the leg name, and the `app` aggregate sees the whole matrix.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, needsOf, steps, wf, type Job, type Workflow } from './helpers.ts';

// The fewest chromium shards that leave each leg under the 5.6-min target (two measured 6.4-7.4 min on shard 2; POLY-221 suite-times.md).
export const MIN_CHROMIUM_SHARDS = 3;

type Leg = { leg: string; args: string };
const legsOf = (j: Job | undefined): Leg[] => ((j as { strategy?: { matrix?: { include?: Leg[] } } } | undefined)?.strategy?.matrix?.include ?? []);
const SHARD = /^--project=chromium --shard=(\d+)\/(\d+)$/;

// Returns every violation of the shard rule in a parsed workflow; [] is a pass.
export function shardViolations(w: Workflow): string[] {
  const out: string[] = [];
  const job = w.jobs.e2e;
  if (!job) return ['no e2e job'];
  const legs = legsOf(job);
  const chromium = legs.filter((l) => /--project=chromium\b/.test(l.args));
  const bad = chromium.filter((l) => !SHARD.test(l.args));
  for (const l of bad) out.push(`leg ${l.leg}: chromium args are not exactly --project=chromium --shard=k/N (${l.args})`);
  const sh = chromium.filter((l) => SHARD.test(l.args)).map((l) => {
    const m = SHARD.exec(l.args)!;
    return { leg: l.leg, k: Number(m[1]), n: Number(m[2]) };
  });
  const ns = [...new Set(sh.map((s) => s.n))];
  if (ns.length !== 1) out.push(`shard totals disagree or are absent: N in {${ns.join(',')}}`);
  const n = ns.length === 1 ? ns[0]! : sh.length;
  if (n !== sh.length) out.push(`N=${n} but ${sh.length} chromium legs`);
  if (n < MIN_CHROMIUM_SHARDS) out.push(`N=${n} is under the ${MIN_CHROMIUM_SHARDS}-shard floor`);
  const ks = sh.map((s) => s.k).sort((a, b) => a - b);
  for (let k = 1; k <= n; k += 1) {
    const c = ks.filter((x) => x === k).length;
    if (c === 0) out.push(`shard ${k}/${n} is missing`);
    if (c > 1) out.push(`shard ${k}/${n} appears ${c} times`);
  }
  for (const k of ks) if (k < 1 || k > n) out.push(`shard ${k}/${n} is out of range`);
  for (const s of sh) if (s.leg !== `chromium-${s.k}`) out.push(`leg ${s.leg} runs shard ${s.k}/${s.n}; its name must be chromium-${s.k}`);
  const names = legs.map((l) => l.leg);
  if (new Set(names).size !== names.length) out.push(`leg names repeat: ${names.join(',')}`);
  if (legs.filter((l) => l.args === '--project=rate-limit --no-deps').length !== 1) out.push('rate-limit leg is not present exactly once');
  // Artifacts: every upload in the e2e job is named per leg, so no two legs collide on (or overwrite) one artifact.
  const ups = steps(job).filter((s) => s.uses?.startsWith('actions/upload-artifact@'));
  if (ups.length === 0) out.push('e2e uploads no artifact');
  for (const u of ups) if (!String(u.with?.name ?? '').includes('${{ matrix.leg }}')) out.push(`artifact ${String(u.with?.name)} is not named per leg`);
  // Aggregate: `app` needs the e2e matrix (its result is red when any leg is red) and no leg can pass by skipping its test step.
  if (!needsOf(w.jobs.app ?? {}).includes('e2e')) out.push('app does not need e2e');
  if (/matrix\./.test(job.if ?? '')) out.push('the e2e job condition reads the matrix');
  for (const s of steps(job)) if (/matrix\./.test(s.if ?? '')) out.push(`step "${s.name}" is conditional on the matrix`);
  if ((job as { 'continue-on-error'?: unknown })['continue-on-error'] !== undefined) out.push('e2e job sets continue-on-error');
  return out;
}

const real = wf('ci.yml');
const clone = (w: Workflow): Workflow => structuredClone(w);
// A three-shard copy of the real workflow: the base every plant below mutates, so the plants hold before and after the build.
function threeShards(): Workflow {
  const w = clone(real);
  const legs = legsOf(w.jobs.e2e);
  const rest = legs.filter((l) => !/--project=chromium\b/.test(l.args));
  (w.jobs.e2e as unknown as { strategy: { matrix: { include: Leg[] } } }).strategy.matrix.include = [
    ...[1, 2, 3].map((k) => ({ leg: `chromium-${k}`, args: `--project=chromium --shard=${k}/3` })),
    ...rest,
  ];
  return w;
}
const mutateLegs = (f: (l: Leg[]) => Leg[]) => {
  const w = threeShards();
  const s = (w.jobs.e2e as unknown as { strategy: { matrix: { include: Leg[] } } }).strategy.matrix;
  s.include = f(s.include);
  return w;
};

describe('ci.yml: chromium shards cover 1..N once, N >= 3 (POLY-256)', () => {
  it('the real workflow passes the shard rule  [red if: fewer than three chromium shards, a shard gap or repeat, a leg misnamed, an artifact shared, or app blind to a leg]', () => {
    expect(shardViolations(real)).toEqual([]);
  });
  it('the aggregate script requires the e2e job  [red if: aggregate.mjs stops reading needs.e2e]', () => {
    expect(readFileSync(join(ROOT, 'infra', 'ci', 'aggregate.mjs'), 'utf8')).toMatch(/'e2e'/);
  });
  it('the three-shard base the plants mutate passes  [red if: the rule rejects a correct layout]', () => {
    expect(shardViolations(threeShards())).toEqual([]);
  });
  it('a correct four-shard layout passes with no edit  [red if: the rule pins N]', () => {
    expect(shardViolations(mutateLegs((l) => [
      ...[1, 2, 3, 4].map((k) => ({ leg: `chromium-${k}`, args: `--project=chromium --shard=${k}/4` })),
      ...l.filter((x) => !/chromium/.test(x.args)),
    ]))).toEqual([]);
  });
  const plant = (name: string, w: () => Workflow, msg: RegExp) =>
    it(`red on the plant: ${name}  [red if: shardViolations stops flagging it]`, () => {
      const v = shardViolations(w());
      expect(v.some((x) => msg.test(x)), v.join(' | ')).toBe(true);
    });
  plant('two shards (the layout before POLY-256)', () => mutateLegs((l) => [
    { leg: 'chromium-1', args: '--project=chromium --shard=1/2' }, { leg: 'chromium-2', args: '--project=chromium --shard=2/2' },
    ...l.filter((x) => !/chromium/.test(x.args)),
  ]), /under the 3-shard floor/);
  plant('a leg removed (chromium-2 of 3)', () => mutateLegs((l) => l.filter((x) => x.leg !== 'chromium-2')), /shard 2\/3 is missing|N=3 but 2/);
  plant('a shard index repeated (2/3 twice, 3/3 gone)', () => mutateLegs((l) => l.map((x) => (x.leg === 'chromium-3' ? { leg: 'chromium-3', args: '--project=chromium --shard=2/3' } : x))), /shard 2\/3 appears 2 times/);
  plant('totals disagree (3/4 beside 1/3 and 2/3)', () => mutateLegs((l) => l.map((x) => (x.leg === 'chromium-3' ? { leg: 'chromium-3', args: '--project=chromium --shard=3/4' } : x))), /shard totals disagree/);
  plant('a leg named for the wrong shard', () => mutateLegs((l) => l.map((x) => (x.leg === 'chromium-3' ? { ...x, leg: 'chromium-2' } : x))), /must be chromium-3|leg names repeat/);
  plant('a chromium leg without a shard (runs the whole project)', () => mutateLegs((l) => [...l, { leg: 'chromium-4', args: '--project=chromium' }]), /not exactly --project=chromium --shard/);
  plant('rate-limit leg dropped', () => mutateLegs((l) => l.filter((x) => x.leg !== 'rate-limit')), /rate-limit leg/);
  plant('an artifact name loses matrix.leg', () => {
    const w = threeShards();
    const up = steps(w.jobs.e2e!).find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
    up.with = { ...up.with, name: 'ci-test-runs-e2e' };
    return w;
  }, /not named per leg/);
  plant('app stops needing e2e', () => {
    const w = threeShards();
    w.jobs.app!.needs = needsOf(w.jobs.app!).filter((j) => j !== 'e2e');
    return w;
  }, /app does not need e2e/);
  plant('the e2e step skipped on one leg', () => {
    const w = threeShards();
    const s = steps(w.jobs.e2e!).find((x) => x.name?.startsWith('Web e2e'))!;
    s.if = "matrix.leg != 'chromium-3'";
    return w;
  }, /conditional on the matrix/);
});
