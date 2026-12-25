// POLY-204: the worker follows the schedule. app.job_schedule('import_poll')'s due facts, and the real importPoll(log, now) running only due targets.
// Source: process/cairn/reviews/POLY-204/ruling.md @ a7ce38417 §2 R1, R2, R4, R6, §3 (job_schedule, isDue); the lead's decision 2 (a pending first import is
// due under Off). The opener opens nothing (it hands out the seeded grant); ingest is the real one. Fake allowance: 24 a day, 600 s gap.
// Each test makes its own entity and connection and asserts on them alone: importPoll reads every connection in the database.
// Titles end [red if: <wrong build>]. Red today: job_schedule has no due facts and importPoll runs every linked target.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated, dbEnv } from './helpers/api';
import { business } from './helpers/founder';
import { openSuper } from './helpers/ledger';
import { seedAccount, seedConnection } from './helpers/import';
import { asWorker, seedGrant } from './helpers/job';
import { member, seatAs } from './helpers/locked';
import { must } from './helpers/sql';
import { startTestParser, type TestParser } from './helpers/parser';
import { gateFile, socketRefusal } from './helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only

const J = vi.hoisted(() => ({ grants: new Map<string, Uint8Array>() }));
vi.mock('../../packages/secrets/src/open.ts', () => ({
  createOpener: vi.fn(async (binding: { purpose: string; connection_id: string }) => ({
    use: async (_sealed: unknown, fn: (g: Uint8Array) => Promise<unknown>) => {
      if (binding.purpose !== 'job_grant') throw new Error('the fake source opens no credential');
      const g = new Uint8Array(J.grants.get(binding.connection_id) ?? new Uint8Array(32));
      try { return await fn(g); } finally { g.fill(0); }
    },
  })),
}));

let db: string;
let st: typeof import('../../packages/db/src/startup.ts');
let refs: { ref: string; name: string }[];
const one = (sql: string) => must(sql, db).rows[0]?.[0] ?? null;
const NEVER = { use: async () => { throw new Error('the fake source opens nothing'); } };

beforeAll(async () => { if (gate.skip) return;
  db = cloneMigrated();
  const { fakeAdapter } = await import('../../packages/import/src/fake.ts');
  refs = (await fakeAdapter(NEVER as never).listAccounts({ enc: new Uint8Array(0), ciphertext: new Uint8Array(0), key_id: 'k1', alg_version: 1 })).map((a: any) => ({ ref: a.ref, name: a.name }));
  st = await import('../../packages/db/src/startup.ts');
  await st.close();
  st.configure({ app: dbEnv('poly_app', db), worker: dbEnv('poly_worker', db), max: 2 });
  P = await startTestParser({ env: true }); // POLY-196: the real importPoll reads PARSER_SOCKET
});
afterAll(async () => { if (gate.skip) return; await P?.close(); await st?.close(); });
let P: TestParser;

type T = { entity: string; linker: string; conn: string };
/** A business with an enrolled manager who linked one fake connection (three tracked accounts) and its grant; `schedule` stored when given. */
async function target(o: { schedule?: string; tracked?: boolean } = {}): Promise<T> {
  const { entity } = business(db);
  const linker = await member(db);
  seatAs(db, entity, linker.id, 'manager');
  const conn = seedConnection(db, entity, linker.id);
  for (const a of refs) seedAccount(db, entity, conn, a.ref, a.name, null, o.tracked ?? true);
  J.grants.set(conn, seedGrant(db, entity, conn));
  if (o.schedule) { // under the linker's session marker: the stamp trigger refuses any other writer (SC3)
    const c = await openSuper(db, linker.id, 'session');
    try { await c.q(`INSERT INTO public.entity_import_settings (entity_id, schedule) VALUES ($1, $2)`, [entity, o.schedule]); await c.commit(); } finally { await c.end(); }
  }
  return { entity, linker: linker.id, conn };
}
const batchAt = (t: T, secsAgo: number, status = 'done') =>
  must(`INSERT INTO public.import_batch (entity_id, connection_id, status, started_at, finished_at, range_from, range_to, failure_code)
    VALUES ('${t.entity}', '${t.conn}', '${status}', now() - make_interval(secs => ${secsAgo}), now() - make_interval(secs => ${secsAgo}), DATE '2026-01-01', DATE '2026-01-31', ${status === 'failed' ? "'unrecorded'" : 'NULL'})`, db);
const batches = (t: T) => Number(one(`SELECT count(*) FROM public.import_batch WHERE connection_id = '${t.conn}'`));
const requestSync = (t: T, by: string, secsAgo = 0) =>
  must(`INSERT INTO app.connection_request (entity_id, connection_id, kind, requested_by_user_id, requested_at) VALUES ('${t.entity}', '${t.conn}', 'sync', '${by}', now() - make_interval(secs => ${secsAgo}))`, db);
