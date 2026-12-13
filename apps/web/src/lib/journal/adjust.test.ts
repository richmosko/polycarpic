import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { leadFirst } from '../accounts/view';
import { splitAmount } from './model';
import { stagedCaution, targetOfAdjustment, adjustmentFields, adjustEffect, adjustReadiness, adjustSides, adjustToastAmount, candidateAmount, directionCards, reasonProblem } from './adjust';
import { refusalOf } from './refusals';
import type { LinkedTarget } from './types';

const t = (kind: 'asset' | 'card'): LinkedTarget => ({
  custodialId: 'ca1',
  custodialName: kind === 'asset' ? 'Primary Checking' : 'Travel Card',
  institution: 'Bank Y',
  last4: '1234',
  accountType: kind === 'asset' ? 'checking' : 'credit_card',
  account: kind === 'asset'
    ? { id: 'a1', number: '1100-001', name: 'Bank Y checking', path: 'Assets › Cash › Bank Y checking', class: 'asset', normalSide: 'debit' }
    : { id: 'a2', number: '2100-001', name: 'Travel Card', path: 'Liabilities › Travel Card', class: 'liability', normalSide: 'credit' },
  feedStart: '2025-03-03',
  adjustFrom: '2025-03-03',
  adjustTo: null,
  staged: null,
});
const today = '2026-09-14';

describe('adjustSides (R4)', () => {
  it('signs by the stored normal side, not by class', () => {
    expect(adjustSides('debit', 'decrease')).toEqual({ linked: 'credit', other: 'debit' });
    expect(adjustSides('debit', 'increase')).toEqual({ linked: 'debit', other: 'credit' });
    // A card: "Decrease what you owe" debits the liability.
    expect(adjustSides('credit', 'decrease')).toEqual({ linked: 'debit', other: 'credit' });
    expect(adjustSides('credit', 'increase')).toEqual({ linked: 'credit', other: 'debit' });
  });
});

describe('directionCards', () => {
  it('speaks of what is owed on a card', () => {
    expect(directionCards(t('card')).map((c) => c.title)).toEqual(['Decrease what you owe', 'Increase what you owe']);
    expect(directionCards(t('asset')).map((c) => c.title)).toEqual(['Decrease the balance', 'Increase the balance']);
  });
});

describe('adjustReadiness: first match wins, as DESIGN lists them', () => {
  it('a date before the feed holds Post back after every other hint', () => {
    const f = { direction: 'decrease' as const, amount: '1.00', date: '2025-02-01', reason: 'Why.' };
    expect(adjustReadiness(f, '2025-03-01', '2025-02-20').hint).toBe('Fix the date to post.');
    expect(adjustReadiness({ ...f, reason: '' }, '2025-03-01', '2025-02-20').hint).toBe('Enter a reason to post.');
    expect(adjustReadiness({ ...f, date: '2025-02-20' }, '2025-03-01', '2025-02-20').ready).toBe(true);
  });
  const ok = { direction: 'decrease' as const, amount: '37.18', date: today, reason: 'Interest the feed rounded down.' };
  it('names the first thing missing', () => {
    expect(adjustReadiness({ ...ok, direction: null, amount: '', reason: '' }, today).hint).toBe('Choose decrease or increase to post.');
    expect(adjustReadiness({ ...ok, amount: '0' , reason: '' }, today).hint).toBe('Fix the amount to post.');
    expect(adjustReadiness({ ...ok, amount: '', reason: '' }, today).hint).toBe('Enter an amount to post.');
    expect(adjustReadiness({ ...ok, reason: '  ' }, today).hint).toBe('Enter a reason to post.');
    expect(adjustReadiness({ ...ok, date: '2026-09-15' }, today).hint).toBe('Choose today or an earlier date to post.');
    expect(adjustReadiness({ ...ok, date: '' }, today).hint).toBe('Choose a date to post.');
  });
  it('posts when everything is there', () => expect(adjustReadiness(ok, today)).toEqual({ ready: true, hint: '' }));
  it('refuses, never cuts, a reason over 500 characters or with a hidden character', () => {
    expect(reasonProblem('x'.repeat(501))).toBe('Use 500 characters or fewer.');
    expect(reasonProblem('x'.repeat(500))).toBeNull();
    expect(reasonProblem('a\u202eb')).toBe('Remove the hidden formatting characters.');
    expect(reasonProblem('')).toBe('Enter a reason.');
  });
});

