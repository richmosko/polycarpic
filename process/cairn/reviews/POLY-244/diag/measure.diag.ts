// POLY-244 measurements (the lead's plan, items 2, 5 and 7; method of POLY-238 diag/README.md). Not a CI file.
// DIAG_BOOK=persona: Persona 1's own book (tests/db/helpers/persona-book.ts) over DIAG_MONTHS months, no other entity.
// DIAG_BOOK=lines: POLY-206's 100,000-line book (tests/db/bench/gl-measure.bench.ts's seed: 40,000 manual entries, Petty cash on every one).
// Each phase (first as loaded with no ANALYZE, then after one ANALYZE): per page one warm-up then DIAG_RUNS timed visits (root layout load +
// the page's load, streamed reads settled); header search through the route; on the lines book the chart read (chartTree) as manager and
// as viewer. Then one EXPLAIN (ANALYZE, BUFFERS) visit per read: per statement, rows read over all loops per watched table and shared
// buffers (hit + read), the counts a CI bound can use. Writes DIAG_OUT/times.json and DIAG_OUT/plans-{before,after}.json.
import { execFileSync } from 'node:child_process';
import { loadavg } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ensureBootstrapLockDir } from '../../../../../tests/db/helpers/bootstrap-lock.ts';
import { cloneMigrated } from '../../../../../tests/db/helpers/api';
import { connect, disconnect } from '../../../../../tests/db/helpers/web-api';
import { must } from '../../../../../tests/db/helpers/sql';
import { asUser, one, type User, type World } from '../../../../../tests/db/helpers/posting';
import { personaBook } from '../../../../../tests/db/helpers/persona-book';
import { fedWorld } from '../../../../../tests/db/helpers/feeds';
import { plantCategory } from '../../../../../tests/db/helpers/chart';
import { utcToday } from '../../../../../tests/db/helpers/manual';
import { PAGES, recordPage, scansOf, visitPage, WATCHED, type Page, type Target } from '../../../../../tests/db/helpers/page-reads';
import { searchRoute } from '../../../../../tests/db/helpers/search';

const BOOK = process.env.DIAG_BOOK ?? 'persona';
const MONTHS = Number(process.env.DIAG_MONTHS ?? 12);
const RUNS = Number(process.env.DIAG_RUNS ?? 10);
const OUT = process.env.DIAG_OUT ?? `temp/diag-244-${BOOK}`;
const AUTOVAC = process.env.DIAG_AUTOVAC === '1';
const FAR = process.env.DIAG_FAR === '1';
let seedStart = 0;
let seedEnd = 0;
let db: string;
let w: World;
let rows = 0;
let t: Target;
let L: any;

