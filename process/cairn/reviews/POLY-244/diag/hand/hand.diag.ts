// POLY-244 (lead's Dashboard addition): recentHandEntries' forms on POLY-206's 100,000-line book (qa-244's measure.diag.ts seed: 40,000
// manual entries), autovacuum off, no ANALYZE. DIAG_NEAR=0: Petty cash is a plain asset, so no hand entry has a counted line (the far walk).
// DIAG_NEAR=1: Petty cash is a leaf under Credit cards, so every hand entry has one (the near walk). Each form runs as the manager with the
// read settings, EXPLAIN (ANALYZE, BUFFERS) once and then DIAG_RUNS timed; its rows must equal recentHandEntries' own answer. Per form:
// median ms, and journal_line rows plus index entries read over all loops. Writes DIAG_OUT/hand.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ensureBootstrapLockDir } from '../../../../../../tests/db/helpers/bootstrap-lock.ts';
import { cloneMigrated } from '../../../../../../tests/db/helpers/api';
import { connect, disconnect } from '../../../../../../tests/db/helpers/web-api';
import { must } from '../../../../../../tests/db/helpers/sql';
import { asUser, one, type World } from '../../../../../../tests/db/helpers/posting';
import { fedWorld } from '../../../../../../tests/db/helpers/feeds';
import { plantCategory } from '../../../../../../tests/db/helpers/chart';
import { utcToday } from '../../../../../../tests/db/helpers/manual';
import { entityReadSettings } from '../../../../../../packages/db/src/index.ts';

const NEAR = process.env.DIAG_NEAR === '1';
const RUNS = Number(process.env.DIAG_RUNS ?? 5);
const OUT = process.env.DIAG_OUT ?? `temp/hand-${NEAR ? 'near' : 'far'}`;
const LIMIT = 5;
let db: string;
let w: World;
let L: any;

async function seed(): Promise<void> {
  w = await fedWorld(db);
  const today = utcToday(db);
  const mk = (key: string, n: string, name: string, cls: string, side: string) =>
    one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '${n}', '${name}', '${cls}', '${side}', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = '${key}' RETURNING id`);
  const petty = NEAR ? mk('credit_cards', '2160', 'Petty card', 'liability', 'credit') : mk('assets', '1460', 'Petty cash', 'asset', 'debit');
  const others = [
    ...['Safe', 'Car', 'Art', 'Loan to Ann', 'Deposit'].map((n, i) => mk('assets', `${1610 + i * 10}`, n, 'asset', 'debit')),
    ...['Boat loan', 'Tax due'].map((n, i) => mk('liabilities', `${2450 + i * 10}`, n, 'liability', 'credit')),
    ...['Partner capital', 'Gifts in'].map((n, i) => mk('equity', `${3450 + i * 10}`, n, 'equity', 'credit')),
    ...['Fees', 'Rents', 'Royalties', 'Prizes'].map((n) => plantCategory(db, w.e, 'income', n, 'ordinary_income')),
    ...['Food', 'Travel', 'Books', 'Clubs'].map((n) => plantCategory(db, w.e, 'living_expense', n, 'not_deductible')),
  ];
  const back = (d: number) => new Date(Date.parse(`${today}T00:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10);
  const amt = (i: number) => (((i * 7919) % 100000) / 100 + 1).toFixed(2);
  for (let b = 0; b < 40_000; b += 500) {
    const es = [];
    for (let i = b; i < b + 500; i++) {
      const a = amt(i), o1 = others[i % others.length]!, o2 = others[(i * 3 + 1) % others.length]!, a2 = (Number(a) * 2).toFixed(2);
      const lines = i % 2 === 0
        ? [{ accountId: petty, nativeAmount: a, baseAmount: a }, { accountId: o1, nativeAmount: `-${a}`, baseAmount: `-${a}` }]
        : [{ accountId: petty, nativeAmount: a, baseAmount: a }, { accountId: o1, nativeAmount: a, baseAmount: a }, { accountId: o2, nativeAmount: `-${a2}`, baseAmount: `-${a2}` }];
      es.push({ entityId: w.e, postingDate: back(i % 1095), description: `bench ${i}`, sourceRef: 'manual', lines: lines.map((l) => ({ ...l, currency: 'USD' })) });
    }
    await asUser(w.manager, (_q, tx) => L.postEntries(tx, es));
  }
}

