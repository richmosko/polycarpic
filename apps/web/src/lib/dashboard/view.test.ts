// POLY-63 criteria 3, 5 and 6: the dashboard's pure view maths. Seam: process/cairn/reviews/POLY-63/view-seam.md @ 3e0d42d1. Every expected
// value is worked out here by hand; the path strings are compared as coordinate pairs, so the separator style is the builder's choice.
import { describe, expect, it } from 'vitest';

const v = async (): Promise<any> => await import('./view');

describe('changeLine (criterion 3): signed change, percent to 1 place, omitted when the month-ago figure is 0', () => {
  it.each([
    ['9684.0200', '2.81', 'positive', '▲ $9,684.02 (2.8%)'],
    ['-12.0000', '-0.45', 'negative', '▼ $12.00 (0.5%)'],
    ['0.0000', '0.00', 'neutral', '$0.00 (0.0%)'],
    ['50.0000', null, 'positive', '▲ $50.00'],
    ['-50.0000', null, 'negative', '▼ $50.00'],
    ['0.0000', null, 'neutral', '$0.00'],
    ['1234567.8900', '12.34', 'positive', '▲ $1,234,567.89 (12.3%)'],
    // half away from zero on the second place, in both directions, never through a float (2.85 is 2.8499... as a double)
    ['10.0000', '2.85', 'positive', '▲ $10.00 (2.9%)'],
    ['-10.0000', '-2.85', 'negative', '▼ $10.00 (2.9%)'],
    ['10.0000', '0.04', 'positive', '▲ $10.00 (0.0%)'],
    ['10.0000', '1234.56', 'positive', '▲ $10.00 (1,234.6%)'],
  ])('changeLine(%s, %s) -> %s %s', async (change, percent, tone, text) => {
    const { changeLine } = await v();
    expect(changeLine(change, percent)).toEqual({ tone, text });
  });
});

describe('segmentWidths (criterion 5): proportional widths to 0.1, summing to exactly 100', () => {
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 10);
  it('the drawn five: largest remainder gives the two spare tenths to the 2nd and 4th', async () => {
    const { segmentWidths } = await v();
    const w = segmentWidths(['130000.0000', '125788.8100', '60816.2100', '36139.7300', '6900.0000']);
    expect(w).toEqual([36.1, 35, 16.9, 10.1, 1.9]);
    expect(sum(w)).toBe(1000);
  });
  it('ties go to the earlier index: three equal books -> 33.4, 33.3, 33.3', async () => {
    const { segmentWidths } = await v();
    expect(segmentWidths(['1.0000', '1.0000', '1.0000'])).toEqual([33.4, 33.3, 33.3]);
  });
  it('a zero or negative book gets 0 and takes no share', async () => {
    const { segmentWidths } = await v();
    expect(segmentWidths(['-5.0000', '10.0000', '0.0000', '30.0000'])).toEqual([0, 25, 0, 75]);
  });
  it('all zero, none positive, or none at all: every width 0', async () => {
    const { segmentWidths } = await v();
    expect(segmentWidths(['0.0000', '0.0000'])).toEqual([0, 0]);
    expect(segmentWidths(['-1.0000'])).toEqual([0]);
    expect(segmentWidths([])).toEqual([]);
  });
  it('a tiny share beside a huge one is exact, never a float artefact: 0.0001 against 9999999999999999.9999', async () => {
    const { segmentWidths } = await v();
    const w = segmentWidths(['9999999999999999.9999', '0.0001']);
    expect(w).toEqual([100, 0]);
  });
  it('every width is a multiple of 0.1', async () => {
    const { segmentWidths } = await v();
    for (const x of segmentWidths(['3.0000', '7.0000', '11.0000', '13.0000'])) expect(Math.abs(x * 10 - Math.round(x * 10))).toBeLessThan(1e-9);
  });
});

