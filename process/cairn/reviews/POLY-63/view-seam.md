# POLY-63 web view seam (frontend-lead, for qa-engineer to pin)

`apps/web/src/lib/dashboard/view.ts` and `compose.ts`. Both are pure: no I/O, no clock, no float on money. Their inputs are the read shapes of `reads-seam.md` @ 9c877cbf.
The display copy follows ux-designer-63's frames (DESIGN §5.2 `#dashboard-book`, `#dashboard-seedless` @ 2771ec25). A copy change there is a commit here.

## view.ts (pinned by `view.test.ts` @ 3b7efaf5)

```ts
import type { Decimal } from '@poly/ledger';

export type Tone = 'positive' | 'negative' | 'neutral';

/** Hero change line. Money via formatMoney on |change|. The percent is shown to 1 place, rounded half away from zero, from its
 *  2-place string, never through a float; grouped at 1,000 and over.
 *  '9684.0200','2.81' -> { tone:'positive', text:'▲ $9,684.02 (2.8%)' }
 *  '-12.0000','-0.45' -> { tone:'negative', text:'▼ $12.00 (0.5%)' }
 *  '0.0000','0.00'    -> { tone:'neutral',  text:'$0.00 (0.0%)' }
 *  '50.0000', null    -> { tone:'positive', text:'▲ $50.00' }            (percent omitted when monthAgo is 0) */
export function changeLine(change: Decimal, percent: string | null): { tone: Tone; text: string };

/** Segment widths in percent, in input order. A zero or negative book gets 0. The positive ones are shown to 0.1
 *  and sum to exactly 100 by largest remainder (ties go to the earlier index). All zero or none positive -> all 0. Computed on scaled bigints. */
export function segmentWidths(books: readonly Decimal[]): number[];

/** SVG paths for the net-worth chart in a width x height box. x evenly by index, oldest at 0; y maps min..max to height..0; flat -> height/2;
 *  none -> ''; one point -> a horizontal line across the box. `area` is the line's points, then (width,height), then (0,height), closed. */
export function seriesPaths(points: readonly { date: string; netWorth: Decimal }[], width: number, height: number): { line: string; area: string };

/** The account row's logo: the first letter or digit, upper-cased, skipping leading non-alphanumerics. None -> '?'. */
export function institutionInitial(institution: string): string;

/** Recent activity's second line (DESIGN §5.2 @ feea001b): one category -> the last segment of its path (' › ', the ledger's join);
 *  more than one -> 'Split'; [] -> 'Transfer'. (Changed from "joined with ', '" by the frames.) */
export function categoryText(categories: readonly string[]): string;

/** Recent activity's link: /transactions with entity first, then posted=<id> (imported) or entry=<id> (manual), via URLSearchParams. */
export function activityHref(row: { kind: 'imported' | 'manual'; id: string }, entity: string): string;
```

## compose.ts (added for the frames @ 2771ec25; to pin)

```ts
import type { BalanceSheet, Decimal, LiabilityAccount, NatureClass, NatureGroup } from '@poly/ledger';

/** Summary legend amounts: whole dollars, half away from zero, U+2212 minus, grouped. '130000.0000' -> '$130,000'; '6342.5000' -> '$6,343';
 *  '-0.4900' -> '$0'. Never through a float. */
export function wholeDollars(d: Decimal): string;

/** The change line is drawn unless both figures are zero at cents ('0.0000' and '0.0040' are both zero). */
export function changeVisible(current: Decimal, monthAgo: Decimal): boolean;

/** Chart dates under the figure, from a series' first and last date. 'Nov 14'; with the year on both when they differ in year:
 *  ('2025-12-14','2026-12-14') -> { first:'Dec 14, 2025', last:'Dec 14, 2026', label:'Net worth at book value, Dec 14, 2025 to Dec 14, 2026' }
 *  ('2026-11-14','2026-12-14') -> { first:'Nov 14', last:'Dec 14', label:'Net worth at book value, Nov 14 to Dec 14' }. UTC, en-US month names. */
export function chartDates(first: string, last: string): { first: string; last: string; label: string };

export type GroupKey = NatureClass | 'credit_card';
export interface AccountRowView { key: string; name: string; subtype: string; initial: string; book: Decimal; to: 'custodial' | 'ledger' }
export interface AccountGroupView { key: GroupKey; label: string; book: Decimal; accounts: AccountRowView[] }

/** The Accounts card: the four nature groups in NATURE_CLASSES order, then Credit cards from `liabilityAccounts` (contract pin 9): every leaf
 *  account under 2100, in that read's order (owed descending, then name, then accountId; web never re-sorts). Each row's book on screen is
 *  its `owed` negated ('1204.3700' -> '-1204.3700'; '0.0000' stays '0.0000'); the group's book is balanceSheet's
 *  `systemKey === 'credit_cards'` liability group negated, never a sum in web. A group is left out only when it has no row and its book is $0.00 at cents (DESIGN; compose.test @ c012c883); an account at 0 stays.
 *  Rows: key = custodialId (nature groups) or accountId (Credit cards). A custodial row: subtype '<Type> · <institution>', initial from the
 *  institution, to 'custodial'. A hand-added row (custodialId null; DESIGN §5.2 @ be1c0a3d): subtype 'Added by hand', initial from its own
 *  name, to 'ledger'.
 *  Labels: cash 'Cash and cash equivalents', fixed_income 'Fixed income securities', marketable 'Marketable securities',
 *  alternative 'Alternative investment assets', credit_card 'Credit cards'. Type: Checking, Savings, Brokerage, Crypto exchange, Credit card. */
export function accountCard(groups: readonly NatureGroup[], cards: readonly LiabilityAccount[], sheet: BalanceSheet): AccountGroupView[];

export interface LegendRow { key: string; label: string; amount: Decimal; whole: string; to: 'custodial' | 'ledger'; color: string; width: number }

/** Summary. Assets: the four nature groups' books and 'Other assets' (the decimal sum of balanceSheet assets whose nature is null).
 *  Liabilities: each balanceSheet liability group (book = owed), labelled by its name; systemKey 'credit_cards' goes to custodial, the rest
 *  to ledger; nature rows go to custodial, Other assets to ledger. A row zero at cents is left out. Each side sorted by amount descending,
 *  then label. Colours by key: other -> var(--chart-3), marketable -> var(--chart-1), fixed_income -> var(--chart-2), cash -> var(--positive),
 *  alternative -> var(--chart-4); liabilities: credit_cards -> var(--warning), the rest var(--chart-1), var(--chart-2), … var(--chart-5) in
 *  order, cycling. width = segmentWidths over that side's amounts. Both sides empty -> the Summary empty state. */
export function summary(groups: readonly NatureGroup[], sheet: BalanceSheet): { assets: LegendRow[]; liabilities: LegendRow[] };
```
