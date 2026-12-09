// db/credential-keys (POLY-205 ruling §5.4): the worker's one write of the published credential public keys. app.publish_credential_keys
// answers one call text, is owned by poly_authz and executable by poly_worker alone. The definer name is a reserved literal of this file;
// importable by apps/worker/src/publish-keys.ts alone (layers.json `confined`).
import { workerPool } from './pool.ts';

export interface PublishedKey { key_id: string; publicKey: Uint8Array }
export interface PublishResult { published: number; retired: number; replaced: string[]; flagged: number; restored: number }

/** Publishes the whole set: the definer retires every published key that is not in it. An empty set is valid. */
export async function publishCredentialKeys(keys: readonly PublishedKey[]): Promise<PublishResult> {
  const ids = keys.map((k) => k.key_id);
  const bytes = keys.map((k) => Buffer.from(k.publicKey));
  const r = (await workerPool().query('SELECT * FROM app.publish_credential_keys($1, $2)', [ids, bytes])).rows[0];
  return { published: Number(r.published), retired: Number(r.retired), replaced: r.replaced as string[], flagged: Number(r.flagged), restored: Number(r.restored) };
}
