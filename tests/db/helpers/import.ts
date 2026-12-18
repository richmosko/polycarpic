// POLY-64 test seam for the import files: the ledger fixture (one migrated database, the tenancy seed: O owner, M manager, V viewer of
// E; X outsider with own Person F) plus superuser seeding of the import tables. Objects the build must provide (names from
// arch-ruling.md 1.1 and security-conditions.md): public.provider_connection, provider_account, import_batch, raw_transaction,
// raw_transaction_payload, app.job_grant; migrations 0037 (tables) and 0038 (rules).
// Seeding is superuser, so it tests the tables themselves; policies and grants are tested through the roles in their own files.
import { ledgerFixture, scratchEntity, type LedgerFx } from './ledger';
import { must, psql } from './pg';

export { ID } from './tenancy';
export type ImportFx = LedgerFx;
export const importFixture = ledgerFixture;
export { scratchEntity };

const q1 = (db: string, sql: string) => must(sql, db).rows[0]![0] as string;

/** A 32-byte hash literal whose bytes are all `n` (0..255). */
export const hash = (n: number): string => `decode(repeat('${n.toString(16).padStart(2, '0')}', 32), 'hex')`;

export type ConnOpts = { linker?: string; provider?: string; sourceType?: string; health?: string };
/** Superuser: a provider_connection with no credential columns (the fake source's shape). Returns its id. */
export function seedConnection(db: string, entity: string, linker: string, o: ConnOpts = {}): string {
  return q1(db, `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, link_health)
    VALUES ('${entity}', '${o.provider ?? 'fake'}', '${o.sourceType ?? 'aggregator'}', '${linker}', '${o.health ?? 'ok'}') RETURNING id`);
}
/** Superuser: a provider_account under a connection. Returns its id. POLY-204 (ruling C7): `tracked` is named, true unless asked, since the column's default is false. */
export function seedAccount(db: string, entity: string, connection: string, ref: string, name = `Acct ${ref}`, mask: string | null = null, tracked = true): string {
  return q1(db, `INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, number_mask, tracked)
    VALUES ('${entity}', '${connection}', '${ref}', '${name}', ${mask === null ? 'NULL' : `'${mask}'`}, ${tracked}) RETURNING id`);
}
/** Superuser: an import_batch. Returns its id. */
export function seedBatch(db: string, entity: string, connection: string, status = 'running'): string {
  return q1(db, `INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to)
    VALUES ('${entity}', '${connection}', '${status}', DATE '2026-01-01', DATE '2026-01-31') RETURNING id`);
}
export type RawOpts = { date?: string; amount?: string; payee?: string; txnId?: string | null; status?: string };
/** The de-dup insert the ingest runs, as SQL (ruling 3): ON CONFLICT (entity_id, dedup_hash) DO NOTHING RETURNING id. */
export function rawInsertSql(entity: string, connection: string, batch: string, account: string, h: number, o: RawOpts = {}): string {
  return `INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, provider_txn_id, dedup_hash, status)
    VALUES ('${entity}', '${connection}', '${batch}', '${account}', DATE '${o.date ?? '2026-01-05'}', ${o.amount ?? '-12.5000'}, 'USD', '${o.payee ?? 'Cafe'}', '',
      ${o.txnId === undefined || o.txnId === null ? 'NULL' : `'${o.txnId}'`}, ${hash(h)}, '${o.status ?? 'unposted'}')
    ON CONFLICT (entity_id, dedup_hash) DO NOTHING RETURNING id`;
}
/** Superuser: insert a raw row and return its id, or null when the conflict clause skipped it. */
export function seedRaw(db: string, entity: string, connection: string, batch: string, account: string, h: number, o: RawOpts = {}): string | null {
  const r = must(rawInsertSql(entity, connection, batch, account, h, o), db).rows;
  return r.length ? (r[0]![0] as string) : null;
}
export const countOf = (db: string, sql: string): number => Number(q1(db, sql));
export { psql, must };
