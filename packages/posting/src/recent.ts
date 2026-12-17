// The dashboard's Recent activity (POLY-63): the latest live posted transactions, imported rows and hand entries together, newest first. A read
// and nothing else, under the caller's session and row-level security; it names no raw payload and returns no actor id (a viewer sees what a
// manager sees). Journal text comes from the ledger package's reads (journal SQL stays there).
import { sql, type Tx } from '@poly/db';
import { entrySummaries, LedgerInputError, recentHandEntries } from '@poly/ledger';
import { decimalOf, scaled } from './checks.ts';
import { payeeOf } from './list.ts';
import { UUID } from './reads.ts';

/** qa's pin; the page passes 5 (DESIGN §5.2) itself. */
export const RECENT_DEFAULT = 10;
export const RECENT_MAX = 50;

export interface RecentRow {
  kind: 'imported' | 'manual';
  /** The Transactions link key: the raw transaction id (`?posted=`) or the entry id (`?entry=`). */
  id: string;
  entryId: string;
  postedDate: string;
  journalNumber: string;
  /** The cleaned payee (imported) or the entry's description (manual). */
  label: string;
  /** Paths of the entry's lines on non-custodial accounts, in line order; a manual entry also drops its lines on listed accounts (POLY-227); empty for a transfer. */
  categories: string[];
  /** Imported: the bank row's signed amount. Manual: its one line on a custodial or listed account, signed (debit positive); null with two or more (a transfer), shown unsigned from `total`. */
  amount: string | null;
  currency: string;
  /** Manual: the entry's total (sum of its debits, 2 places). Imported: null. */
  total: string | null;
}

const money = (amount: string): string => decimalOf(scaled(amount)!);
const cmpBig = (a: bigint, b: bigint): number => (a < b ? -1 : a > b ? 1 : 0);
/** The Posted list's union order (list.ts): date, journal number as an integer, payee or description, the amount it sorts on, id. */
type Keyed = { row: RecentRow; sortAmount: bigint };
const order = ({ row: a, sortAmount: x }: Keyed, { row: b, sortAmount: y }: Keyed): number =>
  b.postedDate.localeCompare(a.postedDate) ||
  cmpBig(BigInt(b.journalNumber), BigInt(a.journalNumber)) ||
  a.label.localeCompare(b.label) ||
  cmpBig(x, y) ||
  a.id.localeCompare(b.id);

export async function recentActivity(tx: Tx, entityId: string, limit: number = RECENT_DEFAULT): Promise<RecentRow[]> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  if (!Number.isInteger(limit) || limit < 1 || limit > RECENT_MAX) throw new LedgerInputError('bad_limit', `limit is an integer from 1 to ${RECENT_MAX}`);
  const raws = (
    await tx.execute<{ id: string; posted_date: string; amount: string; currency: string; payee: string; entry_id: string }>(sql`
      SELECT id, posted_date, amount, currency, payee, entry_id FROM (
        SELECT r.id, r.posted_date::text, r.amount::text, r.currency, r.payee, d.entry_id,
               rank() OVER (ORDER BY r.posted_date DESC) AS rk
          FROM public.raw_transaction r
          CROSS JOIN LATERAL (SELECT d.entry_id FROM public.draft d WHERE d.entity_id = ${entityId}::uuid AND d.raw_transaction_id = r.id OFFSET 0) d
         WHERE r.entity_id = ${entityId}::uuid AND r.status = 'posted' AND d.entry_id IS NOT NULL) t
       -- every row of the boundary date is kept, so the cut below is taken in the final order
       WHERE rk <= ${limit}`)
  ).rows;
  // DESIGN §5.2: a hand entry with no line on a custodial or listed account is not activity; the ledger leaves it out before the cut.
  const hand = await recentHandEntries(tx, entityId, limit);
  const entryIds = [...new Set([...raws.map((r) => r.entry_id), ...hand.map((e) => e.entryId)])];
  const summaries = new Map((await entrySummaries(tx, entityId, entryIds)).map((e) => [e.id, e]));
  const paths = (entryId: string, skip: readonly string[] = []) =>
    (summaries.get(entryId)?.lines ?? []).filter((l) => !skip.includes(l.accountId)).map((l) => l.path);
  const rows: Keyed[] = [
    ...raws.map((r): Keyed => ({ sortAmount: scaled(r.amount)!, row: {
      kind: 'imported',
      id: r.id,
      entryId: r.entry_id,
      postedDate: r.posted_date,
      journalNumber: summaries.get(r.entry_id)!.journalNumber,
      label: payeeOf(r.payee),
      categories: paths(r.entry_id),
      amount: money(r.amount),
      currency: r.currency,
      total: null,
    } })),
    ...hand.map((e): Keyed => ({ sortAmount: scaled(e.total)!, row: {
      kind: 'manual',
      id: e.entryId,
      entryId: e.entryId,
      postedDate: e.postingDate,
      journalNumber: e.journalNumber,
      label: e.description,
      categories: paths(e.entryId, e.countedAccountIds),
      amount: e.signedAmount === null ? null : money(e.signedAmount),
      currency: e.currency,
      total: money(e.total),
    } })),
  ];
  return rows.sort(order).slice(0, limit).map((k) => k.row);
}
