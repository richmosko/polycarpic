// POLY-238 diagnosis (lead's questions 1-4): each page's server time and header search's time on Persona 1's own book
// (tests/db/helpers/persona-book.ts, DIAG_MONTHS months, no other entity) first as loaded, with no ANALYZE, then after ANALYZE. Per page:
// one warm-up, then 3 timed visits; then one recorded visit whose every read is planned with EXPLAIN (ANALYZE, BUFFERS) in its own
// transaction. Writes DIAG_OUT/times.json and DIAG_OUT/plans-{before,after}.json (the 12 slowest statements, text and plan).
// The tables' last autoanalyze is recorded, so a run that autovacuum touched is visible.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ensureBootstrapLockDir } from '../../../../../tests/db/helpers/bootstrap-lock.ts';
import { cloneMigrated } from '../../../../../tests/db/helpers/api';
import { connect, disconnect } from '../../../../../tests/db/helpers/web-api';
import { must } from '../../../../../tests/db/helpers/sql';
import { one, type World } from '../../../../../tests/db/helpers/posting';
import { personaBook } from '../../../../../tests/db/helpers/persona-book';
import { PAGES, recordPage, visitPage, type Target } from '../../../../../tests/db/helpers/page-reads';
import { searchRoute } from '../../../../../tests/db/helpers/search';

const MONTHS = Number(process.env.DIAG_MONTHS ?? 12);
const OUT = process.env.DIAG_OUT ?? 'temp/diag';
let db: string;
let w: World;
let rows = 0;
let t: Target;
beforeAll(async () => {
  ensureBootstrapLockDir();
  db = cloneMigrated();
  connect(db);
  ({ w, rows } = await personaBook(db, MONTHS));
  const postedRaw = one(db, `SELECT r.id FROM public.raw_transaction r JOIN public.draft d ON d.raw_transaction_id = r.id WHERE r.entity_id = '${w.e}' AND d.entry_id IS NOT NULL ORDER BY r.posted_date, r.id LIMIT 1`);
  t = { entity: w.e, account: w.cash, postedRaw };
  mkdirSync(OUT, { recursive: true });
}, 900_000);
afterAll(() => disconnect());

const ms = async (f: () => Promise<unknown>) => { const t0 = performance.now(); await f(); return +(performance.now() - t0).toFixed(1); };
const word = () => one(db, `SELECT lower(substr(regexp_replace(payee, '[^[:alnum:]]', '', 'g'), 1, 3)) FROM public.raw_transaction WHERE entity_id = '${w.e}' ORDER BY posted_date DESC LIMIT 1`);
const analyzed = () => must(`SELECT relname, coalesce(last_autoanalyze::text, '-') || ' / ' || coalesce(last_analyze::text, '-') FROM pg_stat_user_tables WHERE relname IN ('journal_entry', 'journal_line', 'raw_transaction', 'draft', 'ledger_account') ORDER BY 1`, db).rows;

async function phase(label: string) {
  const times: Record<string, number[]> = {};
  for (const p of PAGES) {
    await visitPage(w.manager, p, t);
    times[p] = [];
    for (let i = 0; i < 3; i++) times[p]!.push(await ms(() => visitPage(w.manager, p, t)));
  }
  const q = word();
  const s = await searchRoute(w.manager, { q });
  expect(s.status, s.text).toBe(200);
  times[`search "${q}"`] = [];
  for (let i = 0; i < 3; i++) times[`search "${q}"`]!.push(await ms(async () => expect((await searchRoute(w.manager, { q })).status).toBe(200)));
  const plans: { page: string; site: string; ms: number; text: string; plan: unknown }[] = [];
  for (const p of PAGES) {
    const { stmts } = await recordPage(() => visitPage(w.manager, p, t), { explain: true, buffers: true });
    for (const st of stmts) if (st.plan) plans.push({ page: p, site: st.site, ms: st.plan['Actual Total Time'], text: st.text, plan: st.plan });
  }
  const { stmts } = await recordPage(() => searchRoute(w.manager, { q }), { explain: true, buffers: true });
  for (const st of stmts) if (st.plan) plans.push({ page: 'search', site: st.site, ms: st.plan['Actual Total Time'], text: st.text, plan: st.plan });
  // wall time per statement, no EXPLAIN (a JIT compile shows here and not in a plan's total)
  const wall: string[] = [];
  for (const p of PAGES) {
    const { stmts } = await recordPage(() => visitPage(w.manager, p, t), { explain: false });
    for (const st of stmts) if ((st.ms ?? 0) > 20) wall.push(`${st.ms!.toFixed(1)} ms ${p} ${st.site} ${st.text.replace(/\s+/g, ' ').slice(0, 60)}`);
  }
  const top = plans.sort((a, b) => b.ms - a.ms);
  const seen = new Set<string>();
  writeFileSync(join(OUT, `plans-${label}.json`), JSON.stringify(top.filter((x) => !seen.has(x.site) && seen.add(x.site)).slice(0, 12), null, 1));
  return { times, wall, slowest: top.slice(0, 12).map((x) => `${x.ms.toFixed(1)} ms ${x.page} ${x.site}`), analyzed: analyzed() };
}

it(`Persona 1 over ${MONTHS} months: pages and search before and after ANALYZE`, async () => {
  const before = await phase('before');
  must('ANALYZE', db);
  const after = await phase('after');
  const sha = execFileSync('git', ['rev-parse', '--short=9', 'HEAD']).toString().trim();
  const out = { sha, months: MONTHS, rows, at: new Date().toISOString(), before, after };
  writeFileSync(join(OUT, 'times.json'), JSON.stringify(out, null, 1));
  process.stdout.write(`[POLY-238 diag] ${JSON.stringify({ sha, months: MONTHS, rows, before: before.times, after: after.times })}\n`);
}, 900_000);
