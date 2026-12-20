// POLY-191f: what a review row and a posted row read, server-rendered. Texts: DESIGN § Reviewing and posting imported drafts
// (the offset line, the split bullet, "A viewer", "No imports yet" and
// "The Posted tab", as of 85bae0d8). Titles end [red if: <mutation>].
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/navigation', () => ({ goto: async () => {} }));
import DraftRow from './DraftRow.svelte';
import PostedList from './PostedList.svelte';
import TransactionsView from './TransactionsView.svelte';
import type { PostedRow, ReviewData, ReviewRow } from './types';

const text = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const source = { custodialAccountId: 'c1', accountName: 'Primary Checking', institution: 'Bank Y', provider: 'plaid', accountType: 'checking' as const };
const line = (accountId: string, path: string, amount: string) => ({ side: 'debit' as const, accountId, path, amount, memo: null, number: '7250', taxTag: null });
const expenses = (amount: string) => line('exp', 'Expenses', amount);
const income = (amount: string) => line('inc', 'Income', amount);

const posted = (lines: PostedRow['lines']): PostedRow => ({
  kind: 'imported', rawTransactionId: 'a', postedDate: '2026-09-12', payee: 'Office Supply Co.', amount: '-84.20', currency: 'USD', source,
  journalNumber: '1', description: 'Office Supply Co.', lines, postedBy: { kind: 'manager' }, postedAt: '2026-09-12T09:41:00.000Z',
  // POLY-219 ruling §5: the live entry, its trail, the locked bank line and whether it may be corrected
  entryId: 'e1', corrected: false, trail: [], bankLines: [{ path: 'Primary Checking', side: 'credit', amount: '84.20', memo: null }], correctable: 'yes',
  ungroupable: 'one_line', bankLine: null, // POLY-222 ruling §4 (D8), Addendum 1 A1.1
});
const postedText = (lines: PostedRow['lines']) => text(render(PostedList, { props: { rows: [posted(lines)], total: 1 } }).body);

describe('Posted: the account column', () => {
  it('names the account when every line uses it, however many lines  [red if: two lines read as a split]', () => {
    for (const lines of [[expenses('84.20')], [expenses('80.00'), expenses('4.20')], [expenses('80.00'), expenses('4.00'), expenses('0.20')]]) {
      const out = postedText(lines);
      expect(out, `${lines.length} lines`).toContain('Expenses');
      expect(out, `${lines.length} lines`).not.toContain('Split');
    }
  });
  it('reads Split with the number of lines when they use more than one account  [red if: it counts accounts, or names the first one]', () => {
    expect(postedText([expenses('80.00'), income('4.20')])).toContain('Split · 2 lines');
    expect(postedText([expenses('80.00'), expenses('4.00'), income('0.20')])).toContain('Split · 3 lines');
  });
});

const split: ReviewRow = {
  rawTransactionId: 'a', postedDate: '2026-09-12', payee: 'Office Supply Co.', amount: '-84.20', currency: 'USD', source, adjustmentMatch: null, beforeOpening: null, held: null,
  lockedAccount: { accountId: 'cash', path: 'Assets › Cash and cash equivalents › Bank Y checking' }, memo: null, draftVersion: 2, rule: null,
  proposal: { kind: 'saved', draftVersion: 2, lines: [expenses('80.00'), expenses('4.20')] }, ready: false, blocked: null, bankCategory: null,
  bank: { description: 'OFFICE SUPPLY CO', reference: null, importedAt: '2026-09-12T09:41:00.000Z' },
};
const nothing = () => {};
const rowText = (row: ReviewRow, canPost: boolean) =>
  text(render(DraftRow, { props: { row, canPost, entity: 'Family Trust', selected: false, ontoggle: nothing, onopen: nothing, onpost: nothing, onuserule: nothing, entryHref: (id: string) => `/transactions?entry=${id}` } }).body);
const splitText = (canPost: boolean) => rowText(split, canPost);

describe('For review: a saved split', () => {
  it('reads Split for a manager and a viewer, even with both lines on one account  [red if: the Posted rule is applied here]', () => {
    for (const canPost of [true, false]) expect(splitText(canPost)).toContain('Split · 2 lines');
  });
  it('says where it posts from to a manager, and not to a viewer  [red if: a viewer is told to post]', () => {
    expect(splitText(true)).toContain('A split posts from Review.');
    expect(splitText(false)).not.toContain('A split posts from Review.');
  });
});

