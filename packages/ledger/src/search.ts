// Header search's ledger statements (POLY-225 ruling §1, §3, §5; seceng SC1, SC6, SC7, SC8). Each runs on the caller's transaction, under
// row-level security, and carries `entity_id = ANY($ids::uuid[])` with the membership array as one bound parameter besides the policy: the
// planner then reads the caller's entities through their indexes, and a later permissive policy cannot widen search. The array comes from the
// composer (app.visible_entities() in the same snapshot), never from a client. The query reaches to_tsquery as one bound parameter built of
// letter-and-digit tokens only. No statement here names raw_transaction_payload or selects raw_transaction.memo.
import { sql, type Tx } from '@poly/db';
import { linkedLegs } from './manual-reads.ts';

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

/** A Posted unit: a posted bank row whose draft links a live entry (`bank`, id = the raw row), or a live hand entry (`hand`, id = the entry). */
export interface SearchPostedHit {
  entityId: string;
  kind: 'bank' | 'hand';
  id: string;
  entryId: string;
  postedDate: string;
  journalNumber: string;
  /** The bank's payee (bank, uncleaned) or the entry's description. */
  label: string;
  /** The names of the entry's lines on accounts that are not custodial, in line order. */
  categories: string[];
  /** Every line memo that matches the query, in line order, uncleaned; the composer picks the one shown (ruling §6 clarifications). */
  memoMatches: string[];
  /** The bank row's signed amount, or a hand entry's sum of debits. */
  amount: string;
  /** A hand entry's linked leg, signed (debit positive), as Posted reads it (linkedLegs: an adjustment or an opening on a locked account); else null. */
  signedAmount: string | null;
  currency: string;
  /** The custodial account's name (else the provider account's) for a bank row; for a hand entry, its first custodial line's. */
  bankAccount: string | null;
}

/** A Journal ID's entry. `live` false (a reversal, or reversed) opens in the General Ledger; `bank` when a posted bank row links it. */
export interface SearchJournalHit extends SearchPostedHit {
  live: boolean;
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
      SELECT a.id, a.entity_id, a.name::text AS path, a.system_key FROM public.ledger_account a WHERE a.entity_id = ANY(${ids(entityIds)})
        -- POLY-243 K9: paths start at the roots and at the three groups under Expenses. Expenses is found as itself; no path runs through it.
        AND (a.parent_id IS NULL
          OR a.parent_id IN (SELECT x.id FROM public.ledger_account x WHERE x.entity_id = ANY(${ids(entityIds)}) AND x.system_key = 'expenses' AND x.parent_id IS NULL))
      UNION ALL
      SELECT c.id, c.entity_id, tree.path || ' › ' || c.name, c.system_key FROM public.ledger_account c JOIN tree ON c.entity_id = tree.entity_id AND c.parent_id = tree.id
       WHERE c.entity_id = ANY(${ids(entityIds)}) AND tree.system_key IS DISTINCT FROM 'expenses'
    ), hit AS (
      SELECT a.entity_id, a.id, a.number, a.name, a.inactive_at IS NOT NULL AS inactive, c.account_type, c.number_mask, c.institution
        FROM public.ledger_account a
        LEFT JOIN public.custodial_account c ON c.entity_id = ANY(${ids(entityIds)}) AND c.entity_id = a.entity_id AND c.id = a.custodial_account_id
       WHERE a.entity_id = ANY(${ids(entityIds)})
         AND (to_tsvector('simple'::regconfig, concat_ws(' ', a.name, c.name, c.institution)) @@ ${query(m)}
              OR starts_with(lower(a.number), ${m.prefix}) OR starts_with(lower(c.number_mask), ${m.prefix}))
    )
    SELECT hit.entity_id, hit.id, hit.number, hit.name, hit.inactive, hit.account_type, hit.number_mask, hit.institution, tree.path,
           count(*) OVER ()::text AS total
      FROM hit
      JOIN tree ON tree.entity_id = hit.entity_id AND tree.id = hit.id
      JOIN public.entity e ON e.id = ANY(${ids(entityIds)}) AND e.id = hit.entity_id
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

/** A live entry: not a reversal and not reversed. Search's own (not manual-reads' LIVE): the reversal probe carries the bound array too. */
const live = (e: string, entityIds: readonly string[]): SQL => sql`${sql.raw(e)}.reverses_entry_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.journal_entry rv WHERE rv.entity_id = ANY(${ids(entityIds)}) AND rv.entity_id = ${sql.raw(e)}.entity_id AND rv.reverses_entry_id = ${sql.raw(e)}.id)`;

