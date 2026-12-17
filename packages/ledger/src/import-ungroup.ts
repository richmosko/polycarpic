// Ungroup a posted imported entry (POLY-222 ruling §3.4). One transaction: a reversal V of the live `import` entry E, then n ≥ 2 successors, each
// `import`, replacing E, dated as E, in body order. Each holds its group's drafts (moved by app.route_import_drafts), its bank lines copied from E's
// lines paired one to one with those drafts (pairBankLines), and one manager line on the group's category for the negated sum.
// Step order as the ruling fixes it: shape, role, the original, the reads, the partition, the pairing, then the writes in a savepoint.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, LedgerRefused } from './errors.ts';
import { insertEntry, insertLines, UUID, writeReversal, type LineInput } from './entry-sql.ts';
import { atSavepoint, checkField, isReversedKey } from './manual.ts';
import { accountFacts, checkRole } from './import-correct.ts';
import { routeImportDrafts } from './import-route.ts';
import { pairBankLines } from './pair.ts';

/** The ungroup body: 2 to 200 groups, each 1 to 200 raw transaction ids, a description and a category. Any other field is never read. */
export interface ImportUngroupBody {
  groups: { rawTransactionIds: string[]; description: string; accountId: string }[];
}

/** The reversal and the successors, in group order. */
export interface ImportUngrouped {
  reversal: { entryId: string; journalNumber: string };
  entries: { entryId: string; journalNumber: string }[];
}

/** The posting package's MAX_GROUP_ROWS (the ledger cannot import it, layers.json): at most this many groups, and rows in a group. */
const MAX_GROUP_ROWS = 200;

/** Ten-thousandths of a decimal text at the journal's scale. */
function units(amount: string): bigint {
  const neg = amount.startsWith('-');
  const [int = '0', frac = ''] = (neg ? amount.slice(1) : amount).split('.');
  const v = BigInt(int + frac.padEnd(4, '0').slice(0, 4));
  return neg ? -v : v;
}
const decimal = (v: bigint): string => {
  const s = (v < 0n ? -v : v).toString().padStart(5, '0');
  return `${v < 0n ? '-' : ''}${s.slice(0, -4)}.${s.slice(-4)}`;
};

/** Step 1: the shape. Anything else is `invalid` (the route's schema refuses it first). */
function checkShape(body: ImportUngroupBody): void {
  const bad = (): never => {
    throw new LedgerInputError('invalid', 'an ungroup body is 2 to 200 groups of 1 to 200 ids, a description and a category');
  };
  if (!body || !Array.isArray(body.groups) || body.groups.length < 2 || body.groups.length > MAX_GROUP_ROWS) bad();
  for (const g of body.groups) {
    if (!g || !Array.isArray(g.rawTransactionIds) || g.rawTransactionIds.length < 1 || g.rawTransactionIds.length > MAX_GROUP_ROWS) bad();
    if (g.rawTransactionIds.some((id) => typeof id !== 'string' || !UUID.test(id))) bad();
    if (typeof g.accountId !== 'string' || !UUID.test(g.accountId)) bad();
    try {
      checkField(g.description, true);
    } catch {
      bad();
    }
  }
}

