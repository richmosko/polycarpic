import { describe, expect, it } from 'vitest';
import type { EntryAccount } from '../journal/types';
import { adjustmentsLine, linkedCards, type LinkedInfoIn } from './linked';

const info = (over: Partial<LinkedInfoIn> = {}): LinkedInfoIn => ({
  custodialId: 'ca1',
  canAdjust: true,
  lockedAccountId: 'a1',
  opening: null,
  ranges: [{ id: 'r1', start: '2025-03-03', end: null, provider: null }],
  latestHand: null,
  handCount: 0,
  handSpans: [{ start: null, end: '2025-03-03', count: 0, latest: null }],
  firstPostedImport: null,
  held: { count: 3 },
  moves: [{ from: '2025-03-10', to: '2025-03-03', by: { kind: 'member', name: 'Mara' }, at: '2026-02-01T10:00:00Z', reason: 'Bank history' }, { from: '2025-03-20', to: '2025-03-10', by: { kind: 'former' }, at: '2026-01-01T10:00:00Z', reason: 'Earlier' }],
  canMove: true,
  adjustments: { count: 2, net: '-52.1800', last: { date: '2026-08-02', reason: 'Interest the feed rounded down.' } },
  staged: { count: 1, first: { date: '2026-09-13', payee: 'Comcast', amount: '-42.00' } },
  ...over,
});
const locked: EntryAccount = { id: 'a1', parentId: null, number: '1100-001', name: 'Bank Y checking', path: 'Assets › Cash › Bank Y checking', class: 'asset', normalSide: 'debit', contra: false, takes: 'custodial', lockedAccount: true, feedRanges: [], groupNumber: '1000', groupName: 'Assets', depth: 2 }; // contra: POLY-215, group fields: POLY-209, type-only fixture changes

describe('linkedCards', () => {
  it('offers Adjust balance to a manager whose locked account is known', () => {
    const c = linkedCards([info()], [locked], true).ca1!;
    expect(c.canAdjust).toBe(true);
    expect(c.account).toMatchObject({ id: 'a1', number: '1100-001', normalSide: 'debit' });
    expect(c.feed.ranges).toEqual([{ id: 'r1', start: '2025-03-03', end: null, provider: null }]);
    expect(c.feed.canMove, 'a manager moves').toBe(true);
    expect(c.feed.moves.map((m) => m.by), 'a former member reads so').toEqual(['Mara', 'a former member']);
    expect(c.staged?.count).toBe(1);
  });
  it('gives a viewer the adjustments row, the ranges, the moves and the held count, and nothing to act on: no staged rows, no move', () => {
    const c = linkedCards([info()], [], false).ca1!;
    expect(c).toMatchObject({ canAdjust: false, account: null, staged: null });
    expect(c.feed.canMove).toBe(false);
    expect([c.feed.ranges.length, c.feed.held.count, c.feed.moves.length], 'a viewer reads them (PC8)').toEqual([1, 3, 2]);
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
