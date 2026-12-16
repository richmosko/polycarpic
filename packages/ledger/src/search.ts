// Header search's ledger statements (POLY-225 ruling §1, §3, §5; seceng SC1, SC6, SC7, SC8). Each runs on the caller's transaction, under
// row-level security, and carries `entity_id = ANY($ids::uuid[])` with the membership array as one bound parameter besides the policy: the
// planner then reads the caller's entities through their indexes, and a later permissive policy cannot widen search. The array comes from the
// composer (app.visible_entities() in the same snapshot), never from a client. The query reaches to_tsquery as one bound parameter built of
// letter-and-digit tokens only. No statement here names raw_transaction_payload or selects raw_transaction.memo.
import { sql, type Tx } from '@poly/db';

type SQL = ReturnType<typeof sql>;

/** What the composer matches with: `tsquery` is `tok1:* & tok2:*`; `prefix` is the lower-cased query, for account number prefixes. */
export interface SearchMatch {
  tsquery: string;
  prefix: string;
}

export interface SearchAccountHit {
  entityId: string;
  accountId: string;
  number: string;
  name: string;
  inactive: boolean;
  custodial: { accountType: string; last4: string | null; institution: string } | null;
  path: string;
}

/** A Posted unit: a posted bank row whose draft links a live entry (`imported`, id = the raw row), or a live hand entry (`manual`, id = the entry). */
export interface SearchPostedHit {
  entityId: string;
  kind: 'imported' | 'manual';
  id: string;
  entryId: string;
  postedDate: string;
  journalNumber: string;
  /** The bank's payee (imported, uncleaned) or the entry's description. */
  label: string;
  /** The names of the entry's lines on accounts that are not custodial, in line order. */
  categories: string[];
  /** The first line memo, in line order, that matches the query; null when none does. Uncleaned. */
  memoMatch: string | null;
  /** The bank row's signed amount, or a hand entry's sum of debits. */
  amount: string;
  currency: string;
  /** The custodial account's name (else the provider account's) for a bank row; for a hand entry, its first custodial line's. */
  bankAccount: string | null;
}

/** A Journal ID's entry: `ledger` when it is a reversal or no longer live (it opens in the General Ledger). */
export interface SearchJournalHit extends Omit<SearchPostedHit, 'kind'> {
  kind: 'imported' | 'manual' | 'ledger';
}

export interface Found<T> {
  rows: T[];
  total: number;
}

const ids = (entityIds: readonly string[]): SQL => sql`${sql.param([...entityIds])}::uuid[]`;
const query = (m: SearchMatch): SQL => sql`to_tsquery('simple'::regconfig, ${m.tsquery})`;

/**
 * Accounts (ruling §1): every ledger account of the searched entities, inactive included. A match is a word prefix of the account name, or for
 * a custodial account of its custodial name or institution (computed on read), or a prefix of `number` or of `number_mask`. Ordered by number,
 * entity name, id. `total` is the exact count of matches.
 */
