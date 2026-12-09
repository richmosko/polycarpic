// POLY-194f: the revoke job's database half. ruling.md e4b0cf99 §1.3 (finish_unlink), §2 (revokeConnection), §7 T8, T9; A2; conditions @ 7cd4732c N19, N21, N26-N28.
// The unit half (a throwing revoke, the retry) is apps/worker/src/jobs/connection-revoke.test.ts. Titles end [red if: <wrong build>].
// ASSUMED seam, from the ruling §2: revokeConnection(tx, credentialOpener, target) in packages/import/src/unlink.ts, run under
// withSystem('connection_revoke', target, grant, fn). Red today: none of it exists.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Opener } from '@poly/secrets';
import { dbEnv } from './helpers/api';
import { seedLinked } from './helpers/job';
import { importFixture, must, seedAccount, seedBatch, seedRaw, type ImportFx } from './helpers/import';
import { company, member, rowsAs, seatAs } from './helpers/locked';
import { failOf, openSuper } from './helpers/ledger';

// The provider seam of T11: revokeConnection asks ./ingest.ts for the adapter; a test sets H.revoke to stand in for the provider's revoke, otherwise the real adapter answers.
const H = vi.hoisted(() => ({ revoke: null as null | (() => Promise<unknown>) }));
vi.mock('../../packages/import/src/ingest.ts', async (orig) => {
  const real = (await orig()) as any;
  return { ...real, adapterFor: (provider: string, opener: unknown) => (H.revoke ? { revoke: H.revoke } : real.adapterFor(provider, opener)) };
});

let f: ImportFx;
let db: string;
let E: string; let owner: string; let manager: string;
let st: any; let dbm: any; let revokeConnection: (tx: any, opener: Opener, target: { entityId: string; connectionId: string }) => Promise<unknown>;
const NEVER_OPEN = { use: async () => { throw new Error('the fake source must not open anything'); } } as unknown as Opener;
const UNLINK = 'SELECT app.unlink_connection($1, $2)';
const FINISH = 'SELECT app.finish_unlink()';
const num = (sql: string) => Number(must(sql, db).rows[0]![0]);
const val = (sql: string) => must(sql, db).rows[0]![0]!;

beforeAll(async () => {
  f = await importFixture();
  db = f.db;
  const b = await company(db);
  E = b.entity; owner = b.owner;
  manager = (await member(db)).id; seatAs(db, E, manager, 'manager');
  vi.resetModules();
  st = await import('../../packages/db/src/startup.ts');
  await st.close();
  st.configure({ app: dbEnv('poly_app', db), auth: dbEnv('poly_auth', db), worker: dbEnv('poly_worker', db), operator: dbEnv('poly_operator', db) });
  dbm = await import('../../packages/db/src/index.ts');
  ({ revokeConnection } = (await import('../../packages/import/src/unlink.ts')) as any);
});
afterAll(async () => { await st?.close?.(); await f?.close(); });

