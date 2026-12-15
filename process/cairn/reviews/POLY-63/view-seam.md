# POLY-63 web view seam (frontend-lead, for qa-engineer to pin)

`apps/web/src/lib/dashboard/view.ts`. It is pure: no I/O, no clock, no float on money. Its inputs are the read shapes of `reads-seam.md` @ 9c877cbf.
The display copy (arrows, "Transfer") follows ux-designer-63's frames. A copy change there is a commit here.

```ts
import type { Decimal } from '@poly/ledger';

export type Tone = 'positive' | 'negative' | 'neutral';

/** Hero and group change line. Money via formatMoney on |change|. The percent is shown to 1 place, rounded half away from zero, from its
 *  2-place string, never through a float.
 *  '9684.0200','2.81' -> { tone:'positive', text:'▲ $9,684.02 (2.8%)' }
 *  '-12.0000','-0.45' -> { tone:'negative', text:'▼ $12.00 (0.5%)' }
 *  '0.0000','0.00'    -> { tone:'neutral',  text:'$0.00 (0.0%)' }
 *  '50.0000', null    -> { tone:'positive', text:'▲ $50.00' }            (percent omitted when monthAgo is 0) */
export function changeLine(change: Decimal, percent: string | null): { tone: Tone; text: string };

/** Segment widths in percent, in input order, for the Summary bars. A zero or negative book gets 0. The positive ones are shown to 0.1
 *  and sum to exactly 100 by largest remainder (ties go to the earlier index). All zero or none positive -> all 0. Computed on scaled bigints.
 *  ['130000.0000','125788.8100','60816.2100','36139.7300','6900.0000'] -> numbers, each a multiple of 0.1, summing to 100 */
export function segmentWidths(books: readonly Decimal[]): number[];

/** SVG paths for the net-worth area chart in a width x height box. x is spaced evenly by index, oldest at 0. y maps min..max to
 *  height..0. A flat series (min = max, all-zero included) draws at height/2. No point -> both ''. One point -> a horizontal line
 *  across the box. `area` is `line` closed down to the baseline (y = height) at both ends. Coordinates are rounded to 2 places. */
export function seriesPaths(points: readonly { date: string; netWorth: Decimal }[], width: number, height: number): { line: string; area: string };

/** The account row's logo: the institution's first letter or digit, upper-cased. None -> '?'. */
export function institutionInitial(institution: string): string;

/** Recent activity's second text: the last segment of each category path, joined with ', '. [] -> 'Transfer'. Path separator: ' › '. */
export function categoryText(categories: readonly string[]): string;

/** Recent activity's link: /transactions with entity first, then posted=<id> (imported) or entry=<id> (manual), built with URLSearchParams. */
export function activityHref(row: { kind: 'imported' | 'manual'; id: string }, entity: string): string;
```

The ` › ` separator is the ledger's own path join (`packages/ledger/src/reads.ts`, `tree`).
