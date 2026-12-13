import { describe, expect, it } from 'vitest';
import type { EntryAccount } from '../journal/types';
import { adjustmentsLine, linkedCards, type LinkedInfoIn } from './linked';

const info = (over: Partial<LinkedInfoIn> = {}): LinkedInfoIn => ({
  custodialId: 'ca1',
  canAdjust: true,
  lockedAccountId: 'a1',
  opening: null,
  feedStart: '2025-03-03',
  adjustments: { count: 2, net: '-52.1800', last: { date: '2026-08-02', reason: 'Interest the feed rounded down.' } },
  staged: { count: 1, first: { date: '2026-09-13', payee: 'Comcast', amount: '-42.00' } },
  ...over,
});
const locked: EntryAccount = { id: 'a1', number: '1100-001', name: 'Bank Y checking', path: 'Assets › Cash › Bank Y checking', class: 'asset', normalSide: 'debit', takes: 'custodial' };

describe('linkedCards', () => {
  it('offers Adjust balance to a manager whose locked account is known', () => {
    const c = linkedCards([info()], [locked], true).ca1!;
    expect(c.canAdjust).toBe(true);
    expect(c.account).toMatchObject({ id: 'a1', number: '1100-001', normalSide: 'debit' });
    expect(c.feedStart).toBe('2025-03-03');
    expect(c.staged?.count).toBe(1);
  });
  it('gives a viewer the adjustments row and nothing to act on, no staged rows, no feed start', () => {
    const c = linkedCards([info()], [], false).ca1!;
    expect(c).toMatchObject({ canAdjust: false, account: null, feedStart: null, staged: null });
    expect(c.adjustments.count).toBe(2);
  });
  it('offers nothing when the ledger says the account cannot be adjusted', () => {
    expect(linkedCards([info({ canAdjust: false })], [locked], true).ca1!.canAdjust).toBe(false);
    expect(linkedCards([info({ lockedAccountId: null })], [locked], true).ca1!.account).toBeNull();
  });
});

describe('adjustmentsLine', () => {
  it('reads as the card draws it', () => {
    expect(adjustmentsLine(info().adjustments)).toBe('2 this year, net −$52.18 · the last on Aug 2, “Interest the feed rounded down.”');
  });
  it('is absent with no adjustment', () => expect(adjustmentsLine({ count: 0, net: '0.0000', last: null })).toBeNull());
});