describe('the line sentence and the signed amounts', () => {
  it('reads what the linked line does', () => {
    expect(adjustEffect(t('asset'), 'decrease', 3718n)).toBe('What you own in Bank Y checking goes down by $37.18.');
    expect(adjustEffect(t('asset'), 'increase', 150000n)).toBe('What you own in Bank Y checking goes up by $1,500.00.');
    expect(adjustEffect(t('card'), 'decrease', 1000n)).toBe('What you owe on Travel Card goes down by $10.00.');
    expect(adjustEffect(t('asset'), null, 100n)).toBeNull();
    expect(adjustEffect(t('asset'), 'decrease', null)).toBeNull();
  });
  it('signs the toast like a bank row: a debit is plus, a credit minus', () => {
    expect(adjustToastAmount(t('asset'), 'decrease', 3718n)).toBe('−$37.18');
    expect(adjustToastAmount(t('asset'), 'increase', 3718n)).toBe('+$37.18');
    expect(adjustToastAmount(t('card'), 'decrease', 3718n)).toBe('+$37.18');
  });
  it('shows a candidate signed as the route sends it', () => {
    const c = { rawTransactionId: 'r', date: '2026-09-12', payee: 'Stripe Payout', amount: '1500.00', status: 'review' as const, entryId: null, journalNumber: null };
    expect(candidateAmount(c)).toBe('+$1,500.00');
    expect(candidateAmount({ ...c, amount: '-1500.00' })).toBe('−$1,500.00');
  });
});

describe('before_feed (ruling §5)', () => {
  // Addendum 3: the bound is either a feed start (the imports clause) or an entry by hand (none); the spec's #opening-refused-feed and #opening-refused-entry.
  const ctx = { entity: 'Mosko household', mode: 'opening' as const, account: () => '1100-001 Bank Y checking', custodial: 'Primary Checking', institution: 'Bank Y', feedStarts: ['2025-02-20'] };
  it('opening, the bound is a feed start: the imports clause, the cap moves, the day is named', () => {
    const r = refusalOf({ status: 409, code: 'before_feed', feedStart: '2025-02-20' }, ctx);
    expect(r.lead).toBe('Not posted.');
    expect(r.text).toBe('An opening balance on Primary Checking must be dated before Feb 20, 2025, its feed start, and nothing was saved. Choose an earlier date.');
    expect(r.feedStart).toBe('2025-02-20');
    expect(r.asOfHelp).toBe('Choose a date before Feb 20, 2025, its feed start.');
    expect(r.closeOnly).toBe(false);
  });
  it('opening, the bound is an entry by hand (no feed starts there): no imports clause', () => {
    const r = refusalOf({ status: 409, code: 'before_feed', feedStart: '2025-02-20' }, { ...ctx, feedStarts: ['2025-03-03'] });
    expect(r.text).toBe('Primary Checking has an entry dated Feb 20, 2025, so its opening balance must be dated before that, and nothing was saved. Choose an earlier date.');
    expect(r.text).not.toMatch(/imports/);
    expect(r.asOfHelp).toBe('Choose a date before Feb 20, 2025.');
    expect(r.plain, 'the page marks the bound as an entry by hand').toBe(true);
  });
  it('an adjustment before the feed: live, the day named, the cap moves', () => {
    const r = refusalOf({ status: 409, code: 'before_feed', feedStart: '2025-02-20' }, { entity: 'E', mode: 'adjust', account: () => '', custodial: 'Primary Checking' });
    expect(r.text).toBe('Primary Checking’s feed start moved to Feb 20, 2025 after this form opened, so an adjustment must be dated on or after that. Choose a later date.');
    expect(r.feedStart).toBe('2025-02-20');
    expect(r.closeOnly).toBe(false);
  });
  it('with no answer the adjustment dialog says it cannot tell whether the adjustment was posted', () => {
    expect(refusalOf({ status: 0, code: null }, { entity: 'E', mode: 'adjust', account: () => '' }).text).toContain('whether the adjustment was posted');
  });
  it('no_imports is gone (ruling U6): no server sends it, so the page reads it as any unknown answer, and no web source names it  [red while the dead branch stays]', () => {
    const ctx = { entity: 'E', mode: 'adjust' as const, account: () => '', custodial: 'Primary Checking' };
    expect(refusalOf({ status: 422, code: 'no_imports' }, ctx).text).toMatch(/^Something went wrong on our side/);
    expect(refusalOf({ status: 422, code: 'not_adjustable' }, ctx).text).toMatch(/^Something went wrong on our side/);
    expect(readFileSync(new URL('./refusals.ts', import.meta.url), 'utf8'), 'refusals.ts').not.toContain('no_imports');
    expect(readFileSync(new URL('./copy.ts', import.meta.url), 'utf8'), 'copy.ts').not.toContain('no_imports');
  });
  it('an offset the server refuses leaves the dialog open on the other side; the linked account closes it', () => {
    const ctx = { entity: 'E', mode: 'adjust' as const, account: (n: number) => (n === 2 ? '6100 Fees' : '1100-001 Bank Y checking') };
    const two = refusalOf({ status: 422, code: 'not_postable', line: 2 }, ctx);
    expect(two.closeOnly).toBe(false);
    expect(two.line).toBe(2);
    expect(refusalOf({ status: 422, code: 'inactive_account', line: 1 }, ctx).closeOnly).toBe(true);
  });
});

