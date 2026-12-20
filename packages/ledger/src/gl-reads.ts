// The General Ledger reads (POLY-206; seceng-206-read.md G1–G13): the chart's balances and computed equity, an account's register, the journal
// list and one entry. Each runs as the caller under row-level security, gates on app.has_role(entity, 'viewer') before any other query (G1),
// filters entity_id itself (G3), and writes nothing (G7). A refused caller, and an account or entry that is not the entity's, is LedgerRefused
// (the routes' one 404); a bad query value, checked after the gate, is LedgerInputError `invalid` (400). No value of a query reaches SQL as text:
// every one is a bound parameter, and a sort is a fixed fragment picked from a table (G8).
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, LedgerRefused } from './errors.ts';
import { UUID } from './entry-sql.ts';
import {
  JOURNAL_SORTS,
  LEDGER_MAX_PAGE,
  LEDGER_PAGE_SIZES,
  type AccountClass,
  type AccountRegister,
  type EntryLeg,
  type EntrySide,
  type JournalList,
  type JournalQuery,
  type JournalRow,
  type JournalSort,
  type LedgerEntry,
  type LedgerEntryStatus,
  type LedgerPageSize,
  type LedgerPostedBy,
  type LedgerTrailEntry,
  type RegisterQuery,
  type RegisterRow,
} from './chart-types.ts';
import { entryTrails } from './manual-reads.ts';

/**
 * The period the chart's income and expense rows count, ending `asOf`: `year` is 1 January of asOf's year to asOf (the Principal, Q-P2), so
 * Income less Expenses on the chart equals the Net income line; `month` would be the month to date.
 */
export const CATEGORY_PERIOD: 'month' | 'year' = 'year';

/** What chartTree adds to the chart (package-internal; reached through chartTree). Keyed by account id. */
export interface ChartBalances {
  asOf: string;
  period: { from: string; to: string };
  byAccount: Map<string, { balance: string; total: string }>;
  equity: { retainedEarnings: string; netIncome: string };
  /** Accounts whose own and descendants' lines, every date, sum to other than zero (a manager's balance-held hint; POLY-244: the same pass). */
  held: Set<string>;
  /** Accounts with at least one journal line, any date, reversals included (POLY-215 contraLock 'entries'; POLY-244: the same pass). */
  lined: Set<string>;
}

/** Today in UTC, as the Dashboard and Custodial Accounts read it. */
export const utcToday = (): string => new Date().toISOString().slice(0, 10);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day as `YYYY-MM-DD`, years 1000 to 9999. */
function isDay(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= '1000-01-01';
}

// ---- money: numeric text at scale 4 in, two decimals out, rounded half away from zero as Postgres's round() does ------------------------------