type UnitRow = { kind: 'bank' | 'hand'; entity_id: string; id: string; entry_id: string; posted_date: string; journal_number: string; total: string };

/**
 * Posted (ruling §1): the Posted tab's units whose payee (a bank row), entry description or any line memo matches. Newest first: date,
 * journal number as an integer, then the Posted union order (payee or description, amount, id). Each returned unit is then decorated.
 */
export async function searchPosted(tx: Tx, entityIds: readonly string[], m: SearchMatch, limit: number): Promise<Found<SearchPostedHit>> {
  if (entityIds.length === 0) return { rows: [], total: 0 };
  const res = await tx.execute<UnitRow>(sql`
    -- POLY-244 (build-notes.md, item 2): every set is read once or by key, and no two large sets are joined. Without statistics the planner
    -- guesses one row everywhere: it re-ran the unit arm per live entry (rows x rows), and joining every matching hand entry to its lines' sum
    -- timed out on 40,000 matches. A hand entry's sum only breaks ties after date, journal number and label, so it is read for the rows that
    -- can reach the limit: those up to the limit, with every row tied with the last on the first three keys.
    WITH me AS MATERIALIZED (
      SELECT e.entity_id, e.id FROM public.journal_entry e WHERE e.entity_id = ANY(${ids(entityIds)}) AND e.description_search @@ ${query(m)}
      UNION
      SELECT l.entity_id, l.entry_id FROM public.journal_line l WHERE l.entity_id = ANY(${ids(entityIds)}) AND l.memo_search @@ ${query(m)}
    ), unit AS MATERIALIZED (
      SELECT 'bank'::text AS kind, r.entity_id, r.id, d.entry_id, r.posted_date, r.payee AS label, r.amount
        FROM public.raw_transaction r
        JOIN public.draft d ON d.entity_id = ANY(${ids(entityIds)}) AND d.entity_id = r.entity_id AND d.raw_transaction_id = r.id
       WHERE r.entity_id = ANY(${ids(entityIds)}) AND r.status = 'posted' AND d.entry_id IS NOT NULL
         AND (r.payee_search @@ ${query(m)} OR d.entry_id IN (SELECT me.id FROM me))
      UNION ALL
      SELECT 'hand'::text, e.entity_id, e.id, e.id, e.posting_date, e.description, NULL::numeric
        FROM me
        CROSS JOIN LATERAL (
          SELECT e.entity_id, e.id, e.posting_date, e.description FROM public.journal_entry e
           WHERE e.entity_id = ANY(${ids(entityIds)}) AND e.entity_id = me.entity_id AND e.id = me.id
             AND e.source_ref IN ('manual', 'opening', 'adjustment') OFFSET 0) e
    ), top AS MATERIALIZED (
      SELECT u.kind, u.entity_id, u.id, u.entry_id, u.posted_date, u.label, u.amount, j.journal_number, count(*) OVER () AS total
        FROM unit u
        CROSS JOIN LATERAL (
          SELECT j.journal_number FROM public.journal_entry j
           WHERE j.entity_id = ANY(${ids(entityIds)}) AND j.entity_id = u.entity_id AND j.id = u.entry_id AND ${live('j', entityIds)} OFFSET 0) j
       ORDER BY u.posted_date DESC, j.journal_number DESC, u.label
       FETCH FIRST ${limit} ROWS WITH TIES
    ), ha AS MATERIALIZED (
      SELECT l.entity_id, l.entry_id, sum(l.native_amount) AS amount FROM public.journal_line l
       WHERE l.entity_id = ANY(${ids(entityIds)}) AND l.native_amount > 0
         AND l.entry_id = ANY(ARRAY(SELECT t.entry_id FROM top t WHERE t.kind = 'hand'))
       GROUP BY l.entity_id, l.entry_id
    )
    SELECT t.kind, t.entity_id, t.id, t.entry_id, t.posted_date::text, t.journal_number::text, t.total::text AS total
      FROM top t
      LEFT JOIN ha ON t.kind = 'hand' AND ha.entity_id = t.entity_id AND ha.entry_id = t.entry_id
     ORDER BY t.posted_date DESC, t.journal_number DESC, t.label, CASE WHEN t.kind = 'hand' THEN ha.amount ELSE t.amount END, t.id
     LIMIT ${limit}`);
  const total = Number(res.rows[0]?.total ?? 0);
  return { total, rows: await decorate(tx, entityIds, m, res.rows) };
}