describe('adjustmentFields (Correct entry)', () => {
  const leg = (accountId: string, side: 'debit' | 'credit') => ({ accountId, side, amount: '37.18', memo: null, path: accountId, number: '1', normalSide: side, inactive: false });
  const row = (signedAmount: string | null, lines = [leg('bank', 'credit'), leg('adj', 'debit')]) =>
    ({ signedAmount, lines }) as unknown as import('./types').ManualRow;
  it('reads direction from the linked leg against the stored normal side', () => {
    expect(adjustmentFields(row('-37.18'), 'debit')).toEqual({ direction: 'decrease', offsetAccountId: 'adj', linkedAccountId: 'bank' });
    expect(adjustmentFields(row('37.18', [leg('bank', 'debit'), leg('adj', 'credit')]), 'debit')?.direction).toBe('increase');
    // A card: a debit of the liability is "Decrease what you owe".
    expect(adjustmentFields(row('37.18', [leg('card', 'debit'), leg('adj', 'credit')]), 'credit')?.direction).toBe('decrease');
  });
  it('answers null for a row that is not a linked adjustment', () => expect(adjustmentFields(row(null), 'debit')).toBeNull());
});

describe('design check', () => {
  it('splitAmount cuts a line sentence around its amount', () => {
    expect(splitAmount('What you own in X goes down by $1,037.18.')).toEqual(['What you own in X goes down by ', '$1,037.18', '.']);
    expect(splitAmount(null)).toBeNull();
    expect(splitAmount('no amount')).toBeNull();
  });
});

describe('design check V2, V3', () => {
  it('V3: the usual account leads the Other side list, whatever its number', () => {
    const list = [{ id: 'sus', number: '1900' }, { id: 'rec', number: '3200' }, { id: 'fee', number: '6100' }];
    expect(leadFirst(list, 'rec').map((a) => a.id)).toEqual(['rec', 'sus', 'fee']);
    expect(leadFirst(list, null).map((a) => a.id)).toEqual(['sus', 'rec', 'fee']);
    expect(leadFirst(list, 'gone').map((a) => a.id)).toEqual(['sus', 'rec', 'fee']);
  });
  it('V2: Correct adjustment carries no feed dates; the server’s before_feed answer applies the date rule', () => {
    const row = {
      entryId: 'e', journalNumber: '1', postedDate: '2026-03-01', description: 'Why', source: 'adjustment', amount: '5.00', currency: 'USD', postedAt: '', postedBy: { kind: 'manager' }, corrected: false, trail: [],
      custodial: { id: 'c', name: 'Primary Checking', institution: 'Bank Y', last4: '1234', accountType: 'checking', feedStart: '2026-02-20' }, signedAmount: '-5.00',
      lines: [
        { accountId: 'a', side: 'credit', amount: '5.00', memo: null, path: 'Assets › Bank Y checking', number: '1100-001', normalSide: 'debit', inactive: false },
        { accountId: 'b', side: 'debit', amount: '5.00', memo: null, path: 'Equity › Reconciliation adjustments', number: '3200', normalSide: 'credit', inactive: false },
      ],
    } as unknown as Parameters<typeof targetOfAdjustment>[0];
    const t = targetOfAdjustment(row)!;
    // POLY-220: the row carries no feed dates; the date field is open and the server's before_feed answer moves the floor
    expect([t.feedStart, t.adjustFrom, t.adjustTo]).toEqual([null, null, null]);
    expect(t.institution).toBe('Bank Y');
    expect(adjustReadiness({ direction: 'decrease', amount: '5.00', date: '2026-02-01', reason: 'Why' }, '2026-03-01', t.feedStart).ready, 'no client-side floor').toBe(true);
  });
});

