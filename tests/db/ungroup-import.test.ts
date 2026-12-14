// POLY-222: ungrouping a posted imported entry, the ledger call end to end (ruling §1, §3.4; acceptance criteria 1–4; traps 1, 3, 7, 8, 9, 12, 14).
// @poly/ledger ungroupImportEntry (the cleaner given as posting's payeeOf) and @poly/posting ungroupEntry. Texts and codes: ruling @ c3ba985c.
// Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world, plantRange } from './helpers/feeds';
import { must } from './helpers/pg';
import { custodialOf, providerAccountOf, statusOf, type World } from './helpers/posting';
import { counterOf, rejection } from './helpers/import-correct';
import {
  UNGROUPED_201, bankOf, bookBank, cleaned, draftState, draftsOn, eachAlone, group, grouped, groupedViaPost, headerOf, liveBank, managerOf, rawState,
  ungroupLedger, ungroupPosting,
} from './helpers/import-ungroup';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

const reversalOf = (entry: string): string | null => (must(`SELECT id FROM public.journal_entry WHERE reverses_entry_id = '${entry}'`, db).rows[0]?.[0] ?? null);

// ------------------------------------------------------------------ AC 1, 2, 4: one step, one entry per bank transaction
describe('ungroup into one entry per bank transaction (AC 1, 2, 4; ruling §3.4)', () => {
  it('a 3-row entry: one reversal V of E and three successors in body order, each import, replacing E, dated as E, with its group\'s description; each holds its own draft; none on E; every row posted  [red if: no ungroupImportEntry, a successor written manual, E left live]', async () => {
    const E = await grouped(w, [{ amount: '-10.25', payee: 'Corner Shop' }, { amount: '-11.25', payee: 'Fuel Stop' }, { amount: '-12.25', payee: 'Book Barn' }]);
    const out = await ungroupLedger(w, w.manager, E.entry, eachAlone(E.rows, w.suspense));
    expect(out).toEqual(UNGROUPED_201(3));
    expect(reversalOf(E.entry)).toBe(out.reversal.entryId);
    const dateE = headerOf(db, E.entry).date;
    out.entries.forEach((r, k) => {
      expect(headerOf(db, r.entryId), `successor ${k + 1}`).toEqual({ sourceRef: 'import', replaces: E.entry, reverses: '', date: dateE, description: `Part ${k + 1}` });
      expect(draftsOn(db, r.entryId), `successor ${k + 1} holds its own draft`).toEqual([E.drafts[k]!]);
    });
    expect(Number(out.entries[0]!.journalNumber) < Number(out.entries[1]!.journalNumber) && Number(out.entries[1]!.journalNumber) < Number(out.entries[2]!.journalNumber), 'numbered in body order').toBe(true);
    expect(draftsOn(db, E.entry)).toEqual([]);
    for (const r of E.rows) expect(statusOf(db, r.id)).toBe('posted');
  });
  it('a group with no category yet posts against Suspense; each successor balances: its manager line is the negated sum of its bank lines  [red if: the manager line from the body\'s amounts, or a successor unbalanced]', async () => {
    const E = await grouped(w, [{ amount: '-40.00' }, { amount: '15.50' }]);
    const out = await ungroupLedger(w, w.manager, E.entry, eachAlone(E.rows, w.suspense));
    expect(managerOf(db, out.entries[0]!.entryId)).toEqual([[w.suspense, 'USD', '40.0000', '40.0000', '<null>']]);
    expect(managerOf(db, out.entries[1]!.entryId)).toEqual([[w.suspense, 'USD', '-15.5000', '-15.5000', '<null>']]);
    for (const r of out.entries) expect(must(`SELECT sum(native_amount)::text, sum(base_amount)::text FROM public.journal_line WHERE entry_id = '${r.entryId}'`, db).rows).toEqual([['0.0000', '0.0000']]);
  });
  it('a chosen grouping: 3 rows into [r1, r2] and [r3] on two categories; counts 2 and 1; the first successor\'s line is the pair\'s sum  [red if: X5 steps 3–4 kept (every draft on the first successor), or grouping ignored]', async () => {
    const E = await grouped(w, [{ amount: '-1.00' }, { amount: '-2.00' }, { amount: '-4.00' }]);
    const out = await ungroupLedger(w, w.manager, E.entry, { groups: [group([E.rows[0]!, E.rows[1]!], w.expenses, 'Pair'), group([E.rows[2]!], w.income, 'Alone')] });
    expect(out).toEqual(UNGROUPED_201(2));
    expect(draftsOn(db, out.entries[0]!.entryId)).toEqual([E.drafts[0]!, E.drafts[1]!].sort());
    expect(draftsOn(db, out.entries[1]!.entryId)).toEqual([E.drafts[2]!]);
    expect(managerOf(db, out.entries[0]!.entryId)).toEqual([[w.expenses, 'USD', '3.0000', '3.0000', '<null>']]);
    expect(managerOf(db, out.entries[1]!.entryId)).toEqual([[w.income, 'USD', '4.0000', '4.0000', '<null>']]);
  });
});

