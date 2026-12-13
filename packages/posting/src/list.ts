// The For review and Posted lists (POLY-191 ruling §4, D34, D54; seceng P1). A read and nothing else: no statement here writes, and none
// names raw_transaction_payload (D21). Everything is read under the caller's own session and row-level security.
import { sql, type Tx } from '@poly/db';
import { accountPaths, entryAccounts, entrySummaries, inactiveAccounts, lockedLegAccounts, manualEntries, manualEntryCount, postableAccounts } from '@poly/ledger';
import {
  decimalOf,
  type AccountType,
  type Blocked,
  evaluate,
  FOR_REVIEW_LIMIT,
  POSTED_LIMIT,
  scaled,
  type LineDTO,
  type ManagerLine,
  type ManualRow,
  type PostableAccount,
  type PostedBy,
  type PostedRow,
  type NoneQuiet,
  type Proposal,
  type ReviewList,
  type ReviewRow,
  type RuleRef,
  type Side,
} from './checks.ts';
import { categoryMapsOf, rulesOf, roleOf, UUID } from './reads.ts';
import { suggest, suggestAccount } from './rules.ts';
import { cleanBankText } from './text.ts';

const iso = (column: string) => sql.raw(`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);
const money = (amount: string): string => decimalOf(scaled(amount)!);
/** The length a bank text is cut to, as the ledger takes it. */
export const BANK_TEXT_MAX = 500;
const REFERENCE_MAX = 200;
const payeeOf = (payee: string): string => cleanBankText(payee, BANK_TEXT_MAX);

/**
 * Why a row cannot post (addenda 10 and 12). Crypto wallets and tax authorities have no bank line. Anything else without one is unmapped: no
 * custodial account (its type is then null), or a card whose liability account is not exactly one.
 */
export function blockedOf(accountType: AccountType | null, leg: string | null): Blocked | null {
  if (leg !== null) return null;
  if (accountType === 'credit_card') return 'card_account_missing';
  return accountType === 'crypto_wallet' || accountType === 'tax_authority' ? 'unsupported_account' : 'unmapped_account';
}

/** The line a rule implies: the whole amount, on the side opposite the bank's (D37). */
export function impliedLine(amount: string, accountId: string): ManagerLine {
  const v = scaled(amount)!;
  return { accountId, side: v > 0n ? 'credit' : 'debit', amount: decimalOf(v < 0n ? -v : v), memo: null };
}

const compare = (a: bigint, b: bigint): number => (a < b ? -1 : a > b ? 1 : 0);
/** Posted as shown: newest bank date, then newest entry by journal number (as an integer, never text), then payee, amount and id. */
const presentOrder = (a: PostedRow, b: PostedRow): number =>
  b.postedDate.localeCompare(a.postedDate) ||
  compare(BigInt(b.journalNumber), BigInt(a.journalNumber)) ||
  a.payee.localeCompare(b.payee) ||
  compare(scaled(a.amount)!, scaled(b.amount)!) ||
  a.rawTransactionId.localeCompare(b.rawTransactionId);

type RawRead = {
  id: string;
  posted_date: string;
  amount: string;
  currency: string;
  payee: string;
  provider_txn_id: string | null;
  custodial_account_id: string | null;
  account_name: string;
  account_type: AccountType | null;
  institution: string | null;
  provider: string;
  provider_category: string | null;
  imported_at: string;
  draft_id: string | null;
  version: number | null;
  memo: string | null;
  entry_id: string | null;
};

// Addendum 13: newest bank date first, then stored content only, so the same data lists in the same order whatever the row ids.
const FOR_REVIEW_ORDER = sql`r.posted_date DESC, b.started_at ASC, r.payee ASC, r.amount ASC, r.id ASC`;
/** Which posted rows are loaded, an entry's rows kept together at the cut. The order shown is presentOrder's, once the journal numbers are read. */
const POSTED_ORDER = sql`r.posted_date DESC,
  min(r.payee) OVER (PARTITION BY d.entry_id) ASC,
  min(r.amount) OVER (PARTITION BY d.entry_id) ASC,
  d.entry_id ASC,
  r.payee ASC, r.amount ASC, r.id ASC`;

const rawRead = (where: ReturnType<typeof sql>, order: ReturnType<typeof sql>, limit: number) => sql`
  SELECT r.id, r.posted_date::text, r.amount::text, r.currency, r.payee, r.provider_category, r.provider_txn_id, p.custodial_account_id,
         coalesce(c.name, p.name) AS account_name, c.account_type, c.institution, n.provider, ${iso('b.started_at')} AS imported_at,
         d.id AS draft_id, d.version, d.memo, d.entry_id
    FROM public.raw_transaction r
    JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
    JOIN public.provider_connection n ON n.entity_id = r.entity_id AND n.id = r.connection_id
    JOIN public.import_batch b ON b.entity_id = r.entity_id AND b.id = r.batch_id
    LEFT JOIN public.custodial_account c ON c.entity_id = r.entity_id AND c.id = p.custodial_account_id
    LEFT JOIN public.draft d ON d.entity_id = r.entity_id AND d.raw_transaction_id = r.id
   WHERE ${where}
   ORDER BY ${order}
   LIMIT ${limit}`;

const sourceOf = (r: RawRead) => ({ custodialAccountId: r.custodial_account_id, accountType: r.account_type, accountName: r.account_name, institution: r.institution ?? '', provider: r.provider });

/** The saved lines of the given drafts, in line order. */
export async function savedLines(tx: Tx, entityId: string, draftIds: readonly string[]): Promise<Map<string, ManagerLine[]>> {
  const out = new Map<string, ManagerLine[]>();
  if (draftIds.length === 0) return out;
  const res = await tx.execute<{ draft_id: string; account_id: string | null; side: Side; amount: string; memo: string | null }>(sql`
    SELECT l.draft_id, l.account_id, l.side, l.amount::text, l.memo FROM public.draft_line l
     WHERE l.entity_id = ${entityId}::uuid AND l.draft_id IN (${sql.join(draftIds.map((id) => sql`${id}::uuid`), sql`, `)})
     ORDER BY l.draft_id, l.line_no`);
  for (const l of res.rows) {
    out.set(l.draft_id, [...(out.get(l.draft_id) ?? []), { accountId: l.account_id, side: l.side, amount: money(l.amount), memo: l.memo }]);
  }
  return out;
}

/** R10, from the review side: per raw row, the nearest live adjustment on its custodial account with the same signed amount within a day. Read as the caller. */
async function adjustmentMatches(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Map<string, NonNullable<ReviewRow['adjustmentMatch']>>> {
  const out = new Map<string, NonNullable<ReviewRow['adjustmentMatch']>>();
  if (rawIds.length === 0) return out;
  const res = await tx.execute<{ raw: string; id: string; journal_number: string; date: string; amount: string }>(sql`
    SELECT DISTINCT ON (r.id) r.id AS raw, e.id, e.journal_number::text, e.posting_date::text AS date, round(l.native_amount, 2)::text AS amount
      FROM public.raw_transaction r
      JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
      JOIN public.ledger_account a ON a.entity_id = r.entity_id AND a.custodial_account_id = p.custodial_account_id
      JOIN public.journal_line l ON l.entity_id = r.entity_id AND l.account_id = a.id
      JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
     WHERE r.entity_id = ${entityId}::uuid AND r.id IN (${sql.join(rawIds.map((id) => sql`${id}::uuid`), sql`, `)})
       AND e.source_ref = 'adjustment' AND e.reverses_entry_id IS NULL AND l.native_amount = r.amount
       AND abs(e.posting_date - r.posted_date) <= 1
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry x WHERE x.entity_id = e.entity_id AND x.reverses_entry_id = e.id)
     ORDER BY r.id, abs(e.posting_date - r.posted_date), e.journal_number DESC`);
  for (const m of res.rows) out.set(m.raw, { entryId: m.id, journalNumber: m.journal_number, date: m.date, amount: m.amount });
  return out;
}

/** R8, from the review side: per raw row, the live opening balance on its custodial account's locked account dated on or after the row (the import would be refused). */
async function openingsBefore(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Map<string, { journalNumber: string; date: string }>> {
  const out = new Map<string, { journalNumber: string; date: string }>();
  if (rawIds.length === 0) return out;
  const res = await tx.execute<{ raw: string; journal_number: string; date: string }>(sql`
    SELECT DISTINCT ON (r.id) r.id AS raw, o.journal_number::text, o.posting_date::text AS date
      FROM public.raw_transaction r
      JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
      JOIN public.ledger_account a ON a.entity_id = r.entity_id AND a.custodial_account_id = p.custodial_account_id
      JOIN public.journal_line l ON l.entity_id = r.entity_id AND l.account_id = a.id
      JOIN public.journal_entry o ON o.entity_id = l.entity_id AND o.id = l.entry_id
     WHERE r.entity_id = ${entityId}::uuid AND r.id IN (${sql.join(rawIds.map((id) => sql`${id}::uuid`), sql`, `)})
       AND o.source_ref = 'opening' AND o.reverses_entry_id IS NULL AND r.posted_date <= o.posting_date
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry x WHERE x.entity_id = o.entity_id AND x.reverses_entry_id = o.id)
     ORDER BY r.id, o.posting_date DESC, o.journal_number DESC`);
  for (const m of res.rows) out.set(m.raw, { journalNumber: m.journal_number, date: m.date });
  return out;
}

async function forReviewRows(tx: Tx, entityId: string, postable: readonly PostableAccount[]): Promise<ReviewRow[]> {
  const raws = (await tx.execute<RawRead>(rawRead(sql`r.entity_id = ${entityId}::uuid AND r.status = 'unposted'`, FOR_REVIEW_ORDER, FOR_REVIEW_LIMIT))).rows;
  if (raws.length === 0) return [];
  const postableIds = new Set(postable.map((a) => a.id));
  const inactive = await inactiveAccounts(tx, entityId);
  const inactiveIds = new Set(inactive.keys());
  const rules = await rulesOf(tx, entityId);
  const maps = await categoryMapsOf(tx, entityId);
  const byId = new Map(postable.map((a) => [a.id, a]));
  const legs = await lockedLegAccounts(tx, entityId, [...new Set(raws.flatMap((r) => r.custodial_account_id ?? []))]);
  const saved = await savedLines(tx, entityId, raws.flatMap((r) => r.draft_id ?? []));
  const matches = await adjustmentMatches(tx, entityId, raws.map((r) => r.id));
  const openings = await openingsBefore(tx, entityId, raws.map((r) => r.id));
  const wanted = [...legs.values(), ...rules.map((r) => r.accountId), ...maps.map((m) => m.accountId), ...[...saved.values()].flat().map((l) => l.accountId)];
  const paths = await accountPaths(tx, entityId, [...new Set(wanted.filter((id): id is string => id !== null))]);
  const withPath = (l: ManagerLine): LineDTO => ({ ...l, path: l.accountId === null ? null : (paths.get(l.accountId) ?? null), number: l.accountId === null ? null : (byId.get(l.accountId)?.number ?? null), taxTag: l.accountId === null ? null : (byId.get(l.accountId)?.taxTag ?? null) });

  return raws.map((r) => {
    const payee = payeeOf(r.payee);
    const amount = money(r.amount);
    const leg = r.custodial_account_id === null ? null : (legs.get(r.custodial_account_id) ?? null);
    const hit = suggest(rules, r.payee, postableIds);
    const rule: RuleRef | null = hit
      ? {
          ruleId: hit.id,
          ruleVersion: hit.version,
          pattern: hit.pattern,
          accountId: hit.accountId,
          path: paths.get(hit.accountId) ?? '',
          displayName: payeeOf(hit.sourcePayee ?? '') || null,
        }
      : null;
    const sug = suggestAccount(rules, maps, { payee: r.payee, provider: r.provider, providerCategory: r.provider_category }, postableIds);
    const bankHit = sug?.source === 'provider_category' ? sug : null;
    const bankAccount = bankHit ? byId.get(bankHit.accountId) : undefined;
    const ruleAccount = rule ? byId.get(rule.accountId) : undefined;
    const bankCategory = r.provider_category === null ? null : { text: r.provider_category, mapped: maps.some((m) => m.provider === r.provider && m.providerCategory === r.provider_category && postableIds.has(m.accountId)) };
    const stored = r.draft_id === null ? undefined : saved.get(r.draft_id);
    // A row with no saved draft that proposes nothing says why when a rule, else the bank's mapping, points at an inactive account.
    const quietOf = (row: RawRead): NoneQuiet | null => {
      const ruleHit = suggest(rules, row.payee, inactiveIds);
      if (ruleHit) return { source: 'rule', ...inactive.get(ruleHit.accountId)! };
      const mapHit = maps.find((m) => m.provider === row.provider && m.providerCategory === row.provider_category && inactiveIds.has(m.accountId));
      return mapHit ? { source: 'provider_category', ...inactive.get(mapHit.accountId)! } : null;
    };
    const proposal: Proposal = stored
      ? { kind: 'saved', draftVersion: r.version!, lines: stored.map(withPath) }
      : rule
        ? { kind: 'rule', ruleId: rule.ruleId, ruleVersion: rule.ruleVersion, accountId: rule.accountId, path: rule.path, number: ruleAccount?.number ?? '', taxTag: ruleAccount?.taxTag ?? null }
        : bankHit
          ? { kind: 'provider_category', mapId: bankHit.mapId, mapVersion: bankHit.mapVersion, accountId: bankHit.accountId, path: bankAccount?.path ?? '', number: bankAccount?.number ?? '', taxTag: bankAccount?.taxTag ?? null }
          : { kind: 'none', quiet: quietOf(r) };
    const lines = stored ?? (rule ? [impliedLine(amount, rule.accountId)] : bankHit ? [impliedLine(amount, bankHit.accountId)] : []);
    const ready = evaluate({
      rows: [{ amount: r.amount, currency: r.currency, postedDate: r.posted_date, posted: false, blocked: blockedOf(r.account_type, leg), bankAccountId: leg }],
      lines,
      postableAccountIds: postableIds,
      canPost: true,
    }).ok;
    return {
      rawTransactionId: r.id,
      postedDate: r.posted_date,
      payee,
      amount,
      currency: r.currency,
      source: sourceOf(r),
      lockedAccount: leg === null ? null : { accountId: leg, path: paths.get(leg) ?? '' },
      blocked: blockedOf(r.account_type, leg),
      draftVersion: r.version ?? 0,
      memo: r.memo,
      rule,
      proposal,
      bankCategory,
      ready,
      bank: { description: payee, reference: r.provider_txn_id === null ? null : cleanBankText(r.provider_txn_id, REFERENCE_MAX) || null, importedAt: r.imported_at },
      adjustmentMatch: matches.get(r.id) ?? null,
      beforeOpening: openings.get(r.id) ?? null,
    };
  });
}

/** The names of the entity's current members, as a manager may see them (G4-b). Empty for anyone below manager. */
export async function memberNames(tx: Tx, entityId: string): Promise<Map<string, string>> {
  const res = await tx.execute<{ user_id: string; name: string }>(sql`SELECT m.user_id, m.name FROM app.my_entity_members() m WHERE m.entity_id = ${entityId}::uuid`);
  return new Map(res.rows.map((r) => [r.user_id, r.name]));
}

async function postedRows(tx: Tx, entityId: string, manager: boolean, focus: string | undefined): Promise<PostedRow[]> {
  const base = sql`r.entity_id = ${entityId}::uuid AND r.status = 'posted' AND d.entry_id IS NOT NULL`;
  const raws = (await tx.execute<RawRead>(rawRead(base, POSTED_ORDER, POSTED_LIMIT))).rows;
  // P1: `focus` is a filter on this entity's posted rows. Anything else, a malformed id included, adds nothing.
  if (focus !== undefined && UUID.test(focus) && !raws.some((r) => r.id === focus.toLowerCase())) {
    raws.push(...(await tx.execute<RawRead>(rawRead(sql`${base} AND r.id = ${focus}::uuid`, POSTED_ORDER, 1))).rows);
  }
  if (raws.length === 0) return [];
  const summaries = new Map((await entrySummaries(tx, entityId, [...new Set(raws.map((r) => r.entry_id!))])).map((e) => [e.id, e]));
  const names = manager ? await memberNames(tx, entityId) : new Map<string, string>();
  const rows = raws.map((r): PostedRow => {
    const e = summaries.get(r.entry_id!)!;
    const name = names.get(e.actorId);
    // D54: a viewer's rows carry no name and no actor id.
    const postedBy: PostedBy = !manager ? { kind: 'manager' } : name === undefined ? { kind: 'former' } : { kind: 'member', name };
    return {
      kind: 'imported',
      rawTransactionId: r.id,
      postedDate: r.posted_date,
      payee: payeeOf(r.payee),
      amount: money(r.amount),
      currency: r.currency,
      source: sourceOf(r),
      journalNumber: e.journalNumber,
      postedAt: e.createdAt,
      postedBy,
      description: e.description,
      lines: e.lines,
    };
  });
  return rows.sort(presentOrder);
}

/** The live hand entries as Posted rows (POLY-211 §2.3). A viewer's rows carry `{ kind: 'manager' }` and no actor id, in the trail too. */
async function manualRows(tx: Tx, entityId: string, manager: boolean, focus: string | undefined): Promise<ManualRow[]> {
  const entries = await manualEntries(tx, entityId, { limit: POSTED_LIMIT, focus });
  if (entries.length === 0) return [];
  const names = manager ? await memberNames(tx, entityId) : new Map<string, string>();
  const by = (actorId: string): PostedBy => {
    if (!manager) return { kind: 'manager' };
    const name = names.get(actorId);
    return name === undefined ? { kind: 'former' } : { kind: 'member', name };
  };
  return entries.map((e): ManualRow => ({
    kind: 'manual',
    entryId: e.entryId,
    journalNumber: e.journalNumber,
    postedDate: e.postingDate,
    description: e.description,
    source: e.source,
    custodial: e.custodial,
    signedAmount: e.signedAmount,
    amount: e.amount,
    currency: e.currency,
    postedAt: e.postedAt,
    postedBy: by(e.actorId),
    lines: e.lines,
    trail: e.trail.map((t) => ({ journalNumber: t.journalNumber, role: t.role, postingDate: t.postingDate, postedBy: by(t.actorId), postedAt: t.postedAt, lines: t.lines })),
    corrected: e.trail.length > 0,
  }));
}

/** The union's order: posted date, journal number as an integer, then payee or description, amount, and id. */
const unionOrder = (a: PostedRow | ManualRow, b: PostedRow | ManualRow): number => {
  const name = (r: PostedRow | ManualRow) => (r.kind === 'imported' ? r.payee : r.description);
  const id = (r: PostedRow | ManualRow) => (r.kind === 'imported' ? r.rawTransactionId : r.entryId);
  return (
    b.postedDate.localeCompare(a.postedDate) ||
    compare(BigInt(b.journalNumber), BigInt(a.journalNumber)) ||
    name(a).localeCompare(name(b)) ||
    compare(scaled(a.amount)!, scaled(b.amount)!) ||
    id(a).localeCompare(id(b))
  );
};

/** The first POSTED_LIMIT rows, and any later row that shares a journal number with a kept one (an entry's rows stay together at the cut). */
function cutAtLimit(rows: (PostedRow | ManualRow)[], focus: ReadonlySet<string>): (PostedRow | ManualRow)[] {
  if (rows.length <= POSTED_LIMIT) return rows;
  const kept = rows.slice(0, POSTED_LIMIT);
  const numbers = new Set(kept.map((r) => r.journalNumber));
  const focused = (r: PostedRow | ManualRow) => focus.has(r.kind === 'imported' ? r.rawTransactionId : r.entryId);
  return [...kept, ...rows.slice(POSTED_LIMIT).filter((r) => numbers.has(r.journalNumber) || focused(r))];
}

export async function reviewList(tx: Tx, entityId: string, opts: { posted?: string | undefined; entry?: string | undefined } = {}): Promise<ReviewList> {
  const { manager } = await roleOf(tx, entityId);
  const counts = (
    await tx.execute<{ for_review: number; posted: number }>(sql`
      SELECT count(*) FILTER (WHERE r.status = 'unposted')::int AS for_review, count(*) FILTER (WHERE r.status = 'posted')::int AS posted
        FROM public.raw_transaction r WHERE r.entity_id = ${entityId}::uuid`)
  ).rows[0]!;
  const manualCount = await manualEntryCount(tx, entityId);
  const last = (
    await tx.execute<{ at: string | null }>(sql`
      SELECT ${iso('max(b.finished_at)')} AS at FROM public.import_batch b WHERE b.entity_id = ${entityId}::uuid AND b.status = 'done'`)
  ).rows[0]!;
  const postable = await postableAccounts(tx, entityId);
  return {
    forReview: await forReviewRows(tx, entityId, postable),
    posted: cutAtLimit(
      [...(await postedRows(tx, entityId, manager, opts.posted)), ...(await manualRows(tx, entityId, manager, opts.entry))].sort(unionOrder),
      new Set([opts.posted, opts.entry].flatMap((f) => (f === undefined ? [] : [f.toLowerCase()]))),
    ),
    counts: { forReview: counts.for_review, posted: counts.posted + manualCount },
    lastImportAt: last.at,
    canPost: manager,
    accounts: manager ? postable : [],
    entryAccounts: manager ? await entryAccounts(tx, entityId) : [],
  };
}
