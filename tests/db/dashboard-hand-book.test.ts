// POLY-244 (the lead's plan, item 7; process/cairn/reviews/POLY-244/parent-findings.md §2, §5): the Dashboard on a book of hand entries
// reads the entity's rows a bounded number of times, with statistics and without. On the parent, a 100,000-line book of manual entries with
// no statistics took 43.8 s: recentHandEntries (dashboard.ts) joined each live hand entry to its lines through a BitmapAnd whose entity index
// matched every line of the entity once per entry (4 x 10^9 index entries). Judged from plans, never from wall time: one book of 2,000
// manual entries of two lines each on Petty cash and a category. Petty cash is not an account the Dashboard counts (not custodial, not
// nature-listed, not a card leaf), so the read for the recent hand entries walks every entry: the far walk, red on the parent at 500 x its
// bound (an Index Scan of journal_line, 4,000 lines x 2,000 loops = 8,000,000, against 16,000). The near case (hand entries on counted accounts) rests on page-reads-plan.test.ts, whose
// fixtures post to the custodial cash leg. Then the Dashboard visited as the manager, every read planned with EXPLAIN ANALYZE in its own transaction; for each scan of
// raw_transaction, draft, journal_entry or journal_line (Bitmap Index Scan entries counted against their table): no Seq Scan, and no more
// than TOTAL_BOUND x the entity's rows over all loops (at least TOTAL_FLOOR). First as loaded (no ANALYZE), then after ANALYZE.
// Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { plantCategory } from './helpers/chart';
import { utcToday } from './helpers/manual';
import { asUser, count, one, type World } from './helpers/posting';
import { must } from './helpers/sql';
import { recordPage, scansOf, WATCHED } from './helpers/page-plans';
import { visitDashboard, type Target } from './helpers/page-visit';
import { searchRoute } from './helpers/search';

// page-reads-plan.test.ts's TOTAL_BOUND and TOTAL_FLOOR (not imported: importing a test file runs its tests here)
const TOTAL_BOUND = 4;
const TOTAL_FLOOR = 1_000;
const BOOKS = [
  { label: 'a far walk: 2,000 hand entries on Petty cash, an account the Dashboard does not count', entries: 2_000, near: () => true },
];

