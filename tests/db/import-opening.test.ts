// POLY-216f, ruling R8 / §3.8 / §10.6 (A2 decided: refuse at posting, POLY-216.md @ b426c70e): app.check_import_opening(), the deferred constraint trigger
// journal_entry_47_import_opening on public.journal_entry. An 'import' entry consuming a raw row dated ON OR BEFORE the posting date of a live opening on that
// row's custodial's locked account is refused 23514 "raw transaction % is dated on or before its account's opening balance", at commit. Red before 0054: no trigger.
// Cases are sequential. The two-connection forward race (opening commits first, then the import is refused) cannot be built: F1 refuses any opening dated on or
// before a raw row that is already on the custodial, so a row dated <= the opening can only appear after the opening, and then no import is waiting on its lock.
// What is raced is the reverse order, in closed-accounts-markers.test.ts. Catalog pins: the new definer, its trigger, and the text in prosrc.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { debit, draftOf, entriesOf, handPost, post, postSelected, providerAccountOf, rowRef, save, statusOf, world, type World } from './helpers/posting';
import { refusal, refused } from './helpers/web-api';
import { acct } from './helpers/chart';
import { openSuper } from './helpers/ledger';
import { asUser, bodyOf, correctRoute, one, postEntryRoute, rawEntry, rawLine, rowsOf } from './helpers/manual';
import { feedRowOn, linked } from './helpers/adjust';

const must1 = (sql: string): string => one(db, sql);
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
  // A row of a provider account linked to no custodial is refused by the older guard (not R8): the new trigger neither replaces nor shadows it.
  it('a row on a provider account linked to no custodial keeps the older refusal, not the R8 text', async () => {
    const a = await opened('unlinked');
    const loose = providerAccountOf(db, w.e, w.connection, null, `pa-loose-${a.custodial.slice(0, 8)}`);
    const r = feedRowOn(w, loose, '2026-02-05', '-5.00');
    expect(await importRow(a, r)).toEqual({ code: '23514', message: `raw transaction ${r.id} has no custodial account` });
  });
});