/** The raw row job_schedule returns for `t`, read as poly_worker with the exact call text. */
const facts = (t: T) => asWorker(db, async (q) => (await q(`SELECT * FROM app.job_schedule($1)`, ['import_poll'])).rows.find((r: any) => r.connection_id === t.conn) ?? null);
const poll = async (now = new Date()) => {
  const log = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
  const { importPoll } = await import('../../apps/worker/src/jobs/import-poll.ts');
  return importPoll(log as never, now);
};

describe.skipIf(gate.skip)('job_schedule(import_poll): the due facts', () => {
  it('a never-run connection on an entity with no setting: schedule 6h, last_run_at null, allowance_run_at null, sync_requested false, first_import_pending false  [red if: a fact is missing, or the default is stored]', async () => {
    const t = await target();
    const r = await facts(t);
    expect(r, 'listed').not.toBeNull();
    expect({ schedule: r.schedule, last: r.last_run_at, allow: r.allowance_run_at, sync: r.sync_requested, first: r.first_import_pending })
      .toEqual({ schedule: '6h', last: null, allow: null, sync: false, first: false });
  });

  it('schedule follows the entity\'s row; last_run_at is the latest start, failed batches included  [red if: only done batches are read]', async () => {
    const t = await target({ schedule: 'daily' });
    batchAt(t, 7200, 'done');
    batchAt(t, 3600, 'failed');
    const r = await facts(t);
    expect(r.schedule).toBe('daily');
    expect(new Date(r.last_run_at).toISOString()).toBe(new Date(one(`SELECT max(started_at) FROM public.import_batch WHERE connection_id = '${t.conn}'`)!).toISOString());
  });

  it('allowance_run_at is the start of the 24th latest batch; null with 23  [red if: the per_day-th is off by one]', async () => {
    const t = await target();
    for (let i = 0; i < 23; i++) batchAt(t, 600 + i * 1800);
    expect((await facts(t)).allowance_run_at).toBeNull();
    batchAt(t, 600 + 23 * 1800);
    expect(new Date((await facts(t)).allowance_run_at).toISOString()).toBe(new Date(one(`SELECT started_at FROM public.import_batch WHERE connection_id = '${t.conn}' ORDER BY started_at DESC OFFSET 23 LIMIT 1`)!).toISOString());
  });

  it('SC5: reserve_run_at is the start of the 20th latest batch (perDay 24 - 4); null with 19  [red if: the reserve counts perDay]', async () => {
    const t = await target();
    for (let i = 0; i < 19; i++) batchAt(t, 600 + i * 1800);
    expect((await facts(t)).reserve_run_at).toBeNull();
    batchAt(t, 600 + 19 * 1800);
    expect(new Date((await facts(t)).reserve_run_at).toISOString()).toBe(new Date(one(`SELECT started_at FROM public.import_batch WHERE connection_id = '${t.conn}' ORDER BY started_at DESC OFFSET 19 LIMIT 1`)!).toISOString());
  });

  it('sync_requested is true while no batch started at or after requested_at, false once one has (R1)  [red if: done_at is read instead of the batch]', async () => {
    const t = await target();
    requestSync(t, t.linker, 60);
    expect((await facts(t)).sync_requested).toBe(true);
    batchAt(t, 30, 'failed');
    expect((await facts(t)).sync_requested, 'a failed batch answers it too').toBe(false);
    expect(one(`SELECT (done_at IS NULL)::text FROM app.connection_request WHERE connection_id = '${t.conn}' AND kind = 'sync'`), 'the row is never closed').toBe('true');
  });

  it('first_import_pending is true for a tracked account with first_import_from set, false when that account is untracked  [red if: untracked accounts count]', async () => {
    const t = await target();
    const pa = one(`SELECT id FROM public.provider_account WHERE connection_id = '${t.conn}' ORDER BY provider_account_ref LIMIT 1`)!;
    must(`UPDATE public.provider_account SET first_import_from = DATE '2025-01-01' WHERE id = '${pa}'`, db);
    expect((await facts(t)).first_import_pending).toBe(true);
    must(`UPDATE public.provider_account SET tracked = false WHERE id = '${pa}'`, db);
    expect((await facts(t)).first_import_pending).toBe(false);
  });

  it('a sync request on a connection that left linked is inert: the connection is not listed (R2)  [red if: an open sync row brings an unlinking connection back]', async () => {
    const t = await target();
    requestSync(t, t.linker);
    must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${t.conn}'`, db);
    expect(await facts(t)).toBeNull();
  });
});

