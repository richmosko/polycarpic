import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import AccountCard from './AccountCard.svelte';
import type { LinkedCard } from './linked';

// POLY-220 criterion 1, from the page: a custodial account with no feed is not locked out. Its card shows the actions menu (New journal entry on this account and
// Set opening balance; no Adjust balance, no Move feed start: the e2e spec opens the menu and reads the items). Before db730de1 the menu hung on `canAdjust`, which an
// unfed account never has, so a never-fed card drew no menu at all.
const ID = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const account = { id: ID, name: 'Boat Fund', institution: 'Bank Y', accountType: 'checking', numberLast4: '9999', book: '0.00', cash: '0.00', market: null, unrealized: null } as const;
const NEVER_FED: LinkedCard = {
  canAdjust: false,
  opening: null,
  feed: { ranges: [], latestHand: null, handCount: 0, handSpans: [{ start: null, end: null, count: 0, latest: null }], opening: null, firstPostedImport: null, held: { count: 0 }, moves: [], canMove: false },
  adjustments: { count: 0, net: '0.00', last: null },
  staged: null,
  account: { id: ID, number: '1500', name: 'Boat Fund', path: 'Assets › Boat Fund', class: 'asset', normalSide: 'debit' },
} as unknown as LinkedCard;
const noop = () => {};
const html = (linked: LinkedCard | null, o: { handlers?: boolean } = {}) =>
  render(AccountCard, { props: { account, entityId: 'e', linked, ...(o.handlers === false ? {} : { onadjust: noop, onopening: noop, onentry: noop, onmove: noop }) } }).body;

describe('the actions menu on a custodial card', () => {
  it('a never-fed card with a locked ledger account draws its menu trigger  [red if: the menu is gated on canAdjust, so an unfed account has none]', () => {
    expect(html(NEVER_FED)).toContain('aria-label="Actions for Boat Fund"');
  });
  it('a card with no locked ledger account (a viewer, or an account the books keep) draws none, and a card with no linked read draws none', () => {
    expect(html({ ...NEVER_FED, account: null })).not.toContain('Actions for');
    expect(html(null)).not.toContain('Actions for');
  });
  it('a card whose page gave no handlers draws none', () => {
    expect(html(NEVER_FED, { handlers: false })).not.toContain('Actions for');
  });
});

describe('the feed disclosure on a custodial card (POLY-221 C5)', () => {
  it('sits left of the name, points right when closed, and is named Show <name> details  [red if: it sits beside the card menu, or keeps the old name]', () => {
    const out = html(NEVER_FED);
    const chev = out.indexOf('data-testid="card-disclosure"');
    expect(chev).toBeGreaterThan(-1);
    expect(chev).toBeLessThan(out.indexOf('<h3'));
    expect(out).toContain('aria-label="Show Boat Fund details"');
    expect(out).toContain('aria-expanded="false"');
  });
});