async function linesBook(): Promise<{ w: World; petty: string; lines: number }> {
  const w = await fedWorld(db);
  const today = utcToday(db);
  const mk = (key: string, n: string, name: string, cls: string, side: string) =>
    one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '${n}', '${name}', '${cls}', '${side}', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = '${key}' RETURNING id`);
  const petty = mk('assets', '1460', 'Petty cash', 'asset', 'debit');
  const others = [
    ...['Safe', 'Car', 'Art', 'Loan to Ann', 'Deposit'].map((n, i) => mk('assets', `${1610 + i * 10}`, n, 'asset', 'debit')),
    ...['Boat loan', 'Tax due'].map((n, i) => mk('liabilities', `${2450 + i * 10}`, n, 'liability', 'credit')),
    ...['Partner capital', 'Gifts in'].map((n, i) => mk('equity', `${3450 + i * 10}`, n, 'equity', 'credit')),
    ...['Fees', 'Rents', 'Royalties', 'Prizes'].map((n) => plantCategory(db, w.e, 'income', n, 'ordinary_income')),
    ...['Food', 'Travel', 'Books', 'Clubs'].map((n) => plantCategory(db, w.e, 'living_expense', n, 'not_deductible')),
  ];
  const back = (d: number) => new Date(Date.parse(`${today}T00:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10);
  const amt = (i: number) => (((i * 7919) % 100000) / 100 + 1).toFixed(2);
  // DIAG_FAR=1: the far-walk book: 50,000 accruals Food -> Fees (100,000 lines), one in a thousand on Petty cash instead of Fees
  for (let b = 0; b < (FAR ? 50_000 : 40_000); b += 500) {
    const es = [];
    for (let i = b; i < b + 500; i++) {
      const a = amt(i), o1 = others[i % others.length]!, o2 = others[(i * 3 + 1) % others.length]!, a2 = (Number(a) * 2).toFixed(2);
      const lines = FAR
        ? [{ accountId: others[13]! /* Food */, nativeAmount: a, baseAmount: a }, { accountId: i % 1_000 === 0 ? petty : others[9]! /* Fees */, nativeAmount: `-${a}`, baseAmount: `-${a}` }]
        : i % 2 === 0
        ? [{ accountId: petty, nativeAmount: a, baseAmount: a }, { accountId: o1, nativeAmount: `-${a}`, baseAmount: `-${a}` }]
        : [{ accountId: petty, nativeAmount: a, baseAmount: a }, { accountId: o1, nativeAmount: a, baseAmount: a }, { accountId: o2, nativeAmount: `-${a2}`, baseAmount: `-${a2}` }];
      es.push({ entityId: w.e, postingDate: back(i % 1095), description: `bench ${i}`, sourceRef: 'manual', lines: lines.map((l) => ({ ...l, currency: 'USD' })) });
    }
    await asUser(w.manager, (_q, tx) => L.postEntries(tx, es));
  }
  return { w, petty, lines: Number(one(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${w.e}'`)) };
}

beforeAll(async () => {
  ensureBootstrapLockDir();
  db = cloneMigrated();
  connect(db);
  L = await import('../../../../../packages/ledger/src/index.ts');
  if (BOOK === 'lines') {
    // the 40,000 entries take ~70 s to post, long enough for autovacuum to analyze them; held off in this throwaway database so the first
    // phase really has no statistics (the second phase's ANALYZE is explicit). No VACUUM in either phase.
    // DIAG_AUTOVAC=1: autovacuum at the cluster's settings instead; the test measures when it analyzes the tables after the seed.
    if (!AUTOVAC) for (const x of ['journal_entry', 'journal_line', 'ledger_account', 'raw_transaction', 'draft']) must(`ALTER TABLE public.${x} SET (autovacuum_enabled = false)`, db);
    seedStart = Date.now();
    const b = await linesBook();
    seedEnd = Date.now();
    w = b.w; rows = b.lines;
    t = { entity: w.e, account: b.petty, postedRaw: '00000000-0000-0000-0000-000000000000' };
  } else {
    ({ w, rows } = await personaBook(db, MONTHS));
    const postedRaw = one(db, `SELECT r.id FROM public.raw_transaction r JOIN public.draft d ON d.raw_transaction_id = r.id WHERE r.entity_id = '${w.e}' AND d.entry_id IS NOT NULL ORDER BY r.posted_date, r.id LIMIT 1`);
    t = { entity: w.e, account: w.cash, postedRaw };
  }
  mkdirSync(OUT, { recursive: true });
}, 3_600_000);
afterAll(() => disconnect());

const ms = async (f: () => Promise<unknown>) => { const t0 = performance.now(); await f(); return +(performance.now() - t0).toFixed(1); };
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2]! : +((s[s.length / 2 - 1]! + s[s.length / 2]!) / 2).toFixed(1); };
const word = () => BOOK === 'lines' ? 'ben' : one(db, `SELECT lower(substr(regexp_replace(payee, '[^[:alnum:]]', '', 'g'), 1, 3)) FROM public.raw_transaction WHERE entity_id = '${w.e}' ORDER BY posted_date DESC LIMIT 1`);
const analyzed = () => must(`SELECT relname, coalesce(last_autoanalyze::text, '-') || ' / ' || coalesce(last_analyze::text, '-') FROM pg_stat_user_tables WHERE relname IN ('journal_entry', 'journal_line', 'raw_transaction', 'draft', 'ledger_account') ORDER BY 1`, db).rows;
const chart = (u: User) => asUser(u, (_q, tx) => L.chartTree(tx, w.e));

type Read = [string, () => Promise<unknown>];
function reads(q: string): Read[] {
  const pages: Page[] = BOOK === 'lines' ? ['dashboard', 'general-ledger', 'register'] : PAGES;
  const out: Read[] = pages.map((p) => [p, () => visitPage(w.manager, p, t)]);
  out.push([`search "${q}"`, async () => { const s = (await searchRoute(w.manager, { q })).status; statuses.push(s); }]);
  if (BOOK === 'lines') out.push(['chartTree manager', () => chart(w.manager)], ['chartTree viewer', () => chart(w.viewer)]);
  return out;
}

const statuses: number[] = [];
const blocks = (p: any) => (p?.['Shared Hit Blocks'] ?? 0) + (p?.['Shared Read Blocks'] ?? 0);