describe.skipIf(gate.skip)('importPoll(log, now) runs only the due targets (R4)', () => {
  it('6h last run 7 h ago runs; 6h last run 1 h ago does not; 12h last run 7 h ago does not  [red if: the worker polls every linked target]', async () => {
    const due = await target();
    batchAt(due, 7 * 3600);
    const fresh = await target();
    batchAt(fresh, 3600);
    const twelve = await target({ schedule: '12h' });
    batchAt(twelve, 7 * 3600);
    await poll();
    expect([batches(due), batches(fresh), batches(twelve)]).toEqual([2, 1, 1]);
  });

  it('off never runs by schedule, never-run included; off with a pending first import runs (lead 2, R6)  [red if: off is due on a first run, or off blocks a first import]', async () => {
    const off = await target({ schedule: 'off' });
    const first = await target({ schedule: 'off' });
    must(`UPDATE public.provider_account SET first_import_from = DATE '2025-01-01' WHERE connection_id = '${first.conn}'`, db);
    await poll();
    expect([batches(off), batches(first)]).toEqual([0, 1]);
    expect(one(`SELECT count(*) FROM public.provider_account WHERE connection_id = '${first.conn}' AND first_import_from IS NOT NULL`), 'the run reads the first import and clears it (POLY-253)').toBe('0');
  });

  it('a sync request on a connection run 1 h ago runs it once; the next tick does not run it again  [red if: the request is ignored, or never satisfied and re-polled each tick]', async () => {
    const t = await target({ schedule: 'daily' });
    batchAt(t, 3600);
    requestSync(t, t.linker, 10);
    await poll();
    expect(batches(t)).toBe(2);
    await poll();
    expect(batches(t), 'satisfied by the batch: no second run').toBe(2);
  });

  it('a sync request inside the provider gap (last run 5 min ago) waits; never-run connections still run  [red if: an asked run skips the allowance]', async () => {
    const t = await target();
    batchAt(t, 300);
    requestSync(t, t.linker);
    const fresh = await target();
    await poll();
    expect([batches(t), batches(fresh)]).toEqual([1, 1]);
  });

  it('SC5: with 20 batches in 24 h a sync request does not run, but the 6h schedule still does once due  [red if: the reserve is ignored, or it also stops the schedule]', async () => {
    const asked = await target({ schedule: 'daily' });
    for (let i = 0; i < 20; i++) batchAt(asked, 7 * 3600 + i * 1200);
    requestSync(asked, asked.linker);
    const scheduled = await target();
    for (let i = 0; i < 20; i++) batchAt(scheduled, 7 * 3600 + i * 1200);
    await poll();
    expect([batches(asked), batches(scheduled)]).toEqual([20, 21]);
  });

  it('SC8: an untracked account with first_import_from set does not make an Off connection due  [red if: first_import_pending counts untracked accounts]', async () => {
    const t = await target({ schedule: 'off', tracked: false });
    must(`UPDATE public.provider_account SET first_import_from = DATE '2025-01-01' WHERE connection_id = '${t.conn}'`, db);
    await poll();
    await poll();
    expect(batches(t)).toBe(0);
  });

  it('the requester losing their role does not cancel the run: it is the linker\'s (R2, S7)  [red if: the run resolves the requester]', async () => {
    const t = await target({ schedule: 'off' });
    const asker = await member(db);
    seatAs(db, t.entity, asker.id, 'manager');
    requestSync(t, asker.id);
    must(`DELETE FROM public.membership WHERE entity_id = '${t.entity}' AND user_id = '${asker.id}'`, db);
    await poll();
    expect(batches(t)).toBe(1);
  });

  it('decided by the run\'s now: a 6h target run at T is skipped at T+5h59m and run at T+6h  [red if: importPoll ignores its now argument]', async () => {
    const t = await target();
    batchAt(t, 0);
    const at = new Date(one(`SELECT max(started_at) FROM public.import_batch WHERE connection_id = '${t.conn}'`)!);
    await poll(new Date(at.getTime() + 6 * 3600_000 - 60_000));
    expect(batches(t)).toBe(1);
    await poll(new Date(at.getTime() + 6 * 3600_000));
    expect(batches(t)).toBe(2);
  });

  it('a connection whose accounts are all untracked runs and imports nothing (POLY-204 scope 4: a dialog closed without Save or Skip)  [red if: untracked accounts are read]', async () => {
    const t = await target({ tracked: false });
    await poll();
    expect(batches(t)).toBe(1);
    expect(one(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${t.conn}'`)).toBe('0');
  });
});
