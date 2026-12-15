// Combine posted imported entries (POLY-223 ruling §3.2, Addendum 1). One transaction: a reversal of each live `import` original O1…On, then one
// entry R, `import`, replacing nothing, dated as the originals, that holds every draft of every original (moved by app.route_import_drafts), a copy
// of every original's bank lines, and the manager's lines from the body. One link row per original names it (journal_entry_original, 0058).
// No bank line's amount, account or memo comes from the request: they are read from the originals as the caller.
// Step order as the ruling fixes it: shape, role, the originals, their lines and drafts, balance, then the writes in a savepoint.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError } from './errors.ts';
import { insertEntry, insertLines, UUID, writeReversal, type LineInput } from './entry-sql.ts';
import { atSavepoint, cents, checkField, isReversedKey } from './manual.ts';
import { MANUAL_MAX_LINES, type ManualLine } from './chart-types.ts';
import { accountFacts, checkRole } from './import-correct.ts';
import { routeImportDrafts } from './import-route.ts';

/** The combine body: 2 to 200 entry ids, a description and the manager's lines (0 allowed, O8). Any other field is never read. */
export interface ImportCombineBody {
  entryIds: string[];
  description: string;
  lines: ManualLine[];
}

/** The reversals in the originals' journal order, and the combined entry; `draftCount` is for the route's log line only, never the response. */
export interface ImportCombined {
  reversals: { entryId: string; journalNumber: string }[];
  entry: { entryId: string; journalNumber: string };
  draftCount: number;
}

/** The posting package's MAX_GROUP_ROWS (the ledger cannot import it, layers.json): at most this many entries, and drafts (D8). */
const MAX_GROUP_ROWS = 200;

/** Ten-thousandths of a decimal text (the journal's scale). */
function scale4(amount: string): bigint {
  const neg = amount.startsWith('-');
  const [int = '0', frac = ''] = (neg ? amount.slice(1) : amount).split('.');
  const v = BigInt(int + frac.padEnd(4, '0').slice(0, 4));
  return neg ? -v : v;
}

/** Step 1: the shape, and the body lines' signed sum in cents, debit positive. Anything else is `invalid` (the route's schema refuses it first). */
function checkShape(body: ImportCombineBody): bigint {
  const bad = (): never => {
    throw new LedgerInputError('invalid', 'a combine body is 2 to 200 distinct entry ids, a description and 0 to 50 lines');
  };
  if (!body || !Array.isArray(body.entryIds) || body.entryIds.length < 2 || body.entryIds.length > MAX_GROUP_ROWS) bad();
  if (body.entryIds.some((id) => typeof id !== 'string' || !UUID.test(id))) bad();
  if (new Set(body.entryIds.map((id) => id.toLowerCase())).size !== body.entryIds.length) bad();
  if (!Array.isArray(body.lines) || body.lines.length > MANUAL_MAX_LINES) bad();
  let sum = 0n;
  try {
    checkField(body.description, true);
    for (const l of body.lines) {
      if (!l || typeof l.accountId !== 'string' || !UUID.test(l.accountId)) bad();
      if (l.side !== 'debit' && l.side !== 'credit') bad();
      const c = cents(l.amount);
      sum += l.side === 'debit' ? c : -c;
      if (l.memo !== null) checkField(l.memo, false);
    }
  } catch {
    bad();
  }
  return sum;
}

type Original = { id: string; journal_number: string; posting_date: string; source_ref: string | null; reverses_entry_id: string | null; reversed: boolean };
type BankRead = { entry_id: string; account_id: string; currency: string; native: string; base: string; fx_rate: string | null; memo: string | null };

