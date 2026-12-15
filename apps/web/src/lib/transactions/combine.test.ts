// POLY-223: the pure page model of Combine (frontend-lead's seam, process/cairn/reviews/POLY-223/page-model.md @ 4baf1122).
// Words are DESIGN § Combining entries @ f737dba7 (design-system-spec.md and styled-screens/combine-entries.html), never the build's.
// Titles end [red if: <wrong build>].
import { describe, expect, it } from 'vitest';
import * as m from './combine';
import type { PostedRow } from './types';

const source = { custodialAccountId: 'c1', accountName: 'Primary Checking', institution: 'Bank Y', provider: 'plaid', accountType: 'checking' as const };
const savings = { ...source, custodialAccountId: 'c2', accountName: 'Savings', accountType: 'savings' as const };
const mline = (accountId: string | null, amount: string, side: 'debit' | 'credit' = 'debit', memo: string | null = 'kept') => ({ side, accountId, path: 'Living › Coffee shops', amount, memo, number: '7265', taxTag: null });
const bank = (amount: string, side: 'debit' | 'credit' = 'credit', memo: string | null = 'BLUE BOTTLE') => ({ path: 'Assets › Bank Y checking', side, amount, memo });
const row = (jn: string, o: Partial<PostedRow> = {}): PostedRow => ({
  kind: 'imported', rawTransactionId: `r${jn}`, postedDate: '2026-09-12', payee: 'Blue Bottle Coffee', amount: '-6.50', currency: 'USD', source,
  journalNumber: jn, description: 'Blue Bottle Coffee', lines: [mline('coffee', '6.50')], postedBy: { kind: 'manager' }, postedAt: '2026-09-12T09:41:00.000Z',
  entryId: `e${jn}`, corrected: false, trail: [], bankLines: [bank('6.50')], correctable: 'yes', ungroupable: 'one_line', bankLine: null,
  ...o,
} as PostedRow);
const hand = (jn: string, date = '2026-09-12') => ({ kind: 'manual', entryId: `e${jn}`, journalNumber: jn, postedDate: date, description: 'Cash tip', source: 'entry', custodial: null,
  signedAmount: null, amount: '5.00', currency: 'USD', postedAt: '2026-09-12T09:41:00.000Z', postedBy: { kind: 'manager' }, lines: [], trail: [], corrected: false }) as never;
const pick = (jn: string, o: Partial<{ postedDate: string; manual: boolean; bankCount: number }> = {}) =>
  ({ entryId: `e${jn}`, journalNumber: jn, postedDate: '2026-09-12', manual: false, bankCount: 1, ...o });

describe('selection on Posted', () => {
  it('COMBINE_MAX_BANK is 200  [red if: another figure]', () => {
    expect(m.COMBINE_MAX_BANK).toBe(200);
  });
  it('pickOf: an imported entry counts its bank lines; a hand entry is manual with 0  [red if: a grouped entry counts 1, or a hand entry is not marked]', () => {
    expect(m.pickOf(row('240'))).toEqual({ entryId: 'e240', journalNumber: '240', postedDate: '2026-09-12', manual: false, bankCount: 1 });
    expect(m.pickOf(row('242', { bankLines: [bank('6.50'), bank('5.75'), bank('4.25')] })).bankCount).toBe(3);
    expect(m.pickOf(hand('246'))).toMatchObject({ entryId: 'e246', journalNumber: '246', manual: true, bankCount: 0 });
  });
  it('firstRows: one row per entry, the first in list order; an entry is selected whole  [red if: a second row of a grouped entry carries a box]', () => {
    const a1 = row('242', { rawTransactionId: 'x1' });
    const a2 = row('242', { rawTransactionId: 'x2' });
    const b = row('240');
    expect(m.firstRows([a1, b, a2])).toEqual([a1, b]);
  });
  it('selectLabel: "Select JE-000240, Sep 12, Blue Bottle Coffee, −$6.50"; a grouped entry names its bank transactions  [red if: the drawn accessible name differs]', () => {
    expect(m.selectLabel(row('240'))).toBe('Select JE-000240, Sep 12, Blue Bottle Coffee, −$6.50');
    const g = row('242', { description: 'Coffee run', amount: '-16.50', bankLines: [bank('6.50'), bank('5.75'), bank('4.25')] });
    expect(m.selectLabel(g)).toMatch(/^Select JE-000242, Sep 12, .+, 3 bank transactions, −\$16\.50$/);
  });
});

