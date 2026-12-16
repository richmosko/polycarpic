import { describe, expect, it } from 'vitest';
import { layoutMap, squarify, wordsFor, type MapRow } from './map';

const r = (o: Partial<MapRow> & { id: string; name: string }): MapRow => ({ parentId: null, class: 'asset', normalSide: 'debit', contra: false, balance: '0.00', total: '0.00', ...o });

// The drawing's shape: Assets (house, a class with one custodian, depreciation), Liabilities (two), Equity (draws, opening) and the computed lines.
const rows: MapRow[] = [
  r({ id: 'A', name: 'Assets', total: '209000.00' }),
  r({ id: 'H', parentId: 'A', name: 'House', balance: '130000.00', total: '130000.00' }),
  r({ id: 'B', parentId: 'A', name: 'Sailboat', balance: '45000.00', total: '45000.00' }),
  r({ id: 'D', parentId: 'A', name: 'Accumulated depreciation', contra: true, normalSide: 'credit', balance: '6000.00', total: '6000.00' }),
  r({ id: 'M', parentId: 'A', name: 'Marketable securities', total: '40000.00' }),
  r({ id: 'MX', parentId: 'M', name: 'Custodian X brokerage', balance: '40000.00', total: '40000.00' }),
  r({ id: 'L', name: 'Liabilities', class: 'liability', normalSide: 'credit', total: '13704.00' }),
  r({ id: 'L1', parentId: 'L', name: 'Car loan', class: 'liability', normalSide: 'credit', balance: '12500.00', total: '12500.00' }),
  r({ id: 'L2', parentId: 'L', name: 'Visa', class: 'liability', normalSide: 'credit', balance: '1204.00', total: '1204.00' }),
  r({ id: 'E', name: 'Equity', class: 'equity', normalSide: 'credit', total: '182296.00' }),
  r({ id: 'E1', parentId: 'E', name: 'Owner draws', class: 'equity', contra: true, normalSide: 'debit', balance: '2000.00', total: '2000.00' }),
  r({ id: 'E2', parentId: 'E', name: 'Opening Balance Equity', class: 'equity', normalSide: 'credit', balance: '184296.00', total: '184296.00' }),
  r({ id: 'I', name: 'Income', class: 'income', normalSide: 'credit', balance: '99.00', total: '99.00' }),
];
const equity = { retainedEarnings: '10000.00', netIncome: '3000.00' };
const W = 900;
const H = 240;
const area = (t: { w: number; h: number }) => t.w * t.h;

describe('layoutMap', () => {
  const m = layoutMap(rows, equity, W, H);
  const left = m.tiles.filter((t) => t.x < 50);
  const right = m.tiles.filter((t) => t.x >= 50);

  it('fills two equal halves, debits left and credits right', () => {
    const l = left.reduce((s, t) => s + area(t), 0);
    const rr = right.reduce((s, t) => s + area(t), 0);
    expect(l).toBeCloseTo(49.7 * 100, 0);
    expect(rr).toBeCloseTo(49.7 * 100, 0);
  });
  it('draws no income or expense and no zero balance', () => {
    expect(m.tiles.map((t) => t.accountId)).not.toContain('I');
    expect(m.tiles.map((t) => t.accountId)).not.toContain('A');
  });
  it('a deduction sits on the other half along its foot, hatched in its own element', () => {
    const dep = m.tiles.find((t) => t.accountId === 'D')!;
    expect(dep).toMatchObject({ deduct: true, element: 'assets', label: 'Less: Accumulated depreciation', amount: '($6,000.00)', words: 'taken off what is owned' });
    expect(dep.x).toBeGreaterThanOrEqual(50);
    expect(dep.y + dep.h).toBeCloseTo(100, 5);
    const draws = m.tiles.find((t) => t.accountId === 'E1')!;
    expect(draws).toMatchObject({ deduct: true, element: 'equity', words: 'taken off what is left over' });
    expect(draws.x).toBeLessThan(50);
  });
  it('a class with one custodian draws as one tile under the class name, its accessible name the full path', () => {
    const t = m.tiles.find((x) => x.accountId === 'MX')!;
    expect(t.label).toBe('Marketable securities');
    expect(t.name).toBe('Assets › Marketable securities › Custodian X brokerage: $40,000.00');
  });
  it('computed lines are Equity tiles with no register', () => {
    const c = m.tiles.filter((t) => t.computed);
    expect(c.map((t) => t.name)).toEqual(expect.arrayContaining(['Equity › Retained earnings: $10,000.00, computed: no register', 'Equity › Net income: $3,000.00, computed: no register']));
    expect(c.every((t) => t.accountId === null && t.element === 'equity' && !t.deduct)).toBe(true);
  });
  it('totals: equity adds the computed lines', () => {
    expect(m.totals).toEqual({ assets: '$209,000.00', liabilities: '$13,704.00', equity: '$195,296.00' });
  });
  it('the small list holds every unlabelled tile, largest first', () => {
    expect(m.small.every((t) => !t.labelled)).toBe(true);
    for (let i = 1; i < m.small.length; i++) expect(m.small[i - 1]!.size >= m.small[i]!.size).toBe(true);
    expect(m.small.map((t) => t.accountId)).toContain('E1');
  });
  it('a net loss and an overdrawn account sit on the opposite half', () => {
    const loss = layoutMap(
      [r({ id: 'A', name: 'Assets', total: '100.00' }), r({ id: 'C', parentId: 'A', name: 'Checking', balance: '-50.00', total: '-50.00' }), r({ id: 'S', parentId: 'A', name: 'Savings', balance: '150.00', total: '150.00' })],
      { retainedEarnings: '160.00', netIncome: '-60.00' },
      W,
      H,
    );
    const c = loss.tiles.find((t) => t.accountId === 'C')!;
    expect(c).toMatchObject({ deduct: true, amount: '−$50.00', words: 'below zero, so it counts as owed' });
    expect(c.x).toBeGreaterThanOrEqual(50);
    const ni = loss.tiles.find((t) => t.key === 'net')!;
    expect(ni).toMatchObject({ deduct: true, computed: true, amount: '−$60.00', words: 'below zero, so it is taken off what is left over' });
    expect(ni.x).toBeLessThan(50);
  });
  it('nests by parent id, not by number', () => {
    const odd = layoutMap([r({ id: 'A', name: 'Assets', total: '10.00' }), r({ id: 'Z', parentId: 'A', name: 'Only class', total: '10.00' }), r({ id: 'q', parentId: 'Z', name: 'Leaf', balance: '10.00', total: '10.00' })], { retainedEarnings: '10.00', netIncome: '0.00' }, W, H);
    expect(odd.tiles.find((t) => t.accountId === 'q')!.label).toBe('Only class');
  });
  it('nothing to draw', () => {
    expect(layoutMap([r({ id: 'A', name: 'Assets' })], { retainedEarnings: '0.00', netIncome: '0.00' }, W, H).empty).toBe(true);
  });
});

describe('squarify and words', () => {
  it('fills the rect exactly', () => {
    const out = squarify([6, 6, 4, 3, 2, 2, 1].map((v, i) => ({ value: v, item: i })), { x: 0, y: 0, w: 6, h: 4 });
    expect(out.reduce((s, t) => s + t.w * t.h, 0)).toBeCloseTo(24, 6);
    expect(out).toHaveLength(7);
  });
  it('wordsFor', () => {
    expect(wordsFor('liabilities', true)).toBe('taken off what is owed');
    expect(wordsFor('liabilities', false)).toBe('below zero, so it counts as owned');
  });
});
