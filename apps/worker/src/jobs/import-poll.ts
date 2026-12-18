// The import poll (POLY-64 ruling §5; POLY-204 R4: each tick runs only the rows isDue admits). Each run reads the schedule (the only read before a marker exists), and for every target builds two
// openers (K6): one for the sealed job grant, which never leaves this module, and one for the credential, which goes to `ingest`. The grant
// is opened inside `use`, handed to withSystem as the bytes the opener gave, and zeroed by the opener when the callback settles (K9, RC8).
import type { Fields } from '@poly/config/log';
import { withSystem } from '@poly/db';
import { readSchedule, type ScheduleRow } from '@poly/db/schedule';
import { ingest, isImportSchedule, providerSyncAllowance, recordFailedBatch, SYNC_RESERVE_PER_DAY, type Range } from '@poly/import';
import { jobAttempts, later, type AttemptLog } from './import-attempts.ts';
import { isDue } from './import-due.ts';
import { createOpener } from '@poly/secrets/open';
import type { JobLog } from './schedule.ts';

/** POLY-204 C6: the tick, not the schedule. Each tick runs only the connections isDue admits. */
export const IMPORT_POLL_EVERY_MS = 60_000;
const WINDOW_DAYS = 30;

const isoDay = (d: Date): string => d.toISOString().slice(0, 10);
export const lastDays = (now: Date, days: number): Range => ({ from: isoDay(new Date(now.getTime() - days * 86_400_000)), to: isoDay(now) });

async function pollOne(row: ScheduleRow, range: Range): Promise<void> {
  const grantOpener = await createOpener({ purpose: 'job_grant', connection_id: row.connectionId, entity_id: row.entityId, provider: row.provider });
  const credentialOpener = await createOpener({ purpose: 'credential', connection_id: row.connectionId, entity_id: row.entityId, provider: row.provider });
  const target = { entityId: row.entityId, connectionId: row.connectionId };
  await grantOpener.use(row.grant, async (grant) => {
    try {
      await withSystem('import_poll', target, grant, (tx) => ingest(tx, credentialOpener, target, range));
    } catch (e) {
      // RC8: the failed run is recorded under the same grant inside this callback; the grant is never copied or kept past it.
      await withSystem('import_poll', target, grant, (tx) => recordFailedBatch(tx, target, range)).catch(() => undefined);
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

export async function importPoll(log: JobLog, now: Date = new Date(), attempts: AttemptLog = jobAttempts): Promise<Fields> {
  const targets = (await readSchedule()).filter((row) => rowDue(row, now, attempts));
  const range = lastDays(now, WINDOW_DAYS);
  let polled = 0;
  let failed = 0;
  for (const row of targets) {
    // SC6: the attempt is recorded before the provider is called, whatever follows.
    attempts.record(row.connectionId, now);
    try {
      await pollOne(row, range);
      polled++;
    } catch (e) {
      failed++;
      log.error('import_poll.target', { job: 'import_poll', entity_id: row.entityId, connection_id: row.connectionId, err: e });
    }
  }
  return { targets: targets.length, polled, failed };
}
