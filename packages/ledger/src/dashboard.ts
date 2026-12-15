// The dashboard's reads (POLY-63): net worth at book value and its 1-month pair.
// Every read runs on the caller's transaction (withSession), so row-level security filters it; none returns an actor id. Amounts are decimal
// strings with four places, summed in SQL or as scaled bigints, never as floats.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, type Decimal } from './errors.ts';

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function checkEntity(id: unknown): string {
  if (typeof id !== 'string' || !UUID.test(id)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  return id;
}
function checkAsOf(d: unknown): string {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new LedgerInputError('bad_date', 'a date is YYYY-MM-DD');
  const t = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) throw new LedgerInputError('bad_date', `${d} is not a calendar date`);
  return d;
}

// ---- decimals: scaled by 10^4 ----------------------------------------------------------------------------------------------------------------
function toScaled(d: Decimal): bigint {
  const neg = d.startsWith('-');
  const [int = '0', frac = ''] = (neg ? d.slice(1) : d).split('.');
  const v = BigInt(int + frac.padEnd(4, '0').slice(0, 4));
  return neg ? -v : v;
}
function fromScaled(v: bigint, places = 4): Decimal {
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(places + 1, '0');
  return `${neg ? '-' : ''}${s.slice(0, -places)}.${s.slice(-places)}`;
}
const abs = (v: bigint): bigint => (v < 0n ? -v : v);

// ---- dates -------------------------------------------------------------------------------------------------------------------------------------
/** `d` minus `months` calendar months, clamped to the month's last day (2026-03-31 minus one month is 2026-02-28). */
export function monthsBefore(d: string, months: number): string {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  const idx = y * 12 + (m - 1) - months;
  const ny = Math.floor(idx / 12);
  const nm = idx - ny * 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ny, nm, Math.min(day, last))).toISOString().slice(0, 10);
}

// ---- net worth ---------------------------------------------------------------------------------------------------------------------------------
export interface NetWorthAt {
  asOf: string;
  assets: Decimal;
  /** The owed amount: the liability accounts' signed sum, negated. */
  liabilities: Decimal;
  netWorth: Decimal;
}
export interface NetWorthPair {
  current: NetWorthAt;
  monthAgo: NetWorthAt;
  change: Decimal;
  /** change / |monthAgo.netWorth| × 100, two places, half away from zero; null when the earlier figure is 0. */
  percent: string | null;
}

async function classSums(tx: Tx, entityId: string, dates: readonly string[]): Promise<{ assets: bigint; liabilities: bigint }[]> {
  const res = await tx.execute<{ d: string; assets: string; liabilities: string }>(sql`
    SELECT d.d::text AS d,
           coalesce(sum(l.base_amount) FILTER (WHERE a.class = 'asset'), 0)::numeric(24,4)::text AS assets,
           coalesce(-sum(l.base_amount) FILTER (WHERE a.class = 'liability'), 0)::numeric(24,4)::text AS liabilities
      FROM unnest(${`{${dates.join(',')}}`}::date[]) AS d(d)
      LEFT JOIN (public.journal_line l
                 JOIN public.journal_entry e ON e.id = l.entry_id
                 JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id AND a.class IN ('asset', 'liability'))
        ON l.entity_id = ${entityId}::uuid AND e.posting_date <= d.d
     GROUP BY d.d`);
  const by = new Map(res.rows.map((r) => [r.d, { assets: toScaled(r.assets), liabilities: toScaled(r.liabilities) }]));
  return dates.map((d) => by.get(d)!);
}

function at(asOf: string, s: { assets: bigint; liabilities: bigint }): NetWorthAt {
  return { asOf, assets: fromScaled(s.assets), liabilities: fromScaled(s.liabilities), netWorth: fromScaled(s.assets - s.liabilities) };
}

/** Net worth at book value on `asOf` (posted entries dated that day or earlier) and one calendar month earlier, with the change between them. */
export async function netWorth(tx: Tx, entityId: string, asOf: string): Promise<NetWorthPair> {
  checkEntity(entityId);
  checkAsOf(asOf);
  const earlier = monthsBefore(asOf, 1);
  const [now, then] = await classSums(tx, entityId, [asOf, earlier]);
  const cur = now!.assets - now!.liabilities;
  const base = then!.assets - then!.liabilities;
  const change = cur - base;
  let percent: string | null = null;
  if (base !== 0n) {
    // percent × 100 = change × 10^4 / |base|, rounded half away from zero.
    const p = change * 10000n;
    const q = abs(base);
    const r = (abs(p) * 2n + q) / (2n * q);
    percent = fromScaled(p < 0n ? -r : r, 2);
  }
  return { current: at(asOf, now!), monthAgo: at(earlier, then!), change: fromScaled(change), percent };
}
