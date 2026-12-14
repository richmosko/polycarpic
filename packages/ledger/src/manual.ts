// Journal entries by hand (POLY-211 ruling §2.1, Addendum 1). Three writers, each on the caller's `withSession` transaction, each writing its own marker
// (`manual` for New journal entry, `opening` for Set opening balance, the original's own for a correction). The database holds the same rules at commit
// (migration 0053); the checks here exist for a clear refusal and for the order the ruling fixes: shape, role, date, the entry row (it takes the
// entity's counter lock), the account checks (which then read under that lock), the lines. A refusal after the entry row rolls it back with the
// caller's transaction, so no number is used.
import { sql, type Tx } from '@poly/db';
import { LedgerForbidden, LedgerInputError, LedgerRefused } from './errors.ts';
import { refused } from './internal.ts';
import { checkDate, insertEntry, insertLines, TEXT_CONTROLS, UUID, writeReversal, type LineInput } from './entry-sql.ts';
import type { AdjustmentFields, AdjustmentInput } from './chart-types.ts';
import { MANUAL_AMOUNT, MANUAL_MAX_LINES, MANUAL_TEXT_MAX, type CorrectBody, type ManualCorrected, type ManualLine, type ManualPosted } from './chart-types.ts';

export { MANUAL_MAX_LINES };
export type { AdjustmentInput, AdjustmentFields, DuplicateCandidate, CorrectBody, ManualCorrected, ManualLine, ManualPosted, PostBody, EntryAccount, EntrySide, EntryTakes } from './chart-types.ts';

export interface ManualEntryInput {
  postingDate: string;
  description: string;
  lines: ManualLine[];
}
export interface OpeningInput {
  accountId: string;
  postingDate: string;
  amount: string;
}

// ---- step 1: shape ----------------------------------------------------------------------------------------------------------------------

/** A text field: 1 to 500 code points of the NFC form, not only whitespace, no control or bidirectional character. Refused, never cut. */
export function checkField(t: unknown, required: boolean): void {
  if (typeof t !== 'string') throw new LedgerInputError('bad_text', 'a description or memo is text');
  const n = t.normalize('NFC');
  const len = [...n].length;
  if (len > MANUAL_TEXT_MAX || (required ? n.trim() === '' : len === 0) || TEXT_CONTROLS.test(n)) {
    throw new LedgerInputError('bad_text', 'text is 1 to 500 characters with no control or bidirectional characters');
  }
}

/** Cents of a positive amount: dollars and at most two decimals, at most 14 integer digits. */
export function cents(amount: unknown): bigint {
  if (typeof amount !== 'string' || !MANUAL_AMOUNT.test(amount)) throw new LedgerInputError('bad_amount', 'an amount is dollars and cents above zero');
  const [int = '0', frac = ''] = amount.split('.');
  const v = BigInt(int + frac.padEnd(2, '0'));
  if (v <= 0n) throw new LedgerInputError('bad_amount', 'an amount is dollars and cents above zero');
  return v;
}

function checkAdjustment(b: AdjustmentFields): void {
  if (b.direction !== 'increase' && b.direction !== 'decrease') throw new LedgerInputError('bad_amount', 'an adjustment increases or decreases the balance');
  cents(b.amount);
  checkDate(b.postingDate);
  checkField(b.reason, true);
  if (b.offsetAccountId !== null && (typeof b.offsetAccountId !== 'string' || !UUID.test(b.offsetAccountId))) {
    throw new LedgerInputError('not_postable', 'the account takes no entries by hand', { line: 2 });
  }
}

function checkEntryBody(b: ManualEntryInput): void {
  if (!Array.isArray(b.lines) || b.lines.length < 2) throw new LedgerInputError('too_few_lines', 'an entry has at least two lines');
  if (b.lines.length > MANUAL_MAX_LINES) throw new LedgerInputError('too_many_lines', `an entry has at most ${MANUAL_MAX_LINES} lines`);
  checkDate(b.postingDate);
  checkField(b.description, true);
  let debit = 0n;
  let credit = 0n;
  for (const l of b.lines) {
    if (l.side !== 'debit' && l.side !== 'credit') throw new LedgerInputError('bad_amount', 'a line is a debit or a credit');
    const c = cents(l.amount);
    if (l.side === 'debit') debit += c;
    else credit += c;
    if (l.memo !== null) checkField(l.memo, false);
  }
  if (debit !== credit) throw new LedgerInputError('unbalanced', 'an entry needs debits and credits that match');
}

