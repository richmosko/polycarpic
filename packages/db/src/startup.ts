// Start-up guard: refuse to start when the applied schema is behind the image (ARCH §8.1; POLY-83 ruling R7).
// Importable by apps/web and apps/worker alone (layers.json). The expected version is this image's bundled journal,
// imported as JSON so it ships in every bundle. Hash comparison stays in the runner; this is a read-only prefix test.
// POLY-85 R7: schemaStatus is the one read; the guard and the status/health probe both sit on it.
import journal from '../migrations/meta/_journal.json' with { type: 'json' };
import type pg from 'pg';
import { appPool, authPool, close, configure, rollbackFailed, workerPool } from './pool.ts';

export { onConnectionLost, configure, close, type LostConnection, type PoolConfig } from './pool.ts';

export class SchemaBehindError extends Error {
  constructor(detail: string) {
    super(`database schema is behind this image: ${detail}. Run migrate.`);
    this.name = 'SchemaBehindError';
  }
}

export type SchemaState = 'current' | 'ahead' | 'behind' | 'diverged' | 'unreachable';

export interface SchemaStatus {
  state: SchemaState;
  /** The newest journal tag in this image. */
  expected: string;
  /** The newest journal tag the database has applied in order; null when none (or unreachable). */
  applied: string | null;
}

const TAGS = journal.entries.map((e) => e.tag);
const WANT = journal.entries.map((e) => e.when);
const EXPECTED = TAGS[TAGS.length - 1]!;
/** The newest migration tag in this image (the status payload's `expected`). */
export const EXPECTED_TAG = EXPECTED;

/** Why the guard refuses, in the POLY-83 words. Internal: the status payload never carries it. */
const detailOf = new WeakMap<SchemaStatus, string>();

/** The pool for a role name. An unknown name is the caller's bug and throws before any pool is opened (it once meant the worker pool). */
function poolGetter(role: string): () => pg.Pool {
  if (role === 'app') return appPool;
  if (role === 'auth') return authPool;
  if (role === 'worker') return workerPool;
  throw new Error(`unknown pool name ${JSON.stringify(role)}: it must be app, auth or worker`);
}

/** web passes nothing (poly_app); the worker passes 'worker' (poly_worker); the sign-in service passes 'auth' (poly_auth). A database fault never throws: it is `unreachable`. An unknown pool name is a caller bug and throws. */
export async function schemaStatus(role: 'app' | 'auth' | 'worker' = 'app'): Promise<SchemaStatus> {
  const mk = (state: SchemaState, applied: string | null, detail?: string): SchemaStatus => {
    const s = { state, expected: EXPECTED, applied };
    if (detail) detailOf.set(s, detail);
    return s;
  };
  const getPool = poolGetter(role);
  let client;
  try {
    client = await getPool().connect();
  } catch {
    return mk('unreachable', null);
  }
  try {
    await client.query('BEGIN READ ONLY');
    const exists = await client.query(`SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS ok`);
    if (!exists.rows[0].ok) return mk('behind', null, 'the migration table does not exist');
    const have = (await client.query(`SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY id`)).rows.map((r) => Number(r.created_at));
    await client.query('ROLLBACK');
    const i = WANT.findIndex((w, k) => have[k] !== w);
    if (i === -1) return mk(have.length > WANT.length ? 'ahead' : 'current', EXPECTED);
    const applied = i === 0 ? null : TAGS[i - 1]!;
    if (have.length <= i) return mk('behind', applied, `${TAGS[i]} is not applied`);
    return mk('diverged', applied, `applied migration #${i + 1} is not ${TAGS[i]}`);
  } catch {
    return mk('unreachable', null);
  } finally {
    // L-2: a ROLLBACK that fails destroys the backend (release gets the error) and is reported once, type and SQLSTATE only.
    let failed: unknown;
    let rollbackFailure = false;
    await client.query('ROLLBACK').catch((r: unknown) => { failed = r; rollbackFailure = true; });
    if (rollbackFailure) rollbackFailed(role, client, failed);
    client.release(rollbackFailure ? (failed instanceof Error ? failed : new Error('rollback failed')) : undefined);
  }
}

/** Throws SchemaBehindError; the caller exits non-zero. `ahead` passes: the previous release must run on the newer schema. */
export async function assertSchemaNotBehind(role: 'app' | 'auth' | 'worker' = 'app'): Promise<void> {
  // A wrong DATABASE_USER is a refusal, not an unreachable database: the pool getter throws it before any connection (POLY-131 B4);
  // schemaStatus, which never throws, would report it as unreachable.
  poolGetter(role)();
  const s = await schemaStatus(role);
  if (s.state === 'unreachable') throw new SchemaBehindError('the database is not reachable');
  if (s.state === 'behind' || s.state === 'diverged') throw new SchemaBehindError(detailOf.get(s) ?? s.state);
}

export class WrongRoleError extends Error {
  constructor(want: string, got: string | null) {
    super(`this process must run as ${want}; the database login is ${got ?? 'unknown'}`);
    this.name = 'WrongRoleError';
  }
}

/** The sign-in service's start-up check (POLY-152 R1.2): `SELECT current_user` on its own pool must be the named role. */
export async function assertRole(role: 'poly_auth'): Promise<void> {
  let got: string | null = null;
  try {
    got = (await authPool().query('SELECT current_user AS u')).rows[0]?.u ?? null;
  } catch (e) {
    if ((e as Error).name === 'AuthPoolRefused') throw new WrongRoleError(role, process.env.DATABASE_USER ?? null);
    throw new WrongRoleError(role, null);
  }
  if (got !== role) throw new WrongRoleError(role, got);
}

/**
 * The auth pool's size (pg's own default, now stated). A password route holds a connection while it waits for its hash, so the places
 * @poly/auth admits (HASH_CAP + HASH_QUEUE, hash-limit.ts) stay at least 4 under it, which session reads keep (POLY-170 R2).
 */
export const AUTH_POOL_MAX = 10;

/** The sign-in service hands its environment to the auth pool (POLY-152): apps/auth may import db/startup alone, so it cannot call configure. */
export function configureAuthPool(env: Record<string, string | undefined>): void {
  configure({ auth: env, max: AUTH_POOL_MAX });
}

/** Ends the pools the process opened (the sign-in service's shutdown). */
export const closePools = close;
