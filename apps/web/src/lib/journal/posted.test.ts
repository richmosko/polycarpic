import { describe, expect, it } from 'vitest';
import { manualView } from './posted';
import type { ManualRow } from './types';

const leg = (side: 'debit' | 'credit', path: string) => ({ accountId: path, side, amount: '37.18', memo: null, path, number: '1', normalSide: side, inactive: false });
const row = (over: Partial<ManualRow>): ManualRow => ({
  kind: 'manual', entryId: 'e', journalNumber: '245', postedDate: '2026-09-14', description: 'Bank fee of Aug 30 that the feed never sent.', source: 'adjustment', amount: '37.18', currency: 'USD',
  postedAt: '2026-09-14T21:20:00Z', postedBy: { kind: 'manager' }, lines: [leg('credit', 'Assets › Cash › Bank Y checking'), leg('debit', 'Equity › Reconciliation adjustments')], trail: [], corrected: false,
  custodial: { id: 'ca', name: 'Primary Checking', institution: 'Bank Y', last4: '1234', accountType: 'checking' as const, feedStart: '2026-02-20' }, signedAmount: '-37.18', ...over,
});

describe('manualView', () => {
  it('names an adjustment from its custodial account and shows the reason under it, with the other side as its category and a bank-row sign', () => {
    const v = manualView(row({}));
    expect(v).toMatchObject({ name: 'Balance adjustment · Primary Checking', why: 'Bank fee of Aug 30 that the feed never sent.', sourceText: 'Reconciliation adjustment', otherPath: 'Equity › Reconciliation adjustments', signedCents: -3718n });
  });
  it('finds the other side by the sign: a positive linked leg is a debit', () => {
    const v = manualView(row({ signedAmount: '37.18', lines: [leg('debit', 'Assets › Bank Y checking'), leg('credit', 'Income › Interest')] }));
    expect(v.otherPath).toBe('Income › Interest');
    expect(v.signedCents).toBe(3718n);
  });
  it('leaves a manual entry and an unlinked opening balance as they were', () => {
    expect(manualView(row({ source: 'entry', custodial: null, signedAmount: null, description: 'Car loan' }))).toMatchObject({ name: 'Car loan', sourceText: 'Manual journal entry', otherPath: null, signedCents: null, why: null });
    expect(manualView(row({ source: 'opening', custodial: null, signedAmount: null, description: 'Opening balance' })).sourceText).toBe('Opening balance');
  });
  it('names the custodial account on an opening balance on a linked account', () => {
    expect(manualView(row({ source: 'opening', description: 'Opening balance · Bank Y checking', signedAmount: '12480.00' })).sourceText).toBe('Opening balance · Primary Checking');
  });
});