// ---- step 2 and 3: role and date --------------------------------------------------------------------------------------------------------

async function checkCaller(tx: Tx, entityId: string, postingDate: string): Promise<void> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerRefused();
  const res = await tx.execute<{ member: boolean; manager: boolean; future: boolean }>(sql`
    SELECT coalesce(app.has_role(${entityId}::uuid, 'viewer'), false) AS member,
           coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager,
           ${postingDate}::date > ((pg_catalog.statement_timestamp() AT TIME ZONE 'UTC')::date + 1) AS future`);
  const r = res.rows[0]!;
  if (!r.member) throw new LedgerRefused();
  if (!r.manager) throw new LedgerForbidden();
  if (r.future) throw new LedgerInputError('future_date', 'the date is after today');
}

// ---- step 5: the accounts, read under the counter lock --------------------------------------------------------------------------------------

type AccountFacts = {
  id: string;
  name: string;
  currency: string;
  class: string;
  /** The stored column, never derived from the class. */
  normalSide: 'debit' | 'credit';
  inactive: boolean;
  /** On the hand predicate, leaving inactivity aside (it is answered first, as its own code). */
  ok: boolean;
  /** The locked account of a custodial account: a card's liability account, or the cash account of a checking, savings or brokerage account (check_import_entry's definition). */
  locked: boolean;
  custodialAccountId: string | null;
  /** The start of the current range that covers the entry's date on a locked account (app.feed_start_at, the one reader), or null when none does. */
  feedStart: string | null;
};

async function accountFacts(tx: Tx, entityId: string, ids: readonly string[], postingDate: string): Promise<Map<string, AccountFacts>> {
  const valid = [...new Set(ids.filter((i) => UUID.test(i)))];
  if (valid.length === 0) return new Map();
  const res = await tx.execute<AccountFacts>(sql`
    SELECT a.id, a.name, a.currency, a.class, a.normal_side AS "normalSide", a.inactive_at IS NOT NULL AS inactive,
           (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL
            AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL)
              OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense')))
            AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable'))) AS ok,
           EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = a.entity_id AND c.id = a.custodial_account_id
                    AND ((c.account_type = 'credit_card' AND a.class = 'liability')
                      OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))) AS locked,
           a.custodial_account_id AS "custodialAccountId",
           app.feed_start_at(a.entity_id, a.custodial_account_id, ${postingDate}::date)::text AS "feedStart"
      FROM public.ledger_account a
     WHERE a.entity_id = ${entityId}::uuid AND a.id IN (${sql.join(valid.map((i) => sql`${i}::uuid`), sql`, `)})`);
  return new Map(res.rows.map((r) => [r.id, r]));
}

/** The first failing line in line order (1-based): inactive before not postable. `balanceSheetOnly` is Set opening balance's extra class rule; `allowLocked` (opening only) admits a locked account. */
function refuseLine(facts: Map<string, AccountFacts>, accountIds: readonly string[], balanceSheetOnly: boolean, allowLocked = false, byDate = false): void {
  for (let i = 0; i < accountIds.length; i++) {
    const f = facts.get(accountIds[i]!.toLowerCase());
    if (f?.inactive) throw new LedgerInputError('inactive_account', 'the account is inactive', { line: i + 1 });
    // H1: a locked account takes a `manual` line on a day no feed covers; on a covered day it is `in_feed_range`.
    if (byDate && f?.locked && f.feedStart !== null) throw new LedgerInputError('in_feed_range', 'the account is fed by its provider on that day', { line: i + 1, feedStart: f.feedStart });
    if (!f || !(f.ok || ((allowLocked || byDate) && f.locked)) || (balanceSheetOnly && f.class !== 'asset' && f.class !== 'liability')) {
      throw new LedgerInputError('not_postable', 'the account takes no entries by hand', { line: i + 1 });
    }
  }
}

