// POLY-205 qa: the seam the db tests use to publish a credential public key, as the worker does (ruling.md §5.2, §5.4, §12).
// Keys are generated here at run time; no key material is tracked (security-conditions.md KP20).
import { createHash, randomBytes } from 'node:crypto';
import { tx } from './auth-tx';
import { must } from './sql';

/** The definer's one exact call text (ruling §5.2). Anything else is refused 42501. */
export const PUBLISH = 'SELECT * FROM app.publish_credential_keys($1, $2)';
export type Published = { published: number; retired: number; replaced: string[]; flagged: number; restored: number };

/** A random 32-byte stand-in public key (the definer checks length and not-all-zero, nothing more). */
export const fakePublic = (): Buffer => randomBytes(32);
/** First 16 lowercase hex of sha256 over the raw key bytes: the audit event's fingerprint (ruling §5.2). */
export const fingerprint = (k: Uint8Array): string => createHash('sha256').update(k).digest('hex').slice(0, 16);

/** The worker's call, as poly_worker, committed. Resolves to the definer's counts; throws what the database throws. */
export async function publishKeys(db: string, ids: string[], keys: Buffer[]): Promise<Published> {
  return tx(db, 'poly_worker', async (q) => {
    const r = (await q(PUBLISH, [ids, keys])).rows[0];
    return { published: Number(r.published), retired: Number(r.retired), replaced: r.replaced as string[], flagged: Number(r.flagged), restored: Number(r.restored) };
  }, true);
}
/** One key, as the harnesses need it: publishes exactly {keyId} (the definer retires every other published key). */
export const publishKey = (db: string, keyId: string, publicKey: Uint8Array): Promise<Published> => publishKeys(db, [keyId], [Buffer.from(publicKey)]);

/** Superuser read of the table: key_id, hex of public_key, retired?, in key_id order. */
export const keyRows = (db: string): { keyId: string; hex: string; retired: boolean }[] =>
  must(`SELECT key_id, encode(public_key, 'hex'), retired_at IS NOT NULL FROM app.credential_public_key ORDER BY key_id`, db).rows.map((r) => ({ keyId: r[0]!, hex: r[1]!, retired: r[2] === 't' }));

// The wait probes live here, not in a test file: tests/ci db-harness C5 keeps cluster views (pg_stat_activity, pg_locks) out of parallel test files.
// Both are scoped to the one database, so another file's clone never counts.
export const lockWaiters = (db: string): number =>
  Number(must(`SELECT count(*) FROM pg_stat_activity WHERE datname = '${db}' AND wait_event_type = 'Lock' AND state = 'active'`, db).rows[0]![0]);
export const advisoryWaiters = (db: string): number =>
  Number(must(`SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = '${db}')`, db).rows[0]![0]);
