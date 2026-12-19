// Custodial feed ranges (POLY-220 ruling §4). The writers call the definers of migration 0055 (app.map_provider_account, app.move_feed_start); the reads
// answer the move preview and the held rows. Every function runs on the caller's `withSession` transaction. A refusal of the database is read by its exact
// text and becomes a LedgerInputError; the two that name a date are answered by a re-read after the savepoint's rollback (POLY-216 §8's pattern).
import { sql, type Tx } from '@poly/db';
import { LedgerForbidden, LedgerInputError, LedgerRefused } from './errors.ts';
import { checkDate, TEXT_CONTROLS, UUID } from './entry-sql.ts';
import { createCustodialAccount, type CreateCustodialInput } from './custodial.ts';

type PgFields = { code?: string; message?: string };
const pgFields = (e: unknown): PgFields => {
  const o = e as (PgFields & { cause?: PgFields }) | null;
  return o?.cause?.code !== undefined ? o.cause : (o ?? {});
};

const U = '[0-9a-f-]{36}';
const D = '\\d{4}-\\d{2}-\\d{2}';
const HAND_AFTER = new RegExp(`^custodial account ${U} has an entry by hand dated on or after ${D}$`);
const FEED_OPEN = new RegExp(`^custodial account ${U} already has an open feed$`);
const FEED_OVERLAP = new RegExp(`^custodial account ${U} feed start reaches into an earlier feed$`);
const IMPORT_POSTED = new RegExp(`^custodial account ${U} has an import or adjustment dated before ${D}$`);
const FUTURE = new RegExp(`^feed start ${D} is after today$`);
const NOT_LINKED = new RegExp(`^provider account ${U} is not on a linked connection$`);

/** The locked account of a custodial account (check_import_entry's definition), as a SQL predicate over `a` (ledger_account) and `c` (custodial_account). */
const LOCKED = sql`((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))`;
/** A live entry: not a reversal, and not reversed. */
const LIVE = sql`(e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id))`;

/** The latest live hand line (`manual` or `opening`) on the custodial account's locked account: the date and Journal number a refusal names. */
async function latestHand(tx: Tx, entityId: string, custodialId: string): Promise<{ date: string; journalNumber: string } | null> {
  const res = await tx.execute<{ date: string; journal_number: string }>(sql`
    SELECT e.posting_date::text AS date, e.journal_number::text AS journal_number
      FROM public.journal_line l
      JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
      JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
     WHERE l.entity_id = ${entityId}::uuid AND a.custodial_account_id = ${custodialId}::uuid AND e.source_ref IN ('manual', 'opening') AND ${LOCKED} AND ${LIVE}
     ORDER BY e.posting_date DESC, e.journal_number DESC LIMIT 1`);
  const r = res.rows[0];
  return r ? { date: r.date, journalNumber: r.journal_number } : null;
}

/** The earliest live import or adjustment line on the locked account in `[from, before)`: the date `import_posted` names (Addendum 2 §6 row 4). */
async function earliestPosted(tx: Tx, entityId: string, custodialId: string, from: string, before: string): Promise<string | null> {
  const res = await tx.execute<{ date: string }>(sql`
    SELECT min(e.posting_date)::text AS date
      FROM public.journal_line l
      JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
      JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
      JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
     WHERE l.entity_id = ${entityId}::uuid AND a.custodial_account_id = ${custodialId}::uuid AND e.source_ref IN ('import', 'adjustment')
       AND e.posting_date >= ${from}::date AND e.posting_date < ${before}::date AND ${LOCKED} AND ${LIVE}`);
  return res.rows[0]?.date ?? null;
}

