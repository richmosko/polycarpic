// Custodial accounts (POLY-108 arch-ruling §2, §3): the bank, brokerage or card accounts an entity holds, the ledger sub-accounts made for each,
// and the read the Custodial Accounts screen shows. Every function runs on the caller's transaction as the signed-in user (poly_app): no definer,
// no connection opened here. The database's policies decide who may write; a refusal comes back as LedgerRefused, never as a raw 42501.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, LedgerRefused, type Decimal } from './errors.ts';
import { guarded, nextChildNumber } from './internal.ts';

export const ACCOUNT_TYPES = ['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card', 'tax_authority'] as const;
export const NATURE_CLASSES = ['cash', 'fixed_income', 'marketable', 'alternative'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export type NatureClass = (typeof NATURE_CLASSES)[number];

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const MASK = /^[0-9A-Za-z]{4}$/;
const TYPE_WORD: Record<AccountType, string> = {
  checking: 'checking',
  savings: 'savings',
  brokerage: 'brokerage',
  crypto_wallet: 'crypto exchange',
  credit_card: 'credit card',
  tax_authority: 'tax authority',
};
/** The seeded nature parents, by system_key (POLY-65 ruling §2: no code derives a parent from the digits). */
const NATURE_PARENT: Record<NatureClass, string> = { cash: 'cash', fixed_income: 'fixed_income', marketable: 'marketable', alternative: 'alternative' };
/** The liability parent for a credit card's sub-account, and the asset root for other assets. */
const CARDS_PARENT = 'credit_cards';
const ASSETS_ROOT = 'assets';

const len = (s: string): number => Array.from(s).length;


function baseName(institution: string, type: AccountType): string {
  return `${institution} ${TYPE_WORD[type]}`;
}

type Parent = {
  id: string;
  number: string;
};

/** Lock the seeded parent rows by system_key, in number order, and return them by key. A parent that is not there or not visible is `not_found`. */
async function lockParents(tx: Tx, entityId: string, keys: string[]): Promise<Map<string, Parent>> {
  const wanted = [...new Set(keys)].sort();
  const res = await tx.execute<Parent & { system_key: string }>(sql`
    SELECT a.id, a.number, a.system_key FROM public.ledger_account a
    WHERE a.entity_id = ${entityId}::uuid AND a.system_key IN (${sql.join(wanted.map((n) => sql`${n}`), sql`, `)})
    ORDER BY a.number FOR UPDATE`);
  const out = new Map(res.rows.map((r) => [r.system_key, { id: r.id, number: r.number }]));
  if (out.size !== wanted.length) throw new LedgerRefused();
  return out;
}

interface NewAccount {
  entityId: string;
  parent: Parent;
  name: string;
  cls: 'asset' | 'liability';
  nature: NatureClass | null;
  custodialId: string | null;
}
async function insertLedgerAccount(tx: Tx, a: NewAccount): Promise<string> {
  const number = await nextChildNumber(tx, a.entityId, a.parent.number);
  const res = await tx.execute<{ id: string }>(sql`
    INSERT INTO public.ledger_account (entity_id, number, name, parent_id, class, normal_side, currency, nature_class, custodial_account_id)
    VALUES (${a.entityId}::uuid, ${number}, ${a.name}, ${a.parent.id}::uuid, ${a.cls}, ${a.cls === 'asset' ? 'debit' : 'credit'}, 'USD', ${a.nature}, ${a.custodialId}::uuid)
    RETURNING id`);
  return res.rows[0]!.id;
}

type CustodialRow = {
  id: string;
  institution: string;
  account_type: AccountType;
  number_mask: string | null;
};

/** Custodials of the entity with the same type and the same trimmed, case-folded institution, the one given included. */
async function siblingsOf(tx: Tx, entityId: string, type: AccountType, institution: string): Promise<CustodialRow[]> {
  const res = await tx.execute<CustodialRow>(sql`
    SELECT c.id, c.institution, c.account_type, c.number_mask FROM public.custodial_account c
    WHERE c.entity_id = ${entityId}::uuid AND c.account_type = ${type} AND lower(btrim(c.institution)) = lower(btrim(${institution}))
    ORDER BY c.created_at, c.id`);
  return res.rows;
}

const withMask = (base: string, mask: string | null): string => (mask === null ? base : `${base} ··${mask}`);

export interface CreateCustodialInput {
  entityId: string;
  name: string;
  institution: string;
  accountType: AccountType;
  numberLast4?: string;
}

/** Which ledger accounts a new custodial gets at create (arch-ruling §2 O6). */
function subAccountPlan(type: AccountType): { parent: string; cls: 'asset' | 'liability'; nature: NatureClass | null }[] {
  switch (type) {
    case 'checking':
    case 'savings':
    case 'brokerage':
      return [{ parent: NATURE_PARENT.cash, cls: 'asset', nature: 'cash' }];
    case 'crypto_wallet':
      return [{ parent: NATURE_PARENT.alternative, cls: 'asset', nature: 'alternative' }];
    case 'credit_card':
      return [{ parent: CARDS_PARENT, cls: 'liability', nature: null }];
    case 'tax_authority':
      return [];
  }
}

/**
 * Create a custodial account and its sub-accounts in the caller's transaction. Order is fixed (Addendum 1 M2): the custodial INSERT first, so a
 * viewer or non-member is refused there; then the parent locks, the sibling read, the sub-account inserts and the sibling renames.
 */
export async function createCustodialAccount(tx: Tx, i: CreateCustodialInput): Promise<{ id: string }> {
  if (typeof i.entityId !== 'string' || !UUID.test(i.entityId)) throw new LedgerInputError('bad_custodial', 'entityId is not a uuid');
  for (const [k, v] of [['name', i.name], ['institution', i.institution]] as const) {
    if (typeof v !== 'string' || len(v) < 1 || len(v) > 80) throw new LedgerInputError('bad_custodial', `${k} is 1 to 80 characters`);
  }
  if (!(ACCOUNT_TYPES as readonly string[]).includes(i.accountType)) throw new LedgerInputError('bad_custodial', 'accountType is not one of the account types');
  if (i.numberLast4 !== undefined && (typeof i.numberLast4 !== 'string' || !MASK.test(i.numberLast4))) {
    throw new LedgerInputError('bad_custodial', 'numberLast4 is exactly 4 letters or digits');
  }
  const mask = i.numberLast4 === undefined ? null : i.numberLast4.toUpperCase();

  return guarded(async () => {
    const made = await tx.execute<{ id: string }>(sql`
      INSERT INTO public.custodial_account (entity_id, name, institution, account_type, number_mask)
      VALUES (${i.entityId}::uuid, ${i.name}, ${i.institution}, ${i.accountType}, ${mask}) RETURNING id`);
    const id = made.rows[0]!.id;
    const plan = subAccountPlan(i.accountType);
    if (plan.length === 0) return { id };

    const parents = await lockParents(tx, i.entityId, plan.map((p) => p.parent));
    const siblings = (await siblingsOf(tx, i.entityId, i.accountType, i.institution)).filter((s) => s.id !== id);
    const base = baseName(i.institution, i.accountType);
    const name = siblings.length > 0 ? withMask(base, mask) : base;
    for (const p of plan) {
      await insertLedgerAccount(tx, { entityId: i.entityId, parent: parents.get(p.parent)!, name, cls: p.cls, nature: p.nature, custodialId: id });
    }
    // A sibling's sub-account still named exactly as the base name gets its own mask now; a name a user edited is left alone.
    for (const s of siblings) {
      if (s.number_mask === null) continue;
      const sBase = baseName(s.institution, s.account_type);
      await tx.execute(sql`
        UPDATE public.ledger_account SET name = ${withMask(sBase, s.number_mask)}
        WHERE custodial_account_id = ${s.id}::uuid AND name = ${sBase}`);
    }
    return { id };
  });
}

/** The ledger account a custodial holds for a nature class: get, or create under the entity's nature parent (ARCH §3.6). */
export async function subAccountFor(tx: Tx, custodialId: string, nature: NatureClass): Promise<string> {
  if (typeof custodialId !== 'string' || !UUID.test(custodialId)) throw new LedgerInputError('bad_custodial', 'custodialId is not a uuid');
  if (!(NATURE_CLASSES as readonly string[]).includes(nature)) throw new LedgerInputError('bad_custodial', 'nature is not a nature class');
  return guarded(async () => {
    const found = await tx.execute<CustodialRow & { entity_id: string }>(sql`
      SELECT c.id, c.entity_id, c.institution, c.account_type, c.number_mask FROM public.custodial_account c WHERE c.id = ${custodialId}::uuid`);
    const c = found.rows[0];
    if (!c) throw new LedgerRefused();
    const existing = (): Promise<string | null> =>
      tx
        .execute<{ id: string }>(sql`SELECT a.id FROM public.ledger_account a WHERE a.custodial_account_id = ${c.id}::uuid AND a.nature_class = ${nature}`)
        .then((r) => r.rows[0]?.id ?? null);
    const before = await existing();
    if (before) return before;

    const parents = await lockParents(tx, c.entity_id, [NATURE_PARENT[nature]]);
    // Another create may have committed while this one waited for the parent.
    const after = await existing();
    if (after) return after;
    const siblings = await siblingsOf(tx, c.entity_id, c.account_type, c.institution);
    const base = baseName(c.institution, c.account_type);
    const name = siblings.length > 1 ? withMask(base, c.number_mask) : base;
    return insertLedgerAccount(tx, { entityId: c.entity_id, parent: parents.get(NATURE_PARENT[nature])!, name, cls: 'asset', nature, custodialId: c.id });
  });
}

/** An asset with no custodian, such as real estate (criterion 3): under Assets, no nature class, no custodial. */
export async function createOtherAsset(tx: Tx, entityId: string, name: string): Promise<string> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_custodial', 'entityId is not a uuid');
  if (typeof name !== 'string' || len(name) < 1 || len(name) > 120) throw new LedgerInputError('bad_custodial', 'name is 1 to 120 characters');
  return guarded(async () => {
    const parents = await lockParents(tx, entityId, [ASSETS_ROOT]);
    return insertLedgerAccount(tx, { entityId, parent: parents.get(ASSETS_ROOT)!, name, cls: 'asset', nature: null, custodialId: null });
  });
}

