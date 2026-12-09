// db/schedule (POLY-64 K3): the worker's one read before a job marker exists. app.job_schedule answers one call text, owned by poly_authz,
// and returns seven columns: the entity, the connection, the provider and the sealed grant. Never the linker, a hash or a credential.
// Importable by apps/worker/src/jobs/import-poll.ts and connection-revoke.ts alone (layers.json `confined`); the definer name is a reserved literal of this file.
import { workerPool } from './pool.ts';

export interface ScheduleRow {
  entityId: string;
  connectionId: string;
  provider: string;
  grant: { enc: Uint8Array; ciphertext: Uint8Array; key_id: string; alg_version: 1 };
}

/** One job's targets: one row per live grant whose connection resolves a principal for that job. The poll is the default. */
export async function readSchedule(job: 'import_poll' | 'connection_revoke' = 'import_poll'): Promise<ScheduleRow[]> {
  const rows = (await workerPool().query('SELECT * FROM app.job_schedule($1)', [job])).rows;
  return rows.map((r) => ({
    entityId: r.entity_id as string,
    connectionId: r.connection_id as string,
    provider: r.provider as string,
    grant: { enc: r.grant_enc as Uint8Array, ciphertext: r.grant_ciphertext as Uint8Array, key_id: r.grant_key_id as string, alg_version: 1 },
  }));
}
