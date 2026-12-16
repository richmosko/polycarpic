import { describe, expect, it } from 'vitest';
import {
  accountHref,
  capLine,
  entityName,
  failureOf,
  isApple,
  labelled,
  journalHref,
  journalId,
  journalQuery,
  marked,
  noMatch,
  noTokens,
  postedAmount,
  postedHref,
  scopeLine,
  sendable,
  shortcutHit,
  showLabel,
  signed,
  tokens,
  unpostedHref,
  type PostedHit,
  type SearchAnswer,
} from './view';

const E = '11111111-1111-4111-8111-111111111111';
const posted = (over: Partial<PostedHit> = {}): PostedHit => ({
  entityId: E,
  kind: 'bank',
  id: 'r1',
  entryId: 'e1',
  postedDate: '2026-09-10',
  journalNumber: '231',
  label: 'Bank Y',
  categories: ['Expenses › Bank fees'],
  memoMatch: null,
  amount: '-12.0000',
  currency: 'USD',
  bankAccount: 'Bank Y checking',
  signedAmount: null,
  ...over,
});
const empty = (over: Partial<SearchAnswer> = {}): SearchAnswer => ({
  entities: [{ id: E, name: 'Mosko household' }],
  accounts: [],
  posted: [],
  unposted: [],
  journalEntry: [],
  totals: { accounts: 0, posted: 0, unposted: 0 },
  ...over,
});

describe('what is sent', () => {
  it('two to 100 characters after trim and NFKC; one character sends nothing', () => {
    expect(sendable('b')).toBe(false);
    expect(sendable(' b ')).toBe(false);
    expect(sendable('ba')).toBe(true);
    expect(sendable('x'.repeat(100))).toBe(true);
    expect(sendable('x'.repeat(101))).toBe(false);
  });
  it('tokens split on anything not a letter or digit, at most 8, each cut to 32, lower-cased', () => {
    expect(tokens('Grocery-Co. & ATM')).toEqual(['grocery', 'co', 'atm']);
    expect(tokens('a b c d e f g h i j')).toHaveLength(8);
    expect(tokens('y'.repeat(40))[0]).toHaveLength(32);
    expect(tokens('ﬁsh')).toEqual(['fish']);
  });
  it('a Journal ID: case and leading zeros ignored; anything else is not one', () => {
    expect(journalQuery('JE-000212')).toBe('212');
    expect(journalQuery('je212')).toBe('212');
    expect(journalQuery(' je-212 ')).toBe('212');
    expect(journalQuery('je-212 bank')).toBeNull();
    expect(journalId('212')).toBe('JE-000212');
  });
});

describe('marks', () => {
  const text = (ps: { text: string; mark: boolean }[]) => ps.map((p) => (p.mark ? `[${p.text}]` : p.text)).join('');
  it('marks the prefix of each word a token starts, case-insensitive, never inside a word', () => {
    expect(text(marked('Grocery Co.', ['co']))).toBe('Grocery [Co].');
    expect(text(marked('Costco run', ['co']))).toBe('[Co]stco run');
    expect(text(marked('paid from the bank card', ['bank']))).toBe('paid from the [bank] card');
  });
  it('the longest token that fits wins; no tokens marks nothing', () => {
    expect(text(marked('Bank Y', ['b', 'ban']))).toBe('[Ban]k Y');
    expect(text(marked('Bank Y', []))).toBe('Bank Y');
  });
});

describe('where a row opens', () => {
  it('each link names its entity, so opening one switches to it', () => {
    expect(accountHref({ entityId: E, accountId: 'a1', number: '1100-001', name: 'x', inactive: false, custodial: null, path: '' })).toBe(`/general-ledger/accounts/a1?entity=${E}`);
    expect(postedHref(posted())).toBe(`/transactions?entity=${E}&posted=r1`);
    expect(postedHref(posted({ kind: 'hand', id: 'e1' }))).toBe(`/transactions?entity=${E}&entry=e1`);
    expect(unpostedHref({ entityId: E, rawTransactionId: 'u1', postedDate: '2026-09-12', payee: 'x', bankCategory: null, amount: '-3', currency: 'USD', bankAccount: null })).toBe(
      `/transactions?entity=${E}&review=u1`,
    );
  });
  it('a live Journal ID opens as a posted row; a reversal or replaced entry opens on the General Ledger', () => {
    expect(journalHref({ ...posted(), live: true })).toBe(`/transactions?entity=${E}&posted=r1`);
    expect(journalHref({ ...posted({ journalNumber: '212' }), live: false })).toBe(`/general-ledger?entity=${E}#je-000212`);
  });
  it('no href carries the query text  [red if: a row link is built from q]', () => {
    for (const h of [postedHref(posted({ label: 'canary-q' })), journalHref({ ...posted({ label: 'canary-q' }), live: false })]) expect(h).not.toContain('canary');
  });
});