export interface CustodialItem {
  id: string;
  name: string;
  institution: string;
  accountType: AccountType;
  numberLast4: string | null;
  createdAt: string;
  book: Decimal;
  cash: Decimal | null;
  market: Decimal | null;
  unrealized: Decimal | null;
}

function checkAsOf(d: unknown): string {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new LedgerInputError('bad_date', 'a date is YYYY-MM-DD');
  const t = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) throw new LedgerInputError('bad_date', `${d} is not a calendar date`);
  return d;
}

const ZERO = '0.0000';

/**
 * One item per custodial except tax authorities, with sums taken in SQL over lines dated on or before `asOf`. A card owing money has a negative
 * book. Market and unrealized are null when the account holds anything but cash: no price feed exists yet.
 */
export async function custodialSummary(tx: Tx, entityId: string, asOf: string): Promise<CustodialItem[]> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  checkAsOf(asOf);
  const res = await tx.execute<{
    id: string;
    name: string;
    institution: string;
    account_type: AccountType;
    number_mask: string | null;
    created_at: string;
    book: string;
    cash: string;
    non_cash: boolean;
  }>(sql`
    WITH bal AS (
      SELECT a.custodial_account_id AS cid, a.nature_class, coalesce(sum(x.base_amount), 0) AS s
      FROM public.ledger_account a
      LEFT JOIN (SELECT l.account_id, l.base_amount FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id
                 WHERE l.entity_id = ${entityId}::uuid AND e.posting_date <= ${asOf}::date) x ON x.account_id = a.id
      WHERE a.entity_id = ${entityId}::uuid AND a.custodial_account_id IS NOT NULL
      GROUP BY a.id)
    SELECT c.id, c.name, c.institution, c.account_type, c.number_mask,
           to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
           coalesce(sum(b.s), 0)::numeric(24,4)::text AS book,
           coalesce(sum(b.s) FILTER (WHERE b.nature_class = 'cash'), 0)::numeric(24,4)::text AS cash,
           coalesce(bool_or(b.nature_class IS NOT NULL AND b.nature_class <> 'cash' AND b.s <> 0), false) AS non_cash
    FROM public.custodial_account c LEFT JOIN bal b ON b.cid = c.id
    WHERE c.entity_id = ${entityId}::uuid AND c.account_type <> 'tax_authority'
    GROUP BY c.id ORDER BY c.created_at, c.id`);
  return res.rows.map((r) => {
    const card = r.account_type === 'credit_card';
    return {
      id: r.id,
      name: r.name,
      institution: r.institution,
      accountType: r.account_type,
      numberLast4: r.number_mask,
      createdAt: r.created_at,
      book: r.book,
      cash: card ? null : r.cash,
      market: r.non_cash ? null : r.book,
      unrealized: r.non_cash || card ? null : ZERO,
    };
  });
}