describe('blockedReason: one reason at a time, in DESIGN order (select-one, select-dates, select-hand, select-cap)', () => {
  const one = 'Select at least two entries of one date to combine them.';
  it('fewer than two: #select-one, even when the one is a hand entry  [red if: the order is broken]', () => {
    expect(m.blockedReason([pick('240')])).toEqual({ state: 'select-one', text: one });
    expect(m.blockedReason([pick('246', { manual: true, bankCount: 0 })])).toEqual({ state: 'select-one', text: one });
  });
  it('two dates name both, ascending; three dates are counted; dates come before a hand entry  [red if: dates unsorted, or select-hand shown first]', () => {
    expect(m.blockedReason([pick('241', { postedDate: '2026-09-12' }), pick('239', { postedDate: '2026-09-11' })]))
      .toEqual({ state: 'select-dates', text: 'Only entries of the same date can be combined. These are from Sep 11 and Sep 12: clear the ones from the other date.' });
    expect(m.blockedReason([pick('1', { postedDate: '2026-09-10' }), pick('2', { postedDate: '2026-09-11' }), pick('3', { postedDate: '2026-09-12' })]))
      .toEqual({ state: 'select-dates', text: 'Only entries of the same date can be combined. These are from 3 dates: clear all but one.' });
    expect(m.blockedReason([pick('240'), pick('246', { manual: true, bankCount: 0, postedDate: '2026-09-11' })])!.state).toBe('select-dates');
  });
  it('hand entries: one, two (lowest first), three or more ("JE-x and 2 more")  [red if: not the lowest Journal ID named first, or a count off]', () => {
    const h = (jn: string) => pick(jn, { manual: true, bankCount: 0 });
    expect(m.blockedReason([pick('240'), h('246')])).toEqual({ state: 'select-hand', text: 'JE-000246 is an entry by hand, not from a bank transaction, so it can’t be combined. Clear it to combine the others.' });
    expect(m.blockedReason([pick('240'), h('249'), h('246')])).toEqual({ state: 'select-hand', text: 'JE-000246 and JE-000249 are entries by hand, not from bank transactions, so they can’t be combined. Clear them to combine the others.' });
    expect(m.blockedReason([pick('240'), h('1000'), h('249'), h('246')])).toEqual({ state: 'select-hand', text: 'JE-000246 and 2 more are entries by hand, not from bank transactions, so they can’t be combined. Clear them to combine the others.' });
  });
  it('the cap at each edge: 200 bank transactions combine, 201 do not; the text counts them  [red if: the edge is off by one]', () => {
    expect(m.blockedReason([pick('1', { bankCount: 100 }), pick('2', { bankCount: 100 })])).toBeNull();
    expect(m.blockedReason([pick('1', { bankCount: 100 }), pick('2', { bankCount: 101 })])).toEqual({ state: 'select-cap', text: 'These hold 201 bank transactions; up to 200 combine at once. Clear some entries.' });
    expect(m.blockedReason([pick('1', { bankCount: 200 }), pick('2', { bankCount: 14 })])!.text).toBe('These hold 214 bank transactions; up to 200 combine at once. Clear some entries.');
  });
  it('two imported entries of one date: no reason  [red if: a valid selection is blocked]', () => {
    expect(m.blockedReason([pick('240'), pick('241')])).toBeNull();
  });
});