/** Whether E has a reversal, read again as the caller (step 5's refusal, POLY-244). */
async function isReversed(tx: Tx, entityId: string, entryId: string): Promise<boolean> {
  const res = await tx.execute<{ reversed: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = ${entityId}::uuid AND r.reverses_entry_id = ${entryId}::uuid) AS reversed`);
  return res.rows[0]?.reversed === true;
}

type DraftRead = { draft_id: string; raw_id: string; amount: string; currency: string; payee: string; custodial_account_id: string | null };
type LineRead = { account_id: string; custodial_account_id: string; currency: string; native: string; base: string; fx_rate: string | null; memo: string | null };

export async function ungroupImportEntry(tx: Tx, entityId: string, entryId: string, body: ImportUngroupBody, bankText: (payee: string) => string): Promise<ImportUngrouped> {
  checkShape(body);
  await checkRole(tx, entityId);
  if (typeof entryId !== 'string' || !UUID.test(entryId)) throw new LedgerRefused();

  // Step 3: the original, read as the caller under row-level security.
  const found = await tx.execute<{ posting_date: string; journal_number: string; source_ref: string | null; reverses_entry_id: string | null; reversed: boolean }>(sql`
    SELECT e.posting_date::text, e.journal_number::text, e.source_ref, e.reverses_entry_id,
           EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id) AS reversed
      FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND e.id = ${entryId}::uuid`);
  const original = found.rows[0];
  if (!original) throw new LedgerRefused();
  if (original.reverses_entry_id !== null || original.source_ref !== 'import') throw new LedgerInputError('not_correctable', 'this entry cannot be ungrouped');
  if (original.reversed) throw new LedgerInputError('already_corrected', 'this entry has already been corrected');

  // Step 4: E's drafts with their raw rows, and E's locked lines (on a custodial-linked account) in line order, both as the caller.
  const drafts = (
    await tx.execute<DraftRead>(sql`
      SELECT d.id AS draft_id, r.id AS raw_id, r.amount::text AS amount, r.currency, r.payee, p.custodial_account_id
        FROM public.draft d
        JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id
        JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
       WHERE d.entity_id = ${entityId}::uuid AND d.entry_id = ${entryId}::uuid
       ORDER BY r.id`)
  ).rows;
  const bank = (
    await tx.execute<LineRead>(sql`
      SELECT l.account_id, a.custodial_account_id, l.currency, l.native_amount::text AS native, l.base_amount::text AS base, l.fx_rate::text AS fx_rate, l.memo
        FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
       WHERE l.entity_id = ${entityId}::uuid AND l.entry_id = ${entryId}::uuid AND a.custodial_account_id IS NOT NULL
       ORDER BY l.line_no`)
  ).rows;
  if (bank.length < 2) throw new LedgerInputError('not_correctable', 'this entry cannot be ungrouped');

  // Step 5 (P5, P7): the groups partition E's raw rows, each id once. Any other id, of another entity or entry, unknown or malformed, answers the same.
  const byRaw = new Map(drafts.map((d) => [d.raw_id, d]));
  const groups = body.groups.map((g) => g.rawTransactionIds.map((id) => id.toLowerCase()));
  const named = groups.flat();
  if (named.length !== byRaw.size || new Set(named).size !== named.length || named.some((id) => !byRaw.has(id))) {
    // POLY-244: a concurrent ungroup that committed after step 3 has moved E's drafts with its reversal, in one transaction. This
    // transaction reads committed (withSession's plain BEGIN), so a fresh statement sees that reversal: the loser answers as step 3 would have.
    if (await isReversed(tx, entityId, entryId)) throw new LedgerInputError('already_corrected', 'this entry has already been corrected');
    throw new LedgerInputError('ungroup_groups', 'the groups do not split this entry');
  }
  groups.forEach((g, k) => {
    if (g.reduce((n, id) => n + units(byRaw.get(id)!.amount), 0n) === 0n) throw new LedgerInputError('ungroup_groups', 'a group adds up to zero', { group: k + 1 });
  });

  // Step 6 (Q3): one exact pairing of E's bank lines with its rows, on the same key and cleaner as the Posted read.
  const pairing = pairBankLines(
    bank.map((l) => ({ custodialAccountId: l.custodial_account_id, currency: l.currency, native: l.native, memo: l.memo })),
    drafts.map((d) => ({ id: d.raw_id, custodialAccountId: d.custodial_account_id, currency: d.currency, amount: d.amount, memo: bankText(d.payee) })),
  );
  if (pairing === null) throw new LedgerInputError('ungroup_unmatched', 'the bank lines do not pair with the transactions');

  // Step 7: the writes. A 42501 rolls the savepoint back and the role is read again.
  return atSavepoint(tx, entityId, async (sp) => {
    let reversal;
    try {
      reversal = await writeReversal(sp, { id: entryId, entityId, postingDate: original.posting_date, journalNumber: original.journal_number });
    } catch (e) {
      if (isReversedKey(e)) throw new LedgerInputError('already_corrected', 'this entry has already been corrected');
      throw e;
    }
    const entries = [];
    for (const [k, g] of body.groups.entries()) {
      const entry = await insertEntry(sp, { entityId, postingDate: original.posting_date, description: g.description, sourceRef: 'import' }, { replaces: entryId });
      await routeImportDrafts(sp, entry.id, groups[k]!.map((id) => byRaw.get(id)!.draft_id));
      entries.push(entry);
    }

    // Each group's category, read under the counter lock the first insert took, against P1. Inactive first, in group order.
    const facts = await accountFacts(sp, entityId, body.groups.map((g) => g.accountId));
    body.groups.forEach((g, k) => {
      const f = facts.get(g.accountId.toLowerCase());
      if (f?.inactive) throw new LedgerInputError('inactive_account', 'the account is inactive', { group: k + 1 });
      if (!f || !f.ok) throw new LedgerInputError('not_postable', 'the account takes no entries here', { group: k + 1 });
    });

    for (const [k, g] of body.groups.entries()) {
      // The group's bank lines, copied from E in E's line order; never from the body.
      const mine = groups[k]!.map((id) => pairing.get(id)!).sort((a, b) => a - b);
      const out: LineInput[] = mine.map((i) => {
        const l = bank[i]!;
        return {
          accountId: l.account_id,
          currency: l.currency,
          nativeAmount: l.native,
          baseAmount: l.base,
          ...(l.fx_rate === null ? {} : { fxRate: l.fx_rate }),
          ...(l.memo === null ? {} : { memo: l.memo }),
        };
      });
      const sum = mine.reduce((n, i) => n + units(bank[i]!.native), 0n);
      out.push({ accountId: facts.get(g.accountId.toLowerCase())!.id, currency: 'USD', nativeAmount: decimal(-sum), baseAmount: decimal(-sum) });
      await insertLines(sp, entityId, entries[k]!.id, out);
    }
    return {
      reversal: { entryId: reversal.id, journalNumber: reversal.journalNumber },
      entries: entries.map((e) => ({ entryId: e.id, journalNumber: e.journalNumber })),
    };
  });
}
