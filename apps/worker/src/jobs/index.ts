// The worker's job table (POLY-137 R5.2).
import type { Fields } from '@poly/config/log';
import type { Mailer } from '@poly/mail';
import { CONNECTION_REVOKE_EVERY_MS, connectionRevoke } from './connection-revoke.ts';
import type { ParserTransport } from '@poly/import';
import { IMPORT_POLL_EVERY_MS, importPoll } from './import-poll.ts';
import { ledgerVerify } from './ledger-verify.ts';
import { drainMail } from './mail.ts';
import { purgeMailOutboxJob, purgeSignInRecordJob, purgeTxIdentityJob } from './purge.ts';
import type { Job, JobLog } from './schedule.ts';

const MINUTE = 60_000;
/** Weekly, and under setInterval's 2^31-1 ms limit. */
const LEDGER_VERIFY_EVERY_MS = 7 * 24 * 60 * MINUTE;

export function buildJobs(o: { mailer: Mailer | undefined; origin: string; operatorAlertEmail?: string; parser?: ParserTransport; log: JobLog & { warn(event: string, fields?: Fields): void } }): Job[] {
  const jobs: Job[] = [
    { name: 'purge.tx_identity', everyMs: 15 * MINUTE, run: purgeTxIdentityJob },
    { name: 'purge.sign_in_record', everyMs: 24 * 60 * MINUTE, run: purgeSignInRecordJob },
    { name: 'purge.mail_outbox', everyMs: 24 * 60 * MINUTE, run: purgeMailOutboxJob },
    { name: 'import_poll', everyMs: IMPORT_POLL_EVERY_MS, run: () => importPoll(o.log, undefined, undefined, o.parser) },
    { name: 'connection_revoke', everyMs: CONNECTION_REVOKE_EVERY_MS, run: () => connectionRevoke(o.log) },
    { name: 'ledger.verify', everyMs: LEDGER_VERIFY_EVERY_MS, run: () => ledgerVerify({ mailer: o.mailer, operatorAlertEmail: o.operatorAlertEmail, log: o.log }) },
  ];
  if (o.mailer) {
    const mailer = o.mailer;
    jobs.push({ name: 'mail.drain', everyMs: 30_000, run: () => drainMail({ mailer, origin: o.origin }) });
  } else {
    // Development only: check-config refuses a staging or production worker with no key.
    o.log.warn('mail.unconfigured');
  }
  return jobs;
}
export { startSchedule } from './schedule.ts';
