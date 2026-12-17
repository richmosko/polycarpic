// POLY-244 item 2 (the lead's plan): header search's time on Persona 1's own book (tests/db/helpers/persona-book.ts, DIAG_MONTHS months, no
// other entity), first with no ANALYZE and then after one. Per phase: one warm-up, then DIAG_RUNS timed searches through the route (median),
// then one recorded search whose every read is planned with EXPLAIN (ANALYZE, BUFFERS) in its own transaction. Writes DIAG_OUT/search.json
// (times, and every statement's plan, slowest first). The tables' last autoanalyze is recorded, so a run that autovacuum touched is visible.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ensureBootstrapLockDir } from '../../../../../../tests/db/helpers/bootstrap-lock.ts';
import { cloneMigrated } from '../../../../../../tests/db/helpers/api';
import { connect, disconnect } from '../../../../../../tests/db/helpers/web-api';
import { must } from '../../../../../../tests/db/helpers/sql';
import { one, type World } from '../../../../../../tests/db/helpers/posting';
import { personaBook } from '../../../../../../tests/db/helpers/persona-book';
import { recordPage } from '../../../../../../tests/db/helpers/page-reads';
import { searchRoute } from '../../../../../../tests/db/helpers/search';

const MONTHS = Number(process.env.DIAG_MONTHS ?? 12);
const RUNS = Number(process.env.DIAG_RUNS ?? 10);
const OUT = process.env.DIAG_OUT ?? 'temp/search-diag';
let db: string;
let w: World;
let rows = 0;
beforeAll(async () => {
  ensureBootstrapLockDir();
  db = cloneMigrated();
  connect(db);
  ({ w, rows } = await personaBook(db, MONTHS));
  mkdirSync(OUT, { recursive: true });
}, 900_000);
afterAll(() => disconnect());

const ms = async (f: () => Promise<unknown>) => { const t0 = performance.now(); await f(); return +(performance.now() - t0).toFixed(1); };
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]!; };
const word = () => one(db, `SELECT lower(substr(regexp_replace(payee, '[^[:alnum:]]', '', 'g'), 1, 3)) FROM public.raw_transaction WHERE entity_id = '${w.e}' ORDER BY posted_date DESC LIMIT 1`);
const analyzed = () => must(`SELECT relname, coalesce(last_autoanalyze::text, '-') || ' / ' || coalesce(last_analyze::text, '-') FROM pg_stat_user_tables WHERE relname IN ('journal_entry', 'journal_line', 'raw_transaction', 'draft', 'ledger_account') ORDER BY 1`, db).rows;

async function phase(q: string) {
  const first = await searchRoute(w.manager, { q });
  expect(first.status, first.text).toBe(200);
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) times.push(await ms(async () => expect((await searchRoute(w.manager, { q })).status).toBe(200)));
  const { stmts } = await recordPage(() => searchRoute(w.manager, { q }), { explain: true, buffers: true });
  const plans = stmts.filter((s) => s.plan).map((s) => ({ site: s.site, ms: s.plan['Actual Total Time'] as number, text: s.text, plan: s.plan })).sort((a, b) => b.ms - a.ms);
  return { median: median(times), times, answer: first.text, slowest: plans.slice(0, 6).map((p) => `${p.ms.toFixed(1)} ms ${p.site}`), plans, analyzed: analyzed() };
}

it(`Persona 1 over ${MONTHS} months: header search before and after ANALYZE`, async () => {
  const q = process.env.DIAG_Q ?? word();
  const before = await phase(q);
  must('ANALYZE', db);
  const after = await phase(q);
  expect(after.answer, 'the same answer with and without statistics').toBe(before.answer);
  const sha = execFileSync('git', ['rev-parse', '--short=9', 'HEAD']).toString().trim();
  writeFileSync(join(OUT, 'search.json'), JSON.stringify({ sha, months: MONTHS, rows, q, at: new Date().toISOString(), before, after }, null, 1));
  process.stdout.write(`[POLY-244 search diag] ${JSON.stringify({ sha, months: MONTHS, rows, q, before: { median: before.median, slowest: before.slowest }, after: { median: after.median, slowest: after.slowest } })}\n`);
}, 900_000);