/** A connection with an account, a batch and two raw rows (and their payloads), unlinked by `owner` and awaiting the job. */
function unlinkedAwaitingJob(provider: string) {
  const t = seedLinked(db, E, manager, { provider });
  const acct = seedAccount(db, E, t.conn, 'ref-1');
  const batch = seedBatch(db, E, t.conn, 'done');
  seedRaw(db, E, t.conn, batch, acct, ++hn);
  seedRaw(db, E, t.conn, batch, acct, ++hn);
  return t;
}
/** job_schedule answers one exact call text: called as the worker calls it, then filtered. */
async function scheduled(job: string, conn: string): Promise<unknown[]> {
  const c = await openSuper(db, null, null);
  try { return (await c.q('SELECT * FROM app.job_schedule($1)', [job])).filter((r: any) => r.connection_id === conn); } finally { await c.end(); }
}
let hn = 100; // dedup_hash is 32 bytes of one byte value, so 0..255
const kept = (c: string) => [
  num(`SELECT count(*) FROM public.provider_account WHERE connection_id = '${c}'`),
  num(`SELECT count(*) FROM public.import_batch WHERE connection_id = '${c}'`),
  num(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${c}'`),
  num(`SELECT count(*) FROM public.raw_transaction_payload p JOIN public.raw_transaction t ON t.id = p.raw_transaction_id WHERE t.connection_id = '${c}'`),
];

describe('T8: the revoke job ends the connection and keeps everything it imported', () => {
  it.each([['fake'], ['fake-persona-1']])('%s: state unlinked, unlinked_at set, sealed columns NULL, no job_grant row, request done, one connection.unlinked, every imported row still there [red if: a delete, or a step is outside the transaction]', async (provider) => {
    const t = unlinkedAwaitingJob(provider);
    const before = kept(t.conn);
    expect(before[2], 'the fixture has rows to lose').toBe(2);
    await rowsAs(db, owner, UNLINK, [E, t.conn], { fresh: true });
    const target = { entityId: E, connectionId: t.conn };
    await dbm.withSystem('connection_revoke', target, new Uint8Array(t.grant), (tx: any) => revokeConnection(tx, NEVER_OPEN, target));
    expect(must(`SELECT state, unlinked_at IS NOT NULL, enc IS NULL, ciphertext IS NULL, key_id IS NULL, alg_version IS NULL FROM public.provider_connection WHERE id = '${t.conn}'`, db).rows)
      .toEqual([['unlinked', 't', 't', 't', 't', 't']]);
    expect(num(`SELECT count(*) FROM app.job_grant WHERE connection_id = '${t.conn}'`)).toBe(0);
    expect(must(`SELECT kind, done_at IS NOT NULL FROM app.connection_request WHERE connection_id = '${t.conn}'`, db).rows).toEqual([['revoke', 't']]);
    expect(must(`SELECT kind, payload::text FROM public.audit_event WHERE kind = 'connection.unlinked' AND payload->>'connection_id' = '${t.conn}'`, db).rows.map((r) => [r[0], JSON.parse(r[1]!)]))
      .toEqual([['connection.unlinked', { connection_id: t.conn, provider }]]);
    expect(kept(t.conn)).toEqual(before);
  });
  it('the tombstone is never polled, entered or re-minted: job_schedule gives no row for either job, enter_job is refused "job grant refused" for both, and nothing re-links it [red if: a tombstone stays schedulable]', async () => {
    const t = unlinkedAwaitingJob('fake');
    await rowsAs(db, owner, UNLINK, [E, t.conn], { fresh: true });
    const target = { entityId: E, connectionId: t.conn };
    await dbm.withSystem('connection_revoke', target, new Uint8Array(t.grant), (tx: any) => revokeConnection(tx, NEVER_OPEN, target));
    for (const job of ['import_poll', 'connection_revoke']) {
      expect(must(`SELECT 1 FROM app.job_targets('${job}') WHERE connection_id = '${t.conn}'`, db).rows, `job_targets ${job}`).toEqual([]);
      expect(await scheduled(job, t.conn), job).toEqual([]);
      await expect(dbm.withSystem(job, target, new Uint8Array(t.grant), async () => 1), job).rejects.toThrow();
    }
  });
  it('N28: an unlinked connection\'s raw rows stay in For review (status unposted, visible to a manager) [red if: unlink hides or deletes rows]', async () => {
    const t = unlinkedAwaitingJob('fake');
    await rowsAs(db, owner, UNLINK, [E, t.conn], { fresh: true });
    const target = { entityId: E, connectionId: t.conn };
    await dbm.withSystem('connection_revoke', target, new Uint8Array(t.grant), (tx: any) => revokeConnection(tx, NEVER_OPEN, target));
    const rows = await rowsAs(db, manager, `SELECT count(*)::int AS n FROM public.raw_transaction WHERE connection_id = $1 AND status = 'unposted'`, [t.conn]);
    expect(rows[0].n).toBe(2);
  });
});

describe('T11: the order is revoke at the provider, then finish, in one transaction', () => {
  const stateOf = (c: string) => String(val(`SELECT state FROM public.provider_connection WHERE id = '${c}'`));
  afterEach(() => { H.revoke = null; });
  it('the provider revoke runs while the connection is still unlinking, and finish_unlink follows it [red if: finish runs before the revoke or the revoke is skipped]', async () => {
    const t = unlinkedAwaitingJob('fake');
    await rowsAs(db, owner, UNLINK, [E, t.conn], { fresh: true });
    const target = { entityId: E, connectionId: t.conn };
    const seen: string[] = [];
    await dbm.withSystem('connection_revoke', target, new Uint8Array(t.grant), async (tx: any) => {
      H.revoke = async () => { seen.push(String((await tx.execute(dbm.sql`SELECT state FROM public.provider_connection`)).rows[0].state)); };
      await revokeConnection(tx, NEVER_OPEN, target);
    });
    expect(seen).toEqual(['unlinking']);
    expect(stateOf(t.conn)).toBe('unlinked');
  });
  it('a revoke that throws leaves the connection unlinking with its grant and open request; the retry revokes again and finishes once [red if: a throw still finishes, or the retry cannot run]', async () => {
    const t = unlinkedAwaitingJob('fake');
    await rowsAs(db, owner, UNLINK, [E, t.conn], { fresh: true });
    const target = { entityId: E, connectionId: t.conn };
    let calls = 0;
    H.revoke = async () => { calls++; throw new Error('provider down'); };
    await expect(dbm.withSystem('connection_revoke', target, new Uint8Array(t.grant), (tx: any) => revokeConnection(tx, NEVER_OPEN, target))).rejects.toThrow('provider down');
    expect(stateOf(t.conn)).toBe('unlinking');
    expect(num(`SELECT count(*) FROM app.job_grant WHERE connection_id = '${t.conn}'`)).toBe(1);
    expect(must(`SELECT done_at IS NULL FROM app.connection_request WHERE connection_id = '${t.conn}'`, db).rows).toEqual([['t']]);
    H.revoke = async () => { calls++; };
    await dbm.withSystem('connection_revoke', target, new Uint8Array(t.grant), (tx: any) => revokeConnection(tx, NEVER_OPEN, target));
    expect(calls).toBe(2);
    expect(stateOf(t.conn)).toBe('unlinked');
    expect(num(`SELECT count(*) FROM public.audit_event WHERE kind = 'connection.unlinked' AND payload->>'connection_id' = '${t.conn}'`)).toBe(1);
  });
  it('a fault after the provider revoke but before commit rolls the whole job back: still unlinking, and the re-run revokes a second time and finishes once (revoke is idempotent at the provider) [red if: finish is outside the transaction]', async () => {
    const t = unlinkedAwaitingJob('fake');
    await rowsAs(db, owner, UNLINK, [E, t.conn], { fresh: true });
    const target = { entityId: E, connectionId: t.conn };
    let calls = 0;
    H.revoke = async () => { calls++; };
    await expect(dbm.withSystem('connection_revoke', target, new Uint8Array(t.grant), async (tx: any) => {
      await revokeConnection(tx, NEVER_OPEN, target);
      throw new Error('crash before commit');
    })).rejects.toThrow('crash before commit');
    expect(stateOf(t.conn)).toBe('unlinking');
    expect(num(`SELECT count(*) FROM public.audit_event WHERE kind = 'connection.unlinked' AND payload->>'connection_id' = '${t.conn}'`)).toBe(0);
    await dbm.withSystem('connection_revoke', target, new Uint8Array(t.grant), (tx: any) => revokeConnection(tx, NEVER_OPEN, target));
    expect(calls).toBe(2);
    expect(stateOf(t.conn)).toBe('unlinked');
    expect(num(`SELECT count(*) FROM public.audit_event WHERE kind = 'connection.unlinked' AND payload->>'connection_id' = '${t.conn}'`)).toBe(1);
  });
});

describe('T9 and N21, N26: finish_unlink', () => {
  /** A superuser transaction under a connection_revoke marker for `c` (the shape enter_job writes). */
  async function marked(c: string, kind = 'system:connection_revoke') {
    const t = await openSuper(db, null, null);
    await t.q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind, job_entity_id, job_connection_id) VALUES (pg_current_xact_id(), $1, NULL, $2, $3, $4)`, [owner, kind, E, c]);
    return t;
  }
  it('under an import_poll marker: 42501 "finish_unlink needs a connection_revoke job" [red if: the marker kind is not checked]', async () => {
    const t = seedLinked(db, E, manager);
    const c = await marked(t.conn, 'system:import_poll');
    try { expect(await failOf(c.q(FINISH))).toMatchObject({ code: '42501', message: 'finish_unlink needs a connection_revoke job' }); } finally { await c.end(); }
  });
  it('on a linked connection: 42501 "connection is not unlinking" [red if: the state is not checked]', async () => {
    const t = seedLinked(db, E, manager);
    const c = await marked(t.conn);
    try { expect(await failOf(c.q(FINISH))).toMatchObject({ code: '42501', message: 'connection is not unlinking' }); } finally { await c.end(); }
    expect(val(`SELECT state FROM public.provider_connection WHERE id = '${t.conn}'`)).toBe('linked');
  });
  it('a composed call: 42501 "an identity definer must be called on its own", beside the exact call that finishes [red if: the exact-call check is missing]', async () => {
    const t = seedLinked(db, E, manager);
    await rowsAs(db, owner, UNLINK, [E, t.conn], { fresh: true });
    const c = await marked(t.conn);
    try {
      expect(await failOf(c.q(`${FINISH}, 1`))).toMatchObject({ code: '42501', message: 'an identity definer must be called on its own' });
    } finally { await c.end(); }
    const d = await marked(t.conn);
    try { await d.q(FINISH); await d.q('COMMIT'); } finally { await d.end(); }
    expect(val(`SELECT state FROM public.provider_connection WHERE id = '${t.conn}'`)).toBe('unlinked');
  });
  it('it clears a credential that exists: a connection with sealed columns ends with all four NULL (the fake adapters hold none, so this is the only case that sees the clearing) [red if: finish leaves a sealed column]', async () => {
    const t = seedLinked(db, E, manager, { provider: 'plaid' });
    must(`UPDATE public.provider_connection SET enc = '\\x01', ciphertext = '\\x02', key_id = 'k1', alg_version = 1 WHERE id = '${t.conn}'`, db);
    await rowsAs(db, owner, UNLINK, [E, t.conn], { fresh: true });
    expect(val(`SELECT enc IS NOT NULL FROM public.provider_connection WHERE id = '${t.conn}'`), 'still sealed while unlinking').toBe('t');
    const c = await marked(t.conn);
    try { await c.q(FINISH); await c.q('COMMIT'); } finally { await c.end(); }
    expect(must(`SELECT state, enc IS NULL, ciphertext IS NULL, key_id IS NULL, alg_version IS NULL FROM public.provider_connection WHERE id = '${t.conn}'`, db).rows).toEqual([['unlinked', 't', 't', 't', 't']]);
  });
  it('N26: setting enc on an unlinked row, as the owner role: 23514 provider_connection_unlinked_check [red if: a tombstone may hold a credential]', async () => {
    const t = seedLinked(db, E, manager, { provider: 'plaid' });
    must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${t.conn}'; UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${t.conn}'`, db);
    const c = await openSuper(db, null, null);
    try {
      expect(await failOf(c.q(`UPDATE public.provider_connection SET enc = '\\x01', ciphertext = '\\x02', key_id = 'k1', alg_version = 1 WHERE id = $1`, [t.conn])))
        .toMatchObject({ code: '23514', constraint: 'provider_connection_unlinked_check' });
    } finally { await c.end(); }
  });
});
