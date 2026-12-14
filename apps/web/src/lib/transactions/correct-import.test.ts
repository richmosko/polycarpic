// POLY-219: the pure module of the import correction (frontend-lead's seam, apps/web/src/lib/transactions/correct-import.ts).
// Sources: ruling §4 (D7), §6, Addendum 1 (SC7, SC12) @ 739064d4; DESIGN § Correcting an imported entry @ 23945081 (refusal table, the
// quick path). Texts are the spec's, never the build's. Titles end [red if: <wrong build>].
import { describe, expect, it } from 'vitest';
import * as m from './correct-import';
import type { PostedRow } from './types';

const source = { custodialAccountId: 'c1', accountName: 'Primary Checking', institution: 'Bank Y', provider: 'plaid', accountType: 'checking' as const };
const mline = (accountId: string, amount: string, side: 'debit' | 'credit' = 'debit', memo: string | null = null) => ({ side, accountId, path: 'Living › Restaurants', amount, memo, number: '7260', taxTag: null });
const row = (o: Partial<PostedRow> = {}): PostedRow => ({
  kind: 'imported', rawTransactionId: 'a', postedDate: '2026-09-12', payee: 'Whole Foods Market', amount: '-84.12', currency: 'USD', source,
  journalNumber: '221', description: 'Whole Foods Market', lines: [mline('rest', '84.12', 'debit', 'lunch')], postedBy: { kind: 'manager' }, postedAt: '2026-09-12T09:41:00.000Z',
  entryId: 'e221', corrected: false, trail: [], bankLines: [{ path: 'Assets › Bank Y checking', side: 'credit', amount: '84.12', memo: 'WHOLEFDS 123' }], correctable: 'yes',
  ...o,
} as PostedRow);

describe('quickEligible (ruling §6 row 1)', () => {
  it('is true only for one manager line, one bank line, correctable yes and a manager  [red if: a split, a grouped entry, a transfer, a closed account or a viewer gets the pencil]', () => {
    expect(m.quickEligible(row(), true)).toBe(true);
    expect(m.quickEligible(row(), false), 'viewer').toBe(false);
    expect(m.quickEligible(row({ lines: [mline('a', '80.00'), mline('b', '4.12')] }), true), 'split').toBe(false);
    expect(m.quickEligible(row({ bankLines: [{ path: 'x', side: 'credit', amount: '80.00', memo: null }, { path: 'x', side: 'credit', amount: '4.12', memo: null }] }), true), 'grouped').toBe(false);
    expect(m.quickEligible(row({ lines: [], correctable: 'transfer' }), true), 'transfer').toBe(false);
    expect(m.quickEligible(row({ correctable: 'closed' }), true), 'closed').toBe(false);
  });
});

describe('bankTargetCents: what the manager lines must sum to (signed, debit +)', () => {
  it('is the negated signed sum of the bank lines  [red if: the sign of a credit bank line is lost, or one line of a grouped entry is read]', () => {
    expect(m.bankTargetCents(row())).toBe(8412n);
    expect(m.bankTargetCents(row({ bankLines: [{ path: 'x', side: 'debit', amount: '40.00', memo: null }] }))).toBe(-4000n);
    expect(m.bankTargetCents(row({ bankLines: [{ path: 'x', side: 'credit', amount: '200.00', memo: null }, { path: 'x', side: 'credit', amount: '112.40', memo: null }] }))).toBe(31240n);
  });
});

describe('the bodies sent (ruling §4, §6; SC5, SC6)', () => {
  it('importBody carries kind, description and lines only, never a bank field  [red if: a bank line, amount or date sent]', () => {
    const b = m.importBody('Dinner', [{ accountId: 'rest', side: 'debit', amount: '84.12', memo: null }] as never);
    expect(Object.keys(b).sort()).toEqual(['description', 'kind', 'lines']);
    expect(b).toEqual({ kind: 'import', description: 'Dinner', lines: [{ accountId: 'rest', side: 'debit', amount: '84.12', memo: null }] });
  });
  it('quickBody is the row\'s one line with the new account, its side, amount and memo unchanged, and the row\'s description unchanged  [red if: a description rewritten, the memo dropped, the side flipped]', () => {
    expect(m.quickBody(row(), 'groc')).toEqual({ kind: 'import', description: 'Whole Foods Market', lines: [{ accountId: 'groc', side: 'debit', amount: '84.12', memo: 'lunch' }] });
  });
  it('startLines are the row\'s manager lines, editable, without the bank line  [red if: the bank line is editable]', () => {
    const s = m.startLines(row({ lines: [mline('a', '80.00'), mline('b', '4.12', 'debit', 'tip')] }));
    expect(s.map((l: { accountId: string | null; amount: string; memo: string | null }) => [l.accountId, l.amount, l.memo])).toEqual([['a', '80.00', null], ['b', '4.12', 'tip']]);
  });
});

