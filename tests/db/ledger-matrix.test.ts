// POLY-107c: the two matrix rows this loop activates, probed as four actors on the ledger fixture (the same probes run in tenancy.test.ts).
// post-split-group-correct (journal_entry, journal_line): viewer deny, manager and owner allow, outsider deny.
// journal-counter-read (entity_journal_counter, security-conditions R9): viewer, manager, owner allow; the outsider sees none.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, postEntry, seedAccounts, type LedgerFx } from './helpers/ledger';
import { activeRows, checkProbe, coverageGaps, exemptions, loadMatrix, runAs, runnableEntries, type Actor, type Fixture } from './helpers/matrix';

let f: LedgerFx;
const fx = (): Fixture => ({ users: f.S.users, entity: f.S.entity, otherEntity: f.S.otherEntity });
const rowOf = (id: string) => loadMatrix().rows.find((r) => r.id === id);

beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

describe('the rows exist as ruled, are active, and carry probes', () => {
  it('journal-counter-read: tables, cells and a select probe exactly as R9 words them; it is not unlisted', () => {
    const r = rowOf('journal-counter-read');
    expect(r, 'row journal-counter-read').toBeDefined();
    expect(r!.tables).toEqual(['public.entity_journal_counter']);
    expect(r!.cells).toEqual({ viewer: 'allow', manager: 'allow', owner: 'allow' });
    expect(r!.probe?.map((p) => [p.op, p.table])).toEqual([['select', 'public.entity_journal_counter']]);
    expect(loadMatrix().unlisted?.some((u) => u.table === 'public.entity_journal_counter')).toBeFalsy();
  });
  it('post-split-group-correct is active with a runnable insert probe on each of its two tables', () => {
    const r = rowOf('post-split-group-correct')!;
    expect(r.cells).toEqual({ viewer: 'deny', manager: 'allow', owner: 'allow' });
    const { active } = activeRows(f.db, loadMatrix().rows);
    expect(active.map((x) => x.id)).toContain('post-split-group-correct');
    expect(runnableEntries(f.db, r).map((p) => p.table).sort()).toEqual(['public.journal_entry', 'public.journal_line']);
  });
  it('reverse coverage holds with the new tables: each is named by a row, none by the exemption or unlisted lists', () => {
    const m = loadMatrix();
    expect(coverageGaps(f.db, m.rows, m.unlisted ?? [], exemptions())).toEqual([]);
  });
});

describe('the probes, as viewer, manager, owner and outsider', () => {
  // POLY-109: the chain has a row only once something is posted.
  beforeAll(async () => {
    const a = seedAccounts(f.db, f.S.entity, 'mx');
    await f.tenant(ID.owner, (tx) => postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }]));
  });
  for (const id of ['post-split-group-correct', 'journal-counter-read', 'journal-chain-read']) {
    // Mutant: a policy or a trigger that lets the viewer or the outsider post, or hides the counter or the chain from a member.
    it(`${id}: every actor gets the cell the row promises`, async () => {
      const r = rowOf(id)!;
      const bad: string[] = [];
      for (const p of runnableEntries(f.db, r)) bad.push(...await checkProbe(f.db, r, p, fx(), (a: Actor, sql: string) => runAs(f.tenant, f.rawQuery, fx(), a, sql)));
      expect(bad).toEqual([]);
      expect(runnableEntries(f.db, r).length).toBeGreaterThan(0);
    });
  }
  // Harness canary (ruling N1): the matrix can fail. A permissive SELECT policy for poly_app on the counter must turn the outsider red.
  it('canary: with a USING (true) SELECT policy on the counter for poly_app, the journal-counter-read probe reports the outsider', async () => {
    must(`CREATE POLICY qa_canary ON public.entity_journal_counter FOR SELECT TO poly_app USING (true)`, f.db);
    try {
      const r = rowOf('journal-counter-read')!;
      const bad = await checkProbe(f.db, r, r.probe![0], fx(), (a: Actor, sql: string) => runAs(f.tenant, f.rawQuery, fx(), a, sql));
      expect(bad.join('\n')).toMatch(/journal-counter-read select public.entity_journal_counter as outsider/);
    } finally { must(`DROP POLICY qa_canary ON public.entity_journal_counter`, f.db); }
  });
});
