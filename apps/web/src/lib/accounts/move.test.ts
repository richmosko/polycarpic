import { describe, expect, it, vi } from 'vitest';
import type { CategoryAccount } from './types';
import { moveTargets, type ChartRow } from '@poly/ledger/chart';
import { changedRows, chartOrder, homeOf, menuBlock, movesWith, numberWidth, placesFor, previewMove, saveMove, treeOf } from './move';
import { listOf } from './view';
import { ACCT_COPY } from './copy';
import { allocationNotice, previewRefusal, saveAgain, saveRefusal } from './copy-move';

const acct = (o: Partial<CategoryAccount> & { id: string; number: string }): CategoryAccount => ({
  name: o.id,
  parentId: null,
  depth: 0,
  class: 'asset',
  taxTag: null,
  natureClass: null,
  custodial: null,
  postable: true,
  group: '',
  inactive: false,
  add: null,
  canRename: true,
  canDeactivate: false,
  canReactivate: false,
  canRemove: false,
  normalSide: 'debit',
  contra: false,
  contraLock: null,
  canEnter: false,
  canOpen: false,
  canAdjust: false,
  feedRanges: [],
  canMove: true,
  systemKey: null,
  balance: '0.00', // POLY-206 (merge): type-only
  total: '0.00',
  opening: null,
  ...o,
});

const chart = [
  acct({ id: 'assets', number: '1000', name: 'Assets', canMove: false }),
  acct({ id: 'art', number: '1000-003', name: 'Art', parentId: 'assets' }),
  acct({ id: 'paint', number: '1000-003-001', name: 'Paintings', parentId: 'art' }),
  acct({ id: 'oil', number: '1000-003-001-001', name: 'Oil', parentId: 'paint' }),
  acct({ id: 'watch', number: '1000-003-002', name: 'Watches', parentId: 'art' }),
  acct({ id: 'cash', number: '1100', name: 'Cash and cash equivalents', parentId: 'assets', canMove: false }),
  acct({ id: 'bank', number: '1100-001', name: 'Bank Y checking', parentId: 'cash', canMove: false, custodial: { id: 'c1', name: 'Primary', institution: 'Bank Y', accountType: 'checking', numberLast4: '1234' } }),
  acct({ id: 'transit', number: '1500', name: 'Cash in Transit', parentId: 'assets', canMove: false }),
  acct({ id: 'equity', number: '3000', name: 'Equity', class: 'equity', canMove: false }),
  acct({ id: 'draws', number: '3000-001', name: 'Owner draws', class: 'equity', parentId: 'equity' }),
  acct({ id: 'obe', number: '3100', name: 'Opening Balance Equity', class: 'equity', parentId: 'equity', canMove: false }),
];

describe('movesWith', () => {
  it('counts the accounts under it and their levels', () => {
    expect(movesWith(chart, 'oil')).toEqual({ count: 0, levels: 0, text: 'Nothing: no accounts sit under it' });
    expect(movesWith(chart, 'paint').text).toBe('1 account');
    expect(movesWith(chart, 'art')).toEqual({ count: 3, levels: 2, text: '3 accounts in two levels' });
  });
});

describe('menuBlock', () => {
  it('is null while a place is offered', () => {
    expect(menuBlock(chart, chart[1]!, { offered: ['cash'], left: [] })).toBeNull();
  });
  it('names the kept places of its own class when nothing is offered', () => {
    const b = menuBlock(chart, chart[9]!, { offered: [], left: [{ id: 'equity', reason: 'same_parent' }, { id: 'obe', reason: 'kept' }, { id: 'transit', reason: 'kept' }] });
    expect(b).toEqual({ kind: 'nowhere', text: 'There’s nowhere else for it in Equity: Opening Balance Equity is kept by the books. Add an account there to move it under.' });
  });
  it('refuses over 500 accounts before it looks for a place', () => {
    const many = [acct({ id: 'top', number: '1000-009', parentId: 'assets' }), ...Array.from({ length: 500 }, (_, i) => acct({ id: `k${i}`, number: `1000-009-${i}`, parentId: 'top' }))];
    expect(menuBlock([...chart, ...many], many[0]!, null)).toEqual({ kind: 'too_many', text: 'It has 500 accounts under it, and one move takes at most 500. Move some of them elsewhere first.' });
    // 499 under it and itself: 500 accounts move, which is allowed.
    expect(menuBlock([...chart, ...many.slice(0, 500)], many[0]!, null)).toBeNull();
  });
});

