import { describe, expect, it } from 'vitest';
import { countsFor, heldTypes, isBare, listOf, marked, matchSpans, menuReasons, nameFault, pathOf, rowsOf, searchAccounts, startingTag, tagsFor, underCandidates } from './view';
import type { CategoryAccount, CategoryList, ChartRow } from './types';

const acct = (o: Partial<CategoryAccount> & { id: string; number: string }): CategoryAccount => ({
  name: o.id,
  balance: '0.00',
  total: '0.00',
  parentId: null,
  depth: 0,
  class: 'expense',
  taxTag: null,
  natureClass: null,
  custodial: null,
  postable: true,
  group: 'living_expense',
  inactive: false,
  add: null,
  canRename: true,
  canDeactivate: false,
  canReactivate: false,
  canRemove: false,
  normalSide: 'debit',
  contra: false, // POLY-215: type-only fixture change (ChartRow gains contra, contraLock)
  contraLock: null,
  canEnter: false,
  canOpen: false,
  canAdjust: false,
  feedRanges: [],
  canMove: false, // POLY-212
  systemKey: null,
  opening: null,
  ...o,
});

const list: CategoryList = {
  accounts: [
    acct({ id: 'g7', number: '7000', isGroup: true, postable: false }),
    acct({ id: 'c7250', number: '7250', parentId: 'g7', taxTag: 'not_deductible' }),
    acct({ id: 'c7255', number: '7255', parentId: 'c7250', taxTag: 'not_deductible' }),
    acct({ id: 'c7250s', number: '7250-001', parentId: 'c7250', taxTag: 'not_deductible' }),
    acct({ id: 'c7300', number: '7300', parentId: 'g7', taxTag: 'not_deductible' }),
  ],
  tags: [
    { code: 'not_deductible', chartGroup: 'living_expense' },
    { code: 'charitable', chartGroup: 'deductible_expense' },
    { code: 'medical', chartGroup: 'deductible_expense' },
  ],
  pageCustodialTypes: [],
};

describe('rowsOf', () => {
  it('sorts by number text, a suffix directly after its parent, and gives each row its depth below its root', () => {
    expect(rowsOf(list).map((r) => [r.number, r.depth])).toEqual([['7000', 0], ['7250', 0], ['7250-001', 1], ['7255', 1], ['7300', 0]]);
  });
});

describe('tags', () => {
  it("offers only the group's treatments", () => {
    expect(tagsFor(list.tags, 'deductible_expense').map((t) => t.code)).toEqual(['charitable', 'medical']);
  });
  it("starts on the only treatment of a group, or the parent's, else none", () => {
    expect(startingTag(acct({ id: 'g', number: '7000', group: 'living_expense' }), list.tags)).toBe('not_deductible');
    expect(startingTag(acct({ id: 'p', number: '6050', group: 'deductible_expense', taxTag: 'medical' }), list.tags)).toBe('medical');
    expect(startingTag(acct({ id: 'g6', number: '6000', group: 'deductible_expense' }), list.tags)).toBeNull();
  });
});

describe('nameFault', () => {
  it('refuses empty, over 120, and hidden characters; accepts ordinary text', () => {
    expect(nameFault('  ')).toBe('empty');
    expect(nameFault('x'.repeat(121))).toBe('long');
    expect(nameFault('x'.repeat(120))).toBeNull();
    expect(nameFault('a\u202Eb')).toBe('chars');
    expect(nameFault('a\u0007b')).toBe('chars');
    expect(nameFault('Food, Dining, & Alcohol')).toBeNull();
  });
});