beforeAll(async () => {
  ensureBootstrapLockDir();
  db = cloneMigrated();
  connect(db);
  L = await import('../../../../../../packages/ledger/src/index.ts');
  for (const x of ['journal_entry', 'journal_line', 'ledger_account', 'raw_transaction', 'draft']) must(`ALTER TABLE public.${x} SET (autovacuum_enabled = false)`, db);
  await seed();
  mkdirSync(OUT, { recursive: true });
}, 3_600_000);
afterAll(() => disconnect());

// RECENT_COUNTED and LIVE, as dashboard.ts and manual-reads.ts write them ($1 = the entity).
const COUNTED = `(SELECT a.id FROM public.ledger_account a WHERE a.entity_id = $1::uuid AND a.custodial_account_id IS NOT NULL)
  UNION (SELECT a.id FROM public.ledger_account a JOIN public.custodial_account c ON c.entity_id = $1::uuid AND c.id = a.custodial_account_id
          WHERE a.entity_id = $1::uuid AND a.nature_class IS NOT NULL AND c.account_type <> 'tax_authority')
  UNION (WITH RECURSIVE t(id) AS (
      SELECT c.id FROM public.ledger_account r JOIN public.ledger_account c ON c.entity_id = $1::uuid AND c.parent_id = r.id
       WHERE r.entity_id = $1::uuid AND r.system_key = 'credit_cards'
      UNION ALL
      SELECT k.id FROM t JOIN public.ledger_account k ON k.entity_id = $1::uuid AND k.parent_id = t.id)
    SELECT t.id FROM t WHERE NOT EXISTS (SELECT 1 FROM public.ledger_account x WHERE x.entity_id = $1::uuid AND x.parent_id = t.id))`;
const LIVE = `e.entity_id = $1::uuid AND e.source_ref IN ('manual', 'opening', 'adjustment') AND e.reverses_entry_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = $1::uuid AND r.reverses_entry_id = e.id OFFSET 0)`;
const AGG = `min(l.currency) AS currency,
  round(coalesce(sum(l.native_amount) FILTER (WHERE k.id IS NOT NULL), 0), 2)::text AS signed,
  (count(*) FILTER (WHERE k.id IS NOT NULL))::int AS counted_lines,
  round(coalesce(sum(l.native_amount) FILTER (WHERE l.native_amount > 0), 0), 2)::text AS total,
  array_agg(DISTINCT k.id::text) FILTER (WHERE k.id IS NOT NULL) AS counted_ids`;

const FORMS: Record<string, string> = {
  // form A (built at 0dbdfa1dc, replaced by C): entries newest first, each one's lines in a lateral under the LIMIT
  A_walk: `WITH counted(id) AS MATERIALIZED (${COUNTED})
    SELECT e.id, e.journal_number::text, e.posting_date::text, e.description, x.currency, x.signed, x.counted_lines, x.total, x.counted_ids
      FROM (SELECT e.id, e.journal_number, e.posting_date, e.description FROM public.journal_entry e WHERE e.entity_id = $1::uuid AND ${LIVE}
             ORDER BY e.posting_date DESC, e.journal_number DESC OFFSET 0) e
      CROSS JOIN LATERAL (SELECT ${AGG} FROM public.journal_line l LEFT JOIN counted k ON k.id = l.account_id
                           WHERE l.entity_id = $1::uuid AND l.entry_id = e.id) x
     WHERE x.counted_lines > 0 ORDER BY e.posting_date DESC, e.journal_number DESC LIMIT $2`,
  // A, the lines read in line order: an index scan on (entry_id, line_no) gives the order a bitmap scan would have to sort
  B_walk_ordered: `WITH counted(id) AS MATERIALIZED (${COUNTED})
    SELECT e.id, e.journal_number::text, e.posting_date::text, e.description, x.currency, x.signed, x.counted_lines, x.total, x.counted_ids
      FROM (SELECT e.id, e.journal_number, e.posting_date, e.description FROM public.journal_entry e WHERE e.entity_id = $1::uuid AND ${LIVE}
             ORDER BY e.posting_date DESC, e.journal_number DESC OFFSET 0) e
      CROSS JOIN LATERAL (SELECT ${AGG}
                            FROM (SELECT l.account_id, l.currency, l.native_amount FROM public.journal_line l
                                   WHERE l.entity_id = $1::uuid AND l.entry_id = e.id ORDER BY l.entry_id, l.line_no) l
                            LEFT JOIN counted k ON k.id = l.account_id) x
     WHERE x.counted_lines > 0 ORDER BY e.posting_date DESC, e.journal_number DESC LIMIT $2`,
  // counted lines first, on (entity_id, account_id); each candidate entry by its unique key; the winners' lines in one read by their ids
  C_counted_first: `WITH counted(id) AS MATERIALIZED (${COUNTED}),
    cand AS MATERIALIZED (
      SELECT DISTINCT e.id, e.journal_number, e.posting_date, e.description
        FROM public.journal_line cl
        CROSS JOIN LATERAL (SELECT e.id, e.journal_number, e.posting_date, e.description FROM public.journal_entry e
                             WHERE e.entity_id = $1::uuid AND e.id = cl.entry_id AND ${LIVE} OFFSET 0) e
       WHERE cl.entity_id = $1::uuid AND cl.account_id = ANY(ARRAY(SELECT id FROM counted))
       ORDER BY e.posting_date DESC, e.journal_number DESC LIMIT $2),
    ln AS MATERIALIZED (
      SELECT l.entry_id, l.account_id, l.currency, l.native_amount FROM public.journal_line l
       WHERE l.entity_id = $1::uuid AND l.entry_id = ANY(ARRAY(SELECT id FROM cand)))
    SELECT e.id, e.journal_number::text, e.posting_date::text, e.description, ${AGG}
      FROM cand e JOIN ln l ON l.entry_id = e.id LEFT JOIN counted k ON k.id = l.account_id
     GROUP BY e.id, e.journal_number, e.posting_date, e.description
     ORDER BY e.posting_date DESC, e.journal_number DESC`,
};