describe('placesFor', () => {
  it('offers the targets with the class itself first and dims the rest with their reasons, the account first', () => {
    const p = placesFor(chart, chart[1]!, { offered: ['assets', 'cash'], left: [{ id: 'paint', reason: 'cycle' }, { id: 'bank', reason: 'custodial' }, { id: 'transit', reason: 'kept' }, { id: 'draws', reason: 'wrong_class' }] }, new Map([['transit', 'cash_in_transit']]));
    expect(p.offered.map((o) => [o.number, o.own])).toEqual([['1000', 'The class itself'], ['1100', undefined]]);
    expect(p.left.map((l) => [l.number, l.why])).toEqual([
      ['1000-003', 'The account you’re moving.'],
      ['1000-003-001', 'Under the account you’re moving. An account can’t go under itself or one of its own accounts.'],
      ['1100-001', 'A bank account: what sits under it comes from its bank, so nothing is moved under it.'],
      ['1500', 'Kept by the books for money between two accounts, so nothing goes under it.'],
      ['3000-001', 'An equity account. An asset stays in Assets.'],
    ]);
  });
  it('names the clashing account for a duplicate', () => {
    const c = [...chart, acct({ id: 'dup', number: '1100-002', name: 'ART', parentId: 'cash' })];
    const p = placesFor(c, chart[1]!, { offered: [], left: [{ id: 'cash', reason: 'duplicate' }] }, new Map());
    expect(p.left[1]!.why).toBe('Already has an account named ART (1100-002). Rename one of them first, or choose another place.');
  });
});

describe('treeOf', () => {
  it('gives moveTargets the stored system key that listOf keeps beside its own', () => {
    const wire = chart.map(({ group, ...a }) => ({ ...a, group: group === '' ? null : group, systemKey: a.id === 'transit' ? 'cash_in_transit' : null }) as ChartRow);
    const t = moveTargets(treeOf({ ...listOf({ accounts: wire, tags: [], canEdit: true, pageCustodialTypes: [], asOf: '2026-12-16', period: { from: '2026-01-01', to: '2026-12-16' }, equity: { retainedEarnings: '0.00', netIncome: '0.00' } }) }), 'art');
    expect(t.left).toContainEqual({ id: 'transit', reason: 'kept' });
    expect(t.offered).not.toContain('transit');
  });
});

describe('chartOrder', () => {
  it('lists the plan’s rows by their new numbers, each parent above its own', () => {
    const r = (id: string, depth: number, to: string) => ({ id, name: id, depth, from: '', to });
    const plan = [r('art', 0, '1400-001'), r('paint', 1, '1400-001-001'), r('watch', 1, '1400-001-002'), r('oil', 2, '1400-001-001-001')];
    expect(chartOrder(plan).map((x) => x.id)).toEqual(['art', 'paint', 'oil', 'watch']);
  });
});

describe('changedRows', () => {
  it('marks the rows whose new number moved', () => {
    const a = [{ id: 'x', name: 'x', depth: 0, from: '7470', to: '7116' }];
    expect([...changedRows(a, [{ ...a[0]!, to: '7117' }])]).toEqual(['x']);
    expect(changedRows(a, a).size).toBe(0);
  });
});

describe('numberWidth', () => {
  it('widens only when a number is deeper than one suffix, to its longest, at most 20', () => {
    expect(numberWidth([{ number: '1000' }, { number: '1000-003' }])).toBeNull();
    expect(numberWidth([{ number: '1000-003-001-001' }])).toBe(16);
    expect(numberWidth([{ number: '1000-001-001-001-001' }, { number: '1' }])).toBe(20);
  });
});

