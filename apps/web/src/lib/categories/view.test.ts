import { describe, expect, it } from 'vitest';
import { listOf, nameFault, rowsOf, searchAccounts, startingTag, tagsFor } from './view';
import type { CategoryAccount, CategoryList } from './types';

const acct = (o: Partial<CategoryAccount> & { id: string; number: string }): CategoryAccount => ({
  name: o.id,
  parentId: null,
  taxTag: null,
  postable: true,
  group: 'living_expense',
  canParent: true,
  canRename: true,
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
};

describe('rowsOf', () => {
  it('sorts by number text, a suffix directly after its parent, and gives each row its depth', () => {
    expect(rowsOf(list).map((r) => [r.number, r.depth])).toEqual([['7000', 0], ['7250', 0], ['7250-001', 1], ['7255', 1], ['7300', 0]]);
  });
});

describe('tags', () => {
  it('offers only the group\'s treatments', () => {
    expect(tagsFor(list.tags, 'deductible_expense').map((t) => t.code)).toEqual(['charitable', 'medical']);
  });
  it('starts on the only treatment of a group, or the parent\'s, else none', () => {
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
    expect(nameFault('a‮b')).toBe('chars');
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
});

describe('listOf', () => {
  it('draws each group root as a shaded row ahead of its accounts and marks the read-only legacy bucket', () => {
    const l = listOf({
      groups: [
        {
          key: 'living_expense',
          id: 'g7',
          number: '7000',
          name: 'Non-deductible living expenses',
          accounts: [
            { id: 'a', number: '7250', name: 'Food', parentId: 'g7', taxTag: 'not_deductible', postable: true, canParent: true, canRename: true, depth: 1 },
            { id: 'l', number: '7990', name: 'Uncategorized expenses', parentId: 'g7', taxTag: null, postable: false, canParent: false, canRename: false, depth: 1 },
          ],
        },
      ],
      tags: [],
      canEdit: true,
    });
    expect(l.accounts.map((a) => [a.number, a.isGroup ?? false, a.systemKey ?? null])).toEqual([['7000', true, null], ['7250', false, null], ['7990', false, 'legacy_expenses']]);
    expect(rowsOf(l).map((r) => r.depth)).toEqual([0, 0, 0]);
  });
});
