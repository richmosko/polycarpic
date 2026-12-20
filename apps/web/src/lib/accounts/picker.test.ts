// POLY-209 ruling §5: the grouped picker's lines (DESIGN § Chart templates, "The picker, grouped"; chart-templates.html #picker, #picker-search).
import { describe, expect, it } from 'vitest';
import { entries, EXPENSES_CAP, flatPath, isGrouped, placeByPath, placeIn, startOpen, UNFOLD_AT_MOST, type Groupable } from './picker';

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
const shape = (xs: ReturnType<typeof entries>) => xs.map((x) => (x.kind === 'sect' ? `sect ${x.count}` : x.kind === 'grp' ? `${x.open ? 'v' : '>'} ${x.group.number} ${x.count}` : `  ${x.item.number}${x.path ? ` [${x.path}]` : ''}`));

describe('the grouped picker', () => {
  it('nothing typed: the balance-sheet line, then a closed header per group with its count  [red if: the list is flat with nothing typed]', () => {
    expect(shape(entries(ITEMS, { query: '', open: new Set(), showBalance: false }))).toEqual(['sect 3', '> 3000 1', '> 5000 5']);
  });
  it('the current value’s group starts open, its accounts in number order  [red if: the chosen account’s group starts closed]', () => {
    const s = startOpen(ITEMS, 'tr');
    expect(s).toEqual({ open: new Set(['5000']), showBalance: false });
    expect(shape(entries(ITEMS, { query: '', ...s }))).toEqual(['sect 3', '> 3000 1', 'v 5000 5', '  5000', '  5100', '  5200', '  5205', '  5210']);
  });
  it(`${UNFOLD_AT_MOST} accounts or fewer open unfolded: no headers, no balance-sheet line, every account in number order with its path (POLY-235 item 2)  [red if: a short list folds]`, () => {
    const eight = ITEMS.filter((i) => i.id !== 'co');
    expect(eight).toHaveLength(UNFOLD_AT_MOST);
    const flat = [
      '  1000',
      '  1100 [1000 Assets]',
      '  2000',
      '  3000',
      '  5000',
      '  5100 [5000 Investment and income-producing expenses]',
      '  5200 [5000 Investment and income-producing expenses]',
      '  5205 [5000 Investment and income-producing expenses › Fiduciary fees]',
    ];
    expect(shape(entries(eight, { query: '', ...startOpen(eight, null) }))).toEqual(flat);
    expect(shape(entries(eight, { query: '', ...startOpen(eight, 'tr') }))).toEqual(flat);
    expect(shape(entries(eight, { query: 'trustee', open: new Set(), showBalance: false }))).toEqual(['  5205 [5000 Investment and income-producing expenses › Fiduciary fees]']);
  });
  it(`${UNFOLD_AT_MOST + 1} accounts keep the fold  [red if: the fold's edge moves]`, () => {
    expect(ITEMS).toHaveLength(UNFOLD_AT_MOST + 1);
    expect(shape(entries(ITEMS, { query: '', ...startOpen(ITEMS, null) }))).toEqual(['sect 3', '> 3000 1', '> 5000 5']);
  });
  it('a value in Assets shows the balance-sheet headers instead of the line', () => {
    const s = startOpen(ITEMS, 'cash');
    expect(shape(entries(ITEMS, { query: '', ...s }))).toEqual(['v 1000 2', '  1000', '  1100', '> 2000 1', '> 3000 1', '> 5000 5']);
  });
  it('typed: one flat list across groups, each with its path from the group  [red if: a path differs from the drawing’s]', () => {
    expect(shape(entries(ITEMS, { query: 'trustee', open: new Set(), showBalance: false }))).toEqual([
      '  5205 [5000 Investment and income-producing expenses › Fiduciary fees]',
      '  5210 [5000 Investment and income-producing expenses › Fiduciary fees]',
    ]);
  });
  it('typed "fiduc": 5200’s own path stops at its group, its name not repeated (spec @ f0bd8d48)', () => {
    expect(shape(entries(ITEMS, { query: 'fiduc', open: new Set(), showBalance: false }))).toEqual(['  5200 [5000 Investment and income-producing expenses]']);
  });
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
    expect(flatPath({ id: 'tr', number: '5205', name: 'Trustee fees', ...p })).toBe('5000 Investment and income-producing expenses › Fiduciary fees');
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
  const lines = (xs: ReturnType<typeof entries>) => xs.map((x) => (x.kind === 'sect' ? `sect ${x.count}` : x.kind === 'grp' ? `${x.cap ? `[${x.cap}] ` : ''}${x.open ? 'v' : '>'} ${x.group.number} ${x.group.name} ${x.count}` : `  ${x.item.number}${x.path ? ` [${x.path}]` : ''}`));

  it('a category’s group is its tax group with its stored number and name, its depth counted from the group  [red if: every expense falls under one Expenses header]', () => {
    const tr = items.find((i) => i.id === 'tr')!;
    expect(tr.group).toEqual({ number: '5010', name: 'Operating expenses', cap: 'Expenses' });
    expect([tr.depth, tr.trail]).toEqual([1, 'Fiduciary fees']);
    expect(items.find((i) => i.id === 'int')!.group).toEqual({ number: '4000', name: 'Income' });
  });
  it('nothing typed: the headers are the groups, with one "Expenses" caption above the first expense group  [red if: Expenses is a header, or the caption repeats]', () => {
    expect(lines(entries(items, { query: '', open: new Set(), showBalance: false }))).toEqual([
      '> 3000 Equity 1',
      '> 4000 Income 1',
      '[Expenses] > 5010 Operating expenses 2',
      '> 6000 Deductible contributions 1',
      '> 7000 Non-deductible expenses 4',
    ]);
  });
  it('the caption is not a line: the keyboard order is headers and accounts only  [red if: the caption takes an arrow-key stop]', () => {
    const all = entries(items, { query: '', open: new Set(['5010']), showBalance: false });
    expect(all.map((e) => e.kind)).toEqual(['grp', 'grp', 'grp', 'opt', 'opt', 'grp', 'grp']);
  });
  it('typed: each path starts at the tax group, never "Expenses ›"  [red if: a path starts "5000 Expenses"]', () => {
    expect(lines(entries(items, { query: 'trustee', open: new Set(), showBalance: false }))).toEqual(['  5205 [5010 Operating expenses › Fiduciary fees]']);
    expect(lines(entries(items, { query: 'rent', open: new Set(), showBalance: false }))).toEqual(['  7100 [7000 Non-deductible expenses]']);
  });
  it('a server read’s expense account gets the same group and the caption; a balance-sheet or income one gets no caption', () => {
    const p = placeByPath({ groupNumber: '5010', groupName: 'Investment expenses', depth: 2, path: 'Investment expenses › Fiduciary fees › Trustee fees', class: 'expense' });
    expect(p).toEqual({ group: { number: '5010', name: 'Investment expenses', cap: EXPENSES_CAP }, depth: 1, trail: 'Fiduciary fees' });
    expect(placeByPath({ groupNumber: '4000', groupName: 'Income', depth: 1, path: 'Income › Interest', class: 'income' }).group).toEqual({ number: '4000', name: 'Income' });
  });
});