export async function combineImportEntries(tx: Tx, entityId: string, body: ImportCombineBody): Promise<ImportCombined> {
  const requested = checkShape(body);
  await checkRole(tx, entityId);
  const ids = body.entryIds.map((id) => id.toLowerCase());
  const refused = (): never => {
    throw new LedgerInputError('combine_entries', 'these entries cannot be combined');
  };

  // Step 3 (A1.4, SC8): the originals, read as the caller and filtered on the path's entity, in journal order. Every id not found under that filter
  // answers the same, before the reversed check, so another entity's reversed entry is never a 409.
  const originals = (
    await tx.execute<Original>(sql`
      SELECT e.id, e.journal_number::text, e.posting_date::text, e.source_ref, e.reverses_entry_id,
             EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id) AS reversed
        FROM public.journal_entry e
       WHERE e.entity_id = ${entityId}::uuid AND e.id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
       ORDER BY e.journal_number`)
  ).rows;
  if (originals.length !== ids.length) refused();
  if (originals.some((o) => o.source_ref !== 'import' || o.reverses_entry_id !== null)) refused();
  const postingDate = originals[0]!.posting_date;
  if (originals.some((o) => o.posting_date !== postingDate)) refused();
  const reversed = originals.find((o) => o.reversed);
  if (reversed) throw new LedgerInputError('already_corrected', 'an entry has already been corrected', { journalNumber: reversed.journal_number, entryId: reversed.id });

  // Step 4: each original's bank lines (on a custodial-linked account) in line order, and every draft, both as the caller.
  const bank = (
    await tx.execute<BankRead>(sql`
      SELECT l.entry_id, l.account_id, l.currency, l.native_amount::text AS native, l.base_amount::text AS base, l.fx_rate::text AS fx_rate, l.memo
        FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
       WHERE l.entity_id = ${entityId}::uuid AND l.entry_id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
         AND a.custodial_account_id IS NOT NULL
       ORDER BY l.entry_id, l.line_no`)
  ).rows;
  const bankOf = new Map<string, BankRead[]>(originals.map((o) => [o.id, []]));
  for (const l of bank) bankOf.get(l.entry_id)!.push(l);
  if ([...bankOf.values()].some((ls) => ls.length === 0)) refused();
  const drafts = (
    await tx.execute<{ id: string }>(sql`
      SELECT d.id FROM public.draft d
       WHERE d.entity_id = ${entityId}::uuid AND d.entry_id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
       ORDER BY d.id`)
  ).rows.map((d) => d.id);
  if (drafts.length > MAX_GROUP_ROWS) refused();

  // Step 5: the body lines balance every bank line; with no line, only bank lines that add up to zero (O8).
  const bankSum = bank.reduce((n, l) => n + scale4(l.native), 0n);
  if (requested * 100n !== -bankSum) throw new LedgerInputError('unbalanced', 'the lines must add up to the bank amount');

  // Step 6: the writes. A 42501 rolls the savepoint back and the role is read again.
  return atSavepoint(tx, entityId, async (sp) => {
    const reversals = [];
    for (const o of originals) {
      try {
        reversals.push(await writeReversal(sp, { id: o.id, entityId, postingDate: o.posting_date, journalNumber: o.journal_number }));
      } catch (e) {
        if (isReversedKey(e)) throw new LedgerInputError('already_corrected', 'an entry has already been corrected', { journalNumber: o.journal_number, entryId: o.id });
        throw e;
      }
    }
    const entry = await insertEntry(sp, { entityId, postingDate, description: body.description, sourceRef: 'import' }, {});
    await sp.execute(sql`
      INSERT INTO public.journal_entry_original (entity_id, entry_id, original_id)
      VALUES ${sql.join(originals.map((o) => sql`(${entityId}::uuid, ${entry.id}::uuid, ${o.id}::uuid)`), sql`, `)}`);
    await routeImportDrafts(sp, entry.id, drafts);

    // The manager's accounts, read under the counter lock the first insert took, against P1. Inactive first, in body order.
    const facts = await accountFacts(sp, entityId, body.lines.map((l) => l.accountId));
    body.lines.forEach((l, i) => {
      const f = facts.get(l.accountId.toLowerCase());
      if (f?.inactive) throw new LedgerInputError('inactive_account', 'the account is inactive', { line: i + 1 });
      if (!f || !f.ok) throw new LedgerInputError('not_postable', 'the account takes no entries here', { line: i + 1 });
    });

    // D9: every original's bank lines, by original journal number then the original's line order; then the body lines in body order.
    const out: LineInput[] = originals.flatMap((o) =>
      bankOf.get(o.id)!.map((l) => ({
        accountId: l.account_id,
        currency: l.currency,
        nativeAmount: l.native,
        baseAmount: l.base,
        ...(l.fx_rate === null ? {} : { fxRate: l.fx_rate }),
        ...(l.memo === null ? {} : { memo: l.memo }),
      })),
    );
    for (const l of body.lines) {
      const native = l.side === 'debit' ? l.amount : `-${l.amount}`;
      out.push({ accountId: facts.get(l.accountId.toLowerCase())!.id, currency: 'USD', nativeAmount: native, baseAmount: native, ...(l.memo === null ? {} : { memo: l.memo }) });
    }
    await insertLines(sp, entityId, entry.id, out);
    return {
      reversals: reversals.map((r) => ({ entryId: r.id, journalNumber: r.journalNumber })),
      entry: { entryId: entry.id, journalNumber: entry.journalNumber },
      draftCount: drafts.length,
    };
  });
}