describe('seriesPaths: the net-worth area chart', () => {
  const pairs = (d: string): number[][] => {
    const n = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const out: number[][] = [];
    for (let i = 0; i < n.length; i += 2) out.push([n[i]!, n[i + 1]!]);
    return out;
  };
  const pts = (xs: string[]) => xs.map((netWorth, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, netWorth }));
  // design-check.md D1 (fbbb4e4f): the y-range is padded by 10% of its span above and below, so min..max maps to 11/12..1/12 of the
  // height and the line never touches an edge: y = height * (max + span/10 - v) / (span * 1.2).
  it('x evenly by index, oldest at 0; y maps the padded range to height..0, so min and max sit 1/12 of the height inside the edges (D1)', async () => {
    const { seriesPaths } = await v();
    const p = seriesPaths(pts(['0.0000', '100.0000', '50.0000']), 200, 100);
    expect(p.line.trim().startsWith('M')).toBe(true);
    expect(pairs(p.line)).toEqual([[0, 91.67], [100, 8.33], [200, 50]]);
  });
  it('the area is the line closed down to the baseline at both ends', async () => {
    const { seriesPaths } = await v();
    const p = seriesPaths(pts(['0.0000', '100.0000', '50.0000']), 200, 100);
    expect(pairs(p.area)).toEqual([[0, 91.67], [100, 8.33], [200, 50], [200, 100], [0, 100]]);
  });
  it('coordinates are rounded to 2 places', async () => {
    const { seriesPaths } = await v();
    expect(pairs(seriesPaths(pts(['0.0000', '1.0000', '2.0000', '3.0000']), 100, 30).line)).toEqual([[0, 27.5], [33.33, 19.17], [66.67, 10.83], [100, 2.5]]);
  });
  it('no y is ever on the top or bottom edge for a series that moves (D1: a 0.3% fall stays off the floor)', async () => {
    const { seriesPaths } = await v();
    const ys = pairs(seriesPaths(pts(['10000.0000', '10000.0000', '9970.0000', '10010.0000']), 300, 120).line).map((q) => q[1]!);
    for (const y of ys) expect(y > 0 && y < 120, String(y)).toBe(true);
  });
  it('a flat series (all zero included) draws at height/2', async () => {
    const { seriesPaths } = await v();
    expect(pairs(seriesPaths(pts(['0.0000', '0.0000', '0.0000']), 200, 80).line)).toEqual([[0, 40], [100, 40], [200, 40]]);
    expect(pairs(seriesPaths(pts(['5.0000', '5.0000']), 200, 80).line)).toEqual([[0, 40], [200, 40]]);
  });
  it('one point is a horizontal line across the box; no point is empty', async () => {
    const { seriesPaths } = await v();
    expect(pairs(seriesPaths(pts(['42.0000']), 200, 80).line)).toEqual([[0, 40], [200, 40]]);
    expect(seriesPaths([], 200, 80)).toEqual({ line: '', area: '' });
  });
  it('negative net worth stays in the box, padded like any other (D1)', async () => {
    const { seriesPaths } = await v();
    expect(pairs(seriesPaths(pts(['-200.0000', '-100.0000']), 10, 10).line)).toEqual([[0, 9.17], [10, 0.83]]);
  });
});

describe('institutionInitial: the account logo', () => {
  it.each([
    ['Chase', 'C'],
    ['chase', 'C'],
    ['1st Federal', '1'],
    ['  bank of x', 'B'],
    ['', '?'],
    ['—', '?'],
  ])('%j -> %s', async (inst, want) => {
    const { institutionInitial } = await v();
    expect(institutionInitial(inst)).toBe(want);
  });
});

describe('categoryText (criterion 6; DESIGN §5.2): one category its last segment, more than one Split, none Transfer', () => {
  it.each([
    [['Non-deductible living expenses › Groceries'], 'Groceries'],
    [['Non-deductible living expenses › Food › Groceries', 'Income › Wages'], 'Split'],
    [['Groceries'], 'Groceries'],
    [[], 'Transfer'],
  ])('%j -> %s', async (cats, want) => {
    const { categoryText } = await v();
    expect(categoryText(cats)).toBe(want);
  });
});

describe('activityHref (criterion 6): the entry on Transactions for the same entity', () => {
  const E = '11111111-2222-3333-4444-555555555555';
  it('imported -> posted=<id>, entity first', async () => {
    const { activityHref } = await v();
    expect(activityHref({ kind: 'imported', id: 'aaaa' }, E)).toBe(`/transactions?entity=${E}&posted=aaaa`);
  });
  it('manual -> entry=<id>', async () => {
    const { activityHref } = await v();
    expect(activityHref({ kind: 'manual', id: 'bbbb' }, E)).toBe(`/transactions?entity=${E}&entry=bbbb`);
  });
  it('values are encoded (URLSearchParams), so an id cannot add a parameter', async () => {
    const { activityHref } = await v();
    const href = activityHref({ kind: 'imported', id: 'x&entity=evil' }, E);
    const u = new URL(href, 'https://app.test');
    expect(u.pathname).toBe('/transactions');
    expect(u.searchParams.getAll('entity')).toEqual([E]);
    expect(u.searchParams.get('posted')).toBe('x&entity=evil');
  });
});
