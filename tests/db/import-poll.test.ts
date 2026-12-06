// POLY-64c area (d), database half: the real withSystem (four-argument enter_job, the worker's pool, RLS under the job marker) driving the real
// `ingest` with the fake source, on a real database. The unit half (stubs, two openers, RC8, W15) is apps/worker/src/jobs/import-poll.test.ts.
// Sources: arch-ruling.md section 3 (ingest), security-conditions.md K13, K25, K26. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Opener, Sealed } from '@poly/secrets';
import { dbEnv } from './helpers/api';
import { seedGrant } from './helpers/job';
import { ID, importFixture, must, scratchEntity, seedAccount, seedConnection, seedRaw, seedBatch, type ImportFx } from './helpers/import';

let f: ImportFx;
let db: string;
let st: any; let dbm: any; let ingest: (tx: any, opener: Opener, target: { entityId: string; connectionId: string }, range: { from: string; to: string }) => Promise<{ inserted: number; duplicate: number; batchId: string }>;
let refs: { ref: string; name: string }[];
const M = ID.manager;
const RANGE = { from: '2026-01-01', to: '2026-01-31' };
const NEVER_OPEN = { use: async () => { throw new Error('the fake source must not open anything'); } } as unknown as Opener;
const SEALED: Sealed = { enc: new Uint8Array(0), ciphertext: new Uint8Array(0), key_id: 'k1', alg_version: 1 };
const count = (sql: string) => Number(must(sql, db).rows[0]![0]);

/** A connection linked by M under `entity`, with the fake's three accounts and a grant. */
function target(entity: string) {
  const connectionId = seedConnection(db, entity, M);
  for (const a of refs) seedAccount(db, entity, connectionId, a.ref, a.name);
  return { t: { entityId: entity, connectionId }, grant: seedGrant(db, entity, connectionId) };
}
const poll = (t: { entityId: string; connectionId: string }, grant: Buffer) => dbm.withSystem('import_poll', t, new Uint8Array(grant), (tx: any) => ingest(tx, NEVER_OPEN, t, RANGE));

beforeAll(async () => {
  f = await importFixture();
  db = f.db;
  vi.resetModules();
  st = await import('../../packages/db/src/startup.ts');
  await st.close();
  st.configure({ app: dbEnv('poly_app', db), auth: dbEnv('poly_auth', db), worker: dbEnv('poly_worker', db), operator: dbEnv('poly_operator', db) });
  dbm = await import('../../packages/db/src/index.ts');
  ({ ingest } = (await import('../../packages/import/src/ingest.ts')) as any);
  const { fakeAdapter } = await import('../../packages/import/src/fake.ts');
  refs = (await fakeAdapter(NEVER_OPEN).listAccounts(SEALED)).map((a: any) => ({ ref: a.ref, name: a.name }));
});
afterAll(async () => { await st?.close?.(); await f?.close(); });

describe('a poll under the real marker', () => {
  it('first run inserts the fake source\'s rows for this connection only, closes its batch done with the counts, and writes the payloads [red if: the rows land under another scope, or the batch stays running]', async () => {
    const a = target(f.S.entity);
    const other = target(f.S.entity); // a second connection in the same entity must be untouched
    const beforeOther = count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${other.t.connectionId}'`);
    const r = await poll(a.t, a.grant);
    expect(r.inserted, 'positive: the fake yields rows').toBeGreaterThan(0);
    expect(r.duplicate).toBe(0);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}' AND entity_id = '${a.t.entityId}'`)).toBe(r.inserted);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${other.t.connectionId}'`)).toBe(beforeOther);
    expect(must(`SELECT status, inserted, duplicate FROM public.import_batch WHERE id = '${r.batchId}'`, db).rows).toEqual([['done', String(r.inserted), '0']]);
    expect(count(`SELECT count(*) FROM public.raw_transaction_payload p JOIN public.raw_transaction t ON t.id = p.raw_transaction_id WHERE t.connection_id = '${a.t.connectionId}'`)).toBe(r.inserted);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}' AND status <> 'draft'`), 'every imported row is a draft').toBe(0);
  });

  it('a second run over the same range inserts nothing and counts every row a duplicate; the table is unchanged and a new batch is recorded [red if: the de-dup key is not enforced, or the unique index is per connection]', async () => {
    const a = target(f.S.entity);
    const first = await poll(a.t, a.grant);
    const rows = count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}'`);
    const second = await poll(a.t, a.grant);
    expect(second.inserted).toBe(0);
    expect(second.duplicate).toBe(first.inserted);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}'`)).toBe(rows);
    expect(second.batchId).not.toBe(first.batchId);
    expect(count(`SELECT count(*) FROM public.import_batch WHERE connection_id = '${a.t.connectionId}' AND status = 'done'`)).toBe(2);
  });

  it('the key space is per entity: the same fake rows under another entity all insert (K26) [red if: the hash or the index ignores the entity]', async () => {
    const e2 = await scratchEntity(f, ID.owner);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e2}', '${M}', 'manager')`, db);
    const a = target(f.S.entity);
    const b = target(e2);
    const ra = await poll(a.t, a.grant);
    const rb = await poll(b.t, b.grant);
    expect(rb.inserted).toBe(ra.inserted);
    expect(rb.duplicate).toBe(0);
  });

  it('two connections of one entity do not collide: provider_account_id is in the hash, so the same fake rows insert again [red if: the hash omits the account, and the second connection imports 0]', async () => {
    const a = target(f.S.entity);
    const b = target(f.S.entity);
    const ra = await poll(a.t, a.grant);
    // The hash covers provider_account_id (K25), which differs per connection.
    const rb = await poll(b.t, b.grant);
    expect(rb.inserted, 'different provider accounts hash differently').toBe(ra.inserted);
  });

  it('a revoked grant, a wrong grant: the poll writes nothing and the database refuses [red if: a run proceeds without a valid grant]', async () => {
    const a = target(f.S.entity);
    const before = count(`SELECT count(*) FROM public.raw_transaction`);
    const wrong = dbm.withSystem('import_poll', a.t, new Uint8Array(32).fill(5), (tx: any) => ingest(tx, NEVER_OPEN, a.t, RANGE));
    await expect(wrong).rejects.toThrow(/job grant refused/);
    expect(count(`SELECT count(*) FROM public.raw_transaction`)).toBe(before);
    must(`UPDATE app.job_grant SET revoked_at = now() WHERE connection_id = '${a.t.connectionId}'`, db);
    await expect(poll(a.t, a.grant)).rejects.toThrow(/job grant refused/);
    expect(count(`SELECT count(*) FROM public.raw_transaction`)).toBe(before);
  });

  it('an unhealthy link (link_health stale): the poll refuses with no principal and writes nothing (C-60) [red if: the linker is not re-checked]', async () => {
    const a = target(f.S.entity);
    must(`UPDATE public.provider_connection SET link_health = 'stale' WHERE id = '${a.t.connectionId}'`, db);
    const before = count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}'`);
    await expect(poll(a.t, a.grant)).rejects.toThrow(/principal/);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}'`)).toBe(before);
  });
});

void seedRaw; void seedBatch;
