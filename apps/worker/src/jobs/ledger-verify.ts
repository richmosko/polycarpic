// ledger.verify (POLY-109 ruling §5.4): every live entity's hash chain, checked by the database (app.verify_chain), which records its own
// verdict and tells the owners. This job only lists, calls, counts and tells the operator. It reads no ledger. An entity it could not check
// is never counted as verified.
import type { Fields } from '@poly/config/log';
import { verifyChain, verifyTargets } from '@poly/db/jobs';
import { ledgerVerifyAlertMail, type ChainFailure, type Mailer } from '@poly/mail';
import type { JobLog } from './schedule.ts';

export interface LedgerVerifyOptions {
  mailer: Mailer | undefined;
  operatorAlertEmail: string | undefined;
  log: JobLog;
  now?: Date;
}

/** An error as its type and SQLSTATE. Its message can quote a ledger row, so it never leaves this module (H27). */
const bare = (e: unknown): { type: string; code?: string } => {
  const x = e as { name?: unknown; code?: unknown; cause?: { code?: unknown } } | null;
  const code = x?.code ?? x?.cause?.code;
  return { type: typeof x?.name === 'string' ? x.name : 'unknown', ...(typeof code === 'string' ? { code } : {}) };
};

export async function ledgerVerify(o: LedgerVerifyOptions): Promise<Fields> {
  const runId = `ledger-verify-${(o.now ?? new Date()).toISOString()}`;
  const alert = async (body: ReturnType<typeof ledgerVerifyAlertMail>): Promise<void> => {
    if (o.mailer && o.operatorAlertEmail) await o.mailer.send({ to: o.operatorAlertEmail, ...body, idempotencyKey: runId });
  };

  let targets: string[];
  try {
    targets = await verifyTargets();
  } catch (e) {
    await alert(ledgerVerifyAlertMail({ counts: null, failures: [] })).catch((err: unknown) => o.log.error('ledger_verify.alert', { err: bare(err) }));
    throw e;
  }

  const counts = { live: targets.length, ok: 0, broken: 0, unreadable: 0 };
  const failures: ChainFailure[] = [];
  for (const entityId of targets) {
    try {
      const r = await verifyChain(entityId);
      if (r.verdict === 'ok') {
        counts.ok++;
      } else if (r.verdict === 'unknown_entity') {
        counts.unreadable++;
        failures.push({ entityId, verdict: 'unreadable', journalNumber: null });
      } else {
        counts.broken++;
        failures.push({ entityId, verdict: r.verdict, journalNumber: r.journalNumber });
      }
    } catch (err) {
      counts.unreadable++;
      failures.push({ entityId, verdict: 'unreadable', journalNumber: null });
      o.log.error('ledger_verify.target', { entity_id: entityId, err: bare(err) });
    }
  }

  o.log.info('ledger_verify.run', counts);
  if (failures.length > 0) await alert(ledgerVerifyAlertMail({ counts, failures }));
  return counts;
}