type DecorRow = { entry_id: string; label: string; amount: string; currency: string; bank_account: string | null; categories: string[]; memo_matches: string[] };

/** The fields each returned unit shows. Bank rows and hand entries are read apart, each with the bound array and the returned ids. */
async function decorate(tx: Tx, entityIds: readonly string[], m: SearchMatch | null, units: readonly Omit<UnitRow, 'total'>[]): Promise<SearchPostedHit[]> {
  if (units.length === 0) return [];
  const rawIds = units.filter((u) => u.kind === 'bank').map((u) => u.id);
  const entryIds = [...new Set(units.map((u) => u.entry_id))];
  // Per entry: its non-custodial lines' account names, its first matching memo, its first custodial line's account, the sum of its debits.
  // POLY-244 (build-notes.md, item 2): each table is read once, by the returned ids, into its own set, and the sets are joined; without
  // statistics a join of the tables themselves re-read the entity's entries once per line.
  const entries = await tx.execute<{ entry_id: string; source_ref: string | null; entity_id: string; description: string; debits: string; currency: string; custodial: string | null; categories: string[]; memo_matches: string[] }>(sql`
    WITH ee AS MATERIALIZED (
      SELECT e.id, e.source_ref, e.entity_id, e.description FROM public.journal_entry e
       WHERE e.entity_id = ANY(${ids(entityIds)}) AND e.id = ANY(${sql.param(entryIds)}::uuid[])
    ), ll AS MATERIALIZED (
      SELECT l.entity_id, l.entry_id, l.line_no, l.account_id, l.native_amount, l.currency, l.memo,
             ${m === null ? sql`false` : sql`l.memo_search @@ ${query(m)}`} AS hit
        FROM public.journal_line l
       WHERE l.entity_id = ANY(${ids(entityIds)}) AND l.entry_id = ANY(${sql.param(entryIds)}::uuid[])
    ), aa AS MATERIALIZED (
      SELECT a.entity_id, a.id, a.name, a.custodial_account_id FROM public.ledger_account a
       WHERE a.entity_id = ANY(${ids(entityIds)}) AND a.id = ANY(ARRAY(SELECT ll.account_id FROM ll))
    ), cc AS MATERIALIZED (
      SELECT c.entity_id, c.id, c.name FROM public.custodial_account c
       WHERE c.entity_id = ANY(${ids(entityIds)}) AND c.id = ANY(ARRAY(SELECT aa.custodial_account_id FROM aa))
    )
    SELECT e.id AS entry_id, e.source_ref, e.entity_id, e.description,
           coalesce(sum(l.native_amount) FILTER (WHERE l.native_amount > 0), 0)::text AS debits,
           min(l.currency) AS currency,
           (array_agg(c.name ORDER BY l.line_no) FILTER (WHERE c.id IS NOT NULL))[1] AS custodial,
           coalesce(array_agg(a.name ORDER BY l.line_no) FILTER (WHERE a.custodial_account_id IS NULL), '{}') AS categories,
           ${m === null ? sql`'{}'::text[]` : sql`coalesce(array_agg(l.memo ORDER BY l.line_no) FILTER (WHERE l.hit), '{}')`} AS memo_matches
      FROM ee e
      JOIN ll l ON l.entity_id = e.entity_id AND l.entry_id = e.id
      JOIN aa a ON a.entity_id = l.entity_id AND a.id = l.account_id
      LEFT JOIN cc c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
     GROUP BY e.id, e.source_ref, e.entity_id, e.description`);
  const byEntry = new Map(entries.rows.map((r) => [r.entry_id, r]));
  // Posted's own read of a hand entry's linked leg, per entity (a hand entry's id is its entry id). SC1 (seceng-225): each entity id comes only
  // from `entries` rows, which passed the bound array and the policy above; never from `units` or anything the client sent.
  const hand = new Set(units.filter((u) => u.kind === 'hand').map((u) => u.entry_id));
  const signed = new Map<string, string>();
  for (const entityId of new Set(entries.rows.filter((r) => hand.has(r.entry_id)).map((r) => r.entity_id))) {
    const legs = await linkedLegs(tx, entityId, entries.rows.filter((r) => r.entity_id === entityId && hand.has(r.entry_id)).map((r) => ({ id: r.entry_id, source_ref: r.source_ref })));
    for (const [id, l] of legs) signed.set(id, l.signed);
  }
  const raws = rawIds.length === 0 ? new Map<string, { payee: string; amount: string; currency: string; bank_account: string }>() : new Map(
    (await tx.execute<{ id: string; payee: string; amount: string; currency: string; bank_account: string }>(sql`
      SELECT r.id, r.payee, r.amount::text, r.currency, coalesce(c.name, p.name) AS bank_account
        FROM public.raw_transaction r
        JOIN public.provider_account p ON p.entity_id = ANY(${ids(entityIds)}) AND p.entity_id = r.entity_id AND p.id = r.provider_account_id
        LEFT JOIN public.custodial_account c ON c.entity_id = ANY(${ids(entityIds)}) AND c.entity_id = r.entity_id AND c.id = p.custodial_account_id
       WHERE r.entity_id = ANY(${ids(entityIds)}) AND r.id = ANY(${sql.param(rawIds)}::uuid[])`)).rows.map((r) => [r.id, r]),
  );
  return units.map((u) => {
    const e = byEntry.get(u.entry_id);
    const raw = u.kind === 'bank' ? raws.get(u.id) : undefined;
    const d: Omit<DecorRow, 'entry_id'> = raw
      ? { label: raw.payee, amount: raw.amount, currency: raw.currency, bank_account: raw.bank_account, categories: e?.categories ?? [], memo_matches: e?.memo_matches ?? [] }
      : { label: e?.description ?? '', amount: e?.debits ?? '0', currency: e?.currency ?? 'USD', bank_account: e?.custodial ?? null, categories: e?.categories ?? [], memo_matches: e?.memo_matches ?? [] };
    return {
      entityId: u.entity_id,
      kind: u.kind,
      id: u.id,
      entryId: u.entry_id,
      postedDate: u.posted_date,
      journalNumber: u.journal_number,
      label: d.label,
      categories: d.categories,
      memoMatches: d.memo_matches,
      amount: d.amount,
      signedAmount: u.kind === 'hand' ? (signed.get(u.entry_id) ?? null) : null,
      currency: d.currency,
      bankAccount: d.bank_account,
    };
  });
}