/** The book reading Allocation uses: the sum over accounts that carry a nature class, in the nature order. Real estate is absent by construction. */
export async function natureTotals(tx: Tx, entityId: string, asOf: string): Promise<{ nature: NatureClass; book: Decimal }[]> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  checkAsOf(asOf);
  const res = await tx.execute<{ nature: NatureClass; book: string }>(sql`
    -- POLY-238: each account's book read once, then joined: no plan re-reads the entity's lines per account, with or without statistics.
    WITH x AS MATERIALIZED (
      SELECT l.account_id, sum(l.base_amount) AS base_amount
        FROM public.journal_line l CROSS JOIN LATERAL (SELECT e.posting_date FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = l.entry_id OFFSET 0) e
       WHERE l.entity_id = ${entityId}::uuid AND e.posting_date <= ${asOf}::date
       GROUP BY l.account_id)
    SELECT a.nature_class AS nature, coalesce(sum(x.base_amount), 0)::numeric(24,4)::text AS book
    FROM public.ledger_account a
    LEFT JOIN x ON x.account_id = a.id
    WHERE a.entity_id = ${entityId}::uuid AND a.nature_class IS NOT NULL
    GROUP BY a.nature_class`);
  return res.rows.sort((p, q) => NATURE_CLASSES.indexOf(p.nature) - NATURE_CLASSES.indexOf(q.nature));
}

