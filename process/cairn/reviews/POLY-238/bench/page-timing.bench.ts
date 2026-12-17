// POLY-238 lead's plan item 4: each page's server time at Persona 1's size (the half-share fixture of tests/db/page-reads-plan.test.ts:
// 4,500 own posted and 450 waiting, a seated entity as large, 4,500 foreign), as dashboard-timing.test.ts measures it: the root layout load
// then the page's load, streamed promises settled, in this process. Per page: one warm-up, then ROUNDS rounds; each round visits every page
// once, in turn, so drift spreads over all pages alike. Prints and writes (BENCH_OUT) median, min and max ms per page and the commit.
// Run it on the parent and on the build back to back, same machine, nothing beside it.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ensureBootstrapLockDir } from '../../../../../tests/db/helpers/bootstrap-lock.ts';
import { cloneMigrated } from '../../../../../tests/db/helpers/api';
import { connect, disconnect } from '../../../../../tests/db/helpers/web-api';
import { PAGES, pageWorld, SIZES, visitPage, type PageWorld } from '../../../../../tests/db/helpers/page-reads';

const ROUNDS = Number(process.env.BENCH_ROUNDS ?? 9);
let pw: PageWorld;
beforeAll(async () => {
  ensureBootstrapLockDir();
  const db = cloneMigrated();
  connect(db);
  pw = await pageWorld(db, SIZES[1]!);
}, 900_000);
afterAll(() => disconnect());

it('page times at Persona 1 size', async () => {
  const times: Record<string, number[]> = Object.fromEntries(PAGES.map((p) => [p, []]));
  for (const p of PAGES) await visitPage(pw.me.manager, p, pw.target);
  for (let r = 0; r < ROUNDS; r++) for (const p of PAGES) {
    const t0 = performance.now();
    await visitPage(pw.me.manager, p, pw.target);
    times[p]!.push(performance.now() - t0);
  }
  const sha = execFileSync('git', ['rev-parse', '--short=9', 'HEAD']).toString().trim();
  const stat = Object.fromEntries(PAGES.map((p) => {
    const s = [...times[p]!].sort((a, b) => a - b);
    return [p, { median: +s[Math.floor(s.length / 2)]!.toFixed(1), min: +s[0]!.toFixed(1), max: +s.at(-1)!.toFixed(1), runs: times[p]!.map((t) => +t.toFixed(1)) }];
  }));
  const out = { sha, rounds: ROUNDS, own: pw.own, fixtureSeconds: +pw.seconds.toFixed(1), at: new Date().toISOString(), pages: stat };
  process.stdout.write(`[POLY-238 bench] ${JSON.stringify(out)}\n`);
  if (process.env.BENCH_OUT) writeFileSync(process.env.BENCH_OUT, JSON.stringify(out, null, 1));
  for (const p of PAGES) expect(stat[p]!.max, p).toBeLessThan(2000);
});