/** The caller's standing for a feed read or write: a non-member, an unknown entity and a custodial account that is not the entity's are the one `LedgerRefused`; a viewer is `LedgerForbidden` when a manager is needed. */
async function requireStanding(tx: Tx, entityId: string, custodialId: string, manager: boolean): Promise<void> {
  const res = await tx.execute<{ member: boolean; manager: boolean; known: boolean }>(sql`
    SELECT coalesce(app.has_role(${entityId}::uuid, 'viewer'), false) AS member, coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager,
           EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = ${entityId}::uuid AND c.id = ${custodialId}::uuid) AS known`);
  const w = res.rows[0]!;
  if (!w.member) throw new LedgerRefused();
  if (manager && !w.manager) throw new LedgerForbidden();
  if (!w.known) throw new LedgerRefused();
}

/** The refusal of a feed write by its exact text, or null when it is not one (the caller rethrows: a 500). */
async function refusal(tx: Tx, entityId: string, custodialId: string | null, e: unknown, openStart?: string, wanted?: string): Promise<LedgerInputError | LedgerRefused | null> {
  const f = pgFields(e);
  const m = typeof f.message === 'string' ? f.message : '';
  if (f.code === 'P0001' && m === 'not_found') return new LedgerRefused();
  if (f.code === '42501' && m === 'step_up_required') return new LedgerInputError('step_up_required', 'a recent second step is required');
  if (f.code === '22023' && m === 'feed start is required') return new LedgerInputError('bad_date', 'a feed start is required');
  if (f.code === '22023' && m === 'feed move reason is not valid') return new LedgerInputError('bad_text', 'a reason is 1 to 500 characters with no control or bidirectional characters');
  if (f.code !== '23514') return null;
  if (HAND_AFTER.test(m)) {
    const h = custodialId === null ? null : await latestHand(tx, entityId, custodialId);
    return new LedgerInputError('hand_entry_after', 'an entry by hand is dated on or after the feed start', h ? { date: h.date, journalNumber: h.journalNumber } : undefined);
  }
  if (FEED_OPEN.test(m)) return new LedgerInputError('feed_open', 'the account already has an open feed');
  if (FEED_OVERLAP.test(m)) return new LedgerInputError('feed_overlap', 'the feed start reaches into an earlier feed');
  if (IMPORT_POSTED.test(m)) {
    const d = custodialId === null || openStart === undefined || wanted === undefined ? null : await earliestPosted(tx, entityId, custodialId, openStart, wanted);
    return new LedgerInputError('import_posted', 'an import or adjustment is dated before the new start', d === null ? undefined : { date: d });
  }
  if (FUTURE.test(m)) return new LedgerInputError('future_date', 'the date is after today');
  if (NOT_LINKED.test(m)) return new LedgerInputError('link_unavailable', 'the provider account is not on a linked connection');
  return null;
}

/** The provider account as the map answers it. */
export interface MappedProviderAccount {
  id: string;
  name: string;
  numberMask: string | null;
  tracked: boolean;
  custodialAccountId: string | null;
}

/**
 * Map a provider account to a custodial account, or unmap it (`custodialAccountId` null). A map that opens a range needs `feedStart`; the definer takes the
 * step-up, the role and the dates. Runs in a savepoint, so a refusal that names a date can be answered by a read on the caller's transaction.
 */
export async function mapProviderAccount(
  tx: Tx,
  entityId: string,
  providerAccountId: string,
  change: { custodialAccountId: string | null; feedStart?: string | null },
): Promise<MappedProviderAccount> {
  if (!UUID.test(entityId) || !UUID.test(providerAccountId) || (change.custodialAccountId !== null && !UUID.test(change.custodialAccountId))) throw new LedgerRefused();
  const start = change.feedStart === undefined || change.feedStart === null ? null : checkDate(change.feedStart);
  try {
    await tx.transaction(async (sp) => {
      await sp.execute(sql`SELECT app.map_provider_account(${entityId}::uuid, ${providerAccountId}::uuid, ${change.custodialAccountId}::uuid, ${start}::date)`);
    });
  } catch (e) {
    const r = await refusal(tx, entityId, change.custodialAccountId, e);
    if (r) throw r;
    throw e;
  }
  const rows = await tx.execute<{ id: string; name: string; number_mask: string | null; tracked: boolean; custodial_account_id: string | null }>(sql`
    SELECT id, name, number_mask, tracked, custodial_account_id FROM public.provider_account WHERE id = ${providerAccountId}::uuid AND entity_id = ${entityId}::uuid`);
  const r = rows.rows[0];
  if (!r) throw new LedgerRefused();
  return { id: r.id, name: r.name, numberMask: r.number_mask, tracked: r.tracked, custodialAccountId: r.custodial_account_id };
}