export interface Group {
  key: string;
  label: string;
  count: number;
  market: Decimal | null;
  book: Decimal;
  cash: Decimal | null;
  accounts: CustodialItem[];
}
export interface Totals {
  count: number;
  market: Decimal | null;
  book: Decimal | null;
  cash: Decimal | null;
  unrealized: Decimal | null;
  owed: Decimal | null;
  net: Decimal | null;
  netOf: 'market' | 'book';
}

// Decimal strings summed as scaled bigints (4 places), never as floats. No digit bound here: a sum may be longer than one posting.
function toScaled(d: Decimal): bigint {
  const neg = d.startsWith('-');
  const [int = '0', frac = ''] = (neg ? d.slice(1) : d).split('.');
  const v = BigInt(int + frac.padEnd(4, '0').slice(0, 4));
  return neg ? -v : v;
}
function fromScaled(v: bigint): Decimal {
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(5, '0');
  return `${neg ? '-' : ''}${s.slice(0, -4)}.${s.slice(-4)}`;
}
/** Sum, or null when any member is null. */
function sumAll(xs: (Decimal | null)[]): Decimal | null {
  let t = 0n;
  for (const x of xs) {
    if (x === null) return null;
    t += toScaled(x);
  }
  return fromScaled(t);
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byBookThenName = (a: CustodialItem, b: CustodialItem): number => {
  const d = toScaled(b.book) - toScaled(a.book);
  return d > 0n ? 1 : d < 0n ? -1 : cmp(a.name, b.name) || cmp(a.id, b.id);
};

function group(key: string, label: string, members: CustodialItem[]): Group {
  const accounts = [...members].sort(byBookThenName);
  const cashes = accounts.map((a) => a.cash).filter((c): c is Decimal => c !== null);
  return {
    key,
    label,
    count: accounts.length,
    market: sumAll(accounts.map((a) => a.market)),
    book: sumAll(accounts.map((a) => a.book))!,
    cash: cashes.length === 0 ? null : sumAll(cashes),
    accounts,
  };
}

const TYPE_ORDER: AccountType[] = ['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card'];
export const TYPE_GROUP_LABELS: Readonly<Record<string, string>> = { checking: 'Checking', savings: 'Savings', brokerage: 'Brokerage', crypto_wallet: 'Crypto exchanges', credit_card: 'Credit cards' };

/** The screen's groups and totals from the items. Pure. */
export function rollUp(items: CustodialItem[]): { byInstitution: Group[]; byType: Group[]; totals: Totals } {
  const inst = new Map<string, CustodialItem[]>();
  for (const it of items) {
    const k = it.institution.trim().toLowerCase();
    inst.set(k, [...(inst.get(k) ?? []), it]);
  }
  const byInstitution = [...inst.entries()]
    .map(([k, ms]) => {
      const first = [...ms].sort((a, b) => cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id))[0]!;
      return group(k, first.institution, ms);
    })
    .sort((a, b) => {
      const d = toScaled(b.book) - toScaled(a.book);
      return d > 0n ? 1 : d < 0n ? -1 : cmp(a.label, b.label);
    });
  const byType = TYPE_ORDER.flatMap((t) => {
    const ms = items.filter((i) => i.accountType === t);
    return ms.length === 0 ? [] : [group(t, TYPE_GROUP_LABELS[t]!, ms)];
  });

  const assets = items.filter((i) => i.accountType !== 'credit_card');
  const cards = items.filter((i) => i.accountType === 'credit_card');
  // Over no non-card items the four sums are zero, an empty entity and a cards-only one alike (arch-ruling Addendum 3).
  const market = sumAll(assets.map((i) => i.market));
  const book = sumAll(assets.map((i) => i.book));
  const owed = cards.length === 0 ? null : sumAll(cards.map((i) => i.book));
  const lead = market ?? book;
  return {
    byInstitution,
    byType,
    totals: {
      count: items.length,
      market,
      book,
      cash: sumAll(assets.map((i) => i.cash)),
      unrealized: sumAll(assets.map((i) => i.unrealized)),
      owed,
      net: owed === null || lead === null ? null : fromScaled(toScaled(lead) + toScaled(owed)),
      netOf: market !== null ? 'market' : 'book',
    },
  };
}