describe('G1: the caution over staged drafts', () => {
  const first = { date: '2026-09-13', payee: 'Comcast', amount: '-42.00' };
  it('one draft keeps the singular text', () => {
    expect(stagedCaution(1, 'Primary Checking', first)).toEqual({
      lead: '1 staged draft on Primary Checking isn’t posted yet:',
      body: 'Sep 13 · Comcast −$42.00, in For review. If it explains the difference, post it instead.',
      link: 'Open it in For review',
    });
  });
  it('several name the first and count the rest', () => {
    const c = stagedCaution(2, 'Primary Checking', first);
    expect(c.lead).toBe('2 staged drafts on Primary Checking aren’t posted yet:');
    expect(c.body).toBe('Sep 13 · Comcast −$42.00 and 1 more, in For review. If one of them explains the difference, post it instead.');
    expect(c.link).toBe('Open them in For review');
    expect(stagedCaution(3, 'X', first).body).toContain('and 2 more');
  });
});

// Design check P4 (spec line @ 7b711ade): the footer hint while an in_feed_range refusal stands. The component disables Post on `refusal.hint` until an edit clears the refusal.
describe('in_feed_range footer hint (P4)', () => {
  const ctx = { entity: 'E', mode: 'entry' as const, account: () => '1100-001 Bank Y checking' };
  it('the account was already on a feed whose start moved: "Choose a date before {date} to post."', () => {
    const r = refusalOf({ status: 409, code: 'in_feed_range', feedStart: '2025-02-27', line: 1 }, { ...ctx, hadFeed: true });
    expect(r.hint).toBe('Choose a date before Feb 27, 2025 to post.');
  });
  it('the account was linked meanwhile: "Choose a date before {date}, or another account for line N, to post."', () => {
    const r = refusalOf({ status: 409, code: 'in_feed_range', feedStart: '2026-09-11', line: 2 }, { ...ctx, hadFeed: false });
    expect(r.hint).toBe('Choose a date before Sep 11, 2026, or another account for line 2, to post.');
  });
  it('no other refusal carries a hint, so Post is not held by one', () => {
    expect(refusalOf({ status: 422, code: 'not_postable', line: 2 }, ctx).hint).toBeUndefined();
    expect(refusalOf({ status: 409, code: 'before_feed', feedStart: '2025-02-20' }, { ...ctx, mode: 'opening' as const, feedStarts: ['2025-02-20'] }).hint).toBeUndefined();
  });
});

// Addendum 3 correction @ 824a3416: the 409 before_feed body names its bound; the page takes the wording from `bound` alone and no longer compares feedStart with the loaded feed starts.
describe('before_feed wording follows the answer\'s bound', () => {
  const answer = (o: Record<string, unknown>) => ({ status: 409, code: 'before_feed', ...o }) as unknown as Parameters<typeof refusalOf>[0];
  const ctx = { entity: 'Mosko household', mode: 'opening' as const, account: () => '1100-001 Bank Y checking', custodial: 'Primary Checking', institution: 'Bank Y' };
  it("bound 'feed': the feed-start sentence and field mark, even when the page loaded a different start (a start moved earlier after the form opened)", () => {
    const r = refusalOf(answer({ feedStart: '2025-02-10', bound: 'feed' }), { ...ctx, feedStarts: ['2025-02-20'] });
    expect(r.text).toBe('An opening balance on Primary Checking must be dated before Feb 10, 2025, its feed start, and nothing was saved. Choose an earlier date.');
    expect(r.asOfHelp).toBe('Choose a date before Feb 10, 2025, its feed start.');
    expect(r.plain, 'not an entry').not.toBe(true);
  });
  it("bound 'entry': the entry sentence and the plain field mark, even when feedStart equals a loaded start", () => {
    const r = refusalOf(answer({ feedStart: '2025-02-20', bound: 'entry' }), { ...ctx, feedStarts: ['2025-02-20'] });
    expect(r.text).toBe('Primary Checking has an entry dated Feb 20, 2025, so its opening balance must be dated before that, and nothing was saved. Choose an earlier date.');
    expect(r.asOfHelp).toBe('Choose a date before Feb 20, 2025.');
    expect(r.plain).toBe(true);
  });
  it('the wording ignores the loaded feed starts altogether', () => {
    const a = refusalOf(answer({ feedStart: '2025-02-10', bound: 'feed' }), { ...ctx, feedStarts: [] });
    const b = refusalOf(answer({ feedStart: '2025-02-10', bound: 'feed' }), { ...ctx, feedStarts: ['2025-02-20'] });
    expect(a.text).toBe(b.text);
  });
});
