// Helpers shared by custodial.ts and chart.ts. Not part of the package's public surface (index.ts does not export this file).
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, LedgerRefused } from './errors.ts';

/** POLY-212 §7: the longest number that still takes a `-NNN` child within the 20-character column. */
export const CHILD_PARENT_MAX = 16;

/** A 42501 anywhere in the error's cause chain is the database refusing this caller. */
export function refused(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && typeof x === 'object' && i < 5; x = (x as { cause?: unknown }).cause, i++) {
    if ((x as { code?: unknown }).code === '42501') return true;
  }
  return false;
}

export async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (refused(e)) throw new LedgerRefused();
    throw e;
  }
}

/**
 * The next child number under a parent: `P-NNN`, three digits, after the highest existing suffix. Call with the parent locked. Past 999 the form has no
 * room (`range_full`). A number holds at most 20 characters, so a parent longer than 16 takes no child (`too_deep`, POLY-212 §7).
 */
export async function nextChildNumber(tx: Tx, entityId: string, parentNumber: string): Promise<string> {
  if (parentNumber.length > CHILD_PARENT_MAX) throw new LedgerInputError('too_deep', `${parentNumber} is nested too deep for a child`);
  const res = await tx.execute<{ top: string | null }>(sql`
    SELECT max(substring(a.number from ${parentNumber.length + 2}::int)::bigint)::text AS top
    FROM public.ledger_account a
    WHERE a.entity_id = ${entityId}::uuid AND a.number ~ ${`^${parentNumber}-[0-9]+$`}`);
  const next = BigInt(res.rows[0]?.top ?? '0') + 1n;
  if (next > 999n) throw new LedgerInputError('range_full', `${parentNumber} has no suffix numbers left`);
  return `${parentNumber}-${next.toString().padStart(3, '0')}`;
}