/**
 * POLY-221 C1: add a custodial account for a provider account and map it, in the caller's transaction, so a lost answer and a second Save leave one
 * account. As the caller under RLS: the standing first (a member who may not map, or an account not visible, is LedgerRefused and nothing is written),
 * then an advisory lock on the entity and the provider account, so two Saves for it run one after the other. A provider account already mapped to a
 * custodial account whose name, institution, type and mask equal the create keeps that account: with the same feed start (or none sent) it is answered
 * as it stands; another feed start is refused `already_linked` and writes nothing. Otherwise the create and the map run,
 * and a refusal of the map rolls the create back with it. `created` says whether an account was added, `mapped` whether the map ran.
 */
export async function createAndMapProviderAccount(
  tx: Tx,
  entityId: string,
  providerAccountId: string,
  change: { create: Omit<CreateCustodialInput, 'entityId'>; feedStart?: string | null },
): Promise<{ account: MappedProviderAccount; created: boolean; mapped: boolean }> {
  if (!UUID.test(entityId) || !UUID.test(providerAccountId)) throw new LedgerRefused();
  const standing = await tx.execute<{ manager: boolean }>(sql`SELECT coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager`);
  if (!standing.rows[0]!.manager) throw new LedgerRefused();
  // Keyed on the entity too (POLY-221 seceng L1): only the entity's own managers contend for it.
  await tx.execute(sql`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('provider_account_map:' || ${entityId} || ':' || ${providerAccountId}, 0))`);
  const c = change.create;
  const mask = c.numberLast4 === undefined ? null : c.numberLast4.toUpperCase();
  const feed = change.feedStart === undefined || change.feedStart === null ? {} : { feedStart: change.feedStart };
  const cur = await tx.execute<{ id: string; name: string; number_mask: string | null; tracked: boolean; custodial_account_id: string | null; equal: boolean; open_start: string | null }>(sql`
    SELECT p.id, p.name, p.number_mask, p.tracked, p.custodial_account_id,
           (k.id IS NOT NULL AND k.name = ${c.name} AND k.institution = ${c.institution} AND k.account_type = ${c.accountType} AND k.number_mask IS NOT DISTINCT FROM ${mask}) AS equal,
           (SELECT max(f.starts_on)::text FROM public.custodial_feed_current f
             WHERE f.entity_id = ${entityId}::uuid AND f.custodial_account_id = p.custodial_account_id AND f.ends_on IS NULL) AS open_start
      FROM public.provider_account p
      LEFT JOIN public.custodial_account k ON k.entity_id = p.entity_id AND k.id = p.custodial_account_id
     WHERE p.entity_id = ${entityId}::uuid AND p.id = ${providerAccountId}::uuid`);
  const r = cur.rows[0];
  if (!r) throw new LedgerRefused();
  if (r.equal) {
    // seceng L2: the same account, never a second. Another feed start is refused `already_linked` and writes nothing (the definer's same-account map
    // is a no-op, and a start moves through Move feed start); the refusal names the account and its stored start, both readable by the caller.
    if (feed.feedStart !== undefined && feed.feedStart !== r.open_start) {
      throw new LedgerInputError('already_linked', 'the provider account is already linked to this account', { custodialId: r.custodial_account_id!, ...(r.open_start === null ? {} : { feedStart: r.open_start }) });
    }
    return { account: { id: r.id, name: r.name, numberMask: r.number_mask, tracked: r.tracked, custodialAccountId: r.custodial_account_id }, created: false, mapped: false };
  }
  const made = await createCustodialAccount(tx, { entityId, ...c });
  return { account: await mapProviderAccount(tx, entityId, providerAccountId, { custodialAccountId: made.id, ...feed }), created: true, mapped: true };
}