describe('searchAccounts', () => {
  const items = [{ number: '7255', name: 'Groceries' }, { number: '7100', name: 'Dining out' }, { number: '7260', name: 'Grocery delivery' }];
  it('matches any word of the name, keeps number order', () => {
    expect(searchAccounts(items, 'gro').map((i) => i.number)).toEqual(['7255', '7260']);
    expect(searchAccounts(items, 'out').map((i) => i.number)).toEqual(['7100']);
    expect(searchAccounts(items, '').length).toBe(3);
    expect(searchAccounts(items, 'zzz')).toEqual([]);
  });
  // POLY-209 (DESIGN § Chart templates @ f0bd8d48): one matcher for Find and every picker; words split at spaces and hyphens.
  it('a word after a hyphen starts a word; a match inside a word does not count  [red if: "trustee" misses Co-trustee, or "boat" finds Sailboat]', () => {
    const t = [{ number: '5210', name: 'Co-trustee fees' }, { number: '1000-001', name: 'Sailboat' }];
    expect(searchAccounts(t, 'trustee').map((i) => i.number)).toEqual(['5210']);
    expect(searchAccounts(t, 'boat')).toEqual([]);
    expect(searchAccounts(t, '1000').map((i) => i.number)).toEqual(['1000-001']);
  });
  it('marks each matched word start; a number match marks nothing', () => {
    expect(matchSpans({ number: '5210', name: 'Co-trustee fees' }, 'TRUSTEE fe')).toEqual([[3, 10], [11, 13]]);
    expect(matchSpans({ number: '5210', name: 'Co-trustee fees' }, '52')).toEqual([]);
    expect(marked('Co-trustee fees', [[3, 10]])).toEqual([{ text: 'Co-', hit: false }, { text: 'trustee', hit: true }, { text: ' fees', hit: false }]);
    expect(marked('Rent', null)).toEqual([{ text: 'Rent', hit: false }]);
  });
});

