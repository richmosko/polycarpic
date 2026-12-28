// Correct entry on an imported entry (POLY-219 ruling §3). One transaction: a reversal V of the live `import` entry E, then a replacement R marked
// `import` that replaces E and is dated as E. Every draft of E then moves to R through app.route_import_drafts (migration 0057; POLY-222 §3.3), the
// only writer of a posted draft. R's bank lines are E's, copied on the server; only R's manager lines and description come from the request (M5).
// Step order as the ruling fixes it: shape, role, the original, its lines, balance, then the writes in a savepoint. Between the balance and the
// writes, a request that names the description and the manager lines the original already has is refused as `unchanged`.
import { sql, type Tx } from '@poly/db';
import { LedgerForbidden, LedgerInputError, LedgerRefused } from './errors.ts';
import { insertEntry, insertLines, UUID, writeReversal, type LineInput } from './entry-sql.ts';
import { atSavepoint, cents, checkField, isReversedKey } from './manual.ts';
import { MANUAL_MAX_LINES, type ManualCorrected, type ManualLine } from './chart-types.ts';
import { routeImportDrafts } from './import-route.ts';

/** The body of a correction of an imported entry: the description and the manager's lines only. Any other field is never read. */
export interface ImportCorrectBody {
  kind: 'import';
  description: string;
  lines: ManualLine[];
}

/** Ten-thousandths of a decimal text (the journal's scale). */
function scale4(amount: string): bigint {
  const neg = amount.startsWith('-');
  const [int = '0', frac = ''] = (neg ? amount.slice(1) : amount).split('.');
  const v = BigInt(int + frac.padEnd(4, '0').slice(0, 4));
  return neg ? -v : v;
}

/** Step 1: 1 to 50 lines, each a side and an amount, memos and the description on the hand text rule (M4). Returns the signed sum in cents, debit positive. */
function checkBody(b: ImportCorrectBody): bigint {
  if (!Array.isArray(b.lines) || b.lines.length < 1) throw new LedgerInputError('too_few_lines', 'a correction has at least one line');
  if (b.lines.length > MANUAL_MAX_LINES) throw new LedgerInputError('too_many_lines', `a correction has at most ${MANUAL_MAX_LINES} lines`);
  checkField(b.description, true);
  let sum = 0n;
  for (const l of b.lines) {
    if (l.side !== 'debit' && l.side !== 'credit') throw new LedgerInputError('bad_amount', 'a line is a debit or a credit');
    const c = cents(l.amount);
    sum += l.side === 'debit' ? c : -c;
    if (l.memo !== null) checkField(l.memo, false);
  }
  return sum;
}

/** Step 2: the caller's role, with no date term. A non-member is refused as not found; a viewer is forbidden. */
export async function checkRole(tx: Tx, entityId: string): Promise<void> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerRefused();
  const res = await tx.execute<{ member: boolean; manager: boolean }>(sql`
    SELECT coalesce(app.has_role(${entityId}::uuid, 'viewer'), false) AS member, coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager`);
  const r = res.rows[0]!;
  if (!r.member) throw new LedgerRefused();
  if (!r.manager) throw new LedgerForbidden();
}

/** True when the request is the original again: the same description, and the same manager lines in the same order (account, signed amount, memo).
 * A request line is always in dollars; the database refuses a manager line in another currency, and one that were there would never read as the same. */
function sameAsOriginal(body: ImportCorrectBody, description: string, lines: readonly (BankLine & { custodial: boolean })[]): boolean {
  const manager = lines.filter((l) => !l.custodial);
  if (body.description !== description || body.lines.length !== manager.length) return false;
  return body.lines.every((l, i) => {
    const o = manager[i]!;
    const signed = (l.side === 'debit' ? 1n : -1n) * cents(l.amount) * 100n;
    return typeof l.accountId === 'string' && l.accountId.toLowerCase() === o.account_id && o.currency === 'USD' && scale4(o.native) === signed && l.memo === o.memo;
  });
}

type BankLine = { account_id: string; currency: string; native: string; base: string; fx_rate: string | null; memo: string | null };