/** The reason of a move: 1 to 500 code points of its NFC form, no control or bidirectional character (POLY-216 R5's rule). Refused, never cut. */
function checkReason(reason: unknown): string {
  if (typeof reason !== 'string') throw new LedgerInputError('bad_text', 'a reason is text');
  const n = reason.normalize('NFC');
  if (n !== reason) throw new LedgerInputError('bad_text', 'a reason is in NFC form');
  const len = [...n].length;
  if (len < 1 || len > 500 || n.trim() === '' || TEXT_CONTROLS.test(n)) throw new LedgerInputError('bad_text', 'a reason is 1 to 500 characters with no control or bidirectional characters');
  return n;
}

/** Move the open feed range's start. Returns the new start. The definer takes the step-up first, then role, lock, reason and dates. */
export async function moveFeedStart(tx: Tx, entityId: string, custodialId: string, move: { date: string; reason: string }): Promise<string> {
  if (!UUID.test(entityId) || !UUID.test(custodialId)) throw new LedgerRefused();
  const date = checkDate(move.date);
  const reason = checkReason(move.reason);
  await requireStanding(tx, entityId, custodialId, true);
  const open = await tx.execute<{ starts_on: string }>(sql`
    SELECT c.starts_on::text FROM public.custodial_feed_current c WHERE c.entity_id = ${entityId}::uuid AND c.custodial_account_id = ${custodialId}::uuid AND c.ends_on IS NULL`);
  const openStart = open.rows[0]?.starts_on;
  try {
    return await tx.transaction(async (sp) => {
      const res = await sp.execute<{ start: string }>(sql`SELECT app.move_feed_start(${entityId}::uuid, ${custodialId}::uuid, ${date}::date, ${reason})::text AS start`);
      return res.rows[0]!.start;
    });
  } catch (e) {
    const r = await refusal(tx, entityId, custodialId, e, openStart, date);
    if (r) throw r;
    throw e;
  }
}

/**
 * What a move to `date` would change, counted over the account's raw rows that are not posted: `offered` are rows now held that the new start covers,
 * `stopped` are rows now covered that it would uncover. A move changes only the open range's start, so the two are never both above zero.
 */
