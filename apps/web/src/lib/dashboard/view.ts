// The dashboard's display rules (POLY-63 view seam, process/cairn/reviews/POLY-63/view-seam.md). Pure: no I/O, no clock, no float on money.
import { formatMoney } from '../format/money';

export type Tone = 'positive' | 'negative' | 'neutral';

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/** A decimal string as a bigint scaled to `places`, the next place rounding the magnitude half away from zero. */
function scaled(d: string, places: number): bigint {
  const m = DECIMAL.exec(d);
  if (!m) throw new TypeError('not a decimal string');
  const [, sign, whole, frac = ''] = m;
  const padded = frac.padEnd(places + 1, '0');
  let v = BigInt(whole! + padded.slice(0, places));
  if (padded.charCodeAt(places) >= 53) v += 1n;
  return sign === '-' ? -v : v;
}

function oneDecimal(percent: string): string {
  const v = scaled(percent, 1);
  const abs = v < 0n ? -v : v;
  const s = abs.toString().padStart(2, '0');
  return `${s.slice(0, -1).replace(/\B(?=(\d{3})+$)/g, ',')}.${s.slice(-1)}%`;
}

/** The hero's and each group's change: an arrow, |change| as money, and the percent to 1 place when there is one. */
export function changeLine(change: string, percent: string | null): { tone: Tone; text: string } {
  const cents = scaled(change, 2);
  const tone: Tone = cents > 0n ? 'positive' : cents < 0n ? 'negative' : 'neutral';
  const money = formatMoney(change.startsWith('-') ? change.slice(1) : change);
  const arrow = tone === 'positive' ? '▲ ' : tone === 'negative' ? '▼ ' : '';
  return { tone, text: `${arrow}${money}${percent === null ? '' : ` (${oneDecimal(percent)})`}` };
}

/** Segment widths in percent, input order; positive books share exactly 100 to 0.1 by largest remainder, ties to the earlier index. */
export function segmentWidths(books: readonly string[]): number[] {
  const vals = books.map((b) => {
    const v = scaled(b, 4);
    return v > 0n ? v : 0n;
  });
  const total = vals.reduce((a, b) => a + b, 0n);
  if (total === 0n) return vals.map(() => 0);
  const tenths = vals.map((v) => (v * 1000n) / total);
  const rems = vals.map((v, i) => ({ i, r: (v * 1000n) % total }));
  let left = 1000n - tenths.reduce((a, b) => a + b, 0n);
  rems.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of rems) {
    if (left === 0n) break;
    if (vals[i] === 0n) continue;
    tenths[i]! += 1n;
    left -= 1n;
  }
  return tenths.map((t) => Number(t) / 10);
}

const r2 = (n: number): string => (Math.round(n * 100) / 100).toString();

/** The net-worth chart's line and area paths in a width x height box. Display geometry only: the figures shown are never these. */
export function seriesPaths(points: readonly { date: string; netWorth: string }[], width: number, height: number): { line: string; area: string } {
  if (points.length === 0) return { line: '', area: '' };
  const ys = points.map((p) => Number(p.netWorth));
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  // The y-range is padded by a tenth of the span on each side (design check D1), so the line never sits on the plot's edge.
  const span = max - min;
  const y = (v: number): number => (span === 0 ? height / 2 : (height * (max + span / 10 - v)) / (1.2 * span));
  const xy: [number, number][] =
    points.length === 1 ? [[0, y(ys[0]!)], [width, y(ys[0]!)]] : ys.map((v, i) => [(i / (ys.length - 1)) * width, y(v)]);
  const line = xy.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${r2(px)},${r2(py)}`).join(' ');
  const area = `${line} L${r2(xy[xy.length - 1]![0])},${r2(height)} L${r2(xy[0]![0])},${r2(height)} Z`;
  return { line, area };
}

/** The account row's logo: the institution's first letter or digit, upper-cased; '?' when it has none. */
export function institutionInitial(institution: string): string {
  const m = /[\p{L}\p{N}]/u.exec(institution);
  return m ? m[0].toLocaleUpperCase('en-US') : '?';
}

/** Recent activity's category text: one category's last path segment, 'Split' for more than one, 'Transfer' for none. */
export function categoryText(categories: readonly string[]): string {
  if (categories.length === 0) return 'Transfer';
  if (categories.length > 1) return 'Split';
  return categories[0]!.split(' › ').at(-1)!;
}

/** Recent activity's link to the row on Transactions, for the same entity. */
export function activityHref(row: { kind: 'imported' | 'manual'; id: string }, entity: string): string {
  return `/transactions?${new URLSearchParams({ entity, [row.kind === 'imported' ? 'posted' : 'entry']: row.id })}`;
}