export async function correctImportEntry(tx: Tx, entityId: string, entryId: string, body: ImportCorrectBody): Promise<ManualCorrected> {
  const requested = checkBody(body);
  await checkRole(tx, entityId);
  if (typeof entryId !== 'string' || !UUID.test(entryId)) throw new LedgerRefused();

  // Step 3: the original, read as the caller under row-level security.
  const found = await tx.execute<{ posting_date: string; description: string; journal_number: string; source_ref: string | null; reverses_entry_id: string | null; reversed: boolean }>(sql`
    SELECT e.posting_date::text, e.description, e.journal_number::text, e.source_ref, e.reverses_entry_id,
           EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id) AS reversed
      FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = ${entryId}::uuid`);
  const original = found.rows[0];
  if (!original) throw new LedgerRefused();
  if (original.reverses_entry_id !== null || original.source_ref !== 'import') throw new LedgerInputError('not_correctable', 'this entry cannot be corrected here');
  if (original.reversed) throw new LedgerInputError('already_corrected', 'this entry has already been corrected');

  // Step 4: E's lines in line order. Bank lines are those on a custodial-linked account (never inactive: L1, Addendum 2); an entry with no other
  // line is a transfer (D5).
  const lines = await tx.execute<BankLine & { custodial: boolean }>(sql`
    SELECT l.account_id, l.currency, l.native_amount::text AS native, l.base_amount::text AS base, l.fx_rate::text AS fx_rate, l.memo,
           a.custodial_account_id IS NOT NULL AS custodial
      FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
     WHERE l.entity_id = ${entityId}::uuid AND l.entry_id = ${entryId}::uuid
     ORDER BY l.line_no`);
  const bank = lines.rows.filter((l) => l.custodial);
  if (bank.length === 0 || bank.length === lines.rows.length) throw new LedgerInputError('not_correctable', 'this entry cannot be corrected here');

  // Step 5: the manager's lines balance E's bank lines.
  const bankSum = bank.reduce((n, l) => n + scale4(l.native), 0n);
  if (requested * 100n !== -bankSum) throw new LedgerInputError('unbalanced', 'the lines must add up to the bank amount');

  // POLY-290: the original again is not a correction. Refused before any write, so the journal counter does not move.
  if (sameAsOriginal(body, original.description, lines.rows)) throw new LedgerInputError('unchanged', 'this correction changes nothing');

  // Step 6: the writes. A 42501 rolls the savepoint back and the role is read again.
  return atSavepoint(tx, entityId, async (sp) => {
    let reversal;
    try {
      reversal = await writeReversal(sp, { id: entryId, entityId, postingDate: original.posting_date, journalNumber: original.journal_number });
    } catch (e) {
      if (isReversedKey(e)) throw new LedgerInputError('already_corrected', 'this entry has already been corrected');
      throw e;
    }
    const replacement = await insertEntry(sp, { entityId, postingDate: original.posting_date, description: body.description, sourceRef: 'import' }, { replaces: entryId });
    // POLY-222 §3.3 (A1, A2): every draft of E moves to R, named by the server from E's drafts read as the caller; the body names none.
    const drafts = await sp.execute<{ id: string }>(sql`SELECT d.id FROM public.draft d WHERE d.entity_id = ${entityId}::uuid AND d.entry_id = ${entryId}::uuid ORDER BY d.id`);
    await routeImportDrafts(sp, replacement.id, drafts.rows.map((d) => d.id));

    // The manager's accounts, read under the counter lock the entry row took, against P1 (check_import_entry, postableAccounts). Inactive first.
    const facts = await accountFacts(sp, entityId, body.lines.map((l) => l.accountId));
    body.lines.forEach((l, i) => {
      const f = typeof l.accountId === 'string' ? facts.get(l.accountId.toLowerCase()) : undefined;
      if (f?.inactive) throw new LedgerInputError('inactive_account', 'the account is inactive', { line: i + 1 });
      if (!f || !f.ok) throw new LedgerInputError('not_postable', 'the account takes no entries here', { line: i + 1 });
    });

    const out: LineInput[] = bank.map((l) => ({
      accountId: l.account_id,
      currency: l.currency,
      nativeAmount: l.native,
      baseAmount: l.base,
      ...(l.fx_rate === null ? {} : { fxRate: l.fx_rate }),
      ...(l.memo === null ? {} : { memo: l.memo }),
    }));
    for (const l of body.lines) {
      const id = facts.get(l.accountId.toLowerCase())!.id;
      const native = l.side === 'debit' ? l.amount : `-${l.amount}`;
      out.push({ accountId: id, currency: 'USD', nativeAmount: native, baseAmount: native, ...(l.memo === null ? {} : { memo: l.memo }) });
    }
    await insertLines(sp, entityId, replacement.id, out);
    return { reversal: { entryId: reversal.id, journalNumber: reversal.journalNumber }, replacement: { entryId: replacement.id, journalNumber: replacement.journalNumber } };
  });
}

/** The manager's accounts, read under the counter lock the entry row took, against P1 (check_import_entry, postableAccounts). Keyed by lower-cased id. */
export async function accountFacts(tx: Tx, entityId: string, accountIds: readonly unknown[]): Promise<Map<string, { id: string; inactive: boolean; ok: boolean }>> {
  const ids = [...new Set(accountIds.filter((id): id is string => typeof id === 'string' && UUID.test(id)).map((id) => id.toLowerCase()))];
  const facts = new Map<string, { id: string; inactive: boolean; ok: boolean }>();
  if (ids.length === 0) return facts;
  const res = await tx.execute<{ id: string; inactive: boolean; ok: boolean }>(sql`
    SELECT a.id, a.inactive_at IS NOT NULL AS inactive,
           (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL
            AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL)
              OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense')))) AS ok
      FROM public.ledger_account a
     WHERE a.entity_id = ${entityId}::uuid AND a.id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`);
  for (const r of res.rows) facts.set(r.id, r);
  return facts;
}
