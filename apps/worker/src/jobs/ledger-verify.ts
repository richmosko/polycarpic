// ledger.verify (POLY-109 ruling §5.4): every live entity's hash chain, checked by the database (app.verify_chain), which records its own
// verdict and tells the owners. This job only lists, calls, counts and tells the operator. It reads no ledger. An entity it could not check
// is never counted as verified. An entity answered unknown_entity that the target list no longer names was tombstoned during the run (POLY-190
// C12a): it is counted as gone, never as a failure. Only that answer is re-checked; a break or an unreadable call stays one (S12).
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

  const counts: { live: number; ok: number; broken: number; unreadable: number; gone?: number } = { live: targets.length, ok: 0, broken: 0, unreadable: 0 };
  let failures: ChainFailure[] = [];
  const unknown: string[] = [];
  for (const entityId of targets) {
    try {
      const r = await verifyChain(entityId);
      if (r.verdict === 'ok') {
        counts.ok++;
      } else if (r.verdict === 'unknown_entity') {
        counts.unreadable++;
        failures.push({ entityId, verdict: 'unreadable', journalNumber: null });
        unknown.push(entityId);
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

  // The list is read once more only when an entity was not known to the verifier. An id it no longer names is gone; one it still names, or a
  // list that cannot be read now, stays unreadable.
  if (unknown.length > 0) {
    let still: Set<string> | null = null;
    try {
      still = new Set(await verifyTargets());
    } catch (err) {
      o.log.error('ledger_verify.recheck', { err: bare(err) });
    }
    const gone = still === null ? [] : unknown.filter((id) => !still.has(id));
    if (gone.length > 0) {
      const g = new Set(gone);
      failures = failures.filter((f) => !g.has(f.entityId));
      counts.unreadable -= gone.length;
      counts.live -= gone.length;
      counts.gone = gone.length;
      for (const id of gone) o.log.info('ledger_verify.gone', { entity_id: id });
    }
  }

  o.log.info('ledger_verify.run', counts);
  if (failures.length > 0) await alert(ledgerVerifyAlertMail({ counts, failures }));
  return counts;
}