describe('combineHelp: the line after "Combine into 1 entry:"', () => {
  it('two entries, IDs in Journal ID order (numeric, not text)  [red if: "JE-000100" sorts before "JE-000099" as text, or the words differ]', () => {
    expect(m.combineHelp([pick('241'), pick('240')])).toBe('JE-000240 and JE-000241 become one entry dated Sep 12, holding both bank transactions; you review it before it posts.');
    expect(m.combineHelp([pick('100'), pick('99')])).toMatch(/^JE-000099 and JE-000100 /);
  });
  it('three entries name all three and count the bank transactions in words  [red if: the count is the entries\', not the bank transactions\']', () => {
    expect(m.combineHelp([pick('240'), pick('241', { bankCount: 2 }), pick('242')])).toMatch(/^JE-000240, JE-000241 and JE-000242 become one entry dated Sep 12, holding .*four bank transactions; you review it before it posts\.$/);
  });
});

describe('the dialog', () => {
  const A = row('241', { payee: 'Blue Bottle Coffee', lines: [mline('coffee', '5.75')], bankLines: [bank('5.75', 'credit', 'BB 2')] });
  const B = row('240', { lines: [mline('coffee', '6.50')], bankLines: [bank('6.50', 'credit', 'BB 1')] });
  const C = row('242', { payee: 'Sweetgreen', description: 'Lunch', lines: [mline('lunch', '4.25')], bankLines: [bank('4.25', 'credit', 'SG')] });
  it('originalsOf: one row per entry, oldest Journal ID first, hand rows dropped  [red if: list order kept, or a hand row reaches the dialog]', () => {
    expect(m.originalsOf([A, hand('246'), C, B]).map((r: PostedRow) => r.journalNumber)).toEqual(['240', '241', '242']);
  });
  it('bankLinesOf: by original in Journal ID order, each carrying from "JE-…"; bankSum is debit-plus; targetOf negates it  [red if: the order or the sign is wrong]', () => {
    const lines = m.bankLinesOf(m.originalsOf([C, A, B]));
    expect(lines.map((l: { memo: string | null; from: string }) => [l.memo, l.from])).toEqual([['BB 1', 'JE-000240'], ['BB 2', 'JE-000241'], ['SG', 'JE-000242']]);
    expect(m.bankSum(lines)).toBe(-1650n);
    expect(m.targetOf(lines)).toBe(1650n);
  });
  it('carriedLines: netted per category in first-seen order, memo empty; a zero sum and a line with no account are dropped  [red if: two lines in 7265 stay two, a memo is carried, or a $0.00 line is sent]', () => {
    const got = m.carriedLines(m.originalsOf([A, B, C]));
    expect(got).toEqual([{ accountId: 'coffee', side: 'debit', amount: '12.25', memo: null }, { accountId: 'lunch', side: 'debit', amount: '4.25', memo: null }]);
    const refund = row('243', { lines: [mline('susp', '6.50', 'credit')], bankLines: [bank('6.50', 'debit')] });
    const charge = row('244', { lines: [mline('susp', '6.50', 'debit'), mline(null, '0.00')], bankLines: [bank('6.50')] });
    expect(m.carriedLines(m.originalsOf([refund, charge])), 'a charge and its refund in Suspense').toEqual([]);
  });
  it('subtitleParts: "Imported · Sep 12 · 3 entries · 3 bank transactions"; one account, two named with "and", three counted  [red if: the drawn subtitle differs]', () => {
    const o = m.originalsOf([A, B, C]);
    expect(m.subtitleParts(o, m.bankLinesOf(o))).toEqual({ head: 'Imported · Sep 12 · 3 entries · 3 bank transactions', accounts: 'Primary Checking' });
    const two = m.originalsOf([A, row('245', { source: savings })]);
    expect(m.subtitleParts(two, m.bankLinesOf(two)).accounts).toBe('Primary Checking and Savings');
    const third = { ...source, custodialAccountId: 'c3', accountName: 'Travel Card' };
    const three = m.originalsOf([A, row('245', { source: savings }), row('247', { source: third })]);
    expect(m.subtitleParts(three, m.bankLinesOf(three)).accounts).toBe('3 accounts');
  });
  it('aboutLead: two read "Both entries stay in the books."; three "The 3 entries stay in the books."  [red if: the drawn lead differs]', () => {
    expect(m.aboutLead(2)).toBe('Both entries stay in the books.');
    expect(m.aboutLead(3)).toBe('The 3 entries stay in the books.');
  });
  it('addsText: the three Posting adds lines as drawn, in words up to nine, figures after  [red if: a word, a count or the date differs]', () => {
    const ids = ['JE-000240', 'JE-000241', 'JE-000242'];
    expect(m.addsText(ids, '2026-09-12', 3, false)).toEqual([
      'Reversals of JE-000240, JE-000241 and JE-000242, dated Sep 12: each one’s lines with debit and credit swapped.',
      'This combined entry, dated the same, holding the three bank transactions.',
      'Each bank transaction moves to the combined entry and stays posted; none returns to For review.',
    ]);
    const two = m.addsText(ids.slice(0, 2), '2026-09-12', 2, false);
    expect(two[1]).toBe('This combined entry, dated the same, holding both bank transactions.');
    expect(two[2]).toBe('Each bank transaction moves to the combined entry and stays posted; neither returns to For review.');
    expect(m.addsText(ids, '2026-09-12', 9, false)[1]).toBe('This combined entry, dated the same, holding the nine bank transactions.');
    expect(m.addsText(ids, '2026-09-12', 10, false)[1]).toBe('This combined entry, dated the same, holding the 10 bank transactions.');
  });
  it('addsText at $0.00 adds "It adds up to $0.00, and that is allowed."; the charge-and-refund text is gone  [red if: the old wording is kept]', () => {
    const z = m.addsText(['JE-000243', 'JE-000244'], '2026-09-12', 2, true);
    expect(z[1]).toBe('This combined entry, dated the same, holding both bank transactions. It adds up to $0.00, and that is allowed.');
    expect(z.join(' ')).not.toMatch(/refund/);
  });
  it('ZERO_NOTE is #combine-zero\'s note  [red if: the drawn words differ]', () => {
    expect(m.ZERO_NOTE).toBe('These bank transactions add up to $0.00, so the combined entry needs no line of yours: its bank lines balance each other. Add a line only to record something more.');
  });
  it('combineBody: exactly {entryIds (oldest first), description, lines}; no bank field  [red if: a bank line, date or amount is sent, or ids in selection order]', () => {
    const lines = [{ accountId: 'coffee', side: 'debit' as const, amount: '12.25', memo: null }];
    const b = m.combineBody(m.originalsOf([A, B]), 'Coffee', lines);
    expect(Object.keys(b).sort()).toEqual(['description', 'entryIds', 'lines']);
    expect(b).toEqual({ entryIds: ['e240', 'e241'], description: 'Coffee', lines });
    expect(m.combineBody(m.originalsOf([A, B]), 'Coffee', []).lines, 'a $0.00 combine sends no line').toEqual([]);
  });
});

