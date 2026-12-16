// POLY-64c: the job-grant seam for the import db files. A grant is 32 random bytes made here at test time (no key material in the repo);
// its row is seeded as the superuser through app.job_grant's own columns, which only the table owner and the definers can write.
// Entering is the worker's exact statement, over the extended protocol, as poly_worker (security-conditions.md K9, "Exact texts").
import { createHash, randomBytes } from 'node:crypto';
import { tx } from './auth-tx';
import { seedConnection } from './import';
import { psql } from './pg';
import { must } from './sql';
import type { Q } from './second-step';

export const ENTER = 'SELECT app.enter_job($1, $2, $3, $4)';
export const JOB = 'import_poll';

export type GrantOpts = { grant?: Buffer; jobs?: string; revoked?: boolean; keyId?: string };
/** Superuser: a job_grant row for (entity, connection). Returns the plaintext grant, which the caller presents to enter_job. */
export function seedGrant(db: string, entity: string, connection: string, o: GrantOpts = {}): Buffer {
  const grant = o.grant ?? randomBytes(32);
  const hash = createHash('sha256').update(grant).digest('hex');
  must(`INSERT INTO app.job_grant (connection_id, entity_id, jobs, grant_hash, enc, ciphertext, key_id, alg_version, revoked_at)
    VALUES ('${connection}', '${entity}', '${o.jobs ?? '{import_poll}'}', decode('${hash}', 'hex'), '\\x01'::bytea, '\\x02'::bytea, '${o.keyId ?? 'k1'}', 1, ${o.revoked ? 'now()' : 'NULL'})`, db);
  return grant;
}
/** Run `fn` as poly_worker in one transaction (rolled back unless `commit`). */
export const asWorker = <T>(db: string, fn: (q: Q) => Promise<T>, commit = false): Promise<T> => tx(db, 'poly_worker', fn, commit);
/** The worker's exact entering statement. Resolves to the definer's answer; throws what the database throws. */
export const enter = (q: Q, entity: string, connection: string | null, grant: Buffer | null, job = JOB) => q(ENTER, [job, entity, connection, grant]);
/** Enter and then run `fn`, all in one worker transaction. */
export const marked = <T>(db: string, entity: string, connection: string, grant: Buffer, fn: (q: Q) => Promise<T>, commit = false): Promise<T> =>
  asWorker(db, async (q) => { await enter(q, entity, connection, grant); return fn(q); }, commit);

/** Superuser: a persistent Business `entity` (made under a session marker and a second step for `user`, both removed again in the same transaction), a
 *  connection linked by `user`, and its grant. For the older suites whose withSystem now needs a real target; `user` must exist. */
export function seedJobTarget(db: string, entity: string, user: string, name = `qa-job-${entity.slice(-4)}`): { connectionId: string; grant: Buffer } {
  const mk = psql(`BEGIN;
    INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${user}', true);
    UPDATE public."user" SET two_factor_enabled = true WHERE id = '${user}';
    INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${user}', NULL, 'session');
    -- POLY-209: bare keeps this fixture's chart as before 0060
    INSERT INTO public.entity (id, type_id, name, tax_classification, chart_template) VALUES ('${entity}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), '${name}', 'business_pass_through', 'bare');
    DELETE FROM app.tx_identity WHERE xid = pg_current_xact_id();
    DELETE FROM public.two_factor WHERE user_id = '${user}';
    UPDATE public."user" SET two_factor_enabled = false WHERE id = '${user}';
    COMMIT;`, db);
  if (!mk.ok) throw new Error(`seedJobTarget: ${mk.err}`);
  const connectionId = seedConnection(db, entity, user);
  return { connectionId, grant: seedGrant(db, entity, connectionId) };
}

/** POLY-194f. Superuser: a linked connection with its grant (jobs {import_poll}), as the link transaction leaves one. */
export function seedLinked(db: string, entity: string, linker: string, o: { provider?: string; keyId?: string; revoked?: boolean } = {}): { conn: string; grant: Buffer } {
  const conn = seedConnection(db, entity, linker, o);
  return { conn, grant: seedGrant(db, entity, conn, { keyId: o.keyId, revoked: o.revoked }) };
}
