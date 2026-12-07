// POLY-191f: what a review row and a posted row read, server-rendered. Texts: DESIGN § Reviewing and posting imported drafts
// (the split bullet and "The Posted tab", as of ef000adf). Titles end [red if: <mutation>].
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import DraftRow from './DraftRow.svelte';
import PostedList from './PostedList.svelte';
import type { PostedRow, ReviewRow } from './types';

const text = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const source = { custodialAccountId: 'c1', accountName: 'Primary Checking', institution: 'Bank Y', provider: 'plaid', accountType: 'checking' as const };
const line = (accountId: string, path: string, amount: string) => ({ side: 'debit' as const, accountId, path, amount, memo: null });
const expenses = (amount: string) => line('exp', 'Expenses', amount);
const income = (amount: string) => line('inc', 'Income', amount);

const posted = (lines: PostedRow['lines']): PostedRow => ({
  rawTransactionId: 'a', postedDate: '2026-09-12', payee: 'Office Supply Co.', amount: '-84.20', currency: 'USD', source,
  journalNumber: '1', description: 'Office Supply Co.', lines, postedBy: { kind: 'manager' }, postedAt: '2026-09-12T09:41:00.000Z',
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
  rawTransactionId: 'a', postedDate: '2026-09-12', payee: 'Office Supply Co.', amount: '-84.20', currency: 'USD', source,
  lockedAccount: { accountId: 'cash', path: 'Assets › Cash and cash equivalents › Bank Y checking' }, memo: null, draftVersion: 2, rule: null,
  proposal: { kind: 'saved', draftVersion: 2, lines: [expenses('80.00'), expenses('4.20')] }, ready: false, blocked: null,
  bank: { description: 'OFFICE SUPPLY CO', reference: null, importedAt: '2026-09-12T09:41:00.000Z' },
};
const nothing = () => {};
const splitText = (canPost: boolean) =>
  text(render(DraftRow, { props: { row: split, canPost, entity: 'Family Trust', selected: false, ontoggle: nothing, onopen: nothing, onpost: nothing, onuserule: nothing } }).body);

describe('For review: a saved split', () => {
  it('reads Split for a manager and a viewer, even with both lines on one account  [red if: the Posted rule is applied here]', () => {
    for (const canPost of [true, false]) expect(splitText(canPost)).toContain('Split · 2 lines');
  });
  it('says where it posts from to a manager, and not to a viewer  [red if: a viewer is told to post]', () => {
    expect(splitText(true)).toContain('A split posts from Review.');
    expect(splitText(false)).not.toContain('A split posts from Review.');
  });
});