for (const book of BOOKS) {
  describe(`POLY-244 the Dashboard, ${book.label}`, () => {
    let db: string;
    let w: World;
    let t: Target;
    const own: Record<string, number> = {};

    beforeAll(async () => {
      db = cloneMigrated();
      connect(db);
      // POLY-221 C8: no autovacuum on the read tables, so an autoanalyze during the long seed under full-battery load cannot give them
      // statistics before the "as loaded" case (it did, twice, at POLY-196). Autovacuum's ANALYZE is the only one off; the test's own runs.
      must('ALTER TABLE public.journal_entry SET (autovacuum_enabled = false); ALTER TABLE public.journal_line SET (autovacuum_enabled = false); ALTER TABLE public.ledger_account SET (autovacuum_enabled = false)', db);
      const L: any = await import('../../packages/ledger/src/index.ts');
      w = await fedWorld(db);
      const today = utcToday(db);
      const assets = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets'`);
      const petty = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
        VALUES ('${w.e}', '1460', 'Petty cash', 'asset', 'debit', 'USD', '${assets}') RETURNING id`);
      const food = plantCategory(db, w.e, 'living_expense', 'Food', 'not_deductible');
      const fees = plantCategory(db, w.e, 'income', 'Fees', 'ordinary_income');
      const back = (d: number) => new Date(Date.parse(`${today}T00:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10);
      for (let b = 0; b < book.entries; b += 500) {
        const es = [];
        for (let i = b; i < b + 500; i++) {
          const a = `${(i % 97) + 1}.00`;
          es.push({ entityId: w.e, postingDate: back(i % 1_095), description: `hand ${i}`, sourceRef: 'manual',
            lines: [{ accountId: food, currency: 'USD', nativeAmount: a, baseAmount: a }, { accountId: book.near(i) ? petty : fees, currency: 'USD', nativeAmount: `-${a}`, baseAmount: `-${a}` }] });
        }
        await asUser(w.manager, (_q, tx) => L.postEntries(tx, es));
      }
      t = { entity: w.e, account: petty, postedRaw: '00000000-0000-0000-0000-000000000000' };
      for (const x of WATCHED) own[x] = count(db, `SELECT count(*) FROM public.${x} WHERE entity_id = '${w.e}'`);
    }, 900_000);
    afterAll(async () => { await disconnect(); });

    // POLY-244 item 2, the hand-entry case: search-unanalyzed.test.ts has bank-fed books only; on f64378ee2 a book of 40,000 hand entries
    // with no statistics answered search with 503 (the 3 s timeout) on every run. Here every entry's description matches "hand".
    it('as loaded: header search "hand" answers, and no read of the four tables over the bound over its loops, index entries included  [red if: a search statement re-reads the hand entries once per entry]', async () => {
      expect(one(db, "SELECT count(*) FROM pg_stat_user_tables WHERE relname IN ('journal_entry', 'journal_line') AND (last_analyze IS NOT NULL OR last_autoanalyze IS NOT NULL)"), 'the fixture: no statistics yet').toBe('0');
      const { result, stmts } = await recordPage(() => searchRoute(w.manager, { q: 'hand' }), { explain: true });
      expect((result as any).status, 'the search answers').toBe(200);
      const misses: string[] = [];
      for (const s of stmts.filter((x) => x.plan)) for (const x of scansOf(s.plan).filter((n) => (WATCHED as readonly string[]).includes(n.relation))) {
        const max = Math.max(TOTAL_BOUND * own[x.relation]!, TOTAL_FLOOR);
        if (x.type === 'Seq Scan') misses.push(`${s.site}: Seq Scan on ${x.relation}`);
        else if (x.read > max) misses.push(`${s.site}: ${x.type} on ${x.relation} read ${x.perLoop} x ${x.read / Math.max(x.perLoop, 1)} loops = ${x.read}, bound ${max}`);
      }
      // A CTE, a subquery or a join has no relation for scansOf to count: every node's rows, those its filters removed included, over its
      // loops, stay under the same bound as the largest table (on f64378ee2 a CTE Scan of the hand entries ran once per hand entry).
      const most = Math.max(TOTAL_BOUND * Math.max(...WATCHED.map((t) => own[t] ?? 0)), TOTAL_FLOOR);
      const walk = (site: string, n: any): void => {
        const read = ((n['Actual Rows'] ?? 0) + (n['Rows Removed by Filter'] ?? 0) + (n['Rows Removed by Join Filter'] ?? 0)) * (n['Actual Loops'] ?? 1);
        if (read > most) misses.push(`${site}: ${n['Node Type']}${n['CTE Name'] ? ` on ${n['CTE Name']}` : ''} produced or filtered ${read} rows over ${n['Actual Loops']} loops, bound ${most}`);
        for (const c of n.Plans ?? []) walk(site, c);
      };
      for (const s of stmts.filter((x) => x.plan)) walk(s.site, s.plan);
      expect(misses).toEqual([]);
    }, 120_000);

    it.each([['as loaded'], ['analyzed']] as const)(`%s: no Seq Scan, and no read of the four tables over ${TOTAL_BOUND} x the entity's rows (at least ${TOTAL_FLOOR}) over its loops, index entries included  [red if: a Dashboard read joins each hand entry to its lines through the entity-wide index]`, async (state) => {
      if (state === 'analyzed') must('ANALYZE public.journal_entry; ANALYZE public.journal_line; ANALYZE public.ledger_account', db);
      else expect(one(db, "SELECT count(*) FROM pg_stat_user_tables WHERE relname IN ('journal_entry', 'journal_line') AND (last_analyze IS NOT NULL OR last_autoanalyze IS NOT NULL)"), 'the fixture: no statistics yet').toBe('0');
      expect(own.journal_line, 'the fixture').toBe(2 * book.entries);
      const { stmts } = await recordPage(() => visitDashboard(w.manager, t), { explain: true });
      expect(stmts.some((s) => s.plan && /dashboard\.ts:\d+ recentHandEntries$/.test(s.site)), 'recentHandEntries was planned').toBe(true);
      const misses: string[] = [];
      for (const s of stmts.filter((x) => x.plan)) for (const x of scansOf(s.plan).filter((n) => (WATCHED as readonly string[]).includes(n.relation))) {
        const max = Math.max(TOTAL_BOUND * own[x.relation]!, TOTAL_FLOOR);
        if (x.type === 'Seq Scan') misses.push(`${s.site}: Seq Scan on ${x.relation}`);
        else if (x.read > max) misses.push(`${s.site}: ${x.type} on ${x.relation} read ${x.perLoop} x ${x.read / Math.max(x.perLoop, 1)} loops = ${x.read}, bound ${max}`);
      }
      expect(misses, state).toEqual([]);
    }, 300_000);
  });
}
