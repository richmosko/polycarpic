// The import poll (POLY-64 ruling §5; POLY-204 R4: each tick runs only the rows isDue admits). Each run reads the schedule (the only read before a marker exists), and for every target builds two
// openers (K6): one for the sealed job grant, which never leaves this module, and one for the credential, which goes to `ingest`. The grant
// is opened inside `use`, handed to withSystem as the bytes the opener gave, and zeroed by the opener when the callback settles (K9, RC8).
import type { Fields } from '@poly/config/log';
import { withSystem } from '@poly/db';
import { flagLostLinks, readSchedule, type ScheduleRow } from '@poly/db/schedule';
import { ImportFailure, ingest, socketTransport, isImportSchedule, providerSyncAllowance, recordFailedBatch, SYNC_RESERVE_PER_DAY, type FailureRecord, type ParserTransport, type Range } from '@poly/import';
import { jobAttempts, later, type AttemptLog } from './import-attempts.ts';
import { isDue } from './import-due.ts';
import { createOpener } from '@poly/secrets/open';
import type { JobLog } from './schedule.ts';

/** POLY-204 C6: the tick, not the schedule. Each tick runs only the connections isDue admits. */
export const IMPORT_POLL_EVERY_MS = 60_000;
const WINDOW_DAYS = 30;

const isoDay = (d: Date): string => d.toISOString().slice(0, 10);
export const lastDays = (now: Date, days: number): Range => ({ from: isoDay(new Date(now.getTime() - days * 86_400_000)), to: isoDay(now) });

/** POLY-196 §5: an ImportFailure is recorded with its code and rows; anything else is `internal`. */
export const failureOf = (e: unknown): FailureRecord => (e instanceof ImportFailure ? { code: e.code, rows: e.rows } : { code: 'internal', rows: null });

async function pollOne(row: ScheduleRow, range: Range, transport: ParserTransport): Promise<void> {
  const grantOpener = await createOpener({ purpose: 'job_grant', connection_id: row.connectionId, entity_id: row.entityId, provider: row.provider });
  const credentialOpener = await createOpener({ purpose: 'credential', connection_id: row.connectionId, entity_id: row.entityId, provider: row.provider });
  const target = { entityId: row.entityId, connectionId: row.connectionId };
  await grantOpener.use(row.grant, async (grant) => {
    try {
      await withSystem('import_poll', target, grant, (tx) => ingest(tx, credentialOpener, transport, target, range));
    } catch (e) {
      // RC8: the failed run is recorded under the same grant inside this callback; the grant is never copied or kept past it.
      await withSystem('import_poll', target, grant, (tx) => recordFailedBatch(tx, target, range, failureOf(e))).catch(() => undefined);
      throw e;
    }
  });
}

/**
 * POLY-204 R4, SC6: whether this tick runs the row, from the database's facts floored by the attempt log, and the worker's clock. A schedule
 * outside the set runs nothing.
 */
export function rowDue(row: ScheduleRow, now: Date, attempts: AttemptLog): boolean {
  if (!isImportSchedule(row.schedule)) return false;
  const allowance = providerSyncAllowance(row.provider);
  const setting = {
    schedule: row.schedule,
    syncRequested: row.syncRequested,
    firstImportPending: row.firstImportPending,
    allowanceRunAt: later(row.allowanceRunAt, attempts.latest(row.connectionId, allowance.perDay)),
    reserveRunAt: later(row.reserveRunAt, attempts.latest(row.connectionId, allowance.perDay - SYNC_RESERVE_PER_DAY)),
    allowance,
  };
  return isDue(setting, later(row.lastRunAt, attempts.latest(row.connectionId, 1)), now);
}

/** The row fields a log line may name: an unknown key from a row is hostile text and is never logged (SC9). */
const ROW_FIELDS = new Set(['providerAccountRef', 'postedDate', 'amount', 'currency', 'payee', 'memo', 'providerTxnId', 'providerCategory', 'payload']);

/** The run's failure fields for the log: the code, the rows refused, and the first refused row's index and field, never a value. */
function failureFields(e: unknown): Fields {
  const f = failureOf(e);
  const first = e instanceof ImportFailure ? e.first : null;
  const field = first?.field != null && ROW_FIELDS.has(first.field) ? { field: first.field } : {};
  return { failure_code: f.code, ...(f.rows === null ? {} : { failure_rows: f.rows }), ...(first ? { index: first.index, ...field } : {}) };
}

/** No socket configured: every run fails `parser_unavailable`. Never a parse in this process (POLY-196 C9). */
export const NO_PARSER: ParserTransport = {
  // eslint-disable-next-line require-yield -- an exchange that never yields: it fails before a frame
  exchange: async function* () {
    throw new ImportFailure('parser_unavailable');
  },
};

/** The run's transport: the sandbox socket named by PARSER_SOCKET (check-config refuses a worker without it), read at the run. */
const runTransport = (): ParserTransport => {
  const path = process.env.PARSER_SOCKET;
  return path ? socketTransport(path) : NO_PARSER;
};

export async function importPoll(log: JobLog, now: Date = new Date(), attempts: AttemptLog = jobAttempts, transport: ParserTransport = runTransport()): Promise<Fields> {
  // POLY-193: a link whose linker lost the seat is flagged here, so its owners and managers are told. A failure is logged and the poll goes on.
  let flagged = 0;
  try {
    flagged = await flagLostLinks();
  } catch (e) {
    log.error('import_poll.flag_lost_links', { job: 'import_poll', err: e });
  }
  const targets = (await readSchedule()).filter((row) => rowDue(row, now, attempts));
  const range = lastDays(now, WINDOW_DAYS);
  let polled = 0;
  let failed = 0;
  for (const row of targets) {
    // SC6: the attempt is recorded before the provider is called, whatever follows.
    attempts.record(row.connectionId, now);
    try {
      await pollOne(row, range, transport);
      polled++;
    } catch (e) {
      failed++;
      log.error('import_poll.target', { job: 'import_poll', entity_id: row.entityId, connection_id: row.connectionId, ...failureFields(e), ...(e instanceof ImportFailure ? {} : { err: e }) });
    }
  }
  return { targets: targets.length, polled, failed, ...(flagged > 0 ? { flagged } : {}) };
}