describe('listOf', () => {
  const row = (o: Partial<ChartRow> & { id: string; number: string }): ChartRow => ({
    name: o.id,
    balance: '0.00',
    total: '0.00',
    parentId: null,
    depth: 0,
    class: 'expense',
    group: null,
    taxTag: null,
    natureClass: null,
    custodial: null,
    postable: false,
    inactive: false,
    add: null,
    canRename: false,
    canDeactivate: false,
    canReactivate: false,
    canRemove: false,
    normalSide: 'debit',
    contra: false, // POLY-215: type-only fixture change
    contraLock: null,
    canEnter: false,
    canOpen: false,
    canAdjust: false,
    feedRanges: [],
    canMove: false, // POLY-212
    systemKey: null,
    opening: null,
    ...o,
  });
  it('marks the four group roots, the lot-sale gains, the legacy bucket, and leaves the other classes as plain read-only rows', () => {
    const l = listOf({
      accounts: [
        row({ id: 'r1', number: '1000', class: 'asset' }),
        row({ id: 'a1', number: '1100-001', class: 'asset', parentId: 'r1', depth: 1, custodial: { id: 'c', name: 'Primary Checking', institution: 'Bank Y', accountType: 'checking', numberLast4: null } }),
        row({ id: 'r4', number: '4000', class: 'income' }),
        row({ id: 'g', number: '4100', class: 'income', parentId: 'r4', group: 'income', taxTag: 'st_gain' }),
        row({ id: 'r7', number: '7000' }),
        row({ id: 'f', number: '7250', parentId: 'r7', group: 'living_expense', taxTag: 'not_deductible', canRename: true, postable: true }),
        row({ id: 'l', number: '7990', parentId: 'r7', group: 'living_expense' }),
      ],
      tags: [],
      canEdit: true,
      pageCustodialTypes: [],
      asOf: '2026-09-30',
      period: { from: '2026-09-01', to: '2026-09-30' },
      equity: { retainedEarnings: '0.00', netIncome: '0.00' },
    });
    expect(l.accounts.map((a) => [a.number, a.isGroup ?? false, a.systemKey ?? null])).toEqual([
      ['1000', false, null],
      ['1100-001', false, null],
      ['4000', true, null],
      ['4100', false, 'gain'],
      ['7000', true, null],
      ['7250', false, null],
      ['7990', false, 'legacy_expenses'],
    ]);
    expect(l.accounts.find((a) => a.number === '1100-001')?.group).toBe('');
    expect(rowsOf(l).map((r) => r.depth)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('isBare', () => {
  const groups = [acct({ id: 'g7', number: '7000', isGroup: true, postable: false })];
  const none = { accounts: groups, tags: [], pageCustodialTypes: [] } satisfies CategoryList;
  it('is true for the groups alone and when only system rows sit under them', () => {
    expect(isBare(none)).toBe(true);
    const gain = acct({ id: 'g41', number: '4100', parentId: 'g7', systemKey: 'gain', group: 'income', canRename: false });
    expect(isBare({ ...none, accounts: [...groups, gain] })).toBe(true);
  });
  it('is false once any category exists', () => {
    const cat = acct({ id: 'c7250', number: '7250', parentId: 'g7', taxTag: 'not_deductible' });
    expect(isBare({ ...none, accounts: [...groups, cat] })).toBe(false);
  });
});

describe('the add flow and the menu', () => {
  const ledgerAdd = { ledger: true, custodialTypes: [], preselect: 'ledger' as const };
  const l: CategoryList = {
    accounts: [
      acct({ id: 'a', number: '1000', name: 'Assets', class: 'asset', group: '', add: { ledger: true, custodialTypes: ['checking', 'brokerage'], preselect: 'ledger' }, canRename: false }),
      acct({ id: 'c', number: '1100', name: 'Cash', class: 'asset', parentId: 'a', group: '', natureClass: 'cash', add: { ledger: true, custodialTypes: ['checking'], preselect: 'custodial' }, canRename: false }),
      acct({ id: 'k', number: '1100-001', name: 'Safe', class: 'asset', parentId: 'c', group: '', natureClass: 'cash', add: ledgerAdd, canRename: true, canRemove: true }),
      acct({ id: 'u', number: '1100-002', name: 'Bank Y', class: 'asset', parentId: 'c', group: '', add: null, canRename: false, custodial: { id: 'x', name: 'Bank Y', institution: 'Y', accountType: 'checking', numberLast4: null } }),
      acct({ id: 'b', number: '1000-001', name: 'Boat', class: 'asset', parentId: 'a', group: '', add: ledgerAdd, canRename: true, inactive: true }),
    ],
    tags: [],
    pageCustodialTypes: ['checking', 'savings'],
  };
  const row = (id: string) => l.accounts.find((a) => a.id === id)!;
  it('the Under picker lists the rows the server says can hold another  [red if: a custodial sub-account is offered]', () => {
    expect(underCandidates(l).map((a) => a.number)).toEqual(['1000', '1100', '1100-001', '1000-001']);
  });
  it('the held-at question is asked where a custodial type is offered, and the page offers its own list', () => {
    expect(heldTypes(l, row('c'))).toEqual(['checking']);
    expect(heldTypes(l, row('k'))).toEqual([]);
    expect(heldTypes(l, null)).toEqual(['checking', 'savings']);
  });
  it('a path is the names above the account, joined by ›', () => {
    expect(pathOf(l, row('k'))).toBe('Assets › Cash');
    expect(pathOf(l, row('a'))).toBe('');
  });
  it('the counts line follows the class and place', () => {
    expect(countsFor(row('c'))).toEqual({ kind: 'allocation', nature: 'cash' });
    expect(countsFor(row('a'))).toEqual({ kind: 'outside' });
    expect(countsFor(acct({ id: 'z', number: '2000', class: 'liability' }))).toEqual({ kind: 'liability' });
    expect(countsFor(acct({ id: 'z', number: '3000', class: 'equity' }))).toEqual({ kind: 'equity' });
    expect(countsFor(row('k'))).toEqual({ kind: 'allocation', nature: 'cash' });
    expect(countsFor(acct({ id: 'z', number: '7000' }))).toBeNull();
  });
  it('menu reasons come from the rows under an account  [red if: the wrong reason is shown]', () => {
    expect(menuReasons(l, row('k'))).toEqual({ remove: null, inactive: 'inactiveBalance', active: null });
    expect(menuReasons(l, row('b'))).toEqual({ remove: 'removeUsedInactive', inactive: null, active: null });
    expect(menuReasons({ ...l, accounts: [...l.accounts, acct({ id: 'q', number: '1100-001-001', parentId: 'k', class: 'asset', group: '' })] }, row('k'))).toEqual({ remove: null, inactive: 'inactiveChildren', active: null });
  });
  it('Make active under an inactive account gives its reason (POLY-190 C9)  [red if: the reason is missing, or shown under an active parent]', () => {
    const under = acct({ id: 'bb', number: '1000-001-001', name: 'Dinghy', class: 'asset', parentId: 'b', group: '', canRename: true, inactive: true, canReactivate: false });
    const withChild = { ...l, accounts: [...l.accounts, under] };
    expect(menuReasons(withChild, under).active).toBe('activeParent');
    expect(menuReasons(l, { ...row('b'), canReactivate: true }).active).toBe(null);
  });
});