describe('descriptionProblem: the hand text rule on the page (Addendum 1 SC12)', () => {
  it('blank, too long and hidden formatting characters are named; 500 code points and an NFC accent pass  [red if: the page check missing, or code units counted]', () => {
    expect(m.descriptionProblem('')).toBe('empty');
    expect(m.descriptionProblem('   ')).toBe('empty');
    expect(m.descriptionProblem('x'.repeat(501))).toBe('long');
    expect(m.descriptionProblem('😀'.repeat(500)), '500 code points, 1000 UTF-16 units').toBeNull();
    expect(m.descriptionProblem('a\u0007b')).toBe('controls');
    expect(m.descriptionProblem('Whole‮Foods')).toBe('controls');
    expect(m.descriptionProblem('Café')).toBeNull();
    expect(m.descriptionProblem('Whole Foods Market')).toBeNull();
  });
});

describe('the confirm delay (Addendum 1 SC7)', () => {
  it('CONFIRM_DELAY_MS is 600  [red if: another figure]', () => {
    expect(m.CONFIRM_DELAY_MS).toBe(600);
  });
});

describe('correctionRefusal: DESIGN § Correcting an imported entry, Refusals (@ 23945081)', () => {
  const ctx = { entity: 'Mosko household', journalId: 'JE-000221', bankAccount: 'Primary Checking', account: (line: number) => (line === 2 ? '7255 Groceries' : '7260 Restaurants') };
  const of = (a: Record<string, unknown>) => m.correctionRefusal({ status: 0, code: null, ...a } as never, ctx as never);
  it('403 forbidden: close only, the drawn text naming the entity and no role  [red if: the hand dialog\'s "no longer a manager" text]', () => {
    expect(of({ status: 403, code: 'forbidden' })).toMatchObject({ lead: 'Not saved.', text: 'You can no longer correct entries in Mosko household. Nothing changed.', closeOnly: true });
  });
  it('409 already_corrected with by and at names who and when; with neither (the bare 409) names no one and no time  [red if: the bare 409 says "Another manager" or a time]', () => {
    const named = of({ status: 409, code: 'already_corrected', by: { kind: 'member', name: 'Alex Rivera' }, at: '2026-09-15T21:52:00.000Z' });
    expect(named.closeOnly).toBe(true);
    expect(named.text).toMatch(/^Alex Rivera corrected JE-000221 at .+, so it can’t be corrected again\. Close to see the entry as it is now\.$/);
    expect(of({ status: 409, code: 'already_corrected' })).toMatchObject({ lead: 'Not saved.', closeOnly: true, text: 'JE-000221 has already been corrected, so it can’t be corrected again. Close to see the entry as it is now.' });
  });
  it('409 bank_account_closed: close only, naming the bank account  [red if: Post stays offered]', () => {
    expect(of({ status: 409, code: 'bank_account_closed' })).toMatchObject({
      lead: 'Not saved.', closeOnly: true,
      text: 'Primary Checking was closed after you opened this, so the bank line can’t post again and nothing changed. Reactivate Primary Checking on Custodial Accounts to correct this entry.',
    });
  });
  it('409 import_check: fields stay and Post stays enabled  [red if: close only, or the database message shown]', () => {
    expect(of({ status: 409, code: 'import_check' })).toMatchObject({
      lead: 'Not saved.', closeOnly: false,
      text: 'A check on imported entries refused this correction as it was saved, so nothing changed. Your changes are still here: post again, or close and open the entry again to see it as it is now.',
    });
  });
  it('422 inactive_account and not_postable mark the manager line named by `line` (1 = the first line after the bank lines)  [red if: line counted over the bank lines]', () => {
    expect(of({ status: 422, code: 'inactive_account', line: 2 })).toMatchObject({
      lead: 'Not saved.', closeOnly: false, line: 2, lineHelp: 'Inactive: 7255 Groceries takes no new entries. Choose another category.',
      text: 'Line 2’s category, 7255 Groceries, was made inactive after you opened this, so nothing changed. Choose another category and post again.',
    });
    expect(of({ status: 422, code: 'not_postable', line: 2 })).toMatchObject({
      lead: 'Not saved.', closeOnly: false, line: 2, lineHelp: 'This category no longer takes entries. Choose another category.',
      text: 'Line 2’s category, 7255 Groceries, can no longer take entries (it was changed after you opened this), so nothing changed. Choose another category and post again.',
    });
  });
  it('no answer: the drawn text, fields stay, the list is read again  [red if: "Not saved." claimed with no answer]', () => {
    expect(of({ status: 0, code: null })).toMatchObject({
      lead: 'No answer.', closeOnly: false, unknown: true,
      text: 'The server didn’t answer, so we can’t tell whether the correction was saved. Check the entry on Posted before you try again.',
    });
  });
});
