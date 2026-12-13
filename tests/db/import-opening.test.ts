// POLY-216f, ruling R8 / §3.8 / §10.6 (A2 decided: refuse at posting, POLY-216.md @ b426c70e): app.check_import_opening(), the deferred constraint trigger
// journal_entry_47_import_opening on public.journal_entry. An 'import' entry consuming a raw row dated ON OR BEFORE the posting date of a live opening on that
// row's custodial's locked account is refused 23514 "raw transaction % is dated on or before its account's opening balance", at commit. Red before 0054: no trigger.
// Cases are sequential. The two-connection forward race (opening commits first, then the import is refused) cannot be built: F1 refuses any opening dated on or
// before a raw row that is already on the custodial, so a row dated <= the opening can only appear after the opening, and then no import is waiting on its lock.
// What is raced is the reverse order, in closed-accounts-markers.test.ts. Catalog pins: the new definer, its trigger, and the text in prosrc.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { handPost, providerAccountOf, world, type World } from './helpers/posting';
import { asUser, bodyOf, correctRoute, one, postEntryRoute, rowsOf } from './helpers/manual';
import { feedRowOn, linked } from './helpers/adjust';

let db: string;
let w: World;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
}, 120_000);
afterAll(() => disconnect());

const TEXT = (rawId: string) => `raw transaction ${rawId} is dated on or before its account's opening balance`;
/** A linked account with an opening dated `D` (the feed starts later, on 2026-03-01 so F1 admits it). */
async function opened(tag: string, D = '2026-02-10') {
  const a = await linked(w, tag);
  feedRowOn(w, a.providerAccount, '2026-03-01');
  const r = await postEntryRoute(w, w.manager, { kind: 'opening', accountId: a.account, postingDate: D, amount: '100.00' });
  expect(r.status, r.text).toBe(201);
  return { ...a, opening: r.body.entryId as string };
}
/** The import of one raw row, written whole in one transaction: what the database says is what the commit answers. */
const importRow = (a: { account: string }, raw: ReturnType<typeof feedRowOn>) =>
  handPost(w, w.manager, [raw], [{ account: a.account, amount: raw.amount }, { account: w.expenses, amount: raw.amount.startsWith('-') ? raw.amount.slice(1) : `-${raw.amount}` }], { sourceRef: 'import' })
    .then(() => null, (e: any) => ({ code: e.code, message: e.message }));

describe('an import dated on or before a live opening is refused at commit (R8, §10.6)', () => {
  // Mutants: `<` instead of `<=`; the opening's own date not read; the check keyed on the feed start instead of the opening.
  it('EQUAL to the opening date: refused 23514 with the ruled text, and nothing of the import lands', async () => {
    const a = await opened('eq');
    const r = feedRowOn(w, a.providerAccount, '2026-02-10', '-5.00');
    expect(await importRow(a, r)).toEqual({ code: '23514', message: TEXT(r.id) });
    expect(rowsOf(db, `SELECT 1 FROM public.journal_line WHERE account_id = '${a.account}' AND entry_id <> '${a.opening}'`)).toEqual([]);
    expect(one(db, `SELECT status FROM public.raw_transaction WHERE id = '${r.id}'`), 'the row stays For review').toBe('unposted');
  });
  it('BEFORE the opening date: refused with the same text', async () => {
    const a = await opened('before');
    const r = feedRowOn(w, a.providerAccount, '2026-02-05', '-5.00');
    expect(await importRow(a, r)).toEqual({ code: '23514', message: TEXT(r.id) });
  });
  it('the day AFTER the opening posts (the positive control for the guard)', async () => {
    const a = await opened('after');
    const r = feedRowOn(w, a.providerAccount, '2026-02-11', '-5.00');
    expect(await importRow(a, r)).toBeNull();
    expect(one(db, `SELECT status FROM public.raw_transaction WHERE id = '${r.id}'`)).toBe('posted');
  });
  // Mutant: the check reads any opening on the entity, not the one on this row's custodial.
  it("another custodial's opening does not block this one's row dated before it", async () => {
    const a = await opened('other-a');
    const b = await linked(w, 'other-b');
    feedRowOn(w, b.providerAccount, '2026-03-01');
    const r = feedRowOn(w, b.providerAccount, '2026-02-05', '-5.00');
    expect(await importRow(b, r)).toBeNull();
    expect(a.opening).toBeTruthy();
  });
  // The way out ruled in R8: Correct entry on the opening with an earlier date, after which the same row posts. A reversed opening is not live.
  it('after Correct entry moves the opening earlier than the row, the row posts', async () => {
    const a = await opened('way-out');
    const r = feedRowOn(w, a.providerAccount, '2026-02-05', '-5.00');
    expect(await importRow(a, r)).toEqual({ code: '23514', message: TEXT(r.id) });
    const fix = await correctRoute(w, w.manager, a.opening, { kind: 'opening', postingDate: '2026-02-01', amount: '100.00' });
    expect(fix.status, fix.text).toBe(201);
    expect(await importRow(a, r)).toBeNull();
  });
  // Mutant: the trigger fires for every marker; a hand entry never is an import.
  it('only an import is checked: a manual entry on another account dated before the opening still posts', async () => {
    const a = await opened('manual');
    const m = await handPost(w, w.manager, [], [{ account: w.expenses, amount: '3.00' }, { account: w.income, amount: '-3.00' }], { date: '2026-02-01', sourceRef: 'manual' });
    expect(m.entry).toBeTruthy();
    expect(a.opening).toBeTruthy();
  });
  // An import on a row of an UNLINKED provider account has no custodial to hold an opening against: it posts.
  it('a row on a provider account linked to no custodial is not checked', async () => {
    const a = await opened('unlinked');
    const loose = providerAccountOf(db, w.e, w.connection, null, `pa-loose-${a.custodial.slice(0, 8)}`);
    const r = feedRowOn(w, loose, '2026-02-05', '-5.00');
    expect(await importRow({ account: w.expenses }, r)).toBeNull();
  });
});