/**
 * A Journal ID (ruling §1): `journal_number` exact, at most one entry per searched entity, ordered by entity name then id. An entry linked from
 * a posted bank row is that row (the newest by date, then payee, id); any other is the entry itself. Not live: a reversal, or reversed.
 */
export async function searchJournal(tx: Tx, entityIds: readonly string[], journalNumber: string): Promise<SearchJournalHit[]> {
  if (entityIds.length === 0) return [];
  const res = await tx.execute<{ kind: 'bank' | 'hand'; live: boolean; entity_id: string; id: string; entry_id: string; posted_date: string; journal_number: string }>(sql`
    SELECT CASE WHEN b.id IS NOT NULL THEN 'bank' ELSE 'hand' END AS kind, (${live('j', entityIds)}) AS live,
           j.entity_id, coalesce(b.id, j.id) AS id, j.id AS entry_id, coalesce(b.posted_date, j.posting_date)::text AS posted_date, j.journal_number::text
      FROM public.journal_entry j
      JOIN public.entity en ON en.id = ANY(${ids(entityIds)}) AND en.id = j.entity_id
      LEFT JOIN LATERAL (
        SELECT r.id, r.posted_date FROM public.draft d
          JOIN public.raw_transaction r ON r.entity_id = ANY(${ids(entityIds)}) AND r.entity_id = d.entity_id AND r.id = d.raw_transaction_id AND r.status = 'posted'
         WHERE d.entity_id = ANY(${ids(entityIds)}) AND d.entity_id = j.entity_id AND d.entry_id = j.id
         ORDER BY r.posted_date DESC, r.payee, r.id LIMIT 1
      ) b ON true
     WHERE j.entity_id = ANY(${ids(entityIds)}) AND j.journal_number = ${journalNumber}::bigint
     ORDER BY en.name, j.entity_id`);
  const liveOf = new Map(res.rows.map((r) => [r.entry_id, r.live]));
  return (await decorate(tx, entityIds, null, res.rows)).map((h) => ({ ...h, live: liveOf.get(h.entryId) ?? false }));
}
