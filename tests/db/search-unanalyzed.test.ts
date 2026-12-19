// POLY-244 (the lead's plan, item 2): header search on a book with no statistics (a first large import, before autovacuum's ANALYZE) reads
// the entity's rows a bounded number of times. Judged from plans, never from wall time: Persona 1's own book as the product posts it
// (helpers/persona-book.ts) at 24 and 48 months, no ANALYZE, one search through the route per word, every statement planned with
// EXPLAIN ANALYZE in its own transaction (helpers/page-reads.ts recordPage). For each scan of raw_transaction, draft, journal_entry or
// journal_line: no more rows in one loop than the entity holds there, and no more than TOTAL_BOUND x the entity's rows over all its loops
// (at least TOTAL_FLOOR), the bound page-reads-plan.test.ts holds the pages to.
// Seen on the parent (5beba4a6c, process/cairn/reviews/POLY-244/diag/): searchPosted (search.ts:117) read raw_transaction and draft
// own x own (421,201 at 12 months, 1,763,584 at 24), and decorate (search.ts:153) read journal_entry own lines x own entries
// (13,807,512 at 48 months): 326, 1,320 and 845 ms. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/sql';
import { connect, disconnect } from './helpers/web-api';
import { count, one, type World } from './helpers/posting';
import { personaBook } from './helpers/persona-book';
import { oneLine, recordPage, scansOf, WATCHED } from './helpers/page-plans';
import { searchRoute } from './helpers/search';
// page-reads-plan.test.ts's TOTAL_BOUND and TOTAL_FLOOR (not imported: importing a test file runs its tests here)
const TOTAL_BOUND = 4;
const TOTAL_FLOOR = 1_000;

/** Words that match Persona 1's rows at every size: a monthly payee, and a common prefix. */
const WORDS = ['spo', 'pay'];

// Two sizes, each for its own fault on the parent: at 24 months searchPosted (search.ts:117) read raw_transaction and draft own x own
// (1,763,584; the slowest, 1,320 ms); at 48 months searchPosted is fine and decorate (search.ts:153) read journal_entry own lines x own
// entries (13,807,512; 845 ms). The 12-month book fails as 24 does (searchPosted, 421,201) and stays in the diag harness only
// (process/cairn/reviews/POLY-244/diag/), to keep this file's time down.
for (const months of [24, 48]) {
  describe(`POLY-244 search on an unanalyzed book: Persona 1 over ${months} months, no ANALYZE`, () => {
    let db: string;
    let w: World;
    const own: Record<string, number> = {};
    beforeAll(async () => {
      db = cloneMigrated();
      connect(db);
      // POLY-221 C8: no autovacuum on the read tables, so an autoanalyze during the long seed under full-battery load cannot fail the
      // "no statistics yet" precondition below. A failed beforeAll reports this describe's two tests as skipped, not failed (the two
      // "spo"/"pay" skips of the local POLY-204 battery, the same fault dashboard-hand-book showed).
      must(['journal_entry', 'journal_line', 'raw_transaction', 'draft'].map((t) => `ALTER TABLE public.${t} SET (autovacuum_enabled = false);`).join(' '), db);
      ({ w } = await personaBook(db, months));
      for (const x of WATCHED) own[x] = count(db, `SELECT count(*) FROM public.${x} WHERE entity_id = '${w.e}'`);
      expect(one(db, "SELECT count(*) FROM pg_stat_user_tables WHERE relname IN ('journal_entry', 'journal_line', 'raw_transaction', 'draft') AND (last_analyze IS NOT NULL OR last_autoanalyze IS NOT NULL)"), 'the fixture: no statistics yet').toBe('0');
    }, 600_000);
    afterAll(async () => { await disconnect(); });

    it.each(WORDS)(`"%s": no node reads a row of another entity in one loop, nor more than ${TOTAL_BOUND} x the entity's rows (at least ${TOTAL_FLOOR}) over its loops  [red if: a search statement re-reads the entity's rows once per outer row]`, async (q) => {
      const { result, stmts } = await recordPage(() => searchRoute(w.manager, { q }), { explain: true });
      expect((result as any).status, 'the search answers').toBe(200);
      const reads = stmts.filter((s) => s.plan);
      expect(reads.length, 'the search read the ledger').toBeGreaterThan(0);
      const misses: string[] = [];
      for (const s of reads) for (const x of scansOf(s.plan).filter((n) => (WATCHED as readonly string[]).includes(n.relation))) {
        const max = Math.max(TOTAL_BOUND * own[x.relation]!, TOTAL_FLOOR);
        if (!x.index && x.perLoop > own[x.relation]!) misses.push(`${s.site}: ${x.type} on ${x.relation} read ${x.perLoop} rows in one loop, own ${own[x.relation]}`);
        else if (x.read > max) misses.push(`${s.site}: ${x.type} on ${x.relation} read ${x.perLoop} x ${x.read / Math.max(x.perLoop, 1)} loops = ${x.read}, bound ${max}  | ${oneLine(s.text, 80)}`);
      }
      expect(misses, `"${q}" at ${months} months`).toEqual([]);
    }, 180_000);
  });
}