/** POLY-216 ruling §4: what the Custodial Accounts card needs to offer Adjust balance and Set opening balance on a linked account. */
export interface LinkedInfo {
  custodialId: string;
  /** A manager, the custodial account has an active locked account, and it has a current feed range (an unfed account takes no adjustment). */
  canAdjust: boolean;
  lockedAccountId: string | null;
  /** The live opening balance on the locked account. */
  opening: { entryId: string; journalNumber: string; date: string } | null;
  /** POLY-220 §4: the current feed ranges, earliest first. `end` null is the open range. `provider` is the provider account the feed was opened with. */
  ranges: FeedRangeInfo[];
  /** The latest live hand line (`manual` or `opening`) on the locked account, and how many live hand entries it holds. */
  latestHand: { date: string; journalNumber: string } | null;
  handCount: number;
  /**
   * POLY-220 Addendum 6: the By hand gaps around the current ranges, in date order, half-open `[start, end)`. Before the first range (`start` null), between two
   * ranges (never a zero-day gap), after the last range when it has ended (`end` null); an account with no range has one span, null to null. `count` is the live
   * `manual` entries dated inside the span (no opening, no adjustment, no reversed entry); `latest` the latest of them.
   */
  handSpans: HandSpan[];
  /** The earliest live import or adjustment line on or after the open range's start (the floor for moving it later), or null. */
  firstPostedImport: string | null;
  /** Raw rows no current range covers, for every member (V1). */
  held: { count: number };
  /** Every move of a feed start, newest first. A viewer sees `by` as `{kind: 'manager'}` with no name (Addendum 6 correction). */
  moves: { from: string; to: string; by: { kind: 'member'; name: string } | { kind: 'former' } | { kind: 'manager' }; at: string; reason: string }[];
  /** A manager, and a range is open. */
  canMove: boolean;
  /** Live adjustments dated this calendar year (UTC): how many, their net signed amount on the locked account, and the latest. */
  adjustments: { count: number; net: Decimal; last: { date: string; reason: string } | null };
  /** Raw rows still For review (unposted): how many and the earliest. */
  staged: { count: number; first: { date: string; payee: string; amount: Decimal } | null };
}

export interface HandSpan {
  start: string | null;
  end: string | null;
  count: number;
  latest: { date: string; journalNumber: string } | null;
}