// "Nothing a viewer reads ... tells them to do what only a manager or owner can": the line is dropped or ends at the fact.
describe('what a viewer is not told to do', () => {
  const saved = (...lines: ReturnType<typeof expenses>[]): ReviewRow => ({ ...split, proposal: { kind: 'saved', draftVersion: 2, lines } });
  it('out of balance, split or one line: the manager is told to finish it, the viewer reads the amount  [red if: either reads the other\u2019s line]', () => {
    for (const row of [saved(expenses('80.00'), expenses('1.00')), saved(expenses('81.00'))]) {
      expect(rowText(row, true)).toContain('Out of balance by $3.20. Review it to finish.');
      const viewer = rowText(row, false);
      expect(viewer).toContain('Out of balance by $3.20.');
      expect(viewer).not.toContain('Review it to finish');
      expect(viewer).not.toContain('A split posts from Review');
    }
  });
  it('no suggestion: every role reads "No category yet" and why, by whether the bank sent a category  [red if: the reason is dropped, or says the bank sent none when it did]', () => {
    const bare: ReviewRow = { ...split, draftVersion: 0, proposal: { kind: 'none', quiet: null }, bankCategory: null };
    for (const manager of [true, false]) {
      const t = rowText(bare, manager);
      expect(t).toContain('No category yet');
      expect(t).toContain('No suggestion: no rule for this payee, and the bank sent no category.');
    }
    const unmapped: ReviewRow = { ...bare, bankCategory: { text: 'General merchandise', mapped: false } };
    expect(rowText(unmapped, true)).toContain('No suggestion: no rule for this payee, and the bank’s category isn’t mapped yet.');
  });
  it('no imports yet: the manager reviews and posts, the viewer reads who does and gets no button  [red if: a viewer reads "You review"]', () => {
    const empty: ReviewData = { forReview: [], posted: [], counts: { forReview: 0, posted: 0 }, lastImportAt: null, canPost: false, accounts: [], accountParents: [], entryAccounts: [] };
    const view = (role: 'viewer' | 'manager') =>
      text(render(TransactionsView, { props: { data: { ...empty, canPost: role !== 'viewer' }, entityId: 'e', entity: 'Family Trust', role, reload: async () => null } }).body);
    const lead = 'When a linked bank account syncs, its transactions arrive here as drafts.';
    const manager = view('manager');
    expect(manager).toContain(`${lead} You review each one and post it to the ledger.`);
    expect(manager).toContain('Go to Custodial Accounts');
    const viewer = view('viewer');
    expect(viewer).toContain('No imported transactions yet');
    expect(viewer).toContain(`${lead} A manager or owner reviews each one and posts it to the ledger.`);
    expect(viewer).not.toContain('You review');
    expect(viewer).not.toContain('Go to Custodial Accounts');
  });
});

// DESIGN § Reviewing and posting imported drafts → Loading, empty and caught up.
describe('the list while loading, and when all is posted', () => {
  const view = (data: ReviewData | null) => render(TransactionsView, { props: { data, entityId: 'e', entity: 'Family Trust', role: 'manager', reload: async () => null } }).body;
  it('loading: the panel is busy and says so, with four skeleton rows and no empty-state words  [red if: an unloaded list reads as empty]', () => {
    const html = view(null);
    expect(html).toMatch(/id="review-panel"[^>]*aria-busy="true"/);
    expect(text(html)).toContain('Loading drafts');
    expect(html.match(/draft-row is-skeleton/g)).toHaveLength(4);
    expect(text(html)).not.toContain('No imported transactions yet');
    expect(text(html)).not.toContain('All caught up');
  });
  it('all caught up: nothing waiting and something posted  [red if: it reads as no imports yet]', () => {
    const out = text(view({ forReview: [], posted: [], counts: { forReview: 0, posted: 3 }, lastImportAt: '2026-09-12T09:41:00.000Z', canPost: true, accounts: [], accountParents: [], entryAccounts: [] }));
    expect(out).toContain('All caught up');
    expect(out).toContain('Every imported transaction has been posted. New ones arrive here after the next sync.');
    expect(out).toContain('View posted transactions');
    expect(out).not.toContain('No imported transactions yet');
  });
});

// POLY-216e: the For review mirror line and a reconciliation adjustment on Posted (DESIGN § Entries on linked accounts, #for-review-mirror, #posted).
describe('For review: the mirror of an adjustment', () => {
  const match = { entryId: 'e246', journalNumber: '246', date: '2026-09-11', amount: '1500.00' };
  it('names the adjustment, its date and amount, and links to it  [red if: the line is drawn with no match, or without the link]', () => {
    const html = render(DraftRow, { props: { row: { ...split, adjustmentMatch: match }, canPost: true, entity: 'Family Trust', selected: false, ontoggle: nothing, onopen: nothing, onpost: nothing, onuserule: nothing, entryHref: (id: string) => `/transactions?entry=${id}` } }).body;
    expect(text(html)).toContain('Looks like adjustment JE-000246 · Sep 11 · +$1,500.00');
    expect(html).toContain('href="/transactions?entry=e246"');
    expect(rowText(split, true)).not.toContain('Looks like adjustment');
  });
  it('is shown to a viewer too: it states a fact and asks for nothing  [red if: it depends on canPost]', () => {
    expect(rowText({ ...split, adjustmentMatch: match }, false)).toContain('Looks like adjustment JE-000246');
  });
});

