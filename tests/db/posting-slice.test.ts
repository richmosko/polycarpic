// POLY-191f, the first slice: one draft saved with two lines, that one bank transaction posted from the dialog, the raw row flipped
// to posted and the draft's lines gone. Save and post go through the real routes on a real database.
// Expected values: architect-ruling.md §4, §5 and addenda 5 and 7; seceng-conditions.md D1, D4, D10, D16, D60 and tests 53 and 57.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { count, credit, debit, draftLines, draftOf, entriesOf, entry, one, post, raw, rowRef, save, statusOf, type Raw, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { connect, disconnect } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

describe('POLY-191 slice: save two lines, post, flip, drop the draft lines', () => {
  let w: World;
  let pay: Raw;
  beforeAll(async () => { w = await world(db); pay = raw(w, { amount: '3000.00', date: '2026-01-12', payee: 'Acme Payroll' }); });

  // Green on the parent too: it shows the seeding is sound, so a red below is the build's.
  it('harness: the bank transaction sits on a provider account mapped to a checking account with its cash ledger account', () => {
    expect(one(db, `SELECT pa.custodial_account_id FROM public.raw_transaction r JOIN public.provider_account pa ON pa.id = r.provider_account_id WHERE r.id = '${pay.id}'`)).toBe(w.custodial);
    expect(one(db, `SELECT nature_class FROM public.ledger_account WHERE id = '${w.cash}'`)).toBe('cash');
    expect(new Set([w.cash, w.income, w.expenses]).size).toBe(3);
    expect(entriesOf(db, w.e)).toBe(0);
  });

  it('a manager saves two lines, posts them, and the entry, the raw row and the draft are as ruled [red if: the save or post is missing, the bank line is not derived, the raw row is not flipped, the lines survive the post, or confirm writes a different entry]', async () => {
    const lines = [credit(w.income, '4000.00'), debit(w.expenses, '1000.00', 'withholding')];

    const saved = await save(w, w.manager, pay, { draftVersion: 0, lines, memo: null });
    expect(saved.status, saved.text).toBe(200);
    const d = draftOf(db, pay.id)!;
    expect(d, 'the save wrote one draft').not.toBeNull();
    expect(saved.body).toEqual({ draftVersion: d.version });
    expect([d.actorKind, d.actorId, d.entryId]).toEqual(['user', w.manager.id, null]);
    expect(draftLines(db, d.id)).toEqual([['1', w.income, 'credit', '4000.0000'], ['2', w.expenses, 'debit', '1000.0000']]);
    // saving posts nothing
    expect([statusOf(db, pay.id), entriesOf(db, w.e)]).toEqual(['unposted', 0]);

    const done = await post(w, w.manager, { rows: [rowRef(pay, d.version)], lines });
    expect(done.status, done.text).toBe(200);
    expect(entriesOf(db, w.e)).toBe(1);
    const after = draftOf(db, pay.id)!;
    expect(after.entryId).not.toBeNull();
    const j = entry(db, after.entryId!);
    expect(done.body).toEqual({ status: 'posted', journalNumber: j.number });

    expect([j.date, j.description, j.sourceRef, j.actorKind, j.actorId]).toEqual(['2026-01-12', 'Acme Payroll', 'import', 'user', w.manager.id]);
    // one bank line first (the locked cash account, the bank's own sign and amount, the payee as memo), then the manager's lines
    expect(j.lines).toEqual([
      [w.cash, '3000.0000', '3000.0000', 'USD', 'Acme Payroll'],
      [w.income, '-4000.0000', '-4000.0000', 'USD', ''],
      [w.expenses, '1000.0000', '1000.0000', 'USD', 'withholding'],
    ]);

    expect(statusOf(db, pay.id)).toBe('posted');
    expect(count(db, `SELECT count(*) FROM public.draft_line WHERE draft_id = '${after.id}'`)).toBe(0);
    // the link does not re-stamp or bump: the draft keeps its saver and the version that was posted (D16 amended, D60)
    expect([after.id, after.version, after.actorId]).toEqual([d.id, d.version, w.manager.id]);
  });
});