export async function searchAccounts(tx: Tx, entityIds: readonly string[], m: SearchMatch, limit: number): Promise<Found<SearchAccountHit>> {
  if (entityIds.length === 0) return { rows: [], total: 0 };
  const res = await tx.execute<{ entity_id: string; id: string; number: string; name: string; inactive: boolean; account_type: string | null; number_mask: string | null; institution: string | null; path: string; total: string }>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.entity_id, a.name::text AS path FROM public.ledger_account a WHERE a.entity_id = ANY(${ids(entityIds)}) AND a.parent_id IS NULL
      UNION ALL
      SELECT c.id, c.entity_id, tree.path || ' › ' || c.name FROM public.ledger_account c JOIN tree ON c.entity_id = tree.entity_id AND c.parent_id = tree.id
       WHERE c.entity_id = ANY(${ids(entityIds)})
    ), hit AS (
      SELECT a.entity_id, a.id, a.number, a.name, a.inactive_at IS NOT NULL AS inactive, c.account_type, c.number_mask, c.institution
        FROM public.ledger_account a
        LEFT JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
       WHERE a.entity_id = ANY(${ids(entityIds)})
         AND (to_tsvector('simple'::regconfig, concat_ws(' ', a.name, c.name, c.institution)) @@ ${query(m)}
              OR starts_with(lower(a.number), ${m.prefix}) OR starts_with(lower(c.number_mask), ${m.prefix}))
    )
    SELECT hit.entity_id, hit.id, hit.number, hit.name, hit.inactive, hit.account_type, hit.number_mask, hit.institution, tree.path,
           count(*) OVER ()::text AS total
      FROM hit
      JOIN tree ON tree.entity_id = hit.entity_id AND tree.id = hit.id
      JOIN public.entity e ON e.id = hit.entity_id
     ORDER BY hit.number COLLATE "C", e.name, hit.id
     LIMIT ${limit}`);
  return {
    total: Number(res.rows[0]?.total ?? 0),
    rows: res.rows.map((r) => ({
      entityId: r.entity_id,
      accountId: r.id,
      number: r.number,
      name: r.name,
      inactive: r.inactive,
      custodial: r.account_type === null ? null : { accountType: r.account_type, last4: r.number_mask, institution: r.institution ?? '' },
      path: r.path,
    })),
  };
}

/** A live entry: not a reversal and not reversed. */
const live = (e: string) => sql.raw(`${e}.reverses_entry_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.journal_entry rv WHERE rv.entity_id = ${e}.entity_id AND rv.reverses_entry_id = ${e}.id)`);

type UnitRow = { kind: 'imported' | 'manual'; entity_id: string; id: string; entry_id: string; posted_date: string; journal_number: string; total: string };

/**
 * Posted (ruling §1): the Posted tab's units whose payee (a bank row), entry description or any line memo matches. Newest first: date,
 * journal number as an integer, then the Posted union order (payee or description, amount, id). Each returned unit is then decorated.
 */
export async function searchPosted(tx: Tx, entityIds: readonly string[], m: SearchMatch, limit: number): Promise<Found<SearchPostedHit>> {
  if (entityIds.length === 0) return { rows: [], total: 0 };
  const res = await tx.execute<UnitRow>(sql`
    WITH me AS (
      SELECT e.entity_id, e.id FROM public.journal_entry e WHERE e.entity_id = ANY(${ids(entityIds)}) AND e.description_search @@ ${query(m)}
      UNION
      SELECT l.entity_id, l.entry_id FROM public.journal_line l WHERE l.entity_id = ANY(${ids(entityIds)}) AND l.memo_search @@ ${query(m)}
    ), unit AS (
      SELECT 'imported'::text AS kind, r.entity_id, r.id, d.entry_id, r.posted_date, r.payee AS label, r.amount
        FROM public.raw_transaction r
        JOIN public.draft d ON d.entity_id = r.entity_id AND d.raw_transaction_id = r.id
       WHERE r.entity_id = ANY(${ids(entityIds)}) AND r.status = 'posted' AND d.entry_id IS NOT NULL
         AND (r.payee_search @@ ${query(m)} OR EXISTS (SELECT 1 FROM me WHERE me.entity_id = d.entity_id AND me.id = d.entry_id))
      UNION ALL
      SELECT 'manual'::text, e.entity_id, e.id, e.id, e.posting_date, e.description,
             (SELECT sum(l.native_amount) FROM public.journal_line l WHERE l.entity_id = e.entity_id AND l.entry_id = e.id AND l.native_amount > 0)
        FROM public.journal_entry e
        JOIN me ON me.entity_id = e.entity_id AND me.id = e.id
       WHERE e.entity_id = ANY(${ids(entityIds)}) AND e.source_ref IN ('manual', 'opening', 'adjustment')
    )
    SELECT u.kind, u.entity_id, u.id, u.entry_id, u.posted_date::text, j.journal_number::text, count(*) OVER ()::text AS total
      FROM unit u
      JOIN public.journal_entry j ON j.entity_id = u.entity_id AND j.id = u.entry_id
     WHERE ${live('j')}
     ORDER BY u.posted_date DESC, j.journal_number DESC, u.label, u.amount, u.id
     LIMIT ${limit}`);
  const total = Number(res.rows[0]?.total ?? 0);
  return { total, rows: await decorate(tx, entityIds, m, res.rows) };
}

type DecorRow = { entry_id: string; label: string; amount: string; currency: string; bank_account: string | null; categories: string[]; memo_match: string | null };

/** The fields each returned unit shows. Bank rows and hand entries are read apart, each with the bound array and the returned ids. */
async function decorate<K extends string>(tx: Tx, entityIds: readonly string[], m: SearchMatch | null, units: (Omit<UnitRow, 'kind' | 'total'> & { kind: K })[]): Promise<(Omit<SearchPostedHit, 'kind'> & { kind: K })[]> {
  if (units.length === 0) return [];
  const rawIds = units.filter((u) => u.kind === 'imported').map((u) => u.id);
  const entryIds = [...new Set(units.map((u) => u.entry_id))];
  // Per entry: its non-custodial lines' account names, its first matching memo, its first custodial line's account, the sum of its debits.
  const entries = await tx.execute<{ entry_id: string; description: string; debits: string; currency: string; custodial: string | null; categories: string[]; memo_match: string | null }>(sql`
    SELECT e.id AS entry_id, e.description,
           coalesce(sum(l.native_amount) FILTER (WHERE l.native_amount > 0), 0)::text AS debits,
           min(l.currency) AS currency,
           (array_agg(c.name ORDER BY l.line_no) FILTER (WHERE c.id IS NOT NULL))[1] AS custodial,
           coalesce(array_agg(a.name ORDER BY l.line_no) FILTER (WHERE a.custodial_account_id IS NULL), '{}') AS categories,
           ${m === null ? sql`NULL::text` : sql`(array_agg(l.memo ORDER BY l.line_no) FILTER (WHERE l.memo_search @@ ${query(m)}))[1]`} AS memo_match
      FROM public.journal_entry e
      JOIN public.journal_line l ON l.entity_id = e.entity_id AND l.entry_id = e.id
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
      LEFT JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
     WHERE e.entity_id = ANY(${ids(entityIds)}) AND e.id = ANY(${sql.param(entryIds)}::uuid[])
     GROUP BY e.id, e.description`);
  const byEntry = new Map(entries.rows.map((r) => [r.entry_id, r]));
  const raws = rawIds.length === 0 ? new Map<string, { payee: string; amount: string; currency: string; bank_account: string }>() : new Map(
    (await tx.execute<{ id: string; payee: string; amount: string; currency: string; bank_account: string }>(sql`
      SELECT r.id, r.payee, r.amount::text, r.currency, coalesce(c.name, p.name) AS bank_account
        FROM public.raw_transaction r
        JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
        LEFT JOIN public.custodial_account c ON c.entity_id = r.entity_id AND c.id = p.custodial_account_id
       WHERE r.entity_id = ANY(${ids(entityIds)}) AND r.id = ANY(${sql.param(rawIds)}::uuid[])`)).rows.map((r) => [r.id, r]),
  );
  return units.map((u) => {
    const e = byEntry.get(u.entry_id);
    const raw = u.kind === 'imported' ? raws.get(u.id) : undefined;
    const d: Omit<DecorRow, 'entry_id'> = raw
      ? { label: raw.payee, amount: raw.amount, currency: raw.currency, bank_account: raw.bank_account, categories: e?.categories ?? [], memo_match: e?.memo_match ?? null }
      : { label: e?.description ?? '', amount: e?.debits ?? '0', currency: e?.currency ?? 'USD', bank_account: e?.custodial ?? null, categories: e?.categories ?? [], memo_match: e?.memo_match ?? null };
    return {
      entityId: u.entity_id,
      kind: u.kind,
      id: u.id,
      entryId: u.entry_id,
      postedDate: u.posted_date,
      journalNumber: u.journal_number,
      label: d.label,
      categories: d.categories,
      memoMatch: d.memo_match,
      amount: d.amount,
      currency: d.currency,
      bankAccount: d.bank_account,
    };
  });
}

/**
 * A Journal ID (ruling §1): `journal_number` exact, at most one entry per searched entity, ordered by entity name then id. A live entry linked
 * from a posted bank row opens as that row (the first by date, payee, id); a live hand entry as itself; anything else in the General Ledger.
 */
export async function searchJournal(tx: Tx, entityIds: readonly string[], journalNumber: string): Promise<SearchJournalHit[]> {
  if (entityIds.length === 0) return [];
  const res = await tx.execute<{ kind: 'imported' | 'manual' | 'ledger'; entity_id: string; id: string; entry_id: string; posted_date: string; journal_number: string }>(sql`
    SELECT CASE WHEN NOT (${live('j')}) THEN 'ledger'
                WHEN b.id IS NOT NULL THEN 'imported'
                WHEN j.source_ref IN ('manual', 'opening', 'adjustment') THEN 'manual'
                ELSE 'ledger' END AS kind,
           j.entity_id, coalesce(b.id, j.id) AS id, j.id AS entry_id, coalesce(b.posted_date, j.posting_date)::text AS posted_date, j.journal_number::text
      FROM public.journal_entry j
      JOIN public.entity en ON en.id = j.entity_id
      LEFT JOIN LATERAL (
        SELECT r.id, r.posted_date FROM public.draft d
          JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id AND r.status = 'posted'
         WHERE d.entity_id = j.entity_id AND d.entry_id = j.id
         ORDER BY r.posted_date DESC, r.payee, r.id LIMIT 1
      ) b ON true
     WHERE j.entity_id = ANY(${ids(entityIds)}) AND j.journal_number = ${journalNumber}::bigint
     ORDER BY en.name, j.entity_id`);
  return decorate(tx, entityIds, null, res.rows);
}