export async function feedPreview(tx: Tx, entityId: string, custodialId: string, date: string): Promise<{ offered: PreviewSide; stopped: PreviewSide }> {
  if (!UUID.test(entityId) || !UUID.test(custodialId)) throw new LedgerRefused();
  checkDate(date);
  await requireStanding(tx, entityId, custodialId, true);
  const res = await tx.execute<{ oc: string; of: string | null; ot: string | null; sc: string; sf: string | null; st: string | null }>(sql`
    WITH o AS (SELECT c.starts_on FROM public.custodial_feed_current c WHERE c.entity_id = ${entityId}::uuid AND c.custodial_account_id = ${custodialId}::uuid AND c.ends_on IS NULL),
    r AS (SELECT rt.posted_date FROM public.raw_transaction rt JOIN public.provider_account p ON p.entity_id = rt.entity_id AND p.id = rt.provider_account_id
           WHERE p.entity_id = ${entityId}::uuid AND p.custodial_account_id = ${custodialId}::uuid AND rt.status = 'unposted')
    SELECT (SELECT count(*) FROM r, o WHERE r.posted_date >= ${date}::date AND r.posted_date < o.starts_on
              AND app.feed_start_at(${entityId}::uuid, ${custodialId}::uuid, r.posted_date) IS NULL)::text AS oc,
           (SELECT min(r.posted_date) FROM r, o WHERE r.posted_date >= ${date}::date AND r.posted_date < o.starts_on
              AND app.feed_start_at(${entityId}::uuid, ${custodialId}::uuid, r.posted_date) IS NULL)::text AS "of",
           (SELECT max(r.posted_date) FROM r, o WHERE r.posted_date >= ${date}::date AND r.posted_date < o.starts_on
              AND app.feed_start_at(${entityId}::uuid, ${custodialId}::uuid, r.posted_date) IS NULL)::text AS ot,
           (SELECT count(*) FROM r, o WHERE r.posted_date >= o.starts_on AND r.posted_date < ${date}::date)::text AS sc,
           (SELECT min(r.posted_date) FROM r, o WHERE r.posted_date >= o.starts_on AND r.posted_date < ${date}::date)::text AS sf,
           (SELECT max(r.posted_date) FROM r, o WHERE r.posted_date >= o.starts_on AND r.posted_date < ${date}::date)::text AS st`);
  const row = res.rows[0]!;
  return {
    offered: { count: Number(row.oc), from: row.of, to: row.ot },
    stopped: { count: Number(row.sc), from: row.sf, to: row.st },
  };
}

/** One side of the preview: how many rows, and the least and greatest posted date (both null exactly when the count is 0). */
export interface PreviewSide {
  count: number;
  from: string | null;
  to: string | null;
}

export interface HeldRow {
  rawTransactionId: string;
  date: string;
  payee: string;
  amount: string;
}
const HELD_PAGE = 25;
const CURSOR = /^(\d{4}-\d{2}-\d{2})_([0-9a-fA-F-]{36})$/;

/**
 * The raw rows of the provider accounts mapped to the custodial account that no current range covers and that are not posted: at most 25, newest first.
 * `before` is the cursor of the last row seen (`<date>_<id>`). `cursor` on the result is the next page's `before`, or null.
 */
export async function heldRows(tx: Tx, entityId: string, custodialId: string, opts: { before?: string } = {}): Promise<{ rows: HeldRow[]; more: boolean; cursor: string | null }> {
  if (!UUID.test(entityId) || !UUID.test(custodialId)) throw new LedgerRefused();
  let cd: string | null = null;
  let ci: string | null = null;
  if (opts.before !== undefined) {
    const m = CURSOR.exec(opts.before);
    if (!m) throw new LedgerInputError('bad_date', 'before is a cursor from a previous page');
    checkDate(m[1]);
    cd = m[1]!;
    ci = m[2]!;
  }
  await requireStanding(tx, entityId, custodialId, false);
  const res = await tx.execute<{ id: string; date: string; payee: string; amount: string }>(sql`
    SELECT rt.id, rt.posted_date::text AS date, rt.payee, rt.amount::text AS amount
      FROM public.raw_transaction rt JOIN public.provider_account p ON p.entity_id = rt.entity_id AND p.id = rt.provider_account_id
     WHERE p.entity_id = ${entityId}::uuid AND p.custodial_account_id = ${custodialId}::uuid AND rt.status = 'unposted'
       AND app.feed_start_at(rt.entity_id, p.custodial_account_id, rt.posted_date) IS NULL
       AND (${cd}::date IS NULL OR (rt.posted_date, rt.id) < (${cd}::date, ${ci}::uuid))
     ORDER BY rt.posted_date DESC, rt.id DESC LIMIT ${HELD_PAGE + 1}`);
  const more = res.rows.length > HELD_PAGE;
  const page = res.rows.slice(0, HELD_PAGE);
  const last = page[page.length - 1];
  return {
    rows: page.map((r) => ({ rawTransactionId: r.id, date: r.date, payee: r.payee, amount: r.amount })),
    more,
    cursor: more && last ? `${last.date}_${last.id}` : null,
  };
}