// POLY-216e A2: an import dated on or after a live opening balance cannot be selected or posted (#for-review-before-opening).
describe('For review: dated before the opening balance', () => {
  const before = { journalNumber: '101', date: '2025-03-02' };
  const html = () => render(DraftRow, { props: { row: { ...split, beforeOpening: before }, canPost: true, entity: 'Family Trust', selected: false, ontoggle: nothing, onopen: nothing, onpost: nothing, onuserule: nothing, entryHref: () => '' } }).body;
  it('says why, with the opening balance named, and offers neither a selection nor Post  [red if: the row can be picked or posted]', () => {
    expect(text(html())).toContain('Dated on or before this account’s opening balance, JE-000101 (Mar 2, 2025), which already counts it, so it can’t post. To post it, use Correct entry on the opening balance with an earlier date.');
    expect(html()).toMatch(/type="checkbox"[^>]*disabled/);
    expect(html()).not.toContain('draft-post');
    expect(html()).toMatch(/draft-open[^>]*aria-disabled="true"/);
    expect(html()).toContain('aria-describedby="before-a"');
  });
});

describe('Posted: a reconciliation adjustment', () => {
  const leg = (side: 'debit' | 'credit', path: string) => ({ accountId: path, side, amount: '37.18', memo: null, path, number: '1', normalSide: side, inactive: false, class: (side === 'debit' ? 'asset' : 'liability') as 'asset' | 'liability', contra: false, taxTag: null }); // POLY-215: type-only fixture change (ManualLineDTO gains class, contra)
  const adjustment = {
    kind: 'manual' as const, entryId: 'e245', journalNumber: '245', postedDate: '2026-09-14', description: 'Bank fee of Aug 30 that the feed never sent.', source: 'adjustment' as const, amount: '37.18', currency: 'USD',
    postedAt: '2026-09-14T21:20:00.000Z', postedBy: { kind: 'manager' as const }, lines: [leg('credit', 'Assets › Cash and cash equivalents › Bank Y checking'), leg('debit', 'Equity › Reconciliation adjustments')], trail: [], corrected: false,
    custodial: { id: 'ca', name: 'Primary Checking', institution: 'Bank Y', last4: '1234', accountType: 'checking' as const, feedStart: '2026-02-20' }, signedAmount: '-37.18',
  };
  it('reads as one bank-shaped row: composed name, source line, reason, other side, signed amount  [red if: it reads "2 lines" or an unsigned amount]', () => {
    const out = text(render(PostedList, { props: { rows: [adjustment], total: 1 } }).body);
    for (const part of ['Balance adjustment · Primary Checking', 'Reconciliation adjustment', 'Bank fee of Aug 30 that the feed never sent.', 'Equity', 'Reconciliation adjustments', '−$37.18', 'JE-000245']) expect(out, part).toContain(part);
    expect(out).not.toContain('2 lines');
  });
  it('an opening balance on a linked account reads the same way: its account in the source line, Opening Balance Equity, a bank-row sign  [red if: "2 lines" or an unsigned amount]', () => {
    const opening = {
      ...adjustment, entryId: 'e101', journalNumber: '101', source: 'opening' as const, description: 'Opening balance · Bank Y checking', amount: '12480.00', signedAmount: '12480.00',
      lines: [{ ...leg('debit', 'Assets › Cash and cash equivalents › Bank Y checking'), amount: '12480.00' }, { ...leg('credit', 'Equity › Opening Balance Equity'), amount: '12480.00' }],
    };
    const out = text(render(PostedList, { props: { rows: [opening], total: 1 } }).body);
    for (const part of ['Opening balance · Bank Y checking', 'Opening balance · Primary Checking', 'Opening Balance Equity', '+$12,480.00']) expect(out, part).toContain(part);
    expect(out).not.toContain('2 lines');
  });
});

describe('For review: a held row (POLY-221 C7)', () => {
  const heldRow = (held: unknown): ReviewRow => ({ ...split, proposal: { kind: 'none' }, held } as unknown as ReviewRow);
  it('a mapped account with no ranges reads the no-feed-start line, with no Review and no Post  [red if: it falls into the feed-ended text, or is offered]', () => {
    const out = text(render(DraftRow, { props: { row: heldRow({ noRange: true }), canPost: true, entity: 'Family Trust', selected: false, ontoggle: nothing, onopen: nothing, onpost: nothing, onuserule: nothing, entryHref: (id: string) => `/transactions?entry=${id}` } }).body);
    expect(out).toContain('Primary Checking has no feed start (the bank feed’s start date). Its entries are kept by hand, so this isn’t offered for posting. Where its entries come from');
    expect(out).not.toContain('feed ended');
    expect(out).not.toContain('Review');
    expect(out).not.toMatch(/>Post</);
  });
  it('the dated cases keep their words  [red if: the dated text changed]', () => {
    expect(rowText(heldRow({ feedStart: '2026-10-01' }), true)).toContain('Dated before Primary Checking’s feed start (the bank feed’s start date), ');
    expect(rowText(heldRow({ feedEnd: '2026-08-31' }), true)).toContain('Dated after Primary Checking’s feed ended, ');
  });
});