// ------------------------------------------------------------------ AC 3: the bank lines are E's, paired (traps 1, 7, 8, 9)
describe('no bank line changes (AC 3; traps 1, 7, 8, 9)', () => {
  it('each successor\'s bank lines equal E\'s lines paired to its rows, byte for byte; together they are E\'s bank lines exactly  [red if: a bank line rebuilt from the row or the body]', async () => {
    const E = await grouped(w, [{ amount: '-7.10', payee: 'Alpha' }, { amount: '-8.20', payee: 'Beta' }, { amount: '-9.30', payee: 'Gamma' }]);
    const eBank = bankOf(db, E.entry);
    const out = await ungroupLedger(w, w.manager, E.entry, { groups: [group([E.rows[2]!, E.rows[0]!], w.suspense), group([E.rows[1]!], w.suspense)] });
    expect(bankOf(db, out.entries[0]!.entryId), 'in E\'s line order, not body order').toEqual([eBank[0]!, eBank[2]!]);
    expect(bankOf(db, out.entries[1]!.entryId)).toEqual([eBank[1]!]);
  });
  it('trap 1: two lines of equal amount and different payees, ungrouped apart: each successor\'s bank memo is its own row\'s cleaned payee  [red if: pairing on account and amount only]', async () => {
    const E = await grouped(w, [{ amount: '-25.00', payee: 'Left Cafe' }, { amount: '-25.00', payee: 'Right Cafe' }]);
    // the body lists the second row first, so a "first line that fits" pairing on amount alone gives it the first row's memo
    const out = await ungroupLedger(w, w.manager, E.entry, { groups: [group([E.rows[1]!], w.suspense), group([E.rows[0]!], w.suspense)] });
    expect(bankOf(db, out.entries[0]!.entryId).map((l) => l[5])).toEqual(['Right Cafe']);
    expect(bankOf(db, out.entries[1]!.entryId).map((l) => l[5])).toEqual(['Left Cafe']);
    expect(draftsOn(db, out.entries[0]!.entryId)).toEqual([E.drafts[1]!]);
  });
  it('trap 7: bank fields cast into the body and its groups change nothing  [red if: a bank line read from the request]', async () => {
    const E = await grouped(w, [{ amount: '-40.00' }, { amount: '-2.50' }]);
    const eBank = bankOf(db, E.entry);
    const body = {
      groups: E.rows.map((r, i) => ({ ...group([r], w.suspense), amount: '-999.00', memo: 'planted', accountIdBank: w.expenses, bankLines: [{ accountId: w.expenses, amount: '-999.00', memo: 'planted' }], postingDate: '2026-01-20', [`x${i}`]: 1 })),
      bankLines: [{ accountId: w.expenses, amount: '-999.00' }], postingDate: '2026-01-20',
    };
    const out = await ungroupLedger(w, w.manager, E.entry, body);
    expect(out.entries.flatMap((r) => bankOf(db, r.entryId))).toEqual(eBank);
    for (const r of out.entries) expect(headerOf(db, r.entryId).date).toBe(headerOf(db, E.entry).date);
  });
  it('trap 8: per custodial account, the live balance and the book balance are the same before and after; the chain verifies ok  [red if: a bank line dropped, doubled or changed]', async () => {
    const x = await world(db);
    await grouped(x, [{ amount: '-3.00' }]);
    const E = await grouped(x, [{ amount: '-12.34' }, { amount: '56.78' }, { amount: '-0.01' }]);
    const live = liveBank(db, x.e), book = bookBank(db, x.e);
    const out = await ungroupLedger(x, x.manager, E.entry, eachAlone(E.rows, x.suspense));
    expect(out.entries).toHaveLength(3);
    expect(liveBank(db, x.e)).toEqual(live);
    expect(bookBank(db, x.e)).toEqual(book);
    expect(must(`SET ROLE poly_worker; SELECT verdict, coalesce(journal_number::text, ''), entries FROM app.verify_chain('${x.e}')`, db).rows).toEqual([['ok', '', '6']]);
  });
  it('trap 9: no draft links a reversed entry; every raw row keeps its status, dedup hash, amount, payee, memo and account; every draft keeps version, actor, memo  [red if: a 201 with some drafts moved, or a raw row touched]', async () => {
    const E = await grouped(w, [{ amount: '-1.11' }, { amount: '-2.22' }, { amount: '-3.33' }, { amount: '-4.44' }]);
    const rawBefore = rawState(db, E.rows.map((r) => r.id));
    const draftBefore = draftState(db, E.drafts);
    await ungroupLedger(w, w.manager, E.entry, { groups: [group([E.rows[0]!, E.rows[3]!], w.suspense), group([E.rows[1]!, E.rows[2]!], w.expenses)] });
    expect(Number(must(`SELECT count(*) FROM public.draft d WHERE d.entity_id = '${w.e}' AND EXISTS (SELECT 1 FROM public.journal_entry v WHERE v.reverses_entry_id = d.entry_id)`, db).rows[0]![0])).toBe(0);
    expect(rawState(db, E.rows.map((r) => r.id))).toEqual(rawBefore);
    expect(draftState(db, E.drafts)).toEqual(draftBefore);
  });
});