async function obeAccount(tx: Tx, entityId: string): Promise<{ id: string; currency: string }> {
  const res = await tx.execute<{ id: string; currency: string }>(sql`
    SELECT a.id, a.currency FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.system_key = 'opening_balance_equity'`);
  const row = res.rows[0];
  if (!row) throw new Error('the entity has no Opening Balance Equity account');
  return row;
}

/**
 * F1's two clauses (POLY-216 ruling R7, SC2; POLY-220 H2), read under the counter lock like the rest of step 5. With a current range, the opening is refused with
 * `before_feed` when it is dated on or after the earliest current start or on or after any live non-opening line already on the account; `feedStart` is then
 * the earlier of the two dates. With no range it is a hand-kept account's opening and neither clause applies.
 */
async function checkFeed(tx: Tx, entityId: string, accountId: string, custodialId: string, postingDate: string): Promise<void> {
  const res = await tx.execute<{ feed: string | null; first: string | null }>(sql`
    SELECT (SELECT min(c.starts_on)::text FROM public.custodial_feed_current c WHERE c.entity_id = ${entityId}::uuid AND c.custodial_account_id = ${custodialId}::uuid) AS feed,
           (SELECT min(e.posting_date)::text FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
             WHERE l.entity_id = ${entityId}::uuid AND l.account_id = ${accountId}::uuid AND e.reverses_entry_id IS NULL AND e.source_ref IS DISTINCT FROM 'opening'
               AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)) AS first`);
  const { feed, first } = res.rows[0]!;
  if (feed === null) return;
  const byEntry = first !== null && first < feed;
  const start = byEntry ? first : feed;
  if (postingDate >= start) throw new LedgerInputError('before_feed', 'an opening balance must be dated before the feed starts', { feedStart: start, bound: byEntry ? 'entry' : 'feed' });
}

async function liveOpening(tx: Tx, entityId: string, accountId: string): Promise<string | null> {
  const res = await tx.execute<{ journal_number: string }>(sql`
    SELECT o.journal_number::text FROM public.journal_entry o
      JOIN public.journal_line l ON l.entry_id = o.id
     WHERE o.entity_id = ${entityId}::uuid AND o.source_ref = 'opening' AND o.reverses_entry_id IS NULL AND l.account_id = ${accountId}::uuid
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = o.entity_id AND r.reverses_entry_id = o.id)
     LIMIT 1`);
  return res.rows[0]?.journal_number ?? null;
}

// ---- the entry and its lines ------------------------------------------------------------------------------------------------------------

type Link = { replaces?: string };

async function writeHandEntry(tx: Tx, entityId: string, b: ManualEntryInput, link: Link): Promise<ManualPosted> {
  const entry = await insertEntry(tx, { entityId, postingDate: b.postingDate, description: b.description, sourceRef: 'manual' }, link);
  const facts = await accountFacts(tx, entityId, b.lines.map((l) => l.accountId), b.postingDate);
  refuseLine(facts, b.lines.map((l) => l.accountId), false, false, true);
  const lines: LineInput[] = b.lines.map((l) => {
    const f = facts.get(l.accountId.toLowerCase())!;
    const native = l.side === 'debit' ? l.amount : `-${l.amount}`;
    return { accountId: f.id, currency: f.currency, nativeAmount: native, baseAmount: native, ...(l.memo === null ? {} : { memo: l.memo }) };
  });
  await insertLines(tx, entityId, entry.id, lines);
  return { entryId: entry.id, journalNumber: entry.journalNumber };
}

