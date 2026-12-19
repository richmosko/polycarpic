// One import run on a job's transaction (ruling §3; POLY-196). The batch is inserted; for each tracked account the adapter fetches bytes, the
// parser sandbox turns them into rows, the writer checks every row and only then inserts them (K26). Any failure throws ImportFailure and
// the whole run rolls back; `recordFailedBatch` then records the code in a second transaction.
// The run sees no grant; the worker's marker (job_entity_id / job_connection_id) is what the policies read.
import { sql, type JobTarget, type Tx } from '@poly/db';
import { IMPORT_RUN_DEADLINE_MS, PARSER_REQUEST_DEADLINE_MS } from '@poly/parse';
import type { Opener } from '@poly/secrets';
import type { ImportAdapter, Range } from './adapter.ts';
import { fakeAdapter, personaAdapterFor, providerHistoryDays } from './adapters.ts';
import { ImportFailure, type FailureRecord } from './failure.ts';
import { requestRows, type ParserTransport } from './parser-client.ts';
import { validateRows, writeRows } from './writer.ts';

export type { Range } from './adapter.ts';

export interface IngestResult {
  batchId: string;
  inserted: number;
  duplicate: number;
}

type Row = Record<string, unknown>;

/**
 * The adapter for a provider id. A provider with no adapter here is refused, not skipped. The ids `fake` and `fake-*` resolve only to the
 * in-process fake and persona adapters (POLY-194 N10): an unregistered `fake-*` throws, and never falls through to a network adapter.
 */
export function adapterFor(provider: string, opener: Opener): ImportAdapter {
  if (provider === 'fake') return fakeAdapter(opener);
  const persona = personaAdapterFor(provider, opener);
  if (persona) return persona;
  throw new Error(`no import adapter for provider ${provider}`);
}

const DAY_MS = 86_400_000;
const isoDay = (t: number): string => new Date(t).toISOString().slice(0, 10);

/**
 * POLY-253: the range one account is read over. An account whose first import has not finished (`firstImportFrom` set by the map) reads from its feed
 * start, no further back than the provider's declared depth before `window.to` (no cap when it declares none), and never less than the window.
 */
export function accountRange(window: Range, firstImportFrom: string | null, historyDays: number | null): Range {
  if (firstImportFrom === null) return window;
  const floor = historyDays === null ? firstImportFrom : isoDay(Date.parse(`${window.to}T00:00:00Z`) - historyDays * DAY_MS);
  const start = firstImportFrom > floor ? firstImportFrom : floor;
  return { from: start < window.from ? start : window.from, to: window.to };
}

function scope(target: JobTarget): { entityId: string; connectionId: string } {
  if (!target.connectionId) throw new TypeError('ingest: a connection is required');
  return { entityId: target.entityId, connectionId: target.connectionId };
}

/** Tests inject small deadlines and a clock; the worker passes none. */
export interface IngestLimits {
  runDeadlineMs?: number;
  requestDeadlineMs?: number;
  now?: () => number;
}

export async function ingest(tx: Tx, credentialOpener: Opener, transport: ParserTransport, target: JobTarget, range: Range, limits: IngestLimits = {}): Promise<IngestResult> {
  const runDeadlineMs = limits.runDeadlineMs ?? IMPORT_RUN_DEADLINE_MS;
  const requestDeadlineMs = limits.requestDeadlineMs ?? PARSER_REQUEST_DEADLINE_MS;
  const now = limits.now ?? Date.now;
  const { entityId, connectionId } = scope(target);
  const conn = (await tx.execute(sql`SELECT provider FROM public.provider_connection WHERE id = ${connectionId}`)).rows as Row[];
  if (conn.length !== 1) throw new Error('ingest: the connection is not visible to this job');

  const provider = conn[0]!.provider as string;
  const adapter = adapterFor(provider, credentialOpener);

  // POLY-253: each tracked account's range; the batch records the least `from` any account is read from.
  const accounts = (await tx.execute(sql`SELECT id, provider_account_ref, first_import_from::text AS first_import_from FROM public.provider_account
    WHERE connection_id = ${connectionId} AND tracked ORDER BY provider_account_ref`)).rows as Row[];
  const depth = providerHistoryDays(provider);
  const rangeOf = new Map(accounts.map((a) => [a.id as string, accountRange(range, (a.first_import_from as string | null) ?? null, depth)]));
  const from = [...rangeOf.values()].reduce((m, r) => (r.from < m ? r.from : m), range.from);

  const batchId = (
    (await tx.execute(sql`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to)
      VALUES (${entityId}, ${connectionId}, 'running', ${from}, ${range.to}) RETURNING id`)).rows as Row[]
  )[0]!.id as string;

  const started = now();
  let read = 0;
  let inserted = 0;
  for (const acct of accounts) {
    const ref = acct.provider_account_ref as string;
    const accountId = acct.id as string;
    const accountRange = rangeOf.get(accountId)!;
    const input = await adapter.fetchTransactionInput(null, ref, accountRange);
    // The run's deadline bounds each request: a request cut short by the run's budget is the run's timeout, not the parser's.
    const left = runDeadlineMs - (now() - started);
    if (left <= 0) throw new ImportFailure('run_timeout');
    const byRun = left < requestDeadlineMs;
    const answer = await requestRows(transport, input, byRun ? left : requestDeadlineMs);
    if (!answer.ok) throw new ImportFailure(answer.code === 'parser_timeout' && byRun ? 'run_timeout' : answer.code);
    const check = validateRows(answer.rows, { accountRef: ref, range: accountRange });
    if (!check.ok) throw new ImportFailure(check.code, check.refused, check.first);
    const w = await writeRows(tx, { entityId, connectionId }, batchId, accountId, check.rows);
    read += w.read;
    inserted += w.inserted;
  }
  const duplicate = read - inserted;
  // POLY-253: the first import of each account read here has finished with this batch. A failed run rolls this back with everything else.
  // One statement; each mark is cleared only if it is still the start this run read (a remap mid-run keeps its own first import).
  const firsts = accounts.filter((a) => a.first_import_from !== null).map((a) => ({ id: a.id as string, f: a.first_import_from as string }));
  if (firsts.length > 0) {
    await tx.execute(sql`UPDATE public.provider_account p SET first_import_from = NULL FROM jsonb_to_recordset(${JSON.stringify(firsts)}::jsonb) AS x(id uuid, f date)
      WHERE p.connection_id = ${connectionId} AND p.id = x.id AND p.first_import_from = x.f`);
  }
  await tx.execute(sql`UPDATE public.import_batch SET status = 'done', finished_at = now(), inserted = ${inserted}, duplicate = ${duplicate} WHERE id = ${batchId}`);
  return { batchId, inserted, duplicate };
}

/**
 * The failed-run record (RC8; POLY-196 §3): a second job transaction, under the same grant, after `ingest` threw and its own transaction
 * rolled back. It carries no error text: the range, the status, the failure code and, for a row refusal, the rows refused.
 */
export async function recordFailedBatch(tx: Tx, target: JobTarget, range: Range, failure: FailureRecord): Promise<string> {
  const { entityId, connectionId } = scope(target);
  const id = (
    (await tx.execute(sql`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to)
      VALUES (${entityId}, ${connectionId}, 'running', ${range.from}, ${range.to}) RETURNING id`)).rows as Row[]
  )[0]!.id as string;
  await tx.execute(sql`UPDATE public.import_batch SET status = 'failed', finished_at = now(), failure_code = ${failure.code}, failure_rows = ${failure.rows} WHERE id = ${id}`);
  return id;
}
