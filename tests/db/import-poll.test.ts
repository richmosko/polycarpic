// POLY-64c area (d), database half: the real withSystem (four-argument enter_job, the worker's pool, RLS under the job marker) driving the real
// `ingest` with the fake source, on a real database. The unit half (stubs, two openers, RC8, W15) is apps/worker/src/jobs/import-poll.test.ts.
// Sources: arch-ruling.md section 3 (ingest), security-conditions.md K13, K25, K26. Titles end [red if: <wrong build>].
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Opener, Sealed } from '@poly/secrets';
import { dbEnv } from './helpers/api';
import { seedGrant } from './helpers/job';
import { ID, importFixture, must, scratchEntity, seedAccount, seedConnection, seedRaw, seedBatch, type ImportFx } from './helpers/import';
import { startTestParser, type TestParser } from './helpers/parser';
import { gateFile, socketRefusal } from './helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only

// The stand-in for the opener (it opens nothing): it hands out the seeded plaintext for a connection, after an optional hook (used to revoke between the schedule read and the entry).
const W = vi.hoisted(() => ({ grants: new Map<string, Uint8Array>(), beforeOpen: null as null | ((connectionId: string) => void) }));
vi.mock('../../packages/secrets/src/open.ts', () => ({
  createOpener: vi.fn(async (binding: { purpose: string; connection_id: string }) => ({
    use: async (_sealed: unknown, fn: (g: Uint8Array) => Promise<unknown>) => {
      if (binding.purpose !== 'job_grant') throw new Error('the fake source opens no credential');
      W.beforeOpen?.(binding.connection_id);
      const g = new Uint8Array(W.grants.get(binding.connection_id) ?? new Uint8Array(32).fill(7));
      try { return await fn(g); } finally { g.fill(0); }
    },
  })),
}));

let f: ImportFx;
let db: string;
let st: any; let dbm: any; let ingest: (tx: any, opener: Opener, transport: unknown, target: { entityId: string; connectionId: string }, range: { from: string; to: string }) => Promise<{ inserted: number; duplicate: number; batchId: string }>;
let refs: { ref: string; name: string }[];
let P: TestParser;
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
const poll = (t: { entityId: string; connectionId: string }, grant: Buffer) => dbm.withSystem('import_poll', t, new Uint8Array(grant), (tx: any) => ingest(tx, NEVER_OPEN, P.transport, t, RANGE));

beforeAll(async () => { if (gate.skip) return;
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
  P = await startTestParser({ env: true }); // the real importPoll below reads PARSER_SOCKET
});
afterAll(async () => { if (gate.skip) return; await P?.close(); await st?.close?.(); await f?.close(); });

