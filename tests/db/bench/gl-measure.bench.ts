// POLY-206 §3.6 (lead's plan, second part): the General Ledger reads on a 100k-line entity. ONE recorded measurement, not a CI timing test:
// this file is matched only by tests/db/bench/vitest.config.ts, which the suite never runs.
// Guard (set by the lead): on a quiet machine each read answers within 150 ms. If the journal list misses it, the index migration goes in.
//
// Seed (deterministic, through the real triggers, as the manager): one fedWorld (a bare-template Trust), 12 hand-predicate accounts
// (Petty cash, 5 more assets, 2 liabilities, 2 equity) and 8 categories. 40,000 `manual` entries dated over the 1,095 days ending today (UTC):
// even i two lines, odd i three lines, so 20,000 x 2 + 20,000 x 3 = 100,000 lines. Petty cash takes one leg of every entry (40,000 lines: the
// largest account, the register's worst case). Amounts ((i * 7919) mod 100000) / 100 + 1. Posted in batches of 500 with postEntries.
//
// Measured, each as the manager in its own withSession (as the routes call them): chartTree (today), accountRegister (Petty cash, page 1, 25),
// journalEntries over the last 365 days sorted date_desc, and the same sorted amount_desc. One warm-up, then RUNS timed calls; the line printed
// per read is { read, p50_ms, max_ms, runs, pass } where pass = every run <= 150 ms. Then EXPLAIN (ANALYZE, BUFFERS) of every statement the read
// sends (captured from tx.execute, re-run in the caller's own transaction, so row-level security is in the plan), written to $BENCH_OUT.
//
// Run (needs the container slot): POLY_TEST_PG_URL=<superuser url> BENCH_OUT=<file> \
//   pnpm vitest run -c tests/db/bench/vitest.config.ts tests/db/bench/gl-measure.bench.ts --exclude '.claude/**' --silent=false
import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, migrateCli } from '../helpers/api';
import { plantCategory } from '../helpers/chart';
import { fedWorld } from '../helpers/feeds';
import { utcToday } from '../helpers/manual';
import { asUser, one, type World } from '../helpers/posting';
import { connect, disconnect } from '../helpers/web-api';
import { must } from '../helpers/sql';

const ENTRIES = 40_000;
const BATCH = 500;
const RUNS = 5;
const GUARD_MS = 150;
let db: string;
let w: World;
let petty: string;
let today: string;
let L: any;
const out = (line: unknown): void => {
  const s = JSON.stringify(line);
  console.log(s);
  if (process.env.BENCH_OUT) appendFileSync(process.env.BENCH_OUT, `${s}\n`);
};

beforeAll(async () => {
  db = freshDb();
  const r = migrateCli(db, REAL_MIGRATIONS);
  expect(r.code, r.err + r.out).toBe(0);
  connect(db);
  L = await import('../../../packages/ledger/src/index.ts');
  w = await fedWorld(db);
  today = utcToday(db);
  const mk = (key: string, n: string, name: string, cls: string, side: string) =>
    one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '${n}', '${name}', '${cls}', '${side}', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = '${key}' RETURNING id`);
  petty = mk('assets', '1460', 'Petty cash', 'asset', 'debit');
  const others = [
    ...['Safe', 'Car', 'Art', 'Loan to Ann', 'Deposit'].map((n, i) => mk('assets', `${1610 + i * 10}`, n, 'asset', 'debit')),
    ...['Boat loan', 'Tax due'].map((n, i) => mk('liabilities', `${2450 + i * 10}`, n, 'liability', 'credit')),
    ...['Partner capital', 'Gifts in'].map((n, i) => mk('equity', `${3450 + i * 10}`, n, 'equity', 'credit')),
    ...['Fees', 'Rents', 'Royalties', 'Prizes'].map((n) => plantCategory(db, w.e, 'income', n, 'ordinary_income')),
    ...['Food', 'Travel', 'Books', 'Clubs'].map((n) => plantCategory(db, w.e, 'living_expense', n, 'not_deductible')),
  ];
  const back = (d: number) => new Date(Date.parse(`${today}T00:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10);
  const amt = (i: number) => (((i * 7919) % 100000) / 100 + 1).toFixed(2);
  const t0 = performance.now();
  for (let b = 0; b < ENTRIES; b += BATCH) {
    const es = [];
    for (let i = b; i < Math.min(ENTRIES, b + BATCH); i++) {
      const date = back(i % 1095);
      const a = amt(i), o1 = others[i % others.length]!, o2 = others[(i * 3 + 1) % others.length]!;
      const lines = i % 2 === 0
        ? [{ accountId: petty, nativeAmount: a, baseAmount: a }, { accountId: o1, nativeAmount: `-${a}`, baseAmount: `-${a}` }]
        : [{ accountId: petty, nativeAmount: a, baseAmount: a }, { accountId: o1, nativeAmount: a, baseAmount: a }, { accountId: o2, nativeAmount: `-${(Number(a) * 2).toFixed(2)}`, baseAmount: `-${(Number(a) * 2).toFixed(2)}` }];
      es.push({ entityId: w.e, postingDate: date, description: `bench ${i}`, sourceRef: 'manual', lines: lines.map((l) => ({ ...l, currency: 'USD' })) });
    }
    await asUser(w.manager, (_q, tx) => L.postEntries(tx, es));
  }
  out({ seed: { entries: one(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`), lines: one(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${w.e}'`), pettyLines: one(db, `SELECT count(*) FROM public.journal_line WHERE account_id = '${petty}'`), seconds: Math.round((performance.now() - t0) / 1000) } });
  must(`ANALYZE public.journal_entry; ANALYZE public.journal_line; ANALYZE public.ledger_account;`, db);
}, 3_600_000);
afterAll(() => disconnect());

const yearAgo = () => one(db, `SELECT (DATE '${today}' - 365)::text`);
const READS: [string, (tx: any) => Promise<unknown>][] = [
  ['chartTree', (tx) => L.chartTree(tx, w.e)],
  ['accountRegister', (tx) => L.accountRegister(tx, w.e, petty, { page: '1', size: '25' })],
  ['journalEntries date_desc', (tx) => L.journalEntries(tx, w.e, { from: yearAgo(), to: today, sort: 'date_desc' })],
  ['journalEntries amount_desc', (tx) => L.journalEntries(tx, w.e, { from: yearAgo(), to: today, sort: 'amount_desc' })],
];

describe('POLY-206 §3.6: the four GL reads on 100,000 lines', () => {
  it.each(READS)('%s', async (read, fn) => {
    await asUser(w.manager, (_q, tx) => fn(tx)); // warm-up
    const ms: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const t = performance.now();
      await asUser(w.manager, (_q, tx) => fn(tx));
      ms.push(performance.now() - t);
    }
    const s = [...ms].sort((a, b) => a - b);
    out({ read, p50_ms: Math.round(s[Math.floor(RUNS / 2)]!), max_ms: Math.round(s.at(-1)!), runs: RUNS, guard_ms: GUARD_MS, pass: s.at(-1)! <= GUARD_MS });
    // the plans: every statement the read sends, explained in the caller's own transaction
    await asUser(w.manager, async (q, tx) => {
      const sent: any[] = [];
      const spy = new Proxy(tx, { get(t, k) { if (k === 'execute') return (s: any) => { sent.push(s); return t.execute(s); }; const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } });
      await fn(spy);
      for (const s of sent) {
        const { sql, params } = (tx as any).dialect.sqlToQuery(s);
        const plan = (await q(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, params)).map((r: any) => r['QUERY PLAN']).join('\n');
        out({ read, plan });
      }
    });
  }, 600_000);
});