// ------------------------------------------------------------------ again (trap 12)
describe('ungrouping again (trap 12)', () => {
  it('a successor holding two drafts is ungrouped again; E ungrouped a second time is already_corrected, the counter unchanged  [red if: a successor not ungroupable, or E twice]', async () => {
    const E = await grouped(w, [{ amount: '-1.00' }, { amount: '-2.00' }, { amount: '-3.00' }]);
    const first = await ungroupLedger(w, w.manager, E.entry, { groups: [group([E.rows[0]!, E.rows[1]!], w.suspense), group([E.rows[2]!], w.suspense)] });
    const R1 = first.entries[0]!.entryId;
    const second = await ungroupLedger(w, w.manager, R1, eachAlone([E.rows[0]!, E.rows[1]!], w.expenses));
    expect(second).toEqual(UNGROUPED_201(2));
    expect(second.entries.map((r) => headerOf(db, r.entryId).replaces)).toEqual([R1, R1]);
    expect(draftsOn(db, R1)).toEqual([]);
    const before = counterOf(db, w.e);
    expect((await rejection(ungroupLedger(w, w.manager, E.entry, eachAlone(E.rows, w.suspense)))).code).toBe('already_corrected');
    expect(counterOf(db, w.e)).toBe(before);
  });
});

// ------------------------------------------------------------------ the product's own posting, and the cleaner (SC4)
describe('an entry posted by the product ungroups through @poly/posting (ruling §4; SC4)', () => {
  it('two rows posted by POST …/drafts/post, one payee with a control character the cleaner strips: ungroupEntry pairs with payeeOf and succeeds  [red if: a second cleaner, or the raw payee compared with the stored memo]', async () => {
    const E = await groupedViaPost(w, [{ amount: '-19.99', payee: 'Cafe\u0007 Rex' }, { amount: '-5.01', payee: 'Plain Payee' }]);
    expect(bankOf(db, E.entry).map((l) => l[5]), 'the fixture: memos are the cleaned payees').toEqual([cleaned('Cafe\u0007 Rex'), 'Plain Payee']);
    const out = await ungroupPosting(w, w.manager, E.entry, eachAlone(E.rows, w.suspense));
    expect(out).toEqual(UNGROUPED_201(2));
    expect(draftsOn(db, out.entries[0]!.entryId)).toEqual([E.drafts[0]!]);
  });
  it('the ledger given a different cleaner (identity) cannot pair the control-character payee: ungroup_unmatched  [shows the cleaner is the input, not an internal one]', async () => {
    const E = await grouped(w, [{ amount: '-19.99', payee: 'Cafe\u0007 Rex' }, { amount: '-5.01', payee: 'Plain Payee' }]);
    const err = await rejection(ungroupLedger(w, w.manager, E.entry, eachAlone(E.rows, w.suspense), (p) => p));
    expect(err.code).toBe('ungroup_unmatched');
    expect(reversalOf(E.entry)).toBeNull();
  });
});

// ------------------------------------------------------------------ a transfer (Q6, trap 14)
describe('a transfer is ungrouped, each leg to Suspense (Q6, trap 14)', () => {
  it('a two-leg transfer (checking out, savings in, no manager line) becomes two entries, each its bank leg against Suspense, each balanced  [red if: a transfer refused, or a leg left unbalanced]', async () => {
    const x = await world(db);
    const sav = await custodialOf(db, x.e, x.owner.handle, 'savings', 'Bank Z');
    plantRange(db, x, { custodial: sav.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
    const pa = providerAccountOf(db, x.e, x.connection, sav.custodial, `sav-${sav.custodial}`);
    const T = await grouped(x, [{ amount: '-30.00', payee: 'Transfer to savings' }, { amount: '30.00', payee: 'Transfer from checking', providerAccount: pa }], { offset: null, bankAccounts: [x.cash, sav.account!] });
    expect(managerOf(db, T.entry), 'the fixture is a transfer: no manager line').toEqual([]);
    const live = liveBank(db, x.e);
    const out = await ungroupLedger(x, x.manager, T.entry, eachAlone(T.rows, x.suspense));
    expect(out).toEqual(UNGROUPED_201(2));
    expect(managerOf(db, out.entries[0]!.entryId)).toEqual([[x.suspense, 'USD', '30.0000', '30.0000', '<null>']]);
    expect(managerOf(db, out.entries[1]!.entryId)).toEqual([[x.suspense, 'USD', '-30.0000', '-30.0000', '<null>']]);
    expect(bankOf(db, out.entries[1]!.entryId).map((l) => [l[0], l[2]])).toEqual([[sav.account!, '30.0000']]);
    expect(liveBank(db, x.e)).toEqual(live);
  });
});
