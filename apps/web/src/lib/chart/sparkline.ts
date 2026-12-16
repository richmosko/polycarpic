// A row's sparkline (DESIGN §5.2 #dashboard-book "Sparkline"): display geometry from a series of decimal strings. It knows nothing of what
// the values are (book or market value, POLY-237); the figures shown beside it are never read from here.

/** Inset at the top and bottom of the box, so the stroke is never clipped at the series' minimum or maximum. */
const PAD = 2;
const r1 = (n: number): string => (Math.round(n * 10) / 10).toFixed(1);

/** The polyline's points in a width x height box, scaled to the series' own minimum and maximum; a flat series at mid-height; '' under two points. */
export function sparkPoints(values: readonly string[], width: number, height: number): string {
  if (values.length < 2) return '';
  const ys = values.map(Number);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const span = max - min;
  const inner = height - 2 * PAD;
  const y = (v: number): number => (span === 0 ? height / 2 : PAD + (inner * (max - v)) / span);
  return ys.map((v, i) => `${r1((i / (ys.length - 1)) * width)},${r1(y(v))}`).join(' ');
}