/** `-?digits(.digits)?` at any scale up to 4 → ten-thousandths. */
function toScaled(s: string): bigint {
  const neg = s.startsWith('-');
  const [whole, frac = ''] = (neg ? s.slice(1) : s).split('.');
  const v = BigInt(whole! + frac.padEnd(4, '0').slice(0, 4));
  return neg ? -v : v;
}
/** Ten-thousandths → two decimals; never "-0.00". */
function money(v: bigint): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const cents = (a + 50n) / 100n;
  if (cents === 0n) return '0.00';
  const digits = cents.toString().padStart(3, '0');
  return `${neg ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}
const onSide = (v: bigint, side: EntrySide): bigint => (side === 'debit' ? v : -v);

// ---- the gate (G1) ------------------------------------------------------------------------------------------------------------------------

/** Member (viewer+) or LedgerRefused; returns whether the caller is a manager. Runs before any other query of a read. */
async function gate(tx: Tx, entityId: string): Promise<{ manager: boolean }> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerRefused();
  const res = await tx.execute<{ member: boolean; manager: boolean }>(
    sql`SELECT coalesce(app.has_role(${entityId}::uuid, 'viewer'), false) AS member, coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager`,
  );
  if (!res.rows[0]?.member) throw new LedgerRefused();
  return { manager: res.rows[0].manager };
}

/** Who posted, as the caller may see it (D54): a viewer never gets a name or an id. Member names are read for a manager only. */
async function postedByOf(tx: Tx, entityId: string, manager: boolean): Promise<(actorId: string) => LedgerPostedBy> {
  if (!manager) return () => ({ kind: 'manager' });
  const res = await tx.execute<{ user_id: string; name: string }>(sql`SELECT m.user_id, m.name FROM app.my_entity_members() m WHERE m.entity_id = ${entityId}::uuid`);
  const names = new Map(res.rows.map((r) => [r.user_id, r.name]));
  return (actorId) => {
    const name = names.get(actorId);
    return name === undefined ? { kind: 'former' } : { kind: 'member', name };
  };
}

// ---- query values (G8): checked after the gate ---------------------------------------------------------------------------------------------

const invalid = (what: string): never => {
  throw new LedgerInputError('invalid', what);
};
function pageOf(v: string | null | undefined): number {
  if (v === null || v === undefined) return 1;
  if (!/^[1-9][0-9]{0,5}$/.test(v)) return invalid('page');
  const n = Number(v);
  return n <= LEDGER_MAX_PAGE ? n : invalid('page');
}
function sizeOf(v: string | null | undefined): LedgerPageSize {
  if (v === null || v === undefined) return LEDGER_PAGE_SIZES[0];
  const n = LEDGER_PAGE_SIZES.find((s) => String(s) === v);
  return n ?? invalid('size');
}

// ---- the chart (inventory §3.1) ------------------------------------------------------------------------------------------------------------

/**
 * Every account's balance and rolled-up total at `asOf`, and the two computed equity lines, in one aggregate query (G9). Called by chartTree
 * after its own gate. Balance-sheet accounts count every line dated on or before `asOf`; income and expense accounts count `period`. Totals roll
 * up by parent id (never by number: POLY-212 renumbers), summed debit-positive and shown on each row's own normal side, so a contra child comes
 * off its parent's total by itself.
 */
export async function chartBalances(tx: Tx, entityId: string, asOf: string): Promise<ChartBalances> {
  if (!isDay(asOf)) throw new LedgerInputError('invalid', 'asOf');
  const yearStart = `${asOf.slice(0, 4)}-01-01`;
  const from = CATEGORY_PERIOD === 'year' ? yearStart : `${asOf.slice(0, 7)}-01`;
  const res = await tx.execute<{ id: string; parent_id: string | null; normal_side: EntrySide; lined: boolean; every: string; s: string; re: string; ni: string }>(sql`
    -- POLY-238: each account's sums read once, in one pass over the entity's lines, then joined: never the lines once per account.
    -- POLY-244: the pass reads every date, so the manager's hints (every line, any date) come from it too; the asOf sums filter by date.
    WITH x AS MATERIALIZED (
      SELECT l.account_id,
             sum(l.base_amount) FILTER (WHERE e.posting_date <= ${asOf}::date) AS upto,
             sum(l.base_amount) FILTER (WHERE e.posting_date <= ${asOf}::date AND e.posting_date >= ${from}::date) AS since_from,
             sum(l.base_amount) FILTER (WHERE e.posting_date <= ${asOf}::date AND e.posting_date < ${yearStart}::date) AS before_year,
             sum(l.base_amount) FILTER (WHERE e.posting_date <= ${asOf}::date AND e.posting_date >= ${yearStart}::date) AS in_year,
             sum(l.base_amount) AS every
        FROM public.journal_line l
        CROSS JOIN LATERAL (SELECT e.posting_date FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = l.entry_id OFFSET 0) e
       WHERE l.entity_id = ${entityId}::uuid
       GROUP BY l.account_id)
    SELECT a.id, a.parent_id, a.normal_side, x.account_id IS NOT NULL AS lined, coalesce(x.every, 0)::numeric(24,4)::text AS every,
           coalesce(CASE WHEN a.class IN ('asset', 'liability', 'equity') THEN x.upto ELSE x.since_from END, 0)::numeric(24,4)::text AS s,
           coalesce(CASE WHEN a.class IN ('income', 'expense') THEN x.before_year END, 0)::numeric(24,4)::text AS re,
           coalesce(CASE WHEN a.class IN ('income', 'expense') THEN x.in_year END, 0)::numeric(24,4)::text AS ni
      FROM public.ledger_account a
      LEFT JOIN x ON x.account_id = a.id
     WHERE a.entity_id = ${entityId}::uuid`);
  const own = new Map<string, bigint>();
  const every = new Map<string, bigint>();
  const lined = new Set<string>();
  const children = new Map<string, string[]>();
  let re = 0n;
  let ni = 0n;
  for (const r of res.rows) {
    own.set(r.id, toScaled(r.s));
    every.set(r.id, toScaled(r.every));
    if (r.lined) lined.add(r.id);
    re += toScaled(r.re);
    ni += toScaled(r.ni);
    if (r.parent_id !== null) children.set(r.parent_id, [...(children.get(r.parent_id) ?? []), r.id]);
  }
  // Post-order over the parent links, iteratively (a deep chart never meets the call stack).
  const total = new Map<string, bigint>();
  const everyTotal = new Map<string, bigint>();
  const roots = res.rows.filter((r) => r.parent_id === null || !own.has(r.parent_id)).map((r) => r.id);
  for (const root of roots) {
    const stack: [string, boolean][] = [[root, false]];
    while (stack.length > 0) {
      const [id, done] = stack.pop()!;
      if (done) {
        total.set(id, (children.get(id) ?? []).reduce((n, c) => n + (total.get(c) ?? 0n), own.get(id) ?? 0n));
        everyTotal.set(id, (children.get(id) ?? []).reduce((n, c) => n + (everyTotal.get(c) ?? 0n), every.get(id) ?? 0n));
        continue;
      }
      stack.push([id, true]);
      for (const c of children.get(id) ?? []) stack.push([c, false]);
    }
  }
  const byAccount = new Map<string, { balance: string; total: string }>();
  for (const r of res.rows) {
    byAccount.set(r.id, { balance: money(onSide(own.get(r.id)!, r.normal_side)), total: money(onSide(total.get(r.id) ?? own.get(r.id)!, r.normal_side)) });
  }
  // Credit-positive: income is stored as credits (negative), so a profit is the negated sum.
  const held = new Set([...everyTotal].filter(([, v]) => v !== 0n).map(([id]) => id));
  return { asOf, period: { from, to: asOf }, byAccount, equity: { retainedEarnings: money(-re), netIncome: money(-ni) }, held, lined };
}

// ---- the register (inventory §3.2; the lead's plan Q-A1, Q-A2) -----------------------------------------------------------------------------

/**
 * One account's register at `asOf` (default UTC today): one row per entry with a line on the account dated on or before `asOf`, newest first
 * (the lead's rules on POLY-206 @ 16ae4221a). An original and its reversal are left out together when both are dated on or before `asOf` and, on
 * an income or expense account, in one calendar year; otherwise each is a row, the original `reversed` once its reversal is dated, the reversal
 * `reversal`. A reversal dated after `asOf` has not happened yet, so its original stays a row. On an income or expense account every year's rows
 * are listed, the running balance restarts at zero each 1 January, `balance` is the year to date as the chart reads it, and `lastOfYear` marks
 * the newest row of each year before asOf's. On any other account `balance` is every line dated on or before `asOf`.
 *
 * One statement (the lead's ruling on qa-measure.md): the account's entries are read once (`ent`, materialized); the pairs are found by a window over
 * their shared key, not a join (a join's estimate grew past the JIT threshold); the running balance and `lastOfYear` share one window sort; the count, the balance and the page come from that one
 * pass, and the count row is always returned, so a page past the end still carries the total.
 */
export async function accountRegister(tx: Tx, entityId: string, accountId: string, q: RegisterQuery, asOf: string = utcToday()): Promise<AccountRegister> {
  await gate(tx, entityId);
  if (typeof accountId !== 'string' || !UUID.test(accountId)) throw new LedgerRefused();
  const acct = await tx.execute<{
    id: string; number: string; name: string; path: string; class: AccountClass; normal_side: EntrySide; contra: boolean; inactive: boolean;
    c_id: string | null; c_name: string | null; c_institution: string | null; c_type: string | null; c_mask: string | null;
  }>(sql`
    WITH RECURSIVE up(id, parent_id, path, steps) AS (
      SELECT a.id, a.parent_id, a.name::text, 0 FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.id = ${accountId}::uuid
      UNION ALL
      SELECT p.id, p.parent_id, p.name || ' › ' || up.path, up.steps + 1
        FROM public.ledger_account p JOIN up ON p.id = up.parent_id
       -- POLY-243 K9: the walk stops below Expenses, so an expense account's path starts at its tax group.
       WHERE p.entity_id = ${entityId}::uuid AND up.steps < 50 AND p.system_key IS DISTINCT FROM 'expenses')
    SELECT a.id, a.number, a.name, (SELECT u.path FROM up u ORDER BY u.steps DESC LIMIT 1) AS path, a.class, a.normal_side, a.contra,
           a.inactive_at IS NOT NULL AS inactive,
           k.id AS c_id, k.name AS c_name, k.institution AS c_institution, k.account_type AS c_type, k.number_mask AS c_mask
      FROM public.ledger_account a
      LEFT JOIN public.custodial_account k ON k.entity_id = ${entityId}::uuid AND k.id = a.custodial_account_id
     WHERE a.entity_id = ${entityId}::uuid AND a.id = ${accountId}::uuid`);
  const a = acct.rows[0];
  if (!a) throw new LedgerRefused();
  const page = pageOf(q.page);
  const size = sizeOf(q.size);
  if (!isDay(asOf)) invalid('asOf');
  const sign = a.normal_side === 'debit' ? sql`1` : sql`-1`;
  const yearly = a.class === 'income' || a.class === 'expense';
  const yearStart = `${asOf.slice(0, 4)}-01-01`;
  // Fixed fragments only (G8): no sql.raw.
  // On a balance-sheet account every pair is in one "year" (0), so a pair in ent is always hidden.
  const yearOf = yearly ? sql`date_part('year', x.posting_date)` : sql`0`;
  const year = yearly ? sql`date_part('year', k.posting_date)` : sql`0`;
  // The chart's figure: income and expense from 1 January of asOf's year (CATEGORY_PERIOD is the year), anything else from the first line.
  const inBalance = yearly ? sql`e.posting_date >= ${yearStart}::date` : sql`true`;
  const lastOfYear = yearly ? sql`(r.next_id IS NULL AND r.posting_date < ${yearStart}::date)` : sql`false`;

  const res = await tx.execute<{
    n: number; s: string;
    entry_id: string | null; journal_number: string | null; posting_date: string | null; description: string | null; status: LedgerEntryStatus | null;
    debit: string | null; credit: string | null; balance: string | null; last_of_year: boolean | null;
    link_number: string | null; link_date: string | null;
  }>(sql`
    WITH ent AS MATERIALIZED (
      SELECT e.id, e.journal_number, e.posting_date, e.description, e.reverses_entry_id, e.replaces_entry_id,
             coalesce(sum(l.base_amount) FILTER (WHERE l.base_amount > 0), 0) AS d,
             coalesce(-sum(l.base_amount) FILTER (WHERE l.base_amount < 0), 0) AS c,
             sum(l.base_amount) AS net, ${inBalance} AS in_balance
        FROM public.journal_line l CROSS JOIN LATERAL (SELECT e.id, e.journal_number, e.posting_date, e.description, e.reverses_entry_id, e.replaces_entry_id FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = l.entry_id OFFSET 0) e
       WHERE l.entity_id = ${entityId}::uuid AND l.account_id = ${accountId}::uuid AND e.posting_date <= ${asOf}::date
       GROUP BY e.id, e.journal_number, e.posting_date, e.description, e.reverses_entry_id, e.replaces_entry_id),
    -- An original and its reversal share one pair key (the original's id). A key held twice in ent is a pair both dated on or before asOf: the
    -- original reads reversed, and the pair is hidden when the year rule allows. A window, not a join, so no estimate grows past ent's rows.
    paired AS (
      SELECT x.*, count(*) OVER pk AS in_ent, min(${yearOf}) OVER pk AS y0, max(${yearOf}) OVER pk AS y1
        FROM ent x
      WINDOW pk AS (PARTITION BY coalesce(x.reverses_entry_id, x.id))),
    kept AS MATERIALIZED (
      SELECT k.*, (k.reverses_entry_id IS NULL AND k.in_ent = 2) AS paired
        FROM paired k
       WHERE NOT (k.in_ent = 2 AND k.y0 = k.y1)),
    run AS (
      SELECT k.*, sum(k.net) OVER w AS after, lead(k.id) OVER w AS next_id
        FROM kept k
      WINDOW w AS (PARTITION BY ${year} ORDER BY k.posting_date, k.journal_number ROWS UNBOUNDED PRECEDING)),
    pg AS (
      SELECT r.* FROM run r ORDER BY r.posting_date DESC, r.journal_number DESC LIMIT ${size} OFFSET ${(page - 1) * size})
    SELECT t.n, t.s, r.id AS entry_id, r.journal_number::text, r.posting_date::text, r.description,
           CASE WHEN r.id IS NULL THEN NULL
                WHEN r.reverses_entry_id IS NOT NULL THEN 'reversal'
                WHEN r.paired THEN 'reversed'
                WHEN r.replaces_entry_id IS NOT NULL
                  OR EXISTS (SELECT 1 FROM public.journal_entry_original g WHERE g.entity_id = ${entityId}::uuid AND g.entry_id = r.id) THEN 'corrected'
                ELSE 'posted' END AS status,
           round(r.d, 2)::text AS debit, round(r.c, 2)::text AS credit, round(r.after * ${sign}, 2)::text AS balance,
           ${lastOfYear} AS last_of_year,
           coalesce(lo.journal_number, lr.journal_number)::text AS link_number, coalesce(lo.posting_date, lr.posting_date)::text AS link_date
      FROM (SELECT (SELECT count(*) FROM kept)::int AS n,
                   (SELECT coalesce(sum(net) FILTER (WHERE in_balance), 0) FROM ent)::numeric(24,4)::text AS s) t
      LEFT JOIN pg r ON true
      -- The link, one lookup per column so each is served by its own unique index (an "or" across the two is served by neither): a
      -- reversal links to its original (journal_entry pkey); an original whose reversal is in ent links to it (reverses_entry_id, unique).
      -- The two conditions exclude each other on r.reverses_entry_id, so at most one of lo and lr holds a row.
      LEFT JOIN LATERAL (
        SELECT j.journal_number, j.posting_date FROM public.journal_entry j
         WHERE j.entity_id = ${entityId}::uuid AND j.id = r.reverses_entry_id OFFSET 0) lo ON true
      LEFT JOIN LATERAL (
        SELECT j.journal_number, j.posting_date FROM public.journal_entry j
         WHERE j.entity_id = ${entityId}::uuid AND j.reverses_entry_id = r.id AND r.reverses_entry_id IS NULL AND r.paired OFFSET 0) lr ON true
     ORDER BY r.posting_date DESC, r.journal_number DESC`);
  const head = res.rows[0]!;
  return {
    account: {
      id: a.id, number: a.number, name: a.name, path: a.path, class: a.class, normalSide: a.normal_side, contra: a.contra, inactive: a.inactive,
      custodial: a.c_id === null ? null : { id: a.c_id, name: a.c_name!, institution: a.c_institution!, accountType: a.c_type!, numberLast4: a.c_mask },
    },
    asOf,
    balance: money(onSide(toScaled(head.s), a.normal_side)),
    rows: res.rows.filter((r) => r.entry_id !== null).map((r): RegisterRow => ({
      entryId: r.entry_id!, journalNumber: r.journal_number!, postingDate: r.posting_date!, description: r.description!, status: r.status!,
      debit: twoPlaces(r.debit!), credit: twoPlaces(r.credit!), balance: twoPlaces(r.balance!),
      lastOfYear: r.last_of_year === true,
      link: r.link_number === null ? null : { journalNumber: r.link_number, postingDate: r.link_date! },
    })),
    page,
    size,
    total: head.n,
  };
}

/** Postgres prints a rounded zero as "0.00" and a negative as "-x.yz"; this only guards the "-0.00" a driver could hand back. */
const twoPlaces = (s: string): string => (/^-0\.00$/.test(s) ? '0.00' : s);

// ---- the journal list (inventory §3.3) -----------------------------------------------------------------------------------------------------

/** G8: each sort is a fixed fragment; the input only picks the key. Ties go by journal number in the sort's direction. */
const ORDER: Record<JournalSort, ReturnType<typeof sql>> = {
  date_desc: sql`e.posting_date DESC, e.journal_number DESC`,
  date_asc: sql`e.posting_date ASC, e.journal_number ASC`,
  amount_desc: sql`amt.amount DESC, e.journal_number DESC`,
  amount_asc: sql`amt.amount ASC, e.journal_number ASC`,
  jid_desc: sql`e.journal_number DESC`,
  jid_asc: sql`e.journal_number ASC`,
};

/** The entity's journal entries dated in [from, to], every entry a row (reversals included), sorted and paged. */
export async function journalEntries(tx: Tx, entityId: string, q: JournalQuery): Promise<JournalList> {
  const { manager } = await gate(tx, entityId);
  const today = utcToday();
  const from = q.from ?? `${today.slice(0, 7)}-01`;
  const to = q.to ?? today;
  if (!isDay(from) || !isDay(to) || from > to) invalid('range');
  const sort: JournalSort = q.sort === null || q.sort === undefined ? JOURNAL_SORTS[0] : ((JOURNAL_SORTS as readonly string[]).includes(q.sort) ? (q.sort as JournalSort) : invalid('sort'));
  let page = pageOf(q.page);
  const size = sizeOf(q.size);
  const base = sql`
      FROM public.journal_entry e
      JOIN LATERAL (SELECT coalesce(sum(l.base_amount) FILTER (WHERE l.base_amount > 0), 0) AS amount
                      FROM public.journal_line l WHERE l.entity_id = ${entityId}::uuid AND l.entry_id = e.id) amt ON true
     WHERE e.entity_id = ${entityId}::uuid AND e.posting_date BETWEEN ${from}::date AND ${to}::date`;

  // `focus`: an entry of this entity in the range moves the answer to its page; anything else is ignored (G3).
  if (typeof q.focus === 'string' && UUID.test(q.focus)) {
    const at = await tx.execute<{ rn: number }>(sql`
      SELECT x.rn::int AS rn FROM (SELECT e.id, row_number() OVER (ORDER BY ${ORDER[sort]}) AS rn ${base}) x WHERE x.id = ${q.focus.toLowerCase()}::uuid`);
    if (at.rows[0]) page = Math.ceil(at.rows[0].rn / size);
  }

  const res = await tx.execute<{
    id: string; journal_number: string; posting_date: string; description: string; actor_id: string; amount: string; total: number;
    reverses: string | null; reversed_by: string | null; replaces: string | null; combined: string[] | null;
  }>(sql`
    SELECT e.id, e.journal_number::text, e.posting_date::text, e.description, e.actor_id, round(amt.amount, 2)::text AS amount, count(*) OVER ()::int AS total,
           (SELECT o.journal_number::text FROM public.journal_entry o WHERE o.entity_id = e.entity_id AND o.id = e.reverses_entry_id) AS reverses,
           (SELECT r.journal_number::text FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id) AS reversed_by,
           (SELECT p.journal_number::text FROM public.journal_entry p WHERE p.entity_id = e.entity_id AND p.id = e.replaces_entry_id) AS replaces,
           (SELECT array_agg(o.journal_number::text ORDER BY o.journal_number)
              FROM public.journal_entry_original g JOIN public.journal_entry o ON o.entity_id = g.entity_id AND o.id = g.original_id
             WHERE g.entity_id = e.entity_id AND g.entry_id = e.id) AS combined
    ${base}
     ORDER BY ${ORDER[sort]}
     LIMIT ${size} OFFSET ${(page - 1) * size}`);
  const total = res.rows[0]?.total ?? (await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n ${base}`)).rows[0]?.n ?? 0;
  // Every entry of the entity, any date (no asOf): the same entity filter as the list (G3); the (entity_id, journal_number) key serves it.
  const all = await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid`);
  const by = await postedByOf(tx, entityId, manager);
  return {
    rows: res.rows.map((r): JournalRow => {
      const corrects = [...new Set([...(r.replaces === null ? [] : [r.replaces]), ...(r.combined ?? [])])].sort((x, y) => (BigInt(x) < BigInt(y) ? -1 : 1));
      return {
        entryId: r.id, journalNumber: r.journal_number, postingDate: r.posting_date, description: r.description, postedBy: by(r.actor_id),
        status: statusOf(r.reverses, r.reversed_by, corrects.length > 0), amount: twoPlaces(r.amount),
        reverses: r.reverses, reversedBy: r.reversed_by, corrects,
      };
    }),
    from, to, sort, page, size, total,
    allTotal: all.rows[0]?.n ?? 0,
  };
}

/** A reversal first, then a reversed entry (no longer live), then one that replaces or combines another. */
function statusOf(reverses: string | null, reversedBy: string | null, corrects: boolean): LedgerEntryStatus {
  if (reverses !== null) return 'reversal';
  if (reversedBy !== null) return 'reversed';
  return corrects ? 'corrected' : 'posted';
}

// ---- one entry (inventory §3.4; Q-S1) ------------------------------------------------------------------------------------------------------

/** Every leg of each entry, in line order, with its account's path, tax treatment, class, side, contra flag and whether it is custodial. */
async function legsFor(tx: Tx, entityId: string, ids: readonly string[]): Promise<Map<string, EntryLeg[]>> {
  const out = new Map<string, EntryLeg[]>();
  if (ids.length === 0) return out;
  const res = await tx.execute<{ entry_id: string; account_id: string; number: string; path: string; side: EntrySide; amount: string; memo: string | null; tax_tag: string | null; class: AccountClass; normal_side: EntrySide; contra: boolean; custodial: boolean }>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.number, a.name::text AS path FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid
        -- POLY-243 K9: paths start at the four other roots and at the three groups under Expenses; Expenses is on no path.
        AND ((a.parent_id IS NULL AND a.system_key IS DISTINCT FROM 'expenses')
          OR a.parent_id IN (SELECT x.id FROM public.ledger_account x WHERE x.entity_id = ${entityId}::uuid AND x.system_key = 'expenses' AND x.parent_id IS NULL))
      UNION ALL
      SELECT c.id, c.number, tree.path || ' › ' || c.name FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id WHERE c.entity_id = ${entityId}::uuid)
    SELECT l.entry_id, l.account_id, tree.number, tree.path, CASE WHEN l.native_amount > 0 THEN 'debit' ELSE 'credit' END AS side,
           round(abs(l.native_amount), 2)::text AS amount, l.memo, a.tax_tag, a.class, a.normal_side, a.contra, a.custodial_account_id IS NOT NULL AS custodial
      FROM public.journal_line l
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
      JOIN tree ON tree.id = l.account_id
     WHERE l.entity_id = ${entityId}::uuid AND l.entry_id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
     ORDER BY l.entry_id, l.line_no`);
  for (const r of res.rows) {
    out.set(r.entry_id, [...(out.get(r.entry_id) ?? []), {
      accountId: r.account_id, number: r.number, path: r.path, side: r.side, amount: r.amount, memo: r.memo, taxTag: r.tax_tag,
      class: r.class, normalSide: r.normal_side, contra: r.contra, custodial: r.custodial,
    }]);
  }
  return out;
}

