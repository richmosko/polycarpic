// The dashboard's reads (POLY-63): net worth at book value, its series, the balance-sheet groups and the custodial accounts by nature class.
// Every read runs on the caller's transaction (withSession), so row-level security filters it; none returns an actor id. Amounts are decimal
// strings with four places, summed in SQL or as scaled bigints, never as floats.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, type Decimal } from './errors.ts';
import { NATURE_CLASSES, natureTotals, type AccountType, type NatureClass } from './custodial.ts';
import { LIVE } from './manual-reads.ts';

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
function nextDay(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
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
  /** The earliest posting date of a live entry (not a reversal, not reversed) of the entity; null when it has none (DESIGN §5.2 hides the chart). */
  firstPostingDate: string | null;
}

async function classSums(tx: Tx, entityId: string, dates: readonly string[]): Promise<{ assets: bigint; liabilities: bigint }[]> {
  const res = await tx.execute<{ d: string; assets: string; liabilities: string }>(sql`
    SELECT d.d::text AS d,
           coalesce(sum(l.base_amount) FILTER (WHERE a.class = 'asset'), 0)::numeric(24,4)::text AS assets,
           coalesce(-sum(l.base_amount) FILTER (WHERE a.class = 'liability'), 0)::numeric(24,4)::text AS liabilities
      FROM unnest(${`{${dates.join(',')}}`}::date[]) AS d(d)
      LEFT JOIN (public.journal_line l
                 CROSS JOIN LATERAL (SELECT e.posting_date FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = l.entry_id OFFSET 0) e
                 JOIN public.ledger_account a ON a.entity_id = ${entityId}::uuid AND a.id = l.account_id AND a.class IN ('asset', 'liability'))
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
  const first = await tx.execute<{ d: string | null }>(sql`
    SELECT min(e.posting_date)::text AS d FROM public.journal_entry e
     WHERE e.entity_id = ${entityId}::uuid AND e.reverses_entry_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = ${entityId}::uuid AND r.reverses_entry_id = e.id OFFSET 0)`);
  return { current: at(asOf, now!), monthAgo: at(earlier, then!), change: fromScaled(change), percent, firstPostingDate: first.rows[0]?.d ?? null };
}

// ---- series ------------------------------------------------------------------------------------------------------------------------------------
export type SeriesRange = '1m' | '1y';
export interface SeriesPoint {
  date: string;
  netWorth: Decimal;
}

/** `1m`: every day from one month before `asOf` to `asOf`; `1y`: `asOf` minus 12..0 months. Oldest first; each point is netWorth on that date. */
export async function netWorthSeries(tx: Tx, entityId: string, asOf: string, range: SeriesRange): Promise<SeriesPoint[]> {
  checkEntity(entityId);
  checkAsOf(asOf);
  if (range !== '1m' && range !== '1y') throw new LedgerInputError('bad_range', 'range is 1m or 1y');
  const dates: string[] = [];
  if (range === '1m') {
    for (let d = monthsBefore(asOf, 1); d <= asOf; d = nextDay(d)) dates.push(d);
  } else {
    for (let k = 12; k >= 0; k--) dates.push(monthsBefore(asOf, k));
  }
  // One pass over the entity's asset and liability lines up to asOf, summed per posting date; the points are running sums at each date.
  const res = await tx.execute<{ d: string; s: string }>(sql`
    SELECT e.posting_date::text AS d, sum(l.base_amount)::numeric(24,4)::text AS s
      FROM public.journal_line l
      CROSS JOIN LATERAL (SELECT e.posting_date FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = l.entry_id OFFSET 0) e
      JOIN public.ledger_account a ON a.entity_id = ${entityId}::uuid AND a.id = l.account_id
     WHERE l.entity_id = ${entityId}::uuid AND a.class IN ('asset', 'liability') AND e.posting_date <= ${asOf}::date
     GROUP BY e.posting_date ORDER BY e.posting_date`);
  const out: SeriesPoint[] = [];
  let i = 0;
  let run = 0n;
  for (const date of dates) {
    while (i < res.rows.length && res.rows[i]!.d <= date) run += toScaled(res.rows[i++]!.s);
    out.push({ date, netWorth: fromScaled(run) });
  }
  return out;
}

// ---- balance-sheet groups ----------------------------------------------------------------------------------------------------------------------
export interface SheetGroup {
  accountId: string;
  number: string;
  name: string;
  systemKey: string | null;
  nature: NatureClass | null;
  /** Assets: the subtree's signed sum. Liabilities: the owed amount (the signed sum negated). */
  book: Decimal;
}
export interface BalanceSheet {
  assets: SheetGroup[];
  liabilities: SheetGroup[];
}

/** One group per account directly under the Assets and Liabilities roots, its whole subtree summed into it, in number order, zero groups kept. */
export async function balanceSheet(tx: Tx, entityId: string, asOf: string): Promise<BalanceSheet> {
  checkEntity(entityId);
  checkAsOf(asOf);
  const res = await tx.execute<{ id: string; number: string; name: string; system_key: string | null; nature_class: NatureClass | null; class: 'asset' | 'liability'; book: string }>(sql`
    WITH RECURSIVE g(gid, id) AS (
      SELECT c.id, c.id FROM public.ledger_account r
        JOIN public.ledger_account c ON c.entity_id = ${entityId}::uuid AND c.parent_id = r.id
       WHERE r.entity_id = ${entityId}::uuid AND r.parent_id IS NULL AND r.system_key IN ('assets', 'liabilities')
      UNION ALL
      SELECT g.gid, k.id FROM g JOIN public.ledger_account k ON k.entity_id = ${entityId}::uuid AND k.parent_id = g.id),
    s AS MATERIALIZED (
      SELECT l.account_id, sum(l.base_amount) AS s
        FROM public.journal_line l CROSS JOIN LATERAL (SELECT e.posting_date FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = l.entry_id OFFSET 0) e
       WHERE l.entity_id = ${entityId}::uuid AND e.posting_date <= ${asOf}::date
       GROUP BY l.account_id)
    SELECT a.id, a.number, a.name, a.system_key, a.nature_class, a.class,
           (CASE WHEN a.class = 'liability' THEN -1 ELSE 1 END * coalesce(sum(s.s), 0))::numeric(24,4)::text AS book
      FROM g JOIN public.ledger_account a ON a.entity_id = ${entityId}::uuid AND a.id = g.gid
      LEFT JOIN s ON s.account_id = g.id
     GROUP BY a.id
     ORDER BY a.number COLLATE "C"`);
  const out: BalanceSheet = { assets: [], liabilities: [] };
  for (const r of res.rows) {
    const row: SheetGroup = { accountId: r.id, number: r.number, name: r.name, systemKey: r.system_key, nature: r.nature_class, book: r.book };
    (r.class === 'liability' ? out.liabilities : out.assets).push(row);
  }
  return out;
}

// ---- the accounts the dashboard lists ----------------------------------------------------------------------------------------------------------
// One home for the rule (POLY-227): accountGroups lists NATURE_LISTED, liabilityAccounts lists CARD_LEAVES, Recent activity counts a line on
// any of them or on a custodial account. Each fragment is a parenthesised SELECT of ledger account ids, for `IN (...)` or a UNION.

/** A custodial's ledger account with a nature class, tax authorities left out. */
const NATURE_LISTED = (entityId: string) => sql`(SELECT a.id FROM public.ledger_account a
      JOIN public.custodial_account c ON c.entity_id = ${entityId}::uuid AND c.id = a.custodial_account_id
     WHERE a.entity_id = ${entityId}::uuid AND a.nature_class IS NOT NULL AND c.account_type <> 'tax_authority')`;

/** Every leaf account under Credit cards (system_key `credit_cards`), cards and hand-added accounts alike. */
const CARD_LEAVES = (entityId: string) => sql`(WITH RECURSIVE t(id) AS (
      SELECT c.id FROM public.ledger_account r
        JOIN public.ledger_account c ON c.entity_id = ${entityId}::uuid AND c.parent_id = r.id
       WHERE r.entity_id = ${entityId}::uuid AND r.system_key = 'credit_cards'
      UNION ALL
      SELECT k.id FROM t JOIN public.ledger_account k ON k.entity_id = ${entityId}::uuid AND k.parent_id = t.id)
    SELECT t.id FROM t
     WHERE NOT EXISTS (SELECT 1 FROM public.ledger_account k WHERE k.entity_id = ${entityId}::uuid AND k.parent_id = t.id))`;

/** The accounts Recent activity counts a hand entry's line on: a custodial account, or any account the dashboard lists. */
const RECENT_COUNTED = (entityId: string) => sql`(SELECT a.id FROM public.ledger_account a
     WHERE a.entity_id = ${entityId}::uuid AND a.custodial_account_id IS NOT NULL)
    UNION ${NATURE_LISTED(entityId)} UNION ${CARD_LEAVES(entityId)}`;

// ---- custodial accounts by nature class --------------------------------------------------------------------------------------------------------
export interface GroupAccount {
  custodialId: string;
  name: string;
  institution: string;
  accountType: AccountType;
  book: Decimal;
}
export interface NatureGroup {
  nature: NatureClass;
  book: Decimal;
  accounts: GroupAccount[];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The four nature classes in order, each with natureTotals' book and the custodial accounts holding a non-zero book in it. A custodial whose
 * every nature book is zero is listed once, under its first nature in order. No market value and no price: book only.
 */
export async function accountGroups(tx: Tx, entityId: string, asOf: string): Promise<NatureGroup[]> {
  checkEntity(entityId);
  checkAsOf(asOf);
  const totals = await natureTotals(tx, entityId, asOf);
  const res = await tx.execute<{ nature: NatureClass; id: string; name: string; institution: string; account_type: AccountType; book: string }>(sql`
    -- POLY-238: each account's book read once, then joined: no plan re-reads the entity's lines per account, with or without statistics.
    WITH x AS MATERIALIZED (
      SELECT l.account_id, sum(l.base_amount) AS base_amount
        FROM public.journal_line l CROSS JOIN LATERAL (SELECT e.posting_date FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = l.entry_id OFFSET 0) e
       WHERE l.entity_id = ${entityId}::uuid AND e.posting_date <= ${asOf}::date
       GROUP BY l.account_id)
    SELECT a.nature_class AS nature, c.id, c.name, c.institution, c.account_type, coalesce(sum(x.base_amount), 0)::numeric(24,4)::text AS book
      FROM public.ledger_account a
      JOIN public.custodial_account c ON c.entity_id = ${entityId}::uuid AND c.id = a.custodial_account_id
      LEFT JOIN x ON x.account_id = a.id
     WHERE a.entity_id = ${entityId}::uuid AND a.id IN ${NATURE_LISTED(entityId)}
     GROUP BY a.id, c.id`);
  const byCustodial = new Map<string, typeof res.rows>();
  for (const r of res.rows) byCustodial.set(r.id, [...(byCustodial.get(r.id) ?? []), r]);
  const groups = new Map<NatureClass, GroupAccount[]>(NATURE_CLASSES.map((n) => [n, []]));
  const order = (n: NatureClass) => NATURE_CLASSES.indexOf(n);
  for (const rows of byCustodial.values()) {
    const held = rows.filter((r) => toScaled(r.book) !== 0n);
    const placed = held.length > 0 ? held : [[...rows].sort((p, q) => order(p.nature) - order(q.nature))[0]!];
    for (const r of placed) groups.get(r.nature)!.push({ custodialId: r.id, name: r.name, institution: r.institution, accountType: r.account_type, book: r.book });
  }
  const book = new Map(totals.map((t) => [t.nature, t.book]));
  return NATURE_CLASSES.map((nature) => ({
    nature,
    book: book.get(nature) ?? '0.0000',
    accounts: groups.get(nature)!.sort((a, b) => {
      const d = toScaled(b.book) - toScaled(a.book);
      return d > 0n ? 1 : d < 0n ? -1 : cmp(a.name, b.name) || cmp(a.custodialId, b.custodialId);
    }),
  }));
}

// ---- the Credit cards group ------------------------------------------------------------------------------------------------------------------
export interface LiabilityAccount {
  /** The ledger account. */
  accountId: string;
  /** The card it stands for; null on an account added by hand under Credit cards. */
  custodialId: string | null;
  /** The card's name, or the hand-added account's name. */
  name: string;
  institution: string | null;
  accountType: AccountType | null;
  /** Its own lines' signed sum, negated: a card owing 100 reads 100.0000. */
  owed: Decimal;
}

/**
 * Every leaf account under Credit cards (system_key `credit_cards`), cards and hand-added accounts alike, a zero one included; owed descending,
 * then name, then account id. The owed amounts sum to balanceSheet's credit_cards group by construction.
 */
export async function liabilityAccounts(tx: Tx, entityId: string, asOf: string): Promise<LiabilityAccount[]> {
  checkEntity(entityId);
  checkAsOf(asOf);
  const res = await tx.execute<{ id: string; cid: string | null; name: string; institution: string | null; account_type: AccountType | null; owed: string }>(sql`
    -- POLY-238: each account's book read once, then joined: no plan re-reads the entity's lines per account, with or without statistics.
    WITH x AS MATERIALIZED (
      SELECT l.account_id, sum(l.base_amount) AS base_amount
        FROM public.journal_line l CROSS JOIN LATERAL (SELECT e.posting_date FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = l.entry_id OFFSET 0) e
       WHERE l.entity_id = ${entityId}::uuid AND e.posting_date <= ${asOf}::date
       GROUP BY l.account_id)
    SELECT a.id, c.id AS cid, coalesce(c.name, a.name) AS name, c.institution, c.account_type,
           (-coalesce(sum(x.base_amount), 0))::numeric(24,4)::text AS owed
      FROM public.ledger_account a
      LEFT JOIN public.custodial_account c ON c.entity_id = ${entityId}::uuid AND c.id = a.custodial_account_id
      LEFT JOIN x ON x.account_id = a.id
     WHERE a.entity_id = ${entityId}::uuid AND a.id IN ${CARD_LEAVES(entityId)}
     GROUP BY a.id, c.id`);
  return res.rows
    .map((r) => ({ accountId: r.id, custodialId: r.cid, name: r.name, institution: r.institution, accountType: r.account_type, owed: r.owed }))
    .sort((a, b) => {
      const d = toScaled(b.owed) - toScaled(a.owed);
      return d > 0n ? 1 : d < 0n ? -1 : cmp(a.name, b.name) || cmp(a.accountId, b.accountId);
    });
}

// ---- the rows' sparklines (POLY-226) -----------------------------------------------------------------------------------------------------------
export interface RowSeries {
  /** The row's key: the custodialId of a cash-nature row, the ledger accountId of a Credit cards row. */
  key: string;
  /** netWorthSeries' dates for the range, oldest first, from the first on or after the row's first posted line; none without one. */
  points: { date: string; book: Decimal }[];
}

function seriesDates(asOf: string, range: SeriesRange): string[] {
  const dates: string[] = [];
  if (range === '1m') {
    for (let d = monthsBefore(asOf, 1); d <= asOf; d = nextDay(d)) dates.push(d);
  } else {
    for (let k = 12; k >= 0; k--) dates.push(monthsBefore(asOf, k));
  }
  return dates;
}

/**
 * The book balance series of every row that carries a sparkline (DESIGN §5.2): each cash-nature row accountGroups lists (its custodial's
 * cash-nature lines) and each liabilityAccounts row (owed: its lines negated). One query for all rows: lines before the range's first date
 * fold into that date's bucket, so the rows returned are at most one per row per day of the range.
 */
export async function rowSeries(tx: Tx, entityId: string, asOf: string, range: SeriesRange): Promise<RowSeries[]> {
  checkEntity(entityId);
  checkAsOf(asOf);
  if (range !== '1m' && range !== '1y') throw new LedgerInputError('bad_range', 'range is 1m or 1y');
  const dates = seriesDates(asOf, range);
  const from = dates[0]!;
  const res = await tx.execute<{ key: string; other: boolean; d: string | null; s: string | null; first: string | null }>(sql`
    WITH r(key, account_id, sign, other) AS (
      SELECT a.custodial_account_id::text, a.id, 1,
             EXISTS (SELECT 1 FROM public.ledger_account o
                       CROSS JOIN LATERAL (SELECT ol.base_amount, ol.entry_id FROM public.journal_line ol WHERE ol.entity_id = ${entityId}::uuid AND ol.account_id = o.id OFFSET 0) ol
                       CROSS JOIN LATERAL (SELECT 1 FROM public.journal_entry oe WHERE oe.entity_id = ${entityId}::uuid AND oe.id = ol.entry_id AND oe.posting_date <= ${asOf}::date OFFSET 0) oe
                      WHERE o.entity_id = ${entityId}::uuid AND o.custodial_account_id = a.custodial_account_id
                        AND o.nature_class IS NOT NULL AND o.nature_class <> 'cash'
                      GROUP BY o.id HAVING sum(ol.base_amount) <> 0)
        FROM public.ledger_account a
       WHERE a.entity_id = ${entityId}::uuid AND a.nature_class = 'cash' AND a.id IN ${NATURE_LISTED(entityId)}
      UNION ALL
      SELECT c.id::text, c.id, -1, false FROM ${CARD_LEAVES(entityId)} c(id))
    SELECT r.key, bool_or(r.other) AS other, greatest(x.posting_date, ${from}::date)::text AS d,
           (sum(x.base_amount * r.sign))::numeric(24,4)::text AS s,
           (min(min(x.posting_date)) OVER (PARTITION BY r.key))::text AS first
      FROM r
      -- POLY-238: each row's own account's lines, by (entity, account), then each line's entry by id: never the entity's lines per row.
      LEFT JOIN LATERAL (SELECT l.base_amount, e.posting_date FROM public.journal_line l
                           CROSS JOIN LATERAL (SELECT e.posting_date FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = l.entry_id AND e.posting_date <= ${asOf}::date OFFSET 0) e
                          WHERE l.entity_id = ${entityId}::uuid AND l.account_id = r.account_id OFFSET 0) x ON true
     GROUP BY 1, 3
     ORDER BY 1, 3`);
  const byKey = new Map<string, { first: string | null; other: boolean; deltas: { d: string; s: bigint }[] }>();
  for (const row of res.rows) {
    const k = byKey.get(row.key) ?? { first: row.first, other: false, deltas: [] };
    k.other ||= row.other;
    if (row.d !== null && row.s !== null) k.deltas.push({ d: row.d, s: toScaled(row.s) });
    byKey.set(row.key, k);
  }
  const out: RowSeries[] = [];
  for (const [key, { first, other, deltas }] of byKey) {
    // As accountGroups places it: a cash part at $0 is listed only when every other nature part of the custodial is $0 too.
    if (other && deltas.reduce((t, x) => t + x.s, 0n) === 0n) continue;
    const points: RowSeries['points'] = [];
    if (first !== null) {
      let i = 0;
      let run = 0n;
      for (const date of dates) {
        while (i < deltas.length && deltas[i]!.d <= date) run += deltas[i++]!.s;
        if (date >= first) points.push({ date, book: fromScaled(run) });
      }
    }
    out.push({ key, points });
  }
  return out;
}

// ---- when each fed account was last fed (POLY-226) ---------------------------------------------------------------------------------------------
export interface FeedState {
  custodialId: string;
  /** The newest finished_at of a `done` batch on the open feed's connection, ISO UTC; null when it has none ("Not fed yet"). */
  lastFedAt: string | null;
  /** The connection's link health is not ok, or its latest batch (by started_at) failed. */
  attention: boolean;
}

const isoOf = (v: unknown): string => (v instanceof Date ? v : new Date(v as string)).toISOString();

/**
 * Every custodial whose current open feed version names a connection, with when that connection last finished a batch well. An account
 * added by hand or kept by hand (no range, a range with no connection, an ended range) is absent. One query for all rows.
 */
export async function lastFed(tx: Tx, entityId: string): Promise<FeedState[]> {
  checkEntity(entityId);
  const res = await tx.execute<{ custodial: string; fed: Date | string | null; health: string; latest: string | null }>(sql`
    SELECT DISTINCT ON (f.custodial_account_id) f.custodial_account_id AS custodial,
           (SELECT max(b.finished_at) FROM public.import_batch b
             WHERE b.entity_id = ${entityId}::uuid AND b.connection_id = f.connection_id AND b.status = 'done') AS fed,
           k.link_health AS health,
           (SELECT b.status FROM public.import_batch b
             WHERE b.entity_id = ${entityId}::uuid AND b.connection_id = f.connection_id
             ORDER BY b.started_at DESC, b.id DESC LIMIT 1) AS latest
      FROM public.custodial_feed_current f
      JOIN public.provider_connection k ON k.entity_id = ${entityId}::uuid AND k.id = f.connection_id
     WHERE f.entity_id = ${entityId}::uuid AND f.ends_on IS NULL AND f.connection_id IS NOT NULL
     ORDER BY f.custodial_account_id, f.starts_on DESC, f.id`);
  return res.rows.map((r) => ({
    custodialId: r.custodial,
    lastFedAt: r.fed === null ? null : isoOf(r.fed),
    attention: r.health !== 'ok' || r.latest === 'failed',
  }));
}

// ---- hand entries for Recent activity ------------------------------------------------------------------------------------------------------
export interface RecentHandEntry {
  entryId: string;
  journalNumber: string;
  postingDate: string;
  description: string;
  currency: string;
  /** Its one counted line (on a custodial or listed account), signed (debit positive), 2 places; null with two or more (a transfer, shown unsigned from `total`). */
  signedAmount: Decimal | null;
  /** The sum of its debits, 2 places. */
  total: Decimal;
  /** The ledger accounts of its counted lines, distinct: their paths are not categories. */
  countedAccountIds: string[];
}

/**
 * The live hand entries with at least one line on a counted account — a custodial account or one the dashboard lists (RECENT_COUNTED; DESIGN
 * §5.2: an entry with none is not activity), newest posting date first, then highest journal number, at most `limit`. No actor id.
 */
export async function recentHandEntries(tx: Tx, entityId: string, limit: number): Promise<RecentHandEntry[]> {
  checkEntity(entityId);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new LedgerInputError('bad_limit', 'limit is an integer from 1 to 500');
  const res = await tx.execute<{ id: string; journal_number: string; posting_date: string; description: string; currency: string; signed: string; counted_lines: number; total: string; counted_ids: string[] }>(sql`
    -- POLY-244 (build-notes.md): every table is read once, or by a unique key. The lines on counted accounts (journal_line_account_idx)
    -- name the candidate entries; each is read by its key and kept when it is a live hand entry; the newest of them, up to the limit, win; then the winners'
    -- lines are read in one pass by their ids. Without statistics, reading each live entry's lines in turn re-read the entity's line index
    -- per entry (44 s on 100,000 lines), and walking the entries until the limit had a counted line still read them all when few did.
    WITH counted(id) AS MATERIALIZED (${RECENT_COUNTED(entityId)}),
    cand AS MATERIALIZED (
      SELECT DISTINCT e.id, e.journal_number, e.posting_date, e.description
        FROM public.journal_line cl
        CROSS JOIN LATERAL (SELECT e.id, e.journal_number, e.posting_date, e.description FROM public.journal_entry e
                             WHERE e.entity_id = ${entityId}::uuid AND e.id = cl.entry_id AND ${LIVE(entityId)} OFFSET 0) e
       WHERE cl.entity_id = ${entityId}::uuid AND cl.account_id = ANY(ARRAY(SELECT id FROM counted))
       ORDER BY e.posting_date DESC, e.journal_number DESC
       LIMIT ${limit}),
    ln AS MATERIALIZED (
      SELECT l.entry_id, l.account_id, l.currency, l.native_amount FROM public.journal_line l
       WHERE l.entity_id = ${entityId}::uuid AND l.entry_id = ANY(ARRAY(SELECT id FROM cand)))
    SELECT e.id, e.journal_number::text, e.posting_date::text, e.description, min(l.currency) AS currency,
           round(coalesce(sum(l.native_amount) FILTER (WHERE k.id IS NOT NULL), 0), 2)::text AS signed,
           (count(*) FILTER (WHERE k.id IS NOT NULL))::int AS counted_lines,
           round(coalesce(sum(l.native_amount) FILTER (WHERE l.native_amount > 0), 0), 2)::text AS total,
           array_agg(DISTINCT k.id::text) FILTER (WHERE k.id IS NOT NULL) AS counted_ids
      FROM cand e
      JOIN ln l ON l.entry_id = e.id
      LEFT JOIN counted k ON k.id = l.account_id
     GROUP BY e.id, e.journal_number, e.posting_date, e.description
     ORDER BY e.posting_date DESC, e.journal_number DESC`);
  return res.rows.map((r) => ({
    entryId: r.id,
    journalNumber: r.journal_number,
    postingDate: r.posting_date,
    description: r.description,
    currency: r.currency,
    signedAmount: r.counted_lines === 1 ? r.signed : null,
    total: r.total,
    countedAccountIds: r.counted_ids,
  }));
}