async function phase(label: string) {
  const q = word();
  const times: Record<string, { median: number; max: number; runs: number[] }> = {};
  const counts: Record<string, { site: string; ms: number; buffers: number; read: Record<string, number> }[]> = {};
  const plans: { read: string; site: string; ms: number; text: string; plan: unknown }[] = [];
  for (const [name, f] of reads(q)) {
    const { stmts } = await recordPage(f, { explain: true, buffers: true });
    counts[name] = [];
    for (const st of stmts) if (st.plan) {
      const read: Record<string, number> = {};
      for (const n of scansOf(st.plan)) if ((WATCHED as readonly string[]).includes(n.relation)) read[n.relation] = (read[n.relation] ?? 0) + n.read;
      counts[name]!.push({ site: st.site, ms: st.plan['Actual Total Time'], buffers: blocks(st.plan), read });
      plans.push({ read: name, site: st.site, ms: st.plan['Actual Total Time'], text: st.text, plan: st.plan });
    }
    // every Dashboard statement, whole, as soon as it is planned (the lead's step 2: the plans first)
    if (name === 'dashboard') {
      const dash = plans.filter((x) => x.read === 'dashboard');
      writeFileSync(join(OUT, `plans-dashboard-${label}.json`), JSON.stringify(dash, null, 1));
      process.stdout.write(`[POLY-244 dashboard ${label}] ${dash.map((x) => `${x.site} ${x.ms.toFixed(0)} ms`).sort((a, b) => Number(b.split(' ').at(-2)) - Number(a.split(' ').at(-2))).slice(0, 6).join(' | ')}\n`);
    }
  }
  // then the timings: one warm-up, RUNS timed (the Dashboard on the 100,000-line book: 3)
  for (const [name, f] of reads(q)) {
    await f();
    const runs: number[] = [];
    const n = BOOK === 'lines' && name === 'dashboard' ? Math.min(RUNS, 3) : RUNS;
    for (let i = 0; i < n; i++) runs.push(await ms(f));
    times[name] = { median: median(runs), max: Math.max(...runs), runs }; process.stdout.write(`[POLY-244 read] ${label} ${name} median ${times[name]!.median} max ${times[name]!.max}${name.startsWith("search") ? ` statuses ${[...new Set(statuses.splice(0))].join(",")}` : ""}\n`);
  }
  const seen = new Set<string>();
  writeFileSync(join(OUT, `plans-${label}.json`), JSON.stringify(plans.sort((a, b) => b.ms - a.ms).filter((x) => !seen.has(`${x.read} ${x.site}`) && seen.add(`${x.read} ${x.site}`)).slice(0, 16), null, 1));
  return { times, counts, analyzed: analyzed() };
}

it.runIf(AUTOVAC)('POLY-244 lines: how long after the seed autovacuum, at the cluster\'s settings, analyzes the ledger tables', async () => {
  const settings = must("SELECT name, setting FROM pg_settings WHERE name IN ('autovacuum', 'autovacuum_naptime', 'autovacuum_analyze_threshold', 'autovacuum_analyze_scale_factor', 'autovacuum_vacuum_insert_threshold', 'autovacuum_vacuum_insert_scale_factor', 'autovacuum_max_workers') ORDER BY 1", db).rows;
  const at = () => Object.fromEntries(must(`SELECT relname, extract(epoch FROM coalesce(last_autoanalyze, last_analyze))::text FROM pg_stat_user_tables WHERE relname IN ('journal_entry', 'journal_line') ORDER BY 1`, db).rows.map((r) => [r[0], r[1] ? Number(r[1]) * 1000 : null]));
  let seen = at();
  const deadline = Date.now() + 20 * 60_000;
  while ((seen.journal_entry == null || seen.journal_line == null || seen.journal_entry < seedEnd || seen.journal_line < seedEnd) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2_000));
    seen = at();
  }
  const rel = (x: number | null) => (x == null ? null : +((x - seedEnd) / 1000).toFixed(1));
  const out = { settings, seedSeconds: +((seedEnd - seedStart) / 1000).toFixed(1), analyzedAfterSeedEnd_s: { journal_entry: rel(seen.journal_entry), journal_line: rel(seen.journal_line) }, history: analyzed() };
  writeFileSync(join(OUT, 'autovac.json'), JSON.stringify(out, null, 1));
  process.stdout.write(`[POLY-244 autovac] ${JSON.stringify(out)}\n`);
}, 3_600_000);

it.skipIf(AUTOVAC)(`POLY-244 ${BOOK} ${BOOK === 'persona' ? `${MONTHS} months` : '100,000 lines'}: reads before and after ANALYZE`, async () => {
  const load0 = loadavg();
  const before = await phase('before');
  must('ANALYZE', db);
  const after = await phase('after');
  const sha = execFileSync('git', ['rev-parse', '--short=9', 'HEAD']).toString().trim();
  const summary = (p: typeof before) => Object.fromEntries(Object.entries(p.times).map(([k, v]) => [k, v.median]));
  const out = { sha, book: BOOK, months: BOOK === 'persona' ? MONTHS : null, rows, runs: RUNS, at: new Date().toISOString(), load: [load0, loadavg()], before, after };
  writeFileSync(join(OUT, 'times.json'), JSON.stringify(out, null, 1));
  process.stdout.write(`[POLY-244 diag] ${JSON.stringify({ sha, book: BOOK, months: out.months, rows, before: summary(before), after: summary(after) })}\n`);
}, 3_600_000);