describe.skipIf(gate.skip)('a poll under the real marker', () => {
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
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}' AND status <> 'unposted'`), 'every imported row is unposted').toBe(0);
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

  it('a connection whose provider is fake-persona-1 lands persona 1\'s rows on a poll, and a second poll adds none [red if: ingest does not resolve the persona id, or its rows are not de-duplicated]', async () => {
    const { persona1 } = await import('../../packages/import/src/personas/persona-1.ts');
    const { personaAdapter } = await import('../../packages/import/src/personas/index.ts');
    const adapter = personaAdapter(persona1, NEVER_OPEN);
    const connectionId = seedConnection(db, f.S.entity, M, { provider: 'fake-persona-1' });
    for (const a of persona1.accounts) seedAccount(db, f.S.entity, connectionId, a.ref, a.name);
    const t = { entityId: f.S.entity, connectionId };
    const grant = seedGrant(db, f.S.entity, connectionId);
    let expected = 0;
    const { parseInput } = await import('../../packages/parse/src/parse.ts');
    for (const a of persona1.accounts) { const input = await adapter.fetchTransactionInput(null, a.ref, RANGE); expected += parseInput(input.format, input.bytes).length; }
    expect(expected, 'positive: the persona yields rows in the range').toBeGreaterThan(0);
    const first = await poll(t, grant);
    expect(first.inserted).toBe(expected);
    expect(first.duplicate).toBe(0);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${connectionId}'`)).toBe(expected);
    const second = await poll(t, grant);
    expect(second.inserted).toBe(0);
    expect(second.duplicate).toBe(expected);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${connectionId}'`)).toBe(expected);
  });

  it('a revoked grant, a wrong grant: the poll writes nothing and the database refuses [red if: a run proceeds without a valid grant]', async () => {
    const a = target(f.S.entity);
    const before = count(`SELECT count(*) FROM public.raw_transaction`);
    const wrong = dbm.withSystem('import_poll', a.t, new Uint8Array(32).fill(5), (tx: any) => ingest(tx, NEVER_OPEN, P.transport, a.t, RANGE));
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

// POLY-64 item 7 amendment (security-review.md @ 3dd4959d, point 3 and the worker test): K11's error_name and sqlstate fields were never printed (the closed log schema
// declares neither), and no test named import_poll.target. This runs the REAL importPoll with the REAL logger and the real database; only the opener is a stand-in
// (it opens nothing: it hands out the seeded plaintext, after the test revokes the grant, which is the one race that reaches enter_job's refusal, since job_schedule lists live grants only).
describe.skipIf(gate.skip)('K11: the worker\'s real import_poll.target line on a refused enter_job', () => {
  it('a grant revoked after the schedule read: one line with job, entity_id, connection_id and err exactly { type, code: 42501 }, no dropped, no grant or hash [red if: the error is not logged, or its fields are dropped by the schema]', async () => {
    const { createLogger } = await import('../../packages/config/src/log.ts');
    const { importPoll } = await import('../../apps/worker/src/jobs/import-poll.ts');
    const { Writable } = await import('node:stream');
    const out: string[] = [];
    const log = createLogger({ service: 'worker', stream: new Writable({ write(c, _e, cb) { out.push(String(c)); cb(); } }) });
    const a = target(f.S.entity);
    W.grants.set(a.t.connectionId, a.grant);
    W.beforeOpen = (connectionId) => { if (connectionId === a.t.connectionId) must(`UPDATE app.job_grant SET revoked_at = now() WHERE connection_id = '${connectionId}'`, db); };
    const before = count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}'`);
    // the measured refusal, from the same refusal made directly: the error's name is what the line must carry
    must(`UPDATE app.job_grant SET revoked_at = now() WHERE connection_id = '${a.t.connectionId}'`, db);
    const direct = await poll(a.t, a.grant).catch((e: Error & { code?: string }) => e);
    expect((direct as { code?: string }).code, 'the fault fired: the database refuses the revoked grant (job grant refused, 42501)').toBe('42501');
    must(`UPDATE app.job_grant SET revoked_at = NULL WHERE connection_id = '${a.t.connectionId}'`, db);
    out.length = 0;
    const result = await importPoll(log as never);
    expect(count(`SELECT count(*) FROM app.job_grant WHERE connection_id = '${a.t.connectionId}' AND revoked_at IS NOT NULL`), 'the fault fired: the grant was revoked between the schedule read and the entry').toBe(1);
    expect(result.failed, 'at least this target failed').toBeGreaterThanOrEqual(1);
    const lines = out.join('').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const mine = lines.filter((l) => l.event === 'import_poll.target' && l.connection_id === a.t.connectionId);
    expect(mine, `exactly one import_poll.target line for the target; the lines were ${JSON.stringify(lines).slice(0, 600)}`).toHaveLength(1);
    expect(mine[0]).toMatchObject({ job: 'import_poll', entity_id: a.t.entityId, connection_id: a.t.connectionId, err: { type: (direct as Error).name, code: '42501' } });
    expect(Object.keys(mine[0].err).sort()).toEqual(['code', 'type']);
    // security-review.md @ 78d2b95e: the line's keys are exact (plus commit, if the worker sets one), and the ids are the target's.
    expect(Object.keys(mine[0]).filter((k) => k !== 'commit').sort()).toEqual(['connection_id', 'entity_id', 'err', 'event', 'failure_code', 'job', 'level', 'service', 'ts']); // POLY-196 §3: failure_code (internal here); failure_rows is null, so absent
    expect(mine[0].failure_code).toBe('internal');
    expect(mine[0], 'nothing was dropped by the closed schema').not.toHaveProperty('dropped');
    expect(mine[0]).not.toHaveProperty('error_name');
    expect(mine[0]).not.toHaveProperty('sqlstate');
    // no grant, no hash: recovered as the seeded plaintext, with a planted positive control (security-conditions.md wrong build 17)
    const forms = (g: Buffer) => [g.toString('hex'), g.toString('base64'), g.toString('base64url'), createHash('sha256').update(g).digest('hex'), createHash('sha256').update(g).digest('base64'), createHash('sha256').update(g).digest('base64url')];
    const seen = (text: string) => forms(a.grant).filter((x) => text.includes(x));
    expect(seen(`planted ${forms(a.grant)[0]}`), 'positive control: a planted grant is seen').not.toEqual([]);
    expect(seen(out.join('')), 'the log carries neither the grant nor its hash').toEqual([]);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${a.t.connectionId}'`), 'nothing was written').toBe(before);
  });
});

// Criterion 1 (POLY-64.md; the architect's build review, advisory): every row the fake source writes reaches its custodial account only through
// provider_account's mapping, and an unmapped account's rows reach none. link -> map (as the manager, through withSession and the column grant) -> poll -> join.
describe.skipIf(gate.skip)('criterion 1: raw rows resolve to their custodial account through the mapping alone', () => {
  it('after mapping two of the fake\'s three accounts and polling, every row joins to its account\'s custodial account, and the unmapped account\'s rows join to none [red if: a row carries its own custodial link, or reaches one through a ledger account]', async () => {
    const a = target(f.S.entity);
    const { sessionWithHandle } = await import('./helpers/handle');
    const cust = (name: string) => must(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${f.S.entity}', '${name}', 'Bank Y', 'checking') RETURNING id`, db).rows[0]![0]!;
    const c1 = cust('Main'); const c2 = cust('Second');
    const accounts = must(`SELECT id, provider_account_ref FROM public.provider_account WHERE connection_id = '${a.t.connectionId}' ORDER BY provider_account_ref`, db).rows as string[][];
    expect(accounts, 'the fake source links three accounts').toHaveLength(3);
    const [pa1, pa2, pa3] = accounts.map((r) => r[0]!);
    const handle = sessionWithHandle(db, M, { fresh: true }).handle;
    await dbm.withSession(handle, async (tx: any) => {
      for (const [pa, c] of [[pa1, c1], [pa2, c2]] as const) await tx.execute(dbm.sql`SELECT app.map_provider_account(${f.S.entity}::uuid, ${pa}::uuid, ${c}::uuid, DATE '2000-01-01')`); // POLY-220: the definer is the one writer; the range covers the polled days
    });
    const ran = await poll(a.t, a.grant);
    expect(ran.inserted, 'the poll wrote rows').toBeGreaterThan(0);
    const joined = must(`SELECT r.provider_account_id, coalesce(ca.id::text, 'NONE') FROM public.raw_transaction r JOIN public.provider_account pa ON pa.id = r.provider_account_id
      LEFT JOIN public.custodial_account ca ON ca.id = pa.custodial_account_id WHERE r.connection_id = '${a.t.connectionId}'`, db).rows as (string | null)[][];
    const by = (pa: string) => joined.filter((r) => r[0] === pa);
    expect(by(pa1!).length, 'positive control: the first mapped account has rows').toBeGreaterThan(0);
    expect(by(pa2!).length, 'positive control: the second mapped account has rows').toBeGreaterThan(0);
    expect(by(pa3!).length, 'positive control: the unmapped account has rows').toBeGreaterThan(0);
    expect(by(pa1!).every((r) => r[1] === c1), 'the first account\'s rows resolve to its custodial account').toBe(true);
    expect(by(pa2!).every((r) => r[1] === c2), 'the second account\'s rows resolve to its own').toBe(true);
    expect(by(pa3!).every((r) => r[1] === 'NONE'), 'the unmapped account\'s rows resolve to none').toBe(true);
    expect(joined.length, 'every row of the connection is accounted for').toBe(by(pa1!).length + by(pa2!).length + by(pa3!).length);
    expect(Number(must(`SELECT count(*) FROM information_schema.columns WHERE table_name = 'raw_transaction' AND column_name IN ('custodial_account_id', 'ledger_account_id')`, db).rows[0]![0]), 'a raw row names neither a custodial nor a ledger account itself').toBe(0);
  });
});

void seedRaw; void seedBatch;