describe('what the dialog shows', () => {
  it('the foot names what was searched', () => {
    expect(scopeLine([{ name: 'Mosko household' }])).toBe('Searching Mosko household');
    expect(scopeLine([{ name: 'Sol Seeksolo (Person)' }])).toBe('Searching Sol Seeksolo');
    expect(scopeLine([{ name: 'Mosko (Person)' }, { name: 'Mosko household' }, { name: 'Family Trust' }])).toBe('Searching Mosko (Person), Mosko household and Family Trust');
  });
  it('one seat shows no entity names; several show each row’s', () => {
    expect(entityName(empty().entities, E)).toBeNull();
    expect(entityName([{ id: E, name: 'A' }, { id: 'f', name: 'B' }], 'f')).toBe('B');
  });
  it('the searched entities take the shell’s labels and order, so the foot reads the same before and after an answer', () => {
    const seats = [{ id: 'p', name: 'Sage (Person)' }, { id: 'h', name: 'Holdings' }];
    expect(labelled([{ id: 'x', name: 'Other' }, { id: 'h', name: 'Holdings' }, { id: 'p', name: 'Sage' }], seats).map((e) => e.name)).toEqual(['Sage (Person)', 'Holdings', 'Other']);
  });
  it('Show rows and the cap line', () => {
    expect(showLabel('accounts', 14)).toBe('Show all 14 accounts');
    expect(showLabel('posted', 212)).toBe('Show more posted entries');
    expect(showLabel('unposted', 9)).toBe('Show all 9 transactions not posted yet');
    expect(capLine('accounts', 50, 60)).toBe('Showing the first 50 of 60. Add a word to narrow it.');
    expect(capLine('unposted', 50, 60)).toBe('Showing the newest 50 of 60. Add a word to narrow it.');
    expect(capLine('posted', 50, 212)).toBe('Showing the newest 50 of 212. Add a word, or search by Journal ID, to narrow it.');
    expect(capLine('accounts', 14, 14)).toBeNull();
  });
  it('a query with no token left answers no entities: the hint, not no-match', () => {
    expect(noTokens(empty({ entities: [] }))).toBe(true);
    expect(noTokens(empty())).toBe(false);
  });
  it('no match is every group empty and no Journal ID entry', () => {
    expect(noMatch(empty())).toBe(true);
    expect(noMatch(empty({ journalEntry: [{ ...posted(), live: true }] }))).toBe(false);
    expect(noMatch(empty({ posted: [posted()] }))).toBe(false);
  });
  it('amounts as the Posted tab shows them: signed, money in with a plus', () => {
    expect(signed('-12.0000')).toBe('−$12.00');
    expect(signed('4000')).toBe('+$4,000.00');
    expect(postedAmount(posted())).toEqual({ text: '−$12.00', tone: 'negative' });
    expect(postedAmount(posted({ kind: 'hand', amount: '1204.37' }))).toEqual({ text: '$1,204.37', tone: 'neutral' });
    expect(postedAmount(posted({ kind: 'hand', amount: '1204.37', signedAmount: '-1204.37' }))).toEqual({ text: '−$1,204.37', tone: 'negative' });
    expect(postedAmount(posted({ kind: 'hand', amount: '50', signedAmount: '50' }))).toEqual({ text: '+$50.00', tone: 'positive' });
  });
});

describe('SC5: an aborted request never shows the error', () => {
  it('AbortError is no failure; a network error or a refused status is', () => {
    expect(failureOf(new DOMException('aborted', 'AbortError'))).toBeNull();
    expect(failureOf(new TypeError('Failed to fetch'))).toBe('error');
    expect(failureOf(new Error('503'))).toBe('error');
  });
});

describe('the shortcut', () => {
  const k = (o: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({ key: 'k', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...o });
  it('⌘K on Apple platforms, Ctrl K elsewhere; nothing else', () => {
    expect(isApple('MacIntel')).toBe(true);
    expect(isApple('Win32')).toBe(false);
    expect(shortcutHit(k({ metaKey: true }), true)).toBe(true);
    expect(shortcutHit(k({ ctrlKey: true }), true)).toBe(false);
    expect(shortcutHit(k({ ctrlKey: true }), false)).toBe(true);
    expect(shortcutHit(k({ metaKey: true, shiftKey: true }), true)).toBe(false);
    expect(shortcutHit({ ...k({ metaKey: true }), key: 'j' }, true)).toBe(false);
  });
});
