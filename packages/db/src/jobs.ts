// db/jobs (POLY-137 R5.1): every SQL string the worker's scheduled jobs run, on the worker pool as poly_worker: one autocommit statement
// each, except the chain check, which has its own transaction. There is no marker and no withSystem: none of these definers reads one.
// Importable by apps/worker/src/jobs/purge.ts, mail.ts and ledger-verify.ts alone (layers.json `confined`); the definer names are reserved
// literals of this file.
import { rollbackFailed, workerPool } from './pool.ts';

const one = async (text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> => (await workerPool().query(text, values)).rows;

export async function purgeTxIdentity(): Promise<number> {
  return Number((await one('SELECT app.purge_tx_identity()'))[0]?.purge_tx_identity ?? 0);
}
export async function purgeSignInRecord(): Promise<number> {
  return Number((await one('SELECT app.purge_sign_in_record()'))[0]?.purge_sign_in_record ?? 0);
}
export async function purgeMailOutbox(): Promise<number> {
  return Number((await one('SELECT app.purge_mail_outbox()'))[0]?.purge_mail_outbox ?? 0);
}

export interface ClaimedMail {
  id: string;
  kind: string;
  toAddress: string;
  payload: Record<string, unknown>;
  attempts: number;
}
/** The oldest unsent row, claimed (attempts + 1), or null. */
export async function claimMail(): Promise<ClaimedMail | null> {
  const r = (await one('SELECT * FROM app.claim_mail()'))[0];
  if (!r) return null;
  return { id: r.id as string, kind: r.kind as string, toAddress: r.to_address as string, payload: (r.payload ?? {}) as Record<string, unknown>, attempts: Number(r.attempts) };
}
/** Arms the cancel link's hash for the mail's holds; returns the latest usable_at, or null when none is held (after a cancel). */
export async function armHoldCancel(mailId: string, hash: Buffer): Promise<Date | null> {
  const v = (await one('SELECT app.arm_hold_cancel($1, $2)', [mailId, hash]))[0]?.arm_hold_cancel;
  return v == null ? null : new Date(v as string | Date);
}
/**
 * Arms an invitation or offer mail with the hash of the token the worker has just drawn (POLY-174 R1.2); a retry replaces it.
 * False: the invitation has ended, so there is nothing to send. The database refuses it after app.mail_sent.
 */
export async function armInvitation(mailId: string, hash: Buffer): Promise<boolean> {
  return (await one('SELECT app.arm_invitation($1, $2)', [mailId, hash]))[0]?.arm_invitation === true;
}
export async function mailSent(mailId: string): Promise<void> {
  await one('SELECT app.mail_sent($1)', [mailId]);
}
export async function mailFailed(mailId: string, status: number | null): Promise<void> {
  await one('SELECT app.mail_failed($1, $2)', [mailId, status]);
}

export interface ExportMailActor {
  isExporter: boolean;
  /** The exporter's display name, control and bidi characters stripped and capped by the database (POLY-110 C1); null when empty. */
  name: string | null;
}
/** Who exported, for one `export_completed` mail row: null for any other kind of row and for an unknown id (RV5). */
export async function exportMailActor(mailId: string): Promise<ExportMailActor | null> {
  const r = (await one('SELECT * FROM app.export_mail_actor($1)', [mailId]))[0];
  return r ? { isExporter: r.is_exporter === true, name: (r.name as string | null) ?? null } : null;
}

/** The ids of every live entity, and nothing else about them (POLY-109). */
export async function verifyTargets(): Promise<string[]> {
  return (await one('SELECT app.verify_targets() AS id')).map((r) => r.id as string);
}

export interface ChainVerdict {
  /** 'ok', a break code, or 'unknown_entity'. */
  verdict: string;
  /** bigint as text; null for 'ok', 'no_counter' and 'unknown_entity'. */
  journalNumber: string | null;
  entries: number;
}
/** Checks one entity's chain, in its own REPEATABLE READ transaction with a 60 s limit (POLY-109 ruling §5.4). The database records the verdict. */
export async function verifyChain(entityId: string): Promise<ChainVerdict> {
  const client = await workerPool().connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await client.query(`SET LOCAL statement_timeout = '60s'`);
    const r = (await client.query('SELECT * FROM app.verify_chain($1)', [entityId])).rows[0] as Record<string, unknown>;
    await client.query('COMMIT');
    return { verdict: r.verdict as string, journalNumber: (r.journal_number as string | null) ?? null, entries: Number(r.entries) };
  } catch (e) {
    await client.query('ROLLBACK').catch((failure: unknown) => {
      broken = failure instanceof Error ? failure : new Error('rollback failed');
      rollbackFailed('worker', client, failure);
    });
    throw e;
  } finally {
    client.release(broken);
  }
}
