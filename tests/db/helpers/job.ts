// POLY-64c: the job-grant seam for the import db files. A grant is 32 random bytes made here at test time (no key material in the repo);
// its row is seeded as the superuser through app.job_grant's own columns, which only the table owner and the definers can write.
// Entering is the worker's exact statement, over the extended protocol, as poly_worker (security-conditions.md K9, "Exact texts").
import { createHash, randomBytes } from 'node:crypto';
import { tx } from './auth-tx';
import { must } from './sql';
import type { Q } from './second-step';

export const ENTER = 'SELECT app.enter_job($1, $2, $3, $4)';
export const JOB = 'import_poll';

export type GrantOpts = { grant?: Buffer; jobs?: string; revoked?: boolean };
/** Superuser: a job_grant row for (entity, connection). Returns the plaintext grant, which the caller presents to enter_job. */
export function seedGrant(db: string, entity: string, connection: string, o: GrantOpts = {}): Buffer {
  const grant = o.grant ?? randomBytes(32);
  const hash = createHash('sha256').update(grant).digest('hex');
  must(`INSERT INTO app.job_grant (connection_id, entity_id, jobs, grant_hash, enc, ciphertext, key_id, alg_version, revoked_at)
    VALUES ('${connection}', '${entity}', '${o.jobs ?? '{import_poll}'}', decode('${hash}', 'hex'), '\\x01'::bytea, '\\x02'::bytea, 'k1', 1, ${o.revoked ? 'now()' : 'NULL'})`, db);
  return grant;
}
/** Run `fn` as poly_worker in one transaction (rolled back unless `commit`). */
export const asWorker = <T>(db: string, fn: (q: Q) => Promise<T>, commit = false): Promise<T> => tx(db, 'poly_worker', fn, commit);
/** The worker's exact entering statement. Resolves to the definer's answer; throws what the database throws. */
export const enter = (q: Q, entity: string, connection: string | null, grant: Buffer | null, job = JOB) => q(ENTER, [job, entity, connection, grant]);
/** Enter and then run `fn`, all in one worker transaction. */
export const marked = <T>(db: string, entity: string, connection: string, grant: Buffer, fn: (q: Q) => Promise<T>, commit = false): Promise<T> =>
  asWorker(db, async (q) => { await enter(q, entity, connection, grant); return fn(q); }, commit);