describe('allocationNotice', () => {
  it('has a lead for between, into and out, and the hand-entry line under securities', () => {
    expect(allocationNotice({ from: 'marketable', to: 'alternative' }, 'Gold coins', 0).lead).toBe('Allocation will count Gold coins as Alternative investment assets instead of Marketable securities, for past dates too.');
    expect(allocationNotice({ from: null, to: 'alternative' }, 'Art', 20).lead).toBe('Allocation will start counting Art and the 20 accounts under it as Alternative investment assets, for past dates too.');
    expect(allocationNotice({ from: 'marketable', to: null }, 'Gold coins', 0).lead).toBe('Allocation will stop counting Gold coins, for past dates too: it is counted as Marketable securities now.');
    expect(allocationNotice({ from: null, to: 'marketable' }, 'B', 0).rest).toMatch(/Accounts under Marketable securities take no journal entries by hand, so it takes none from now on; the entries it has stay\.$/);
    expect(allocationNotice({ from: null, to: 'cash' }, 'B', 0).rest).not.toMatch(/by hand/);
  });
});

describe('refusal words', () => {
  const c = { name: 'Life insurance', place: '7100 Bills & Utilities', entity: 'Mosko household', treatment: 'Not deductible', group: '7000 Non-deductible living expenses', under: 611, depth: 2, newNumber: '7117' };
  it('keeps move_too_large apart from the rate limit', () => {
    expect(previewRefusal('move_too_large', c).text).toBe('It has 611 accounts under it, and one move takes at most 500. Move some of them elsewhere first.');
    expect(saveRefusal('rate_limited', c).text).toBe('Too many requests in the last minute. Wait a minute, then try again.');
  });
  // DESIGN @ e73be644: the 429 note, whole; a 429 whose body says too_many (the rate limit's code) or move_too_large is still the rate limit.
  it('words a 429 as the spec draws it, apart from move_too_large, whatever the 429\'s body says', async () => {
    const words = ({ lead, text }: { lead: string; text: string }) => `${lead} ${text}`;
    expect(words(saveRefusal('rate_limited', c))).toBe('Not moved. Too many requests in the last minute. Wait a minute, then try again.');
    expect(words(previewRefusal('rate_limited', c))).toBe('Not moved. Too many requests in the last minute. Wait a minute, then try again.');
    expect(words(previewRefusal('move_too_large', c))).not.toContain('Too many requests');
    const at429 = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 429 }));
    for (const code of ['too_many', 'move_too_large']) {
      expect(await previewMove('e', 'a', 'p', at429({ code }) as unknown as typeof fetch)).toEqual({ ok: false, code: 'rate_limited' });
    }
  });
  it('words the preview and Save of one code apart, and falls back to Save for the rest', () => {
    expect(previewRefusal('too_deep', c)).toEqual({ lead: 'Can’t go here: too deep.', text: 'Life insurance has two levels of accounts under it, so here the lowest would need a number longer than the chart allows. Choose a place higher up.' });
    expect(previewRefusal('not_found', c)).toEqual(saveRefusal('not_found', c));
    expect(saveRefusal('preview_stale', c).text).toBe('The chart changed after this opened, so Life insurance would now be 7117. Check the new number below and choose Move account again.');
    expect(saveRefusal('something_new', c).text).toBe('Something went wrong on our side, and nothing changed. Close and try again.');
  });
  it('offers Move again only after a stale preview, a busy chart or the rate limit', () => {
    expect(['preview_stale', 'busy', 'rate_limited', 'duplicate', 'not_found', 'no_answer'].map(saveAgain)).toEqual([true, true, true, false, false, false]);
  });
});

