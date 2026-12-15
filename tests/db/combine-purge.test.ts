// POLY-223 Addendum A1.7 (seceng SC11): no purge path exists in the tree (POLY-114 builds it), so the purge is tested at the role: as poly_purge, on a
// tombstoned entity holding a combined entry, the link rows go first (they reference journal_entry), then the lines, the chain rows and the entries.
// Each delete succeeds and the entity ends with no journal rows; on a live entity the link delete is refused. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { debit, rowsOf, type World } from './helpers/posting';
import { expectRefused, runAs, tombstone } from './helpers/ledger';
import { tamper } from './helpers/chain';
import { grouped } from './helpers/import-ungroup';
import { body, combineLedger, originalsOf } from './helpers/import-combine';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(async () => { await disconnect(); });

async function combinedWorld(): Promise<{ w: World; R: string }> {
  const w = await world(db);
  const A = await grouped(w, [{ amount: '-1.00' }]);
  const B = await grouped(w, [{ amount: '-2.00' }]);
  const out = await combineLedger(w, w.manager, body([A.entry, B.entry], [debit(w.expenses, '3.00')]));
  expect(originalsOf(db, out.entry.entryId)).toHaveLength(2);
  return { w, R: out.entry.entryId };
}
const count = (t: string, e: string): number => Number(rowsOf(db, `SELECT count(*) FROM ${t} WHERE entity_id = '${e}'`)[0]![0]);
const JOURNAL = ['public.journal_entry_original', 'public.journal_line', 'public.journal_chain', 'public.journal_entry'];

describe('purge at the role (A1.7; SC11)', () => {
  it('tombstoned: as poly_purge, link rows, lines, chain rows, entries deleted in that order, each succeeding; the entity holds no journal row after  [red if: poly_purge has no DELETE on the link table, or _90 has no tombstone exemption]', async () => {
    const { w } = await combinedWorld();
    // drafts link journal entries; the purge clears them first (not part of the journal order under test)
    tamper(db, `UPDATE public.draft SET entry_id = NULL WHERE entity_id = '${w.e}'`, ['public.draft']);
    tombstone(db, w.e);
    for (const t of JOURNAL) expect(count(t, w.e), `${t} holds rows before`).toBeGreaterThan(0);
    for (const t of JOURNAL) {
      const r = runAs(db, 'poly_purge', `DELETE FROM ${t} WHERE entity_id = '${w.e}'`);
      expect(r.ok, `${t}: ${r.err}`).toBe(true);
      expect(count(t, w.e), t).toBe(0);
    }
  });
  it('the order matters: entries before link rows is refused by the link table\'s foreign key  [red if: the FK missing]', async () => {
    const { w } = await combinedWorld();
    tamper(db, `UPDATE public.draft SET entry_id = NULL WHERE entity_id = '${w.e}'`, ['public.draft']);
    tombstone(db, w.e);
    for (const t of ['public.journal_line', 'public.journal_chain']) expect(runAs(db, 'poly_purge', `DELETE FROM ${t} WHERE entity_id = '${w.e}'`).ok, t).toBe(true);
    const r = runAs(db, 'poly_purge', `DELETE FROM public.journal_entry WHERE entity_id = '${w.e}'`);
    expect(r.ok).toBe(false);
    expect(r.sqlstate).toBe('23503');
    expect(r.err).toContain('journal_entry_original');
  });
  it('live: the link delete as poly_purge is refused "journal rows are append-only"; the rows stay', async () => {
    const { w } = await combinedWorld();
    expectRefused(runAs(db, 'poly_purge', `DELETE FROM public.journal_entry_original WHERE entity_id = '${w.e}'`), '42501', 'journal rows are append-only', 'live');
    expect(count('public.journal_entry_original', w.e)).toBe(2);
  });
});