// seceng-conditions.md §14: there is no forward race to hold. A raw_transaction insert takes the entity's write-seq row lock (0044:53), which an open opening holds
// from its first insert, so a row dated before an opening cannot appear while the opening is open. Pinned as: the insert waits and times out (55P03), succeeds
// after the opening commits, and posting that row then gets the R8 text. B is a superuser connection here, not poly_worker: the lock is taken by the definer
// trigger bump_write_seq whoever inserts, so the role changes nothing about it (disclosed to seceng-216).
describe('the opening holds the entity lock: a raw row cannot slip in under it (SC12 / §14)', () => {
  it('B\'s insert of a row dated before the opening times out 55P03 while A is open; after A commits it lands, and posting it is refused with the R8 text', async () => {
    const a = await linked(w, 'lock');
    const seed = feedRowOn(w, a.providerAccount, '2026-03-01');
    const obe = acct(db, w.e, 'opening_balance_equity').id;
    const INSERT = `INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
      SELECT entity_id, connection_id, batch_id, provider_account_id, '2026-02-05', -5.00, 'USD', 'Late row', sha256(convert_to('late-${a.custodial}', 'UTF8')) FROM public.raw_transaction WHERE id = '${seed.id}' RETURNING id`;
    let ready!: () => void;
    const aReady = new Promise<void>((res) => { ready = res; });
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const A = asUser(w.owner, async (q) => {
      const e = await rawEntry(q, w, 'opening', { date: '2026-02-10' });
      await rawLine(q, w, e, 1, a.account, '100.0000');
      await rawLine(q, w, e, 2, obe, '-100.0000');
      ready();
      await gate;
    }).then(() => null, (e: any) => ({ code: e?.code, message: e?.message }));
    await Promise.race([aReady, A.then((x) => { throw new Error(`A ended before holding the lock: ${JSON.stringify(x)}`); })]);
    const c = await openSuper(db, null, null);
    let err: any = null;
    try {
      await c.q(`SET LOCAL lock_timeout = '500ms'`);
      await c.q(INSERT);
    } catch (e: any) { err = e; } finally { await c.end(); }
    expect([err?.code, err?.message]).toEqual(['55P03', 'canceling statement due to lock timeout']);
    release();
    expect(await A, 'the opening commits').toBeNull();
    const row = must1(INSERT);
    const r = { id: row, amount: '-5.00', date: '2026-02-05', payee: 'Late row' };
    expect(await importRow(a, r)).toEqual({ code: '23514', message: TEXT(row) });
  }, 60_000);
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
      FROM pg_trigger WHERE tgname = 'journal_entry_47_import_opening' AND tgrelid = 'public.journal_entry'::regclass AND NOT tgisinternal`)).toEqual([['A', 'true', 'true', '1', '0', '4']]);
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

// ruling.md R10, §5 and §8 @ 11a0ecc0 (architect-points.md §8): the answer when the import is refused at commit. Red before the map row: a 500 (single) and `failed` (bulk).
describe('the post routes answer an import dated on or before the opening (§8; a backstop for an opening posted after the page loaded)', () => {
  // Mutant: no map row, so the 23514 is an unknown error (500); or the row maps to another status than 409.
  it('a single post of a row dated EQUAL to the opening is 409 {code: before_opening}, and no entry, draft or raw status is written', async () => {
    const a = await opened('route-eq');
    const r = feedRowOn(w, a.providerAccount, '2026-02-10', '-5.00');
    const before = entriesOf(db, w.e);
    const answer = await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(w.expenses, '5.00')] });
    expect(refusal(answer)).toEqual(refused(409, 'before_opening'));
    expect(entriesOf(db, w.e), 'no entry').toBe(before);
    expect(draftOf(db, r.id), 'no draft').toBeNull();
    expect(statusOf(db, r.id), 'the row stays For review').toBe('unposted');
  });
  it('control: a row the day AFTER the opening posts through the same route (200)', async () => {
    const a = await opened('route-after');
    const r = feedRowOn(w, a.providerAccount, '2026-02-11', '-5.00');
    const answer = await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(w.expenses, '5.00')] });
    expect(answer.status, answer.text).toBe(200);
    expect(statusOf(db, r.id)).toBe('posted');
  });
  // Mutant: the batch stops at the refused row, or the whole batch is refused, or the row is `failed`.
  it('post selected with three rows, the middle one refused: [posted, needs_review G3 before_opening, posted], answered 200', async () => {
    const a = await opened('route-bulk');
    const rows = [feedRowOn(w, a.providerAccount, '2026-02-11', '-5.00'), feedRowOn(w, a.providerAccount, '2026-02-10', '-6.00'), feedRowOn(w, a.providerAccount, '2026-02-12', '-7.00')];
    const line = (amount: string) => ({ accountId: w.expenses, side: 'debit', amount, memo: null });
    const sel: unknown[] = [];
    for (const r of rows) {
      const amount = r.amount.slice(1);
      expect((await save(w, w.manager, r, { draftVersion: 0, lines: [line(amount) as never], memo: null })).status).toBe(200);
      sel.push({ ...rowRef(r, draftOf(db, r.id)!.version), basis: { kind: 'saved', line: line(amount) } });
    }
    const answer = await postSelected(w, w.manager, sel);
    expect(answer.status, answer.text).toBe(200);
    const results = (answer.body as { results: Array<Record<string, unknown>> }).results;
    expect(results.map((x) => x.status)).toEqual(['posted', 'needs_review', 'posted']);
    expect(results[1]).toEqual({ rawTransactionId: rows[1]!.id, status: 'needs_review', gate: 'G3', code: 'before_opening' });
    expect(rows.map((r) => statusOf(db, r.id))).toEqual(['posted', 'unposted', 'posted']);
  });
});
