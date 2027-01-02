// db/schedule (POLY-64 K3): the worker's one read before a job marker exists. app.job_schedule answers one call text, owned by poly_authz,
// and returns the entity, the connection, the provider and the sealed grant, and (POLY-204 R4) the import poll's due facts: the entity's
// schedule, the last and the allowance-bounding run, an unanswered Sync now, a pending first import. Never the linker, a hash or a credential.
// Importable by apps/worker/src/jobs/import-poll.ts and connection-revoke.ts alone (layers.json `confined`); the definer name is a reserved literal of this file.
import { workerPool } from './pool.ts';

export interface ScheduleRow {
  entityId: string;
  connectionId: string;
  provider: string;
  grant: { enc: Uint8Array; ciphertext: Uint8Array; key_id: string; alg_version: 1 };
  /** The import poll's due facts; null and false for `connection_revoke`. */
  schedule: string | null;
  lastRunAt: Date | null;
  allowanceRunAt: Date | null;
  reserveRunAt: Date | null;
  syncRequested: boolean;
  firstImportPending: boolean;
}

const at = (v: unknown): Date | null => (v === null || v === undefined ? null : v instanceof Date ? v : new Date(v as string));

/** POLY-193: flags each linked, healthy connection whose linker no longer holds manager or owner on its entity; returns how many. */
export async function flagLostLinks(): Promise<number> {
  return Number((await workerPool().query('SELECT app.flag_lost_links() AS n')).rows[0]?.n ?? 0);
}

/** One job's targets: one row per live grant whose connection resolves a principal for that job. The poll is the default. */
export async function readSchedule(job: 'import_poll' | 'connection_revoke' = 'import_poll'): Promise<ScheduleRow[]> {
  const rows = (await workerPool().query('SELECT * FROM app.job_schedule($1)', [job])).rows;
  return rows.map((r) => ({
    entityId: r.entity_id as string,
    connectionId: r.connection_id as string,
    provider: r.provider as string,
    grant: { enc: r.grant_enc as Uint8Array, ciphertext: r.grant_ciphertext as Uint8Array, key_id: r.grant_key_id as string, alg_version: 1 },
    schedule: (r.schedule as string | null) ?? null,
    lastRunAt: at(r.last_run_at),
    allowanceRunAt: at(r.allowance_run_at),
    reserveRunAt: at(r.reserve_run_at),
    syncRequested: r.sync_requested === true,
    firstImportPending: r.first_import_pending === true,
  }));
}
