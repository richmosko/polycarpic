import { describe, expect, it } from 'vitest';
import { chartFigure, columnAmount, computedFigure, computedLabels, equityExtra, equityTail, nothingPosted, rangeText, sideFigure, type FigureRow } from './figures';

const row = (o: Partial<FigureRow> & { id: string }): FigureRow => ({ parentId: null, class: 'asset', normalSide: 'debit', contra: false, total: '0.00', ...o });

describe('chartFigure', () => {
  const assets = row({ id: 'a', total: '39000.00' });
  it('reads a row on its own side', () => {
    expect(chartFigure(row({ id: 'b', parentId: 'a', total: '45000.00' }), assets)).toEqual({ text: '$45,000.00', less: false, zero: false });
    expect(chartFigure(row({ id: 'l', class: 'liability', normalSide: 'credit', total: '3500.00' }), null).text).toBe('$3,500.00');
  });
  it('shows a balance against its side with a minus (overdrawn)', () => {
    expect(chartFigure(row({ id: 'c', parentId: 'a', total: '-310.42' }), assets).text).toBe('−$310.42');
  });
  it('mutes zero', () => {
    expect(chartFigure(row({ id: 'z', parentId: 'a' }), assets)).toEqual({ text: '$0.00', less: false, zero: true });
  });
  it('reads a contra under a parent of the other side as Less: (x)', () => {
    const dep = row({ id: 'd', parentId: 'a', contra: true, normalSide: 'credit', total: '6000.00' });
    expect(chartFigure(dep, assets)).toEqual({ text: '($6,000.00)', less: true, zero: false });
  });
  it('a deduction against its own side adds back, no parentheses', () => {
    const dep = row({ id: 'd', parentId: 'a', contra: true, normalSide: 'credit', total: '-50.00' });
    expect(chartFigure(dep, assets)).toEqual({ text: '$50.00', less: true, zero: false });
  });
  it('a contra under a contra parent of its side is a plain child', () => {
    const p = row({ id: 'p', parentId: 'a', contra: true, normalSide: 'credit', total: '10.00' });
    expect(chartFigure(row({ id: 'q', parentId: 'p', contra: true, normalSide: 'credit', total: '10.00' }), p)).toEqual({ text: '$10.00', less: false, zero: false });
  });
  it('owner draws under Equity read Less', () => {
    const eq = row({ id: 'e', class: 'equity', normalSide: 'credit' });
    expect(chartFigure(row({ id: 'o', parentId: 'e', class: 'equity', contra: true, normalSide: 'debit', total: '2000.00' }), eq).text).toBe('($2,000.00)');
  });
});

describe('computed equity', () => {
  const eq = row({ id: 'e', class: 'equity', normalSide: 'credit', total: '319632.06' });
  const equity = { retainedEarnings: '31240.18', netIncome: '30068.51' };
  it('adds RE and NI on the Equity root only (the drawing: $380,940.75)', () => {
    expect(chartFigure(eq, null, equityExtra(eq, equity)).text).toBe('$380,940.75');
    expect(equityExtra(row({ id: 'x', parentId: 'e', class: 'equity', normalSide: 'credit' }), equity)).toBe(0n);
    expect(equityExtra(row({ id: 'a' }), equity)).toBe(0n);
  });
  it('a loss reads with a minus', () => {
    expect(computedFigure('-5460.42')).toEqual({ text: '−$5,460.42', less: false, zero: false });
    expect(computedFigure('0.00').zero).toBe(true);
  });
  it('labels', () => {
    expect(computedLabels('2026-09-12', { from: '2026-01-01', to: '2026-09-12' })).toEqual({
      retained: 'Income less expenses, every year before 2026',
      net: 'Income less expenses, Jan 1 – Sep 12, 2026',
    });
  });
  it('the tail is the last row under Equity by parent id, not by number', () => {
    const rows = [
      { id: 'A', parentId: null, class: 'asset' },
      { id: 'E', parentId: null, class: 'equity' },
      { id: 'E1', parentId: 'E', class: 'equity' },
      { id: 'E2', parentId: 'E1', class: 'equity' },
      { id: 'I', parentId: null, class: 'income' },
    ];
    expect(equityTail(rows)).toBe('E2');
    expect(equityTail(rows.slice(0, 2))).toBe('E');
    expect(equityTail(rows.slice(0, 1))).toBeNull();
  });
});

describe('texts', () => {
  it('rangeText', () => {
    expect(rangeText({ from: '2026-07-04', to: '2026-07-10' })).toBe('Jul 4 – Jul 10, 2026');
    expect(rangeText({ from: '2025-12-20', to: '2026-01-05' })).toBe('Dec 20, 2025 – Jan 5, 2026');
  });
  it('sideFigure and columnAmount', () => {
    expect(sideFigure('6000.00', 'credit')).toBe('$6,000.00 Cr');
    expect(sideFigure('-1.00', 'debit')).toBe('−$1.00 Dr');
    expect(columnAmount('0.00')).toBe('—');
    expect(columnAmount('12.99')).toBe('$12.99');
  });
  it('nothingPosted', () => {
    const z = { retainedEarnings: '0.00', netIncome: '0.00' };
    expect(nothingPosted([{ total: '0.00' }], z)).toBe(true);
    expect(nothingPosted([{ total: '0.01' }], z)).toBe(false);
    expect(nothingPosted([{ total: '0.00' }], { ...z, netIncome: '-1.00' })).toBe(false);
  });
});
