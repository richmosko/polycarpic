// POLY-209 ruling §5: the grouped picker's places (POLY-262 K4 retired the grouped lines, `entries` and `startOpen`; the tree is in picker-tree.test.ts) (DESIGN § Chart templates, "The picker, grouped"; chart-templates.html #picker, #picker-search).
import { describe, expect, it } from 'vitest';
import { EXPENSES_CAP, flatPath, isGrouped, placeByPath, placeIn, type Groupable } from './picker';

const ROWS = [
  { id: 'a', parentId: null, number: '1000', name: 'Assets' },
  { id: 'cash', parentId: 'a', number: '1100', name: 'Cash and cash equivalents' },
  { id: 'l', parentId: null, number: '2000', name: 'Liabilities' },
  { id: 'e', parentId: null, number: '3000', name: 'Equity' },
  { id: 'g', parentId: null, number: '5000', name: 'Investment and income-producing expenses' },
  { id: 'fid', parentId: 'g', number: '5200', name: 'Fiduciary fees' },
  { id: 'tr', parentId: 'fid', number: '5205', name: 'Trustee fees' },
  { id: 'co', parentId: 'fid', number: '5210', name: 'Co-trustee and special trustee fees' },
  { id: 'adv', parentId: 'g', number: '5100', name: 'Investment advisory fees' },
];
const ITEMS: Groupable[] = ROWS.map((r) => ({ id: r.id, number: r.number, name: r.name, ...placeIn(ROWS, r) }));

describe('the grouped picker', () => {
  it('depth: the root -1, directly under it 0, one further 1', () => {
    expect(ITEMS.map((i) => [i.number, i.depth])).toContainEqual(['5000', -1]);
    expect(ITEMS.find((i) => i.id === 'fid')!.depth).toBe(0);
    expect(ITEMS.find((i) => i.id === 'tr')!.depth).toBe(1);
  });
  it('a list without group data stays flat (isGrouped false)', () => {
    expect(isGrouped(ITEMS)).toBe(true);
    expect(isGrouped([{ id: 'x', number: '1', name: 'x' }])).toBe(false);
  });
  it('the server’s picker data gives the same place as the chart’s rows', () => {
    const p = placeByPath({ groupNumber: '5000', groupName: 'Investment and income-producing expenses', depth: 2, path: 'Investment and income-producing expenses › Fiduciary fees › Trustee fees' });
    expect(p.depth).toBe(1);
    expect(flatPath({ id: 'tr', number: '5205', name: 'Trustee fees', ...p })).toBe('Investment and income-producing expenses › Fiduciary fees'); // POLY-262 layout B: a path names no number
  });
  it("a group's root row has no path in the flat list", () => expect(flatPath({ number: '2000', group: { number: '2000', name: 'Liabilities' }, depth: -1, trail: '' } as never)).toBe(''));
});

// POLY-243: five top levels. The headers stay at the tax groups; "Expenses" is a caption above the three, never a header, a line of the keyboard
// order or a path's first step (DESIGN "The picker, grouped"; chart-templates.html #picker). Group numbers and names are the data's.
describe('the grouped picker under five top levels', () => {
  const FIVE = [
    { id: 'eq', parentId: null, number: '3000', name: 'Equity', group: null },
    { id: 'obe', parentId: 'eq', number: '3100', name: 'Opening Balance Equity', group: null },
    { id: 'inc', parentId: null, number: '4000', name: 'Income', group: 'income' },
    { id: 'int', parentId: 'inc', number: '4400', name: 'Interest', group: 'income' },
    { id: 'exp', parentId: null, number: '5000', name: 'Expenses', group: null },
    { id: 'inv', parentId: 'exp', number: '5010', name: 'Operating expenses', group: 'investment_expense' },
    { id: 'fid', parentId: 'inv', number: '5200', name: 'Fiduciary fees', group: 'investment_expense' },
    { id: 'tr', parentId: 'fid', number: '5205', name: 'Trustee fees', group: 'investment_expense' },
    { id: 'ded', parentId: 'exp', number: '6000', name: 'Deductible contributions', group: 'deductible_expense' },
    { id: 'gift', parentId: 'ded', number: '6050', name: 'Charitable donations', group: 'deductible_expense' },
    { id: 'liv', parentId: 'exp', number: '7000', name: 'Non-deductible expenses', group: 'living_expense' },
    { id: 'rent', parentId: 'liv', number: '7100', name: 'Rent', group: 'living_expense' },
    { id: 'food', parentId: 'liv', number: '7200', name: 'Groceries', group: 'living_expense' },
    { id: 'car', parentId: 'liv', number: '7300', name: 'Car', group: 'living_expense' },
    { id: 'fun', parentId: 'liv', number: '7400', name: 'Entertainment', group: 'living_expense' },
  ];
  const offered = FIVE.filter((r) => !['eq', 'inc', 'exp', 'inv', 'ded', 'liv'].includes(r.id));
  const items: Groupable[] = offered.map((r) => ({ id: r.id, number: r.number, name: r.name, ...placeIn(FIVE, r) }));

  it('a category’s group is its tax group with its stored number and name, its depth counted from the group  [red if: every expense falls under one Expenses header]', () => {
    const tr = items.find((i) => i.id === 'tr')!;
    expect(tr.group).toEqual({ number: '5010', name: 'Operating expenses', cap: 'Expenses' });
    expect([tr.depth, tr.trail]).toEqual([1, 'Fiduciary fees']);
    expect(items.find((i) => i.id === 'int')!.group).toEqual({ number: '4000', name: 'Income' });
  });
  it('a server read’s expense account gets the same group and the caption; a balance-sheet or income one gets no caption', () => {
    const p = placeByPath({ groupNumber: '5010', groupName: 'Investment expenses', depth: 2, path: 'Investment expenses › Fiduciary fees › Trustee fees', class: 'expense' });
    expect(p).toMatchObject({ group: { number: '5010', name: 'Investment expenses', cap: EXPENSES_CAP }, depth: 1, trail: 'Fiduciary fees' }); // POLY-262 adds parentId
    expect(placeByPath({ groupNumber: '4000', groupName: 'Income', depth: 1, path: 'Income › Interest', class: 'income' }).group).toEqual({ number: '4000', name: 'Income' });
  });
});
