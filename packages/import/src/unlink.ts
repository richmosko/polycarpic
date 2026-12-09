// Unlinking a connection (POLY-194 ruling §2). The web side asks the database to start it (app.unlink_connection); the worker side revokes at
// the provider and then finishes it (app.finish_unlink). The state, the grant and the request row all change inside those two definers.
import type { JobTarget, Tx } from '@poly/db';
import { sql } from '@poly/db';
import type { Opener, Sealed } from '@poly/secrets';
import { StepUpRequired } from './link.ts';
import { adapterFor } from './ingest.ts';

/** The caller may not unlink this connection, or there is none: the database answers one P0001 `not_found` for every such case. */
export class ConnectionNotFound extends Error {
  constructor() {
    super('connection not found');
    this.name = 'ConnectionNotFound';
  }
}

type PgFields = { code?: string; message?: string };
const pgFields = (e: unknown): PgFields => {
  const o = e as (PgFields & { cause?: PgFields }) | null;
  return o?.cause?.code !== undefined ? o.cause : (o ?? {});
};

/** Web side. A stale step-up is StepUpRequired; a refusal of standing or a missing row is ConnectionNotFound. Anything else propagates. */
export async function unlinkConnection(tx: Tx, entityId: string, connectionId: string): Promise<void> {
  try {
    await tx.execute(sql`SELECT app.unlink_connection(${entityId}, ${connectionId})`);
  } catch (e) {
    const f = pgFields(e);
    if (f.code === '42501' && f.message === 'step_up_required') throw new StepUpRequired();
    if (f.code === 'P0001' && f.message === 'not_found') throw new ConnectionNotFound();
    throw e;
  }
}

type Row = Record<string, unknown>;

/** Worker side, inside a `connection_revoke` job's transaction: revoke at the provider, then finish. A throw leaves the connection `unlinking`. */
export async function revokeConnection(tx: Tx, credentialOpener: Opener, target: JobTarget): Promise<void> {
  if (!target.connectionId) throw new TypeError('revokeConnection: a connection is required');
  const rows = (await tx.execute(sql`SELECT c.provider, c.enc, c.ciphertext, c.key_id, c.alg_version FROM public.provider_connection c
    WHERE c.id = ${target.connectionId} AND c.entity_id = ${target.entityId}`)).rows as Row[];
  if (rows.length !== 1) throw new Error('revokeConnection: the connection is not visible to this job');
  const r = rows[0]!;
  const sealed: Sealed | null =
    r.enc === null || r.enc === undefined
      ? null
      : ({ enc: r.enc as Uint8Array, ciphertext: r.ciphertext as Uint8Array, key_id: r.key_id as string, alg_version: 1 } as Sealed);
  await adapterFor(r.provider as string, credentialOpener).revoke(sealed);
  await tx.execute(sql`SELECT app.finish_unlink()`);
}
