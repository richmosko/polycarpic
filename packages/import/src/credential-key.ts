// POLY-205 (ruling §6.2): is the key web would seal to the key the worker published? One SELECT by key_id, read on every request and never
// cached (the worker may publish after web starts). It names nothing of the entity, so it runs before the step-up. poly_app reads the table.
import { timingSafeEqual } from 'node:crypto';
import { sql, type Tx } from '@poly/db';
import type { Recipient } from '@poly/secrets';

export type KeyState = 'ok' | 'unpublished' | 'mismatch' | 'retired';

export async function keyState(tx: Tx, recipient: Recipient): Promise<KeyState> {
  const row = (await tx.execute(sql`SELECT public_key, retired_at FROM app.credential_public_key WHERE key_id = ${recipient.key_id}`)).rows[0] as
    | { public_key: Uint8Array; retired_at: Date | null }
    | undefined;
  if (row === undefined) return 'unpublished';
  const published = Buffer.from(row.public_key);
  if (published.length !== recipient.publicKey.length || !timingSafeEqual(published, recipient.publicKey)) return 'mismatch';
  return row.retired_at === null ? 'ok' : 'retired';
}