async function writeOpening(tx: Tx, entityId: string, b: OpeningInput, link: Link): Promise<ManualPosted> {
  // The description names the account as it is now. An account that is not the entity's is refused before any number is taken.
  const pre = (await accountFacts(tx, entityId, [b.accountId], b.postingDate)).get(b.accountId.toLowerCase());
  if (!pre) throw new LedgerInputError('not_postable', 'the account takes no entries by hand', { line: 1 });
  const entry = await insertEntry(tx, { entityId, postingDate: b.postingDate, description: `Opening balance · ${pre.name}`, sourceRef: 'opening' }, link);
  const facts = await accountFacts(tx, entityId, [b.accountId], b.postingDate);
  refuseLine(facts, [b.accountId], true, true);
  const taken = await liveOpening(tx, entityId, pre.id);
  if (taken !== null) throw new LedgerInputError('opening_exists', 'the account has an opening balance', { journalNumber: taken });
  const f = facts.get(b.accountId.toLowerCase())!;
  if (f.locked) await checkFeed(tx, entityId, f.id, f.custodialAccountId!, b.postingDate);
  const obe = await obeAccount(tx, entityId);
  const debit = (accountId: string, currency: string): LineInput => ({ accountId, currency, nativeAmount: b.amount, baseAmount: b.amount });
  const credit = (accountId: string, currency: string): LineInput => ({ accountId, currency, nativeAmount: `-${b.amount}`, baseAmount: `-${b.amount}` });
  // The account takes its stored normal side (Addendum 2), 3100 the other: a debit-normal account is debited (line 1) against 3100 credited (line 2); a
  // credit-normal one the other way round, 3100 debited (line 1) and the account credited (line 2).
  await insertLines(
    tx,
    entityId,
    entry.id,
    f.normalSide === 'debit' ? [debit(f.id, f.currency), credit(obe.id, obe.currency)] : [debit(obe.id, obe.currency), credit(f.id, f.currency)],
  );
  return { entryId: entry.id, journalNumber: entry.journalNumber };
}

/** The locked account of a custodial account of this entity, read under the counter lock: exactly one, or none (`not_adjustable`). */
async function lockedOf(tx: Tx, entityId: string, custodialId: string, postingDate: string): Promise<AccountFacts & { inactive: boolean }> {
  if (!UUID.test(custodialId)) throw new LedgerInputError('not_adjustable', 'the account has no locked account');
  const res = await tx.execute<{ id: string }>(sql`
    SELECT a.id FROM public.ledger_account a JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
     WHERE a.entity_id = ${entityId}::uuid AND a.custodial_account_id = ${custodialId}::uuid
       AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))`);
  if (res.rows.length !== 1) throw new LedgerInputError('not_adjustable', 'the account has no locked account');
  const f = (await accountFacts(tx, entityId, [res.rows[0]!.id], postingDate)).get(res.rows[0]!.id.toLowerCase());
  if (!f) throw new LedgerInputError('not_adjustable', 'the account has no locked account');
  return f;
}

/** The entity's Reconciliation adjustments account, found by its system key and never by its number (ruling §10.1). */
async function reconAccount(tx: Tx, entityId: string): Promise<{ id: string; currency: string }> {
  const res = await tx.execute<{ id: string; currency: string }>(sql`
    SELECT a.id, a.currency FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.system_key = 'reconciliation_adjustments'`);
  const row = res.rows[0];
  if (!row) throw new Error('the entity has no Reconciliation adjustments account');
  return row;
}

/**
 * A reconciliation adjustment (ruling R3, R4): line 1 on the locked account, line 2 on Reconciliation adjustments or, when `offsetAccountId` names one,
 * an account on the hand predicate. `increase` puts line 1 on the account's stored normal side, `decrease` on the other; line 2 takes the other sign.
 */
