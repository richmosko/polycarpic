// POLY-209: the chart's long lists (DESIGN § Chart templates): counts, the start state, Find's word-start match and the rows shown.
import { describe, expect, it } from 'vitest';
import { allClosed, countsUnder, startClosed, visibleRows, type TreeRow } from './tree';

const r = (id: string, parentId: string | null, number: string, name: string): TreeRow => ({ id, parentId, number, name });
const ROWS: TreeRow[] = [
  r('a', null, '1000', 'Assets'),
  r('boat', 'a', '1000-001', 'Sailboat'),
  r('g', null, '5000', 'Investment and income-producing expenses'),
  r('adv', 'g', '5100', 'Investment advisory fees'),
  r('rent', 'g', '5150', 'Rental property'),
  r('mgmt', 'rent', '5175', 'Management fees'),
  r('fid', 'g', '5200', 'Fiduciary fees'),
  r('tr', 'fid', '5205', 'Trustee fees'),
  r('co', 'fid', '5210', 'Co-trustee and special trustee fees'),
  r('stip', 'fid', '5215', 'Investment committee stipend'),
];
const ids = (x: { row: TreeRow }[]) => x.map((s) => s.row.id);

describe('counts and the start state', () => {
  it('counts every account under a row, all depths  [red if: only direct children are counted]', () => {
    const c = countsUnder(ROWS);
    expect(c.get('g')).toBe(7);
    expect(c.get('fid')).toBe(3);
    expect(c.has('tr')).toBe(false);
  });
  it('roots start open, other rows with accounts under them closed; Collapse all closes the roots too  [red if: a root starts closed]', () => {
    expect([...startClosed(ROWS)].sort()).toEqual(['fid', 'rent']);
    expect([...allClosed(ROWS)].sort()).toEqual(['a', 'fid', 'g', 'rent']);
  });
  it('a closed row hides every row under it, and nothing else', () => {
    expect(ids(visibleRows(ROWS, startClosed(ROWS), '').shown)).toEqual(['a', 'boat', 'g', 'adv', 'rent', 'fid']);
    expect(ids(visibleRows(ROWS, new Set(['g']), '').shown)).toEqual(['a', 'boat', 'g']);
  });
});

describe('Find', () => {
  it('Find uses the pickers’ matcher: a word start, never inside a word  [red if: "boat" finds Sailboat]', () => {
    expect(ids(visibleRows(ROWS, new Set(), 'committee').shown)).toEqual(['g', 'fid', 'stip']);
    expect(ids(visibleRows(ROWS, new Set(), '520').shown)).toEqual(['g', 'fid', 'tr']);
  });
  it('shows the matches and the rows above them as context, everything open  [red if: a closed parent hides a match, or a parent is not dimmed]', () => {
    const v = visibleRows(ROWS, new Set(), 'fee');
    expect(v.matches).toBe(5);
    expect(ids(v.shown)).toEqual(['g', 'adv', 'rent', 'mgmt', 'fid', 'tr', 'co']);
    expect(v.shown.filter((s) => s.context).map((s) => s.row.id)).toEqual(['g', 'rent']);
  });
  it('none: no rows', () => {
    expect(visibleRows(ROWS, new Set(), 'boat')).toEqual({ shown: [], matches: 0 });
  });
});

// POLY-243: the three expense groups sit under Expenses but start open like the top levels (spec "Start: classes and groups open").
describe('startClosed under five top levels', () => {
  it('keeps Expenses and its groups open, closes a category with accounts under it  [red if: a group starts closed]', () => {
    const rows = [
      { id: 'exp', parentId: null, number: '5000', name: 'Expenses' },
      { id: 'inv', parentId: 'exp', number: '5010', name: 'Investment expenses', isGroup: true },
      { id: 'fid', parentId: 'inv', number: '5200', name: 'Fiduciary fees' },
      { id: 'tr', parentId: 'fid', number: '5205', name: 'Trustee fees' },
    ];
    expect([...startClosed(rows)]).toEqual(['fid']);
  });
});