describe('combineRefusal: DESIGN § Combining entries, Refusals (@ f737dba7)', () => {
  const ctx = { bankCount: 3, account: (line: number) => (line === 2 ? '7260 Restaurants' : '7265 Coffee shops') };
  const of = (a: Record<string, unknown>) => m.combineRefusal({ status: 0, code: null, ...a } as never, ctx as never);
  const GENERIC = 'This couldn’t be saved, so nothing changed. Close and select the entries again to see them as they are now.';
  it('no answer: "No answer." with the drawn text; fields stay  [red if: Correct entry\'s or Ungroup\'s words]', () => {
    expect(of({ status: 0 })).toMatchObject({ lead: 'No answer.', text: 'The server didn’t answer, so we can’t tell whether the entries were combined. Check them on Posted before you try again.', unknown: true, closeOnly: false });
  });
  it('409 already_corrected names who, which and when; without at, the "has already been changed" form; close only, reloads  [red if: the bare 409 names someone, or the dialog stays live]', () => {
    const named = of({ status: 409, code: 'already_corrected', journalNumber: '241', by: { kind: 'member', name: 'Alex Rivera' }, at: '2026-09-15T21:52:00.000Z' });
    expect(named).toMatchObject({ lead: 'Not saved.', closeOnly: true, reloads: true });
    expect(named.text).toMatch(/^Alex Rivera changed JE-000241 at .+ \(corrected, ungrouped or combined it\), so these entries can’t be combined now\. Close to see the entries as they are now\.$/);
    expect(of({ status: 409, code: 'already_corrected', journalNumber: '241' })).toMatchObject({ lead: 'Not saved.', closeOnly: true, reloads: true,
      text: 'JE-000241 has already been changed, so these entries can’t be combined now. Close to see the entries as they are now.' });
  });
  it('the generic error for 400, 403, 404, 409 import_check, 413 and 422 combine_entries: close only, reloads, byte-identical  [red if: combine_entries gets its own words (SC8), or one case stays live]', () => {
    const cases = [{ status: 400, code: 'invalid' }, { status: 403, code: 'forbidden' }, { status: 404, code: 'not_found' }, { status: 409, code: 'import_check' }, { status: 413, code: 'too_large' }, { status: 422, code: 'combine_entries' }];
    for (const c of cases) expect(of(c), `${c.status} ${c.code}`).toMatchObject({ lead: 'Not saved.', text: GENERIC, closeOnly: true, reloads: true });
  });
  it('429: live, cooling, the ungroup text with "combine"  [red if: closes the dialog]', () => {
    const r = of({ status: 429, code: 'rate_limited' });
    expect(r).toMatchObject({ lead: 'Not saved.', closeOnly: false, cool: true });
  });
  it('422 inactive_account and not_postable: the line is bankCount + the 1-based body line, named; fields stay  [red if: the body line is shown unshifted, or 0-based]', () => {
    const r = of({ status: 422, code: 'inactive_account', line: 2 });
    expect(r).toMatchObject({ lead: 'Not saved.', closeOnly: false, line: 5 });
    expect(r.text).toBe('Line 5’s category, 7260 Restaurants, was made inactive after you opened this, so nothing changed. Choose another category and post again.');
    expect(r.lineHelp).toBe('Inactive: 7260 Restaurants takes no new entries. Choose another category.');
    const n = of({ status: 422, code: 'not_postable', line: 2 });
    expect(n).toMatchObject({ closeOnly: false, line: 5, lineHelp: 'This category no longer takes entries. Choose another category.' });
    expect(n.text).toMatch(/^Line 5’s category, 7260 Restaurants, can no longer take entries/);
  });
  it('422 unbalanced and anything unknown: live, never close-only  [red if: an unexpected answer closes the dialog]', () => {
    expect(of({ status: 422, code: 'unbalanced' }).closeOnly).toBe(false);
    expect(of({ status: 500, code: 'internal' }).closeOnly).toBe(false);
  });
});

describe('the trail (ruling §3.3)', () => {
  const t = (jn: string, depth: number | undefined, role = 'original') => ({ entryId: `e${jn}`, journalNumber: jn, depth, role }) as never; // ManualTrailEntry.role
  it('depthOne keeps depth 1 and a depth-less entry; wasCombined needs two or more depth-1 originals  [red if: depth 2 shown as an original, or a correction read as a combine]', () => {
    const trail = [t('240', 1), t('230', 2), t('241', undefined)];
    expect(m.depthOne(trail).map((e: { journalNumber: string }) => e.journalNumber)).toEqual(['240', '241']);
    expect(m.wasCombined(trail)).toBe(true);
    expect(m.wasCombined([t('240', 1), t('230', 2)])).toBe(false);
    expect(m.wasCombined([t('240', 1), t('250', 1, 'reversal')]), 'a reversal is not a second original').toBe(false);
  });
});