async function writeAdjustment(tx: Tx, entityId: string, b: AdjustmentInput, link: Link): Promise<ManualPosted> {
  const entry = await insertEntry(tx, { entityId, postingDate: b.postingDate, description: b.reason, sourceRef: 'adjustment' }, link);
  const locked = await lockedOf(tx, entityId, b.custodialAccountId, b.postingDate);
  if (locked.inactive) throw new LedgerInputError('inactive_account', 'the account is inactive', { line: 1 });
  // H3 (A1 to A3): the date must be covered by a current range (an ended range counts). With no range the account is kept by hand and takes no adjustment;
  // a date outside every range is `before_feed`, where `feedStart` is the open range's start, else the latest range's start.
  if (locked.feedStart === null) {
    const ranges = await tx.execute<{ starts_on: string }>(sql`
      SELECT c.starts_on::text FROM public.custodial_feed_current c WHERE c.entity_id = ${entityId}::uuid AND c.custodial_account_id = ${b.custodialAccountId}::uuid
       ORDER BY (c.ends_on IS NULL) DESC, c.starts_on DESC LIMIT 1`);
    const latest = ranges.rows[0]?.starts_on;
    if (latest === undefined) throw new LedgerInputError('not_adjustable', 'the account is kept by hand and takes no adjustment');
    throw new LedgerInputError('before_feed', 'an adjustment must be dated on a day its feed covers', { feedStart: latest, bound: 'feed' });
  }
  let offset: { id: string; currency: string };
  if (b.offsetAccountId === null) offset = await reconAccount(tx, entityId);
  else {
    const f = (await accountFacts(tx, entityId, [b.offsetAccountId], b.postingDate)).get(b.offsetAccountId.toLowerCase());
    if (f?.inactive) throw new LedgerInputError('inactive_account', 'the account is inactive', { line: 2 });
    if (!f || !f.ok) throw new LedgerInputError('not_postable', 'the account takes no entries by hand', { line: 2 });
    offset = f;
  }
  const onNormal = b.direction === 'increase';
  const lockedDebit = onNormal === (locked.normalSide === 'debit');
  const pos = b.amount;
  const neg = `-${b.amount}`;
  await insertLines(tx, entityId, entry.id, [
    { accountId: locked.id, currency: locked.currency, nativeAmount: lockedDebit ? pos : neg, baseAmount: lockedDebit ? pos : neg },
    { accountId: offset.id, currency: offset.currency, nativeAmount: lockedDebit ? neg : pos, baseAmount: lockedDebit ? neg : pos },
  ]);
  return { entryId: entry.id, journalNumber: entry.journalNumber };
}

// ---- the public writers -----------------------------------------------------------------------------------------------------------------

/** New journal entry: a balanced entry of 2 to 50 lines on accounts that take postings by hand. */
export async function postManualEntry(tx: Tx, entityId: string, b: ManualEntryInput): Promise<ManualPosted> {
  checkEntryBody(b);
  await checkCaller(tx, entityId, b.postingDate);
  return atSavepoint(tx, entityId, (sp) => writeHandEntry(sp, entityId, b, {}));
}

/** Set opening balance: the sign comes from the account's stored `normal_side` (Addendum 2): a debit-normal account is debited and Opening Balance Equity credited, a credit-normal account the other way round. */
export async function postOpeningBalance(tx: Tx, entityId: string, b: OpeningInput): Promise<ManualPosted> {
  checkDate(b.postingDate);
  cents(b.amount);
  await checkCaller(tx, entityId, b.postingDate);
  return atSavepoint(tx, entityId, (sp) => writeOpening(sp, entityId, b, {}));
}

/**
 * SC6 seam (ruling Addendum 3): a write that the database refuses with SQLSTATE 42501 (a role or seat lost since step 2, never read off the text) is
 * answered by what the database says now. The caller's role is read again on the same transaction: no visible entity is `LedgerRefused`, a member
 * below manager `LedgerForbidden`, and a caller who is still a manager gets the original error back (a 500).
 */
export async function policyRefusal(tx: Tx, entityId: string, err: unknown): Promise<never> {
  if (!refused(err)) throw err;
  const res = await tx.execute<{ member: boolean; manager: boolean }>(sql`
    SELECT coalesce(app.has_role(${entityId}::uuid, 'viewer'), false) AS member, coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager`);
  const r = res.rows[0];
  if (!r?.member) throw new LedgerRefused();
  if (!r.manager) throw new LedgerForbidden();
  throw err;
}

/** Steps 3 to 6 run in a savepoint, so a 42501 can be rolled back and the role read again on the caller's transaction. */
export async function atSavepoint<T>(tx: Tx, entityId: string, work: (sp: Tx) => Promise<T>): Promise<T> {
  try {
    return await tx.transaction((sp) => work(sp as unknown as Tx));
  } catch (e) {
    if (refused(e)) return policyRefusal(tx, entityId, e);
    throw e;
  }
}

export const isReversedKey = (err: unknown): boolean => {
  for (let e = err as { code?: unknown; constraint?: unknown; cause?: unknown } | undefined, i = 0; e && typeof e === 'object' && i < 5; e = e.cause as typeof e, i++) {
    if (e.code === '23505' && e.constraint === 'journal_entry_reverses_entry_id_key') return true;
  }
  return false;
};

