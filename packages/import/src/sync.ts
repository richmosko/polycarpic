// Sync now (POLY-204 ruling §2 R1–R3, §3). Web asks the database (app.request_sync); the worker's poll answers the request with a batch. The
// standing, the open-request check and the provider allowance are all decided inside the definer, under the connection's row lock.
import { sql, type Tx } from '@poly/db';
import { ConnectionNotFound } from './unlink.ts';

/** The connection is linked but its link is not healthy: 409 `link_unhealthy`. */
export class LinkUnhealthy extends Error {
  constructor() {
    super('link unhealthy');
    this.name = 'LinkUnhealthy';
  }
}

/**
 * `queued`: a request was written (or a satisfied one re-stamped) at `at`. `open`: one is already pending since `at`; nothing written.
 * `provider_limit`: Sync now's share of the provider's allowance is spent until `retryAt` (null: the provider leaves Sync now no share); nothing written.
 */
export type SyncRequestOutcome = { outcome: 'queued' | 'open'; at: string } | { outcome: 'provider_limit'; retryAt: string | null };

type PgFields = { code?: string; message?: string };
const pgFields = (e: unknown): PgFields => {
  const o = e as (PgFields & { cause?: PgFields }) | null;
  return o?.cause?.code !== undefined ? o.cause : (o ?? {});
};
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(v as string).toISOString());

/** Web side, under the caller's session. Refusals of standing or a missing row are ConnectionNotFound; an unhealthy link is LinkUnhealthy. */
export async function requestSync(tx: Tx, entityId: string, connectionId: string): Promise<SyncRequestOutcome> {
  let row: Record<string, unknown> | undefined;
  try {
    row = (await tx.execute(sql`SELECT * FROM app.request_sync(${entityId}::uuid, ${connectionId}::uuid)`)).rows[0] as Record<string, unknown> | undefined;
  } catch (e) {
    const f = pgFields(e);
    if (f.code === 'P0001' && f.message === 'not_found') throw new ConnectionNotFound();
    if (f.code === 'P0001' && f.message === 'link_unhealthy') throw new LinkUnhealthy();
    throw e;
  }
  if (!row) throw new Error('requestSync: the definer answered no row');
  const outcome = row.outcome as string;
  if (outcome === 'provider_limit') return { outcome, retryAt: row.at === null || row.at === undefined ? null : iso(row.at) };
  if (outcome === 'queued' || outcome === 'open') return { outcome, at: iso(row.at) };
  throw new Error(`requestSync: unknown outcome ${outcome}`);
}
