// POLY-238 (SECURITY C-97 "Timing"): the planner settings a page's read transaction runs under, so a read's time follows the caller's own
// entity and not the rows other entities hold beside it. enable_seqscan off keeps the planner on the entity-leading indexes even where its
// statistics would pick a whole-table scan (a small instance); jit off keeps compile time out of the reads. Transaction-local only
// (set_config's third argument true): they end with the transaction and never stay on a pooled connection. Called by read transactions
// only, before their first table read; a write transaction never calls it.
// POLY-244: withEntityRead is the one entry point a read route uses, so a new read route cannot forget the settings
// (tests/layers names every GET handler and page load).
import { sql, type SQL } from 'drizzle-orm';
import { withSession, type SessionOptions, type SessionShell, type Tx } from './context.ts';

const PLANNER = sql`pg_catalog.set_config('enable_seqscan', 'off', true), pg_catalog.set_config('jit', 'off', true)`;

/**
 * Sets enable_seqscan and jit off for the rest of this transaction, in one statement. `first` is a caller's own transaction-local setting
 * sent in the same statement ahead of them (header search's statement_timeout).
 */
export async function entityReadSettings(tx: Tx, first?: SQL): Promise<void> {
  await tx.execute(first ? sql`SELECT ${first}, ${PLANNER}` : sql`SELECT ${PLANNER}`);
}

/**
 * A signed-in read transaction: withSession, then the read settings as its first statement after app.enter_session. For GET handlers and
 * page loads only; a transaction that writes uses withSession.
 */
export function withEntityRead<T>(handle: string, fn: (tx: Tx, shell: SessionShell) => Promise<T>, options?: SessionOptions): Promise<T> {
  return withSession(handle, async (tx, shell) => {
    await entityReadSettings(tx);
    return fn(tx, shell);
  }, options);
}