describe('the calls', () => {
  const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
  it('reads a 429 as the rate limit whatever its body, and a 422 by its code', async () => {
    expect(await previewMove('e', 'a', 'p', answer(429, { code: 'too_many' }) as unknown as typeof fetch)).toEqual({ ok: false, code: 'rate_limited' });
    expect(await previewMove('e', 'a', 'p', answer(422, { code: 'move_too_large' }) as unknown as typeof fetch)).toEqual({ ok: false, code: 'move_too_large' });
  });
  it('sends the place and the expect list, and reads no answer as no_answer', async () => {
    const f = answer(200, { rows: [] });
    await saveMove('e 1', 'a', 'p', ['7116'], f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledWith('/api/v1/entities/e%201/accounts/a/move', expect.objectContaining({ method: 'POST', body: JSON.stringify({ parentId: 'p', expect: ['7116'] }) }));
    const down = vi.fn(async () => {
      throw new TypeError('offline');
    });
    expect(await saveMove('e', 'a', 'p', ['1'], down as unknown as typeof fetch)).toEqual({ ok: false, code: 'no_answer' });
  });
});

describe('reserved_name words', () => {
  it('names the reserved name by the shared key, and says "That name" when it cannot tell', () => {
    expect(ACCT_COPY.nameReserved('  RETAINED\u00a0 earnings')).toBe('Retained earnings is worked out from the books, so no account can have that name. Choose another name.');
    expect(ACCT_COPY.nameReserved('Net\u200b income')).toBe('Net income is worked out from the books, so no account can have that name. Choose another name.');
    expect(ACCT_COPY.nameReserved('Owner draws')).toBe('That name is worked out from the books, so no account can have it. Choose another name.');
  });
});

// POLY-243: a category's home is its tax group, never Expenses above it; "In another group … belongs to <n>" reads the group's stored number.
describe('homeOf under five top levels', () => {
  const five = [
    acct({ id: 'exp', number: '5000', name: 'Expenses', class: 'expense', canRename: false, canMove: false }),
    acct({ id: 'inv', number: '5010', name: 'Investment expenses', class: 'expense', parentId: 'exp', group: 'investment_expense', isGroup: true, canRename: false, canMove: false }),
    acct({ id: 'fid', number: '5200', name: 'Fiduciary fees', class: 'expense', parentId: 'inv', group: 'investment_expense', taxTag: 'investment_expense' }),
    acct({ id: 'tr', number: '5205', name: 'Trustee fees', class: 'expense', parentId: 'fid', group: 'investment_expense', taxTag: 'investment_expense' }),
    acct({ id: 'liv', number: '7000', name: 'Non-deductible expenses', class: 'expense', parentId: 'exp', group: 'living_expense', isGroup: true, canRename: false, canMove: false }),
  ];
  it('is the group for a category at any depth, and the group itself for a group  [red if: it is 5000 Expenses]', () => {
    expect(homeOf(five, five[3]!).number).toBe('5010');
    expect(homeOf(five, five[2]!).number).toBe('5010');
    expect(homeOf(five, five[1]!).number).toBe('5010');
  });
  it('a dimmed place in another group names that group’s stored number; a group reads "The group itself"', () => {
    const p = placesFor(five, five[2]!, { offered: ['inv'], left: [{ id: 'liv', reason: 'bad_tag' }] }, new Map());
    expect(p.left.find((x) => x.id === 'liv')?.why).toContain('belongs to 5010.');
    expect(p.offered[0]).toMatchObject({ number: '5010', own: 'The group itself', group: { number: '5010', name: 'Investment expenses', cap: 'Expenses' }, depth: -1 });
  });
  it('Expenses, left out as kept, says what it holds  [red if: it reads "their own entries"]', () => {
    const exp = { ...five[0]!, storedKey: 'expenses' };
    const p = placesFor([exp, ...five.slice(1)], five[2]!, { offered: [], left: [{ id: 'exp', reason: 'kept' }] }, new Map());
    expect(p.left.find((x) => x.id === 'exp')?.why).toBe('Kept by the books for the three expense groups, so nothing goes under it directly.');
  });
});
