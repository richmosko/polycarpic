// Post selected (D35, D38 to D41): one entry per row, one transaction per row, one after another. The caller supplies the transaction (its own
// withSession), so each row has its own session marker and a refused row rolls back alone. The result carries no database text.
import { NoLiveSession, sql, type Tx } from '@poly/db';
import { entrySummaries } from '@poly/ledger';
import type { CheckCode, Gate, PostedBy } from './checks.ts';
import { memberNames } from './list.ts';
import { refusalOf } from './refusals.ts';
import { confirmRow, readRaws, requireManager, type SelectedRow } from './write.ts';

export const BUDGET_MS = 20_000;

export type RowStatus = 'posted' | 'changed' | 'already_posted' | 'needs_review' | 'not_attempted' | 'failed';
export interface RowResult {
  rawTransactionId: string;
  status: RowStatus;
  journalNumber?: string;
  gate?: Gate;
  code?: CheckCode;
  /** `already_posted` only: who posted it, as every member reads it. */
  postedBy?: PostedBy;
}

export type Run = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;
export interface SelectedOptions {
  now?: () => number;
  /** A failure that is no refusal, for the caller to log by type and code. */
  onFailure?: (error: unknown) => void;
  /** A seam for tests: runs after each row. */
  between?: (done: number) => Promise<void>;
}

async function postedAlready(tx: Tx, entityId: string, rawId: string): Promise<Pick<RowResult, 'journalNumber' | 'postedBy'>> {
  const found = await tx.execute<{ entry_id: string }>(
    sql`SELECT d.entry_id FROM public.draft d WHERE d.entity_id = ${entityId}::uuid AND d.raw_transaction_id = ${rawId}::uuid AND d.entry_id IS NOT NULL`,
  );
  const [entry] = await entrySummaries(tx, entityId, found.rows.map((r) => r.entry_id));
  if (!entry) return {};
  const name = (await memberNames(tx, entityId)).get(entry.actorId);
  return { journalNumber: entry.journalNumber, postedBy: name === undefined ? { kind: 'former' } : { kind: 'member', name } };
}

export async function postSelected(run: Run, entityId: string, rows: readonly SelectedRow[], options: SelectedOptions = {}): Promise<RowResult[]> {
  const now = options.now ?? Date.now;
  // D39: the caller and every row are checked before any row posts.
  await run(async (tx) => {
    await requireManager(tx, entityId);
    await readRaws(tx, entityId, rows.map((r) => r.rawTransactionId));
  });
  const started = now();
  const results: RowResult[] = [];
  let stopped = false;
  for (const [i, row] of rows.entries()) {
    const rawTransactionId = row.rawTransactionId;
    if (stopped || now() - started >= BUDGET_MS) {
      results.push({ rawTransactionId, status: 'not_attempted' });
      continue;
    }
    try {
      const posted = await run((tx) => confirmRow(tx, entityId, row));
      results.push({ rawTransactionId, status: 'posted', journalNumber: posted.journalNumber });
    } catch (e) {
      const refusal = refusalOf(e);
      // A role lost part-way, or a session that ended, stops the batch.
      if (e instanceof NoLiveSession || refusal?.code === 'forbidden' || refusal?.code === 'not_found' || refusal?.gate === 'G6') {
        results.push({ rawTransactionId, status: 'needs_review', gate: 'G6', code: 'not_manager' });
        stopped = true;
      } else if (refusal?.code === 'stale' || refusal?.code === 'changed') {
        results.push({ rawTransactionId, status: 'changed' });
      } else if (refusal?.code === 'already_posted') {
        results.push({ rawTransactionId, status: 'already_posted', ...(await run((tx) => postedAlready(tx, entityId, rawTransactionId)).catch(() => ({}))) });
      } else if (refusal && (refusal.code === 'needs_review' || refusal.gate)) {
        results.push({
          rawTransactionId,
          status: 'needs_review',
          ...(refusal.gate ? { gate: refusal.gate } : {}),
          ...(refusal.check ? { code: refusal.check } : {}),
        });
      } else {
        options.onFailure?.(e);
        results.push({ rawTransactionId, status: 'failed' });
      }
    }
    await options.between?.(i + 1);
  }
  return results;
}