/** The gaps around the ranges (Addendum 6): the pure shape, before the entries are counted into it. */
function spanBounds(rs: { start: string; end: string | null }[]): { start: string | null; end: string | null }[] {
  if (rs.length === 0) return [{ start: null, end: null }];
  const out: { start: string | null; end: string | null }[] = [{ start: null, end: rs[0]!.start }];
  for (let i = 1; i < rs.length; i++) {
    const prev = rs[i - 1]!;
    if (prev.end !== null && prev.end < rs[i]!.start) out.push({ start: prev.end, end: rs[i]!.start });
  }
  const last = rs[rs.length - 1]!;
  if (last.end !== null) out.push({ start: last.end, end: null });
  return out;
}

export interface FeedRangeInfo {
  id: string;
  start: string;
  end: string | null;
  provider: { name: string; mask: string | null; institution: string; unlinkedAt: string | null } | null;
}

export async function linkedInfo(tx: Tx, entityId: string, manager: boolean): Promise<LinkedInfo[]> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  const base = await tx.execute<{ custodial: string; locked: string | null; inactive: boolean | null }>(sql`
    SELECT c.id AS custodial, a.id AS locked, a.inactive_at IS NOT NULL AS inactive
      FROM public.custodial_account c
      LEFT JOIN public.ledger_account a ON a.entity_id = c.entity_id AND a.custodial_account_id = c.id
           AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
     WHERE c.entity_id = ${entityId}::uuid AND c.account_type <> 'tax_authority'
     ORDER BY c.created_at, c.id`);
  const openings = await tx.execute<{ account_id: string; id: string; journal_number: string; date: string }>(sql`
    SELECT l.account_id, e.id, e.journal_number::text, e.posting_date::text AS date FROM public.journal_entry e JOIN public.journal_line l ON l.entry_id = e.id
     WHERE e.entity_id = ${entityId}::uuid AND e.source_ref = 'opening' AND e.reverses_entry_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)`);
  const adj = await tx.execute<{ custodial: string; n: string; net: string }>(sql`
    SELECT a.custodial_account_id AS custodial, count(*)::text AS n, coalesce(sum(l.native_amount), 0)::numeric(24,4)::text AS net
      FROM public.journal_entry e
      JOIN public.journal_line l ON l.entity_id = e.entity_id AND l.entry_id = e.id
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id AND a.custodial_account_id IS NOT NULL
     WHERE e.entity_id = ${entityId}::uuid AND e.source_ref = 'adjustment' AND e.reverses_entry_id IS NULL
       AND e.posting_date >= date_trunc('year', (statement_timestamp() AT TIME ZONE 'UTC'))::date
       AND e.posting_date < (date_trunc('year', (statement_timestamp() AT TIME ZONE 'UTC')) + interval '1 year')::date
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)
     GROUP BY a.custodial_account_id`);
  const lastAdj = await tx.execute<{ custodial: string; date: string; reason: string }>(sql`
    SELECT DISTINCT ON (a.custodial_account_id) a.custodial_account_id AS custodial, e.posting_date::text AS date, e.description AS reason
      FROM public.journal_entry e
      JOIN public.journal_line l ON l.entity_id = e.entity_id AND l.entry_id = e.id
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id AND a.custodial_account_id IS NOT NULL
     WHERE e.entity_id = ${entityId}::uuid AND e.source_ref = 'adjustment' AND e.reverses_entry_id IS NULL
       AND e.posting_date >= date_trunc('year', (statement_timestamp() AT TIME ZONE 'UTC'))::date
       AND e.posting_date < (date_trunc('year', (statement_timestamp() AT TIME ZONE 'UTC')) + interval '1 year')::date
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)
     ORDER BY a.custodial_account_id, e.posting_date DESC, e.journal_number DESC`);
  const staged = await tx.execute<{ custodial: string; n: string; date: string | null; payee: string | null; amount: string | null }>(sql`
    SELECT p.custodial_account_id AS custodial, count(*)::text AS n,
           (array_agg(r.posted_date::text ORDER BY r.posted_date, r.id))[1] AS date,
           (array_agg(r.payee ORDER BY r.posted_date, r.id))[1] AS payee,
           (array_agg(round(r.amount, 2)::text ORDER BY r.posted_date, r.id))[1] AS amount
      FROM public.raw_transaction r JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
     WHERE r.entity_id = ${entityId}::uuid AND r.status = 'unposted' AND p.custodial_account_id IS NOT NULL
       AND app.feed_start_at(r.entity_id, p.custodial_account_id, r.posted_date) IS NOT NULL
     GROUP BY p.custodial_account_id`);
  const ranges = await tx.execute<{ custodial: string; id: string; start: string; end: string | null; name: string | null; mask: string | null; institution: string | null; unlinked_at: string | null }>(sql`
    SELECT f.custodial_account_id AS custodial, f.id, f.starts_on::text AS start, f.ends_on::text AS end, p.name, p.mask, p.institution, p.unlinked_at
      FROM public.custodial_feed_current f
      -- POLY-221 C6: an open range names a linked connection's account mapped to it when there is one, its own account first; an ended range names its own.
      LEFT JOIN LATERAL (
        SELECT q.name, q.number_mask AS mask, k.provider AS institution, k.unlinked_at::text AS unlinked_at
          FROM public.provider_account q
          JOIN public.provider_connection k ON k.entity_id = ${entityId}::uuid AND k.id = q.connection_id
         WHERE q.entity_id = ${entityId}::uuid
           AND (q.id = f.provider_account_id OR (f.ends_on IS NULL AND q.custodial_account_id = f.custodial_account_id AND k.state = 'linked'))
         ORDER BY (k.state = 'linked') DESC, (q.id = f.provider_account_id) DESC, q.id
         LIMIT 1) p ON true
     WHERE f.entity_id = ${entityId}::uuid
     ORDER BY f.starts_on, f.id`);
  const hand = await tx.execute<{ custodial: string; n: string; date: string; journal_number: string }>(sql`
    SELECT h.custodial, count(*) OVER (PARTITION BY h.custodial)::text AS n, h.date, h.journal_number FROM (
    SELECT DISTINCT a.custodial_account_id AS custodial, e.posting_date::text AS date, e.journal_number::text AS journal_number, e.posting_date AS d, e.journal_number AS jn
      FROM public.journal_entry e
      JOIN public.journal_line l ON l.entity_id = e.entity_id AND l.entry_id = e.id
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id AND a.custodial_account_id IS NOT NULL
      JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
     WHERE e.entity_id = ${entityId}::uuid AND e.source_ref IN ('manual', 'opening') AND e.reverses_entry_id IS NULL
       AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)
    ) h ORDER BY h.custodial, h.d DESC, h.jn DESC`);
  const manuals = await tx.execute<{ custodial: string; date: string; journal_number: string }>(sql`
    SELECT DISTINCT a.custodial_account_id AS custodial, e.posting_date::text AS date, e.journal_number::text AS journal_number
      FROM public.journal_entry e
      JOIN public.journal_line l ON l.entity_id = e.entity_id AND l.entry_id = e.id
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id AND a.custodial_account_id IS NOT NULL
      JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
     WHERE e.entity_id = ${entityId}::uuid AND e.source_ref = 'manual' AND e.reverses_entry_id IS NULL
       AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)`);
  const firstImp = await tx.execute<{ custodial: string; date: string }>(sql`
    SELECT a.custodial_account_id AS custodial, min(e.posting_date)::text AS date
      FROM public.journal_entry e
      JOIN public.journal_line l ON l.entity_id = e.entity_id AND l.entry_id = e.id
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id AND a.custodial_account_id IS NOT NULL
      JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
      JOIN public.custodial_feed_current f ON f.entity_id = a.entity_id AND f.custodial_account_id = a.custodial_account_id AND f.ends_on IS NULL
     WHERE e.entity_id = ${entityId}::uuid AND e.source_ref IN ('import', 'adjustment') AND e.reverses_entry_id IS NULL AND e.posting_date >= f.starts_on
       AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)
     GROUP BY a.custodial_account_id`);
  const held = await tx.execute<{ custodial: string; n: string }>(sql`
    SELECT p.custodial_account_id AS custodial, count(*)::text AS n
      FROM public.raw_transaction r JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
     WHERE r.entity_id = ${entityId}::uuid AND r.status = 'unposted' AND p.custodial_account_id IS NOT NULL
       AND app.feed_start_at(r.entity_id, p.custodial_account_id, r.posted_date) IS NULL
     GROUP BY p.custodial_account_id`);
  const moves = await tx.execute<{ custodial: string; from: string; to: string; at: string; reason: string; name: string | null }>(sql`
    SELECT m.custodial_account_id AS custodial, m.moved_from::text AS from, m.starts_on::text AS to, m.created_at::text AS at, m.reason, u.name
      FROM public.custodial_feed_range m
      LEFT JOIN app.my_entity_members() u ON u.entity_id = m.entity_id AND u.user_id = m.actor_user_id
     WHERE m.entity_id = ${entityId}::uuid AND m.kind = 'moved'
     ORDER BY m.created_at DESC, m.id DESC`);
  const open = new Map(openings.rows.map((r) => [r.account_id, { entryId: r.id, journalNumber: r.journal_number, date: r.date }]));
  const manualBy = new Map<string, { date: string; journalNumber: string }[]>();
  for (const r of manuals.rows) manualBy.set(r.custodial, [...(manualBy.get(r.custodial) ?? []), { date: r.date, journalNumber: r.journal_number }]);
  const adjBy = new Map(adj.rows.map((r) => [r.custodial, r]));
  const lastBy = new Map(lastAdj.rows.map((r) => [r.custodial, r]));
  const stagedBy = new Map(staged.rows.map((r) => [r.custodial, r]));
  const rangesBy = new Map<string, FeedRangeInfo[]>();
  for (const r of ranges.rows) {
    const one: FeedRangeInfo = { id: r.id, start: r.start, end: r.end, provider: r.name === null ? null : { name: r.name, mask: r.mask, institution: r.institution ?? '', unlinkedAt: r.unlinked_at } };
    rangesBy.set(r.custodial, [...(rangesBy.get(r.custodial) ?? []), one]);
  }
  const handBy = new Map<string, { n: string; date: string; journal_number: string }>();
  for (const r of hand.rows) if (!handBy.has(r.custodial)) handBy.set(r.custodial, r);
  const impBy = new Map(firstImp.rows.map((r) => [r.custodial, r.date]));
  const heldBy = new Map(held.rows.map((r) => [r.custodial, Number(r.n)]));
  const movesBy = new Map<string, LinkedInfo['moves']>();
  for (const r of moves.rows) {
    movesBy.set(r.custodial, [...(movesBy.get(r.custodial) ?? []), { from: r.from, to: r.to, by: !manager ? { kind: 'manager' as const } : r.name === null ? { kind: 'former' as const } : { kind: 'member' as const, name: r.name }, at: r.at, reason: r.reason }]);
  }
  return base.rows.map((b) => {
    const rs = rangesBy.get(b.custodial) ?? [];
    const h = handBy.get(b.custodial);
    const a = adjBy.get(b.custodial);
    const l = lastBy.get(b.custodial);
    const s = stagedBy.get(b.custodial);
    return {
      custodialId: b.custodial,
      canAdjust: manager && b.locked !== null && b.inactive === false && rs.length > 0,
      lockedAccountId: b.locked,
      opening: b.locked === null ? null : (open.get(b.locked) ?? null),
      ranges: rs,
      latestHand: h ? { date: h.date, journalNumber: h.journal_number } : null,
      handCount: h ? Number(h.n) : 0,
      handSpans: spanBounds(rs).map((sp): HandSpan => {
        const inside = (manualBy.get(b.custodial) ?? []).filter((m) => (sp.start === null || m.date >= sp.start) && (sp.end === null || m.date < sp.end));
        const latest = inside.reduce<{ date: string; journalNumber: string } | null>(
          (best, m) => (best === null || m.date > best.date || (m.date === best.date && Number(m.journalNumber) > Number(best.journalNumber)) ? m : best),
          null,
        );
        return { start: sp.start, end: sp.end, count: inside.length, latest };
      }),
      firstPostedImport: impBy.get(b.custodial) ?? null,
      held: { count: heldBy.get(b.custodial) ?? 0 },
      moves: movesBy.get(b.custodial) ?? [],
      canMove: manager && rs.some((r) => r.end === null),
      adjustments: { count: a ? Number(a.n) : 0, net: a?.net ?? ZERO, last: l ? { date: l.date, reason: l.reason } : null },
      staged: { count: s ? Number(s.n) : 0, first: s && s.date !== null ? { date: s.date, payee: s.payee ?? '', amount: s.amount ?? '0.00' } : null },
    };
  });
}