/** Correct entry: a reversal of the original and a replacement that keeps its marker, both or neither. Never an edit, never reverse-only. */
export async function correctManualEntry(tx: Tx, entityId: string, entryId: string, body: CorrectBody): Promise<ManualCorrected> {
  if (body.kind === 'entry') checkEntryBody(body);
  else if (body.kind === 'opening') {
    checkDate(body.postingDate);
    cents(body.amount);
  } else if (body.kind === 'adjustment') checkAdjustment(body);
  else throw new LedgerInputError('not_correctable', 'a correction is an entry, an opening balance or an adjustment');
  await checkCaller(tx, entityId, body.postingDate);
  if (typeof entryId !== 'string' || !UUID.test(entryId)) throw new LedgerRefused();
  const found = await tx.execute<{ posting_date: string; journal_number: string; source_ref: string | null; reverses_entry_id: string | null; reversed: boolean }>(sql`
    SELECT e.posting_date::text, e.journal_number::text, e.source_ref, e.reverses_entry_id,
           EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id) AS reversed
      FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = ${entryId}::uuid`);
  const original = found.rows[0];
  if (!original) throw new LedgerRefused();
  const marker = body.kind === 'entry' ? 'manual' : body.kind === 'opening' ? 'opening' : 'adjustment';
  if (original.reverses_entry_id !== null || original.source_ref !== marker) throw new LedgerInputError('not_correctable', 'this entry cannot be corrected here');
  if (original.reversed) throw new LedgerInputError('already_corrected', 'this entry has already been corrected');

  return atSavepoint(tx, entityId, async (sp) => {
    let reversal;
    try {
      reversal = await writeReversal(sp, { id: entryId, entityId, postingDate: original.posting_date, journalNumber: original.journal_number });
    } catch (e) {
      if (isReversedKey(e)) throw new LedgerInputError('already_corrected', 'this entry has already been corrected');
      throw e;
    }
    let replacement: ManualPosted;
    if (body.kind === 'entry') {
      replacement = await writeHandEntry(sp, entityId, body, { replaces: entryId });
    } else if (body.kind === 'adjustment') {
      // The custodial account is the original's: the locked line is the one on a custodial-linked account.
      const cust = await sp.execute<{ custodial_account_id: string }>(sql`
        SELECT a.custodial_account_id FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
         WHERE l.entry_id = ${entryId}::uuid AND a.custodial_account_id IS NOT NULL LIMIT 1`);
      const custodialAccountId = cust.rows[0]?.custodial_account_id;
      if (!custodialAccountId) throw new LedgerInputError('not_correctable', 'this entry cannot be corrected here');
      replacement = await writeAdjustment(sp, entityId, { ...body, custodialAccountId }, { replaces: entryId });
    } else {
      const acct = await sp.execute<{ account_id: string }>(sql`
        SELECT l.account_id FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
         WHERE l.entry_id = ${entryId}::uuid AND a.system_key IS DISTINCT FROM 'opening_balance_equity' LIMIT 1`);
      const accountId = acct.rows[0]?.account_id;
      if (!accountId) throw new LedgerInputError('not_correctable', 'this entry cannot be corrected here');
      replacement = await writeOpening(sp, entityId, { accountId, postingDate: body.postingDate, amount: body.amount }, { replaces: entryId });
    }
    return { reversal: { entryId: reversal.id, journalNumber: reversal.journalNumber }, replacement };
  });
}

/**
 * Adjust balance (POLY-216 ruling §4): a two-line `adjustment` entry on a custodial account's locked account. The reason is the entry's description:
 * 1 to 500 code points, refused and never cut. Step order as POLY-211 §2.1: shape, role, date, the entry row (counter lock), the accounts, the lines.
 */
export async function postAdjustment(tx: Tx, entityId: string, b: AdjustmentInput): Promise<ManualPosted> {
  checkAdjustment(b);
  if (typeof b.custodialAccountId !== 'string' || !UUID.test(b.custodialAccountId)) throw new LedgerInputError('not_adjustable', 'the account has no locked account');
  await checkCaller(tx, entityId, b.postingDate);
  return atSavepoint(tx, entityId, (sp) => writeAdjustment(sp, entityId, b, {}));
}