/** One entry with every leg, its trail and who posted it as the caller may see it (D54). */
export async function ledgerEntry(tx: Tx, entityId: string, entryId: string): Promise<LedgerEntry> {
  const { manager } = await gate(tx, entityId);
  if (typeof entryId !== 'string' || !UUID.test(entryId)) throw new LedgerRefused();
  const head = await tx.execute<{
    id: string; journal_number: string; posting_date: string; description: string; actor_id: string; posted_at: string; source_ref: string | null;
    original_source: string | null; reverses: string | null; reversed_by: string | null; replaces: string | null; combined: string[] | null;
  }>(sql`
    SELECT e.id, e.journal_number::text, e.posting_date::text, e.description, e.actor_id,
           to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS posted_at, e.source_ref,
           o.source_ref AS original_source, o.journal_number::text AS reverses,
           (SELECT r.journal_number::text FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id) AS reversed_by,
           (SELECT p.journal_number::text FROM public.journal_entry p WHERE p.entity_id = e.entity_id AND p.id = e.replaces_entry_id) AS replaces,
           (SELECT array_agg(x.journal_number::text ORDER BY x.journal_number)
              FROM public.journal_entry_original g JOIN public.journal_entry x ON x.entity_id = g.entity_id AND x.id = g.original_id
             WHERE g.entity_id = e.entity_id AND g.entry_id = e.id) AS combined
      FROM public.journal_entry e
      LEFT JOIN public.journal_entry o ON o.entity_id = e.entity_id AND o.id = e.reverses_entry_id
     WHERE e.entity_id = ${entityId}::uuid AND e.id = ${entryId}::uuid`);
  const h = head.rows[0];
  if (!h) throw new LedgerRefused();
  const by = await postedByOf(tx, entityId, manager);
  const trail = (await entryTrails(tx, entityId, [h.id])).get(h.id) ?? [];
  // The trail names entries by journal number; their legs are read once, together, by id (no query per trail entry).
  const numbers = [...new Set(trail.map((t) => t.journalNumber))];
  const ids = numbers.length === 0 ? [] : (await tx.execute<{ id: string; journal_number: string }>(sql`
    SELECT e.id, e.journal_number::text FROM public.journal_entry e
     WHERE e.entity_id = ${entityId}::uuid AND e.journal_number IN (${sql.join(numbers.map((n) => sql`${n}::bigint`), sql`, `)})`)).rows;
  const idOf = new Map(ids.map((r) => [r.journal_number, r.id]));
  const legs = await legsFor(tx, entityId, [h.id, ...ids.map((r) => r.id)]);
  const lines = legs.get(h.id) ?? [];
  const cents = lines.filter((l) => l.side === 'debit').reduce((n, l) => n + toScaled(l.amount), 0n);
  const corrects = [...(h.replaces === null ? [] : [h.replaces]), ...(h.combined ?? [])];
  const status = statusOf(h.reverses, h.reversed_by, corrects.length > 0);
  const src = h.source_ref ?? h.original_source;
  return {
    entryId: h.id,
    journalNumber: h.journal_number,
    postingDate: h.posting_date,
    description: h.description,
    postedBy: by(h.actor_id),
    postedAt: h.posted_at,
    status,
    source: src === 'manual' ? 'entry' : src === 'opening' ? 'opening' : src === 'adjustment' ? 'adjustment' : 'import',
    amount: money(cents),
    lines,
    trail: trail.map((t): LedgerTrailEntry => ({
      journalNumber: t.journalNumber, role: t.role, depth: t.depth, postingDate: t.postingDate, postedBy: by(t.actorId), postedAt: t.postedAt,
      lines: legs.get(idOf.get(t.journalNumber) ?? '') ?? [], replacedBy: t.replacedBy,
    })),
    reverses: h.reverses,
    reversedBy: h.reversed_by,
    canCorrect: manager && status !== 'reversal' && status !== 'reversed',
  };
}