describe('the new definer as the catalog holds it (SC12 pin)', () => {
  const FN = `'app.check_import_opening()'::regprocedure`;
  it('is a definer owned by poly_journal with search_path = \'\' and no EXECUTE for any login role [red if: invoker, wrong owner or executable]', () => {
    expect(rowsOf(db, `SELECT prosecdef::text, pg_get_userbyid(proowner), coalesce(array_to_string(proconfig, ','), '') FROM pg_proc WHERE oid = ${FN}`)).toEqual([['true', 'poly_journal', 'search_path=""']]);
    for (const role of ['poly_app', 'poly_worker', 'poly_journal', 'poly_owner']) {
      const can = one(db, `SELECT has_function_privilege('${role}', ${FN}, 'EXECUTE')::text`);
      // the trigger fires as its owner's function; no login role calls it
      if (role !== 'poly_journal' && role !== 'poly_owner') expect(can, role).toBe('false');
    }
  });
  it('journal_entry_47_import_opening is a deferrable initially deferred constraint trigger AFTER INSERT, ENABLE ALWAYS [red if: immediate, not constraint, or disabled in replica]', () => {
    expect(rowsOf(db, `SELECT tgenabled, tgdeferrable::text, tginitdeferred::text, (tgtype & 1)::int, (tgtype & 2)::int, (tgtype & 4)::int
      FROM pg_trigger WHERE tgname = 'journal_entry_47_import_opening' AND tgrelid = 'public.journal_entry'::regclass AND NOT tgisinternal`)).toEqual([['A', 'true', 'true', 1, 0, 4]]);
    expect(rowsOf(db, `SELECT 1 FROM pg_trigger WHERE tgname = 'journal_entry_47_import_opening' AND tgconstraint <> 0`)).toEqual([['1']]);
  });
  it('the prosrc carries the ruled text and returns at once unless the marker is import', () => {
    const src = bodyOf(db, 'app.check_import_opening()');
    expect(src).toContain("is dated on or before its account's opening balance");
    expect(src).toMatch(/source_ref\s*(<>|IS DISTINCT FROM)\s*'import'/);
  });
});

describe('the For review row names the opening it sits behind (beforeOpening, #for-review-before-opening)', () => {
  // The read the page uses: {journalNumber, date} of the live opening a row's custodial has, when the row is dated on or before it. Null otherwise.
  it('a row dated on or before a live opening carries beforeOpening {journalNumber, date}; a later row carries null  [red if: the read is missing or wrong]', async () => {
    const a = await opened('read');
    const early = feedRowOn(w, a.providerAccount, '2026-02-05', '-5.00');
    const late = feedRowOn(w, a.providerAccount, '2026-02-11', '-5.00');
    const { reviewList } = await import('../../packages/posting/src/index.ts');
    const list = await asUser(w.manager, (_q, tx) => reviewList(tx, w.e));
    const by = (id: string) => list.forReview.find((r) => r.rawTransactionId === id) as any;
    expect(by(early.id)?.beforeOpening).toEqual({ journalNumber: expect.any(String), date: '2026-02-10' });
    expect(by(late.id)?.beforeOpening).toBeNull();
  });
});