/** journal_line rows read (actual + removed) and index entries matched (Bitmap Index Scan rows), over all loops. */
function lineReads(p: any, out = { rows: 0, entries: 0 }, under = ''): { rows: number; entries: number } {
  const loops = p['Actual Loops'] ?? 1;
  const n = ((p['Actual Rows'] ?? 0) + (p['Rows Removed by Filter'] ?? 0) + (p['Rows Removed by Index Recheck'] ?? 0)) * loops;
  if (p['Relation Name'] === 'journal_line') out.rows += n;
  if (p['Node Type'] === 'Bitmap Index Scan' && /^journal_line/.test(p['Index Name'] ?? '')) out.entries += (p['Actual Rows'] ?? 0) * loops;
  for (const c of p.Plans ?? []) lineReads(c, out, under);
  return out;
}

const run = (text: string, explain: boolean) => asUser(w.manager, async (q, tx) => {
  await entityReadSettings(tx);
  return q(explain ? `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${text}` : text, [w.e, LIMIT]);
});

it(`recentHandEntries forms, 100,000 lines, ${NEAR ? 'near' : 'far'} walk, no statistics`, async () => {
  const want = await asUser(w.manager, async (_q, tx) => { await entityReadSettings(tx); return L.recentHandEntries(tx, w.e, LIMIT); });
  const out: Record<string, unknown> = { near: NEAR, at: new Date().toISOString(), wantRows: want.length,
    analyzed: must(`SELECT relname, coalesce(last_autoanalyze::text, '-') || ' / ' || coalesce(last_analyze::text, '-') FROM pg_stat_user_tables WHERE relname IN ('journal_entry', 'journal_line') ORDER BY 1`, db).rows };
  for (const [name, text] of Object.entries(FORMS)) {
    const rows = await run(text, false);
    const key = (id: string, jn: string, d: string, desc: string, cur: string, total: string, ids: string[], signed: string | null) => JSON.stringify([id, jn, d, desc, cur, total, [...ids].sort(), signed]);
    const got = rows.map((r: any) => key(r.id, r.journal_number, r.posting_date, r.description, r.currency, r.total, r.counted_ids, r.counted_lines === 1 ? r.signed : null));
    const exp = want.map((r: any) => key(r.entryId, r.journalNumber, r.postingDate, r.description, r.currency, r.total, r.countedAccountIds, r.signedAmount));
    const same = JSON.stringify(got) === JSON.stringify(exp);
    const plan = (await run(text, true))[0]['QUERY PLAN'][0];
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) { const t0 = performance.now(); await run(text, false); times.push(+(performance.now() - t0).toFixed(1)); }
    times.sort((a, b) => a - b);
    out[name] = { same, rows: rows.length, median: times[Math.floor(times.length / 2)], times, explainMs: plan['Execution Time'], reads: lineReads(plan.Plan), plan };
    process.stdout.write(`[POLY-244 hand ${NEAR ? 'near' : 'far'}] ${name} same=${same} rows=${rows.length} median=${times[Math.floor(times.length / 2)]} ms reads=${JSON.stringify(lineReads(plan.Plan))}\n`);
  }
  writeFileSync(join(OUT, 'hand.json'), JSON.stringify(out, null, 1));
  expect(Object.values(FORMS).length).toBe(3);
}, 3_600_000);
