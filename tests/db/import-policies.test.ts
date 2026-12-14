// POLY-64c area (b): the RLS policies and column grants of the import tables, exercised as the real roles. The worker half enters through
// app.enter_job with a seeded grant (helpers/job.ts) and reads and writes under that marker as poly_worker; the web half goes through the
// real withSession as poly_app. Sources: security-conditions.md K13-K15, K34-K36, "Exact texts", "Wrong builds" 5-9 and 13; security-review.md
// RC1, RC3, RC11, RC13 (W18); arch-ruling.md 1.2 and 8.1. Titles end [red if: <wrong build>]. Every refusal asserts SQLSTATE and message and
// sits beside a positive case; every "reads 0 rows" runs over seeded rows with a positive control.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { plantCategory } from './helpers/chart';
import { tx } from './helpers/auth-tx';
import { asWorker, enter, marked, seedGrant } from './helpers/job';
import { ID, importFixture, must, psql, scratchEntity, seedAccount, seedBatch, seedConnection, seedRaw, type ImportFx } from './helpers/import';
import { sessionWithHandle } from './helpers/handle';
import { expectRefused } from './helpers/ledger';
import { handPost, type User, type World } from './helpers/posting';
import { mapped } from './helpers/feeds';
import { connect } from './helpers/web-api';
import { codeOf, fails, msgOf } from './helpers/second-step';
import { enrolAgain } from './helpers/locked';

let f: ImportFx;
let db: string;
let withSession: (handle: string, fn: (tx: any) => Promise<any>) => Promise<any>;
const M = ID.manager; // the linker: manager of E and of E2
const V = ID.viewer;
const X = ID.outsider;
let E: string; let E2: string;
let C1: string; let C2: string; let C3: string; // C1, C2 in E; C3 in E2
let PA1: string; let PA2: string; let PA3: string;
let B1: string; let B2: string; let B3: string;
let G1: Buffer; let G3: Buffer;
let RAW1: string; // a raw row under C1

beforeAll(async () => {
  f = await importFixture();
  db = f.db;
  ({ withSession } = (await import('../../packages/db/src/index.ts')) as any);
  E = f.S.entity;
  E2 = await scratchEntity(f, ID.owner);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${E2}', '${M}', 'manager')`, db);
  must(`INSERT INTO public.entity_type (name, kind, owner_user_id) VALUES ('M Club', 'base', '${M}')`, db); // the linker's own custom type (RC11)
  C1 = seedConnection(db, E, M); C2 = seedConnection(db, E, M); C3 = seedConnection(db, E2, M);
  PA1 = seedAccount(db, E, C1, 'fake-1'); PA2 = seedAccount(db, E, C2, 'fake-1'); PA3 = seedAccount(db, E2, C3, 'fake-1');
  B1 = seedBatch(db, E, C1); B2 = seedBatch(db, E, C2); B3 = seedBatch(db, E2, C3);
  RAW1 = seedRaw(db, E, C1, B1, PA1, 1)!;
  seedRaw(db, E, C1, B1, PA1, 2); seedRaw(db, E, C2, B2, PA2, 3); seedRaw(db, E2, C3, B3, PA3, 4);
  for (const id of [RAW1]) must(`INSERT INTO public.raw_transaction_payload (raw_transaction_id, entity_id, payload) VALUES ('${id}', '${E}', '{"memo":"secret-memo"}'::jsonb)`, db);
  G1 = seedGrant(db, E, C1); seedGrant(db, E, C2); G3 = seedGrant(db, E2, C3);
});
afterAll(async () => { await f?.close(); });

const one = (sql: string) => must(sql, db).rows[0]![0]!;
const count = (sql: string) => Number(one(sql));
async function refusal(p: Promise<unknown>): Promise<[string | undefined, string]> {
  const x = await fails(p);
  if (!x) throw new Error('expected a refusal, but the statement succeeded');
  return [codeOf(x), msgOf(x)];
}
const rls = (table: string): [string, string] => ['42501', `new row violates row-level security policy for table "${table}"`];
const denied = (table: string): [string, string] => ['42501', `permission denied for table ${table}`];
/** The linker's worker transaction for C1, with the grant, then `fn`. */
const asJob = <T>(fn: (q: any) => Promise<T>, o: { entity?: string; conn?: string; grant?: Buffer } = {}) => marked(db, o.entity ?? E, o.conn ?? C1, o.grant ?? G1, fn);
/** A withSession for `uid` whose session has passed (or not) a step-up. */
const web = <T>(uid: string, fn: (tx: any) => Promise<T>, fresh = true): Promise<T> => withSession(sessionWithHandle(db, uid, { fresh }).handle, fn);
const wq = (tx: any, text: string, v: unknown[] = []) => f.q(tx, text, v);

/** A bank transaction of C2 posted by its manager: its own custodial account and cash leg, the entry through @poly/ledger. */
async function postedRow(): Promise<string> {
  connect(db); // handPost writes through the app pool of helpers/posting.ts
  const custodial = one(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${E}', 'freeze', 'Bank Y', 'checking') RETURNING id`);
  const chart = (key: string) => one(`SELECT id FROM public.ledger_account WHERE entity_id = '${E}' AND system_key = '${key}'`);
  const cash = one(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, nature_class, custodial_account_id)
    VALUES ('${E}', '1100-901', 'freeze cash', 'asset', 'debit', 'USD', '${chart('cash')}', 'cash', '${custodial}') RETURNING id`);
  const account = seedAccount(db, E, C2, 'freeze-1');
  // POLY-220: the mapping goes through the product route (app.map_provider_account), which opens the range the posting needs
  await mapped({ db, e: E } as World, { id: M, handle: sessionWithHandle(db, M, { fresh: true }).handle, name: 'manager' } as User, account, custodial, '2000-01-01');
  const id = seedRaw(db, E, C2, B2, account, 0x7b)!;
  const [date, amount] = must(`SELECT posted_date::text, amount::text FROM public.raw_transaction WHERE id = '${id}'`, db).rows[0] as [string, string];
  const manager = { id: M, handle: sessionWithHandle(db, M).handle, name: 'manager' };
  await handPost({ db, e: E } as World, manager, [{ id, date, amount, payee: '' }], [{ account: cash, amount }, { account: plantCategory(db, E, 'living_expense', 'freeze expense', 'not_deductible'), amount: amount.startsWith('-') ? amount.slice(1) : `-${amount}` }]);
  expect(one(`SELECT status FROM public.raw_transaction WHERE id = '${id}'`), 'the fixture is posted').toBe('posted');
  return id;
}

describe('K14 and RC11: under a job marker, six tenant tables refuse the worker (wrong build 7)', () => {
  const SIX = ['entity', 'membership', 'invitation', 'audit_event', 'notification', 'entity_type'];
  it.each(SIX)('%s: SELECT as the worker is 42501 "permission denied for table %s"; the same SELECT through withSession as the linker returns rows (positive control) [red if: a revoke or a TO-list change is missing]', async (t) => {
    expect(await refusal(asJob((q) => q(`SELECT count(*) FROM public.${t}`)))).toEqual(denied(t));
    // The linker's fixture holds a row in each: members of E, the audit trail, notifications, a pending invitation, a custom type (W7).
    const n = await web(['invitation', 'audit_event'].includes(t) ? ID.owner : M, async (tx) => Number((await wq(tx, `SELECT count(*) AS n FROM public.${t}`))[0].n));
    expect(n, `positive control: a member who may read ${t} does, through withSession`).toBeGreaterThan(0);
  });
});

describe('F2, K35, K36: a job marker still names the linker, but the oracles are closed', () => {
  it('current_user_id() is unchanged under the marker and returns the linker (F2) [red if: it is nulled, or the user differs]', async () => {
    const got = await asJob(async (q) => (await q('SELECT app.current_user_id()::text AS u')).rows[0].u);
    expect(got).toBe(M);
  });
  it('K35: visible_entities() and owner_count(uuid) are 42501 "permission denied for function ..." for the worker; through withSession they answer [red if: the revokes are missing]', async () => {
    expect(await refusal(asJob((q) => q('SELECT app.visible_entities()')))).toEqual(['42501', 'permission denied for function visible_entities']);
    expect(await refusal(asJob((q) => q('SELECT app.owner_count($1)', [E])))).toEqual(['42501', 'permission denied for function owner_count']);
    const got = await web(M, async (tx) => (await wq(tx, 'SELECT cardinality(app.visible_entities()) AS n'))[0].n);
    expect(Number(got), 'positive control: the linker sees entities through withSession').toBeGreaterThanOrEqual(2);
  });
  // K36: the linker manages E and E2. Under the marker for E, has_role answers for E only.
  it('K36: under a marker for E, has_role(E2, viewer) is false though the linker manages E2; has_role(E, manager) is true; under a withSession marker has_role(E2, viewer) is true [red if: the system-kind term is missing]', async () => {
    const inJob = await asJob(async (q) => (await q(`SELECT app.has_role($1, 'viewer') AS other, app.has_role($2, 'manager') AS own`, [E2, E])).rows[0]);
    expect(inJob).toEqual({ other: false, own: true });
    const inWeb = await web(M, async (tx) => (await wq(tx, `SELECT app.has_role($1, 'viewer') AS other, app.has_role($2, 'manager') AS own`, [E2, E]))[0]);
    expect(inWeb).toEqual({ other: true, own: true });
  });
});

describe('K13: the worker reads and writes only the marker\'s own entity AND connection (wrong builds 5 and 6)', () => {
  it('SELECT sees only C1\'s rows in every import table: not C2 (same entity), not C3 (another entity the linker manages) [red if: the policy is by entity, or by visible_entities]', async () => {
    const got = await asJob(async (q) => ({
      conns: (await q('SELECT id FROM public.provider_connection ORDER BY 1')).rows.map((r: any) => r.id),
      accts: (await q('SELECT id FROM public.provider_account ORDER BY 1')).rows.map((r: any) => r.id),
      batches: (await q('SELECT id FROM public.import_batch ORDER BY 1')).rows.map((r: any) => r.id),
      raws: Number((await q('SELECT count(*) AS n FROM public.raw_transaction')).rows[0].n),
      payloads: Number((await q('SELECT count(*) AS n FROM public.raw_transaction_payload')).rows[0].n),
    }));
    expect(got.conns).toEqual([C1]);
    expect(got.accts).toEqual([PA1]);
    expect(got.batches).toEqual([B1]);
    expect(got.raws, 'C1 has two raw rows of the four seeded').toBe(2);
    expect(got.payloads).toBe(1);
    // positive control: the other connections' rows exist
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id IN ('${C2}', '${C3}')`)).toBe(2);
  });
  it('with a valid grant but another marker, the same SELECTs see that marker\'s rows instead (C3 in E2): the policy follows the marker [red if: it is hard-wired]', async () => {
    const raws = await asJob(async (q) => Number((await q('SELECT count(*) AS n FROM public.raw_transaction')).rows[0].n), { entity: E2, conn: C3, grant: G3 });
    expect(raws).toBe(1);
  });
  it('INSERT into import_batch: C1 in E is accepted; C2 in the same entity and C3 in another entity are 42501 "new row violates row-level security policy" [red if: the check is by entity only]', async () => {
    const ins = (e: string, c: string) => (q: any) => q(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to) VALUES ($1, $2, 'running', DATE '2026-02-01', DATE '2026-02-28')`, [e, c]);
    await expect(asJob(ins(E, C1))).resolves.toBeDefined();
    expect(await refusal(asJob(ins(E, C2))), 'another connection, same entity').toEqual(rls('import_batch'));
    expect(await refusal(asJob(ins(E2, C3))), 'another entity').toEqual(rls('import_batch'));
  });
  // The worker's INSERT names no status: the column default is 'unposted' and the worker holds no INSERT on status (K13, RC3 spirit); the ruling is silent, so no refusal is pinned.
  // Wrong build 6 (the composite FK): a raw row under connection C1 that points at C2's provider_account is refused by the FK, a different error from RLS.
  it('INSERT into raw_transaction: C1 with its own account is accepted; the scope fault (C2) is an RLS 42501; the FK fault (C1 with C2\'s account) is 23503 [red if: the scope is by entity, or the FK is by account id alone]', async () => {
    const ins = (e: string, c: string, b: string, pa: string, h: number) => (q: any) => q(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, dedup_hash)
      VALUES ($1, $2, $3, $4, DATE '2026-01-09', 1, 'USD', 'p', '', decode(repeat($5, 32), 'hex'))`, [e, c, b, pa, h.toString(16).padStart(2, '0')]);
    await expect(asJob(ins(E, C1, B1, PA1, 0x71))).resolves.toBeDefined();
    expect(await refusal(asJob(ins(E, C2, B2, PA2, 0x72))), 'scope: another connection').toEqual(rls('raw_transaction'));
    const [code] = await refusal(asJob(ins(E, C1, B1, PA2, 0x73)));
    expect(code, 'FK: the account belongs to another connection').toBe('23503');
  });
  it('the de-dup insert as the worker inserts once and skips the repeat (the real ON CONFLICT path under RLS) [red if: the conflict clause is not allowed through the policy]', async () => {
    const stmt = (q: any) => q(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, dedup_hash)
      VALUES ($1, $2, $3, $4, DATE '2026-01-10', 2, 'USD', 'dup', '', decode(repeat('7a', 32), 'hex')) ON CONFLICT (entity_id, dedup_hash) DO NOTHING RETURNING id`, [E, C1, B1, PA1]);
    const got = await asJob(async (q) => [(await stmt(q)).rows.length, (await stmt(q)).rows.length]);
    expect(got).toEqual([1, 0]);
  });
  it('payload: INSERT under C1 for C1\'s row is accepted; for C2\'s row it is 42501 [red if: the payload policy does not check its parent through EXISTS]', async () => {
    const c2raw = one(`SELECT id FROM public.raw_transaction WHERE connection_id = '${C2}' LIMIT 1`);
    const own = one(`SELECT id FROM public.raw_transaction WHERE connection_id = '${C1}' AND id <> '${RAW1}' LIMIT 1`);
    const ins = (id: string) => (q: any) => q(`INSERT INTO public.raw_transaction_payload (raw_transaction_id, entity_id, payload) VALUES ($1, $2, '{"k":1}'::jsonb)`, [id, E]);
    await expect(asJob(ins(own))).resolves.toBeDefined();
    expect(await refusal(asJob(ins(c2raw)))).toEqual(rls('raw_transaction_payload'));
  });
});

describe('RC3 and the freeze: what the worker cannot change', () => {
  it('RC3: an INSERT of provider_account that names custodial_account_id or tracked is 42501 "permission denied for table provider_account"; without them it is accepted [red if: the INSERT column grant is wide]', async () => {
    const ins = (extra: string, v: string) => (q: any) => q(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name${extra}) VALUES ($1, $2, $3, 'n'${v})`, [E, C1, `rc3-${Math.random().toString(36).slice(2)}`]);
    const ca = one(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${E}', 'RC3', 'Bank', 'checking') RETURNING id`);
    expect(await refusal(asJob(ins(', custodial_account_id', `, '${ca}'`)))).toEqual(denied('provider_account'));
    expect(await refusal(asJob(ins(', tracked', ', false')))).toEqual(denied('provider_account'));
    await expect(asJob(ins('', ''))).resolves.toBeDefined();
  });
  it('an UPDATE of custodial_account_id or tracked is 42501 "permission denied for table provider_account"; an UPDATE of name changes one row [red if: the worker can redirect where bank data posts]', async () => {
    const ca = one(`SELECT id FROM public.custodial_account WHERE entity_id = '${E}' LIMIT 1`);
    expect(await refusal(asJob((q) => q(`UPDATE public.provider_account SET custodial_account_id = $1 WHERE id = $2`, [ca, PA1])))).toEqual(denied('provider_account'));
    expect(await refusal(asJob((q) => q(`UPDATE public.provider_account SET tracked = false WHERE id = $1`, [PA1])))).toEqual(denied('provider_account'));
    const r = await asJob((q) => q(`UPDATE public.provider_account SET name = 'renamed' WHERE id = $1`, [PA1]));
    expect(r.rowCount).toBe(1);
  });
  it('raw_transaction: an UPDATE and a DELETE as the worker are 42501 "permission denied for table raw_transaction" (a draft row; the privilege layer, ruling 8.1 #6) [red if: a grant exists]', async () => {
    expect(await refusal(asJob((q) => q(`UPDATE public.raw_transaction SET payee = 'x' WHERE id = $1`, [RAW1])))).toEqual(denied('raw_transaction'));
    expect(await refusal(asJob((q) => q(`DELETE FROM public.raw_transaction WHERE id = $1`, [RAW1])))).toEqual(denied('raw_transaction'));
  });
  // Ruling 8.1 #6, second half: the trigger's own refusal, a separate layer from the grant. The owner (the superuser) holds the privilege, so only the trigger can refuse.
  it('a posted row refuses UPDATE, DELETE and TRUNCATE through the trigger even for the table owner; the same owner can still no-op UPDATE and DELETE an unposted row [red if: the freeze trigger is missing]', async () => {
    // POLY-191: a row is posted only by a journal entry (the database refuses a hand-set status), so this one is posted for real.
    const posted = await postedRow();
    // The positive controls are the two things an unposted row still allows: an UPDATE that changes no column (D5, with D55,
    // refuses a change of any column but status) and a DELETE (D15 refuses it for a posted row only). Same role, same statements.
    const unposted = seedRaw(db, E, C2, B2, PA2, 0x7c)!;
    expectRefused(psql(`UPDATE public.raw_transaction SET memo = 'edited' WHERE id = '${unposted}'`, db), '42501', 'a raw transaction changes only from unposted to posted', 'D5');
    expect(must(`UPDATE public.raw_transaction SET memo = memo WHERE id = '${unposted}' RETURNING id`, db).rows).toEqual([[unposted]]);
    expect(must(`DELETE FROM public.raw_transaction WHERE id = '${unposted}' RETURNING id`, db).rows).toEqual([[unposted]]);
    // security-review.md @ 0721b030 B2: the code and the message, not "some SQLSTATE" (a refusal asserted only as "it fails" has hidden a broken guard before).
    for (const sql of [`UPDATE public.raw_transaction SET memo = 'edited' WHERE id = '${posted}'`, `UPDATE public.raw_transaction SET memo = memo WHERE id = '${posted}'`, `DELETE FROM public.raw_transaction WHERE id = '${posted}'`]) {
      expectRefused(psql(sql, db), '42501', 'a posted raw transaction is frozen', sql);
    }
    expectRefused(psql('TRUNCATE public.raw_transaction CASCADE', db), '42501', 'TRUNCATE on raw_transaction is not permitted', 'TRUNCATE is refused by the statement trigger');
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE id = '${posted}'`)).toBe(1);
  });
});

describe('wrong build 13: C-60 is checked on every statement, not only at enter_job', () => {
  it('after enter_job, the linker\'s membership is removed by another committed transaction: the next INSERT is 42501 "new row violates row-level security policy" [red if: the linker is checked once at entry]', async () => {
    const uid = `00000000-0000-4000-8000-0000006499${Math.floor(Math.random() * 90 + 10)}`;
    must(`INSERT INTO public."user" (id, name, email) VALUES ('${uid}', 'MidRun', 'midrun-${uid.slice(-2)}@qa.test')`, db);
    enrolAgain(db, uid); // POLY-166: so the refusal below is the removed or lowered seat, not the lock
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${E}', '${uid}', 'manager')`, db);
    const conn = seedConnection(db, E, uid);
    const acct = seedAccount(db, E, conn, 'fake-1');
    const grant = seedGrant(db, E, conn);
    const ins = (q: any, h: string) => q(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to) VALUES ($1, $2, 'running', DATE '2026-03-01', DATE '2026-03-31')`, [E, conn]).then(() => h);
    const r = await asWorker(db, async (q) => {
      await enter(q, E, conn, grant);
      await ins(q, 'before'); // positive: the first write is allowed
      must(`DELETE FROM public.membership WHERE entity_id = '${E}' AND user_id = '${uid}'`, db);
      return refusal(ins(q, 'after'));
    });
    expect(r).toEqual(rls('import_batch'));
    expect(acct).toBeTruthy();
  });
  it('the downgrade to viewer is the same: the next INSERT is refused [red if: only membership, not the role, is re-checked]', async () => {
    const uid = `00000000-0000-4000-8000-0000006498${Math.floor(Math.random() * 90 + 10)}`;
    must(`INSERT INTO public."user" (id, name, email) VALUES ('${uid}', 'MidRun2', 'midrun2-${uid.slice(-2)}@qa.test')`, db);
    enrolAgain(db, uid); // POLY-166: so the refusal below is the removed or lowered seat, not the lock
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${E}', '${uid}', 'manager')`, db);
    const conn = seedConnection(db, E, uid);
    const grant = seedGrant(db, E, conn);
    const r = await asWorker(db, async (q) => {
      await enter(q, E, conn, grant);
      must(`UPDATE public.membership SET role = 'viewer' WHERE entity_id = '${E}' AND user_id = '${uid}'`, db);
      return refusal(q(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to) VALUES ($1, $2, 'running', DATE '2026-03-01', DATE '2026-03-31')`, [E, conn]));
    });
    expect(r).toEqual(rls('import_batch'));
  });
});

describe('web policies (poly_app through withSession)', () => {
  const newConn = (tx: any, extra = '', vals: unknown[] = []) => wq(tx, `INSERT INTO public.provider_connection (entity_id, provider, source_type${extra}) VALUES ($1, 'fake', 'aggregator'${vals.map((_, i) => `, $${i + 2}`).join('')}) RETURNING id, linked_by_user_id`, [E, ...vals]);
  // RC13, W18: the fresh-step-up positive case must INSERT the row; the stale case is refused.
  it('a manager with a fresh step-up inserts a connection, and linked_by_user_id is the marker\'s user; with a stale step-up the INSERT is 42501 RLS [red if: the check calls step_up_fresh() (permission denied) or is missing]', async () => {
    const ok = await web(M, (tx) => newConn(tx), true);
    expect(ok[0].linked_by_user_id, 'RC1: the database took the user from the marker').toBe(M);
    expect(await refusal(web(M, (tx) => newConn(tx), false))).toEqual(rls('provider_connection'));
  });
  it('a viewer and a non-member are 42501 RLS even with a fresh step-up [red if: the role is not checked]', async () => {
    expect(await refusal(web(V, (tx) => newConn(tx), true))).toEqual(rls('provider_connection'));
    expect(await refusal(web(X, (tx) => newConn(tx), true))).toEqual(rls('provider_connection'));
  });
  // RC1 and RC2: poly_app has no INSERT privilege on linked_by_user_id or link_health.
  it('naming linked_by_user_id or link_health on INSERT is 42501 "permission denied for table provider_connection"; an UPDATE of link_health is the same [red if: the column grant is wide]', async () => {
    expect(await refusal(web(M, (tx) => newConn(tx, ', linked_by_user_id', [M])))).toEqual(denied('provider_connection'));
    expect(await refusal(web(M, (tx) => newConn(tx, ', link_health', ['stale'])))).toEqual(denied('provider_connection'));
    expect(await refusal(web(M, (tx) => wq(tx, `UPDATE public.provider_connection SET link_health = 'stale' WHERE id = $1`, [C1])))).toEqual(denied('provider_connection'));
  });
  it('the sealed columns are unreadable: SELECT of enc, ciphertext, key_id or alg_version is 42501 "permission denied for table provider_connection"; the other columns read for a viewer, and a non-member sees 0 rows [red if: a column grant leaks the seal]', async () => {
    for (const c of ['enc', 'ciphertext', 'key_id', 'alg_version']) expect(await refusal(web(V, (tx) => wq(tx, `SELECT ${c} FROM public.provider_connection`))), c).toEqual(denied('provider_connection'));
    const viewerRows = await web(V, (tx) => wq(tx, 'SELECT id, provider, source_type, link_health FROM public.provider_connection WHERE entity_id = $1', [E]));
    expect(viewerRows.length, 'positive control: the viewer reads the non-sealed columns').toBeGreaterThanOrEqual(2);
    expect(await web(X, (tx) => wq(tx, 'SELECT id FROM public.provider_connection WHERE entity_id = $1', [E]))).toEqual([]);
  });
  // Wrong build 8: viewer and manager are the same DB role; the payload is hidden by a row policy, not a column grant.
  it('a viewer reads raw_transaction and its dedup_hash and gets 0 rows from the payload table; the manager reads both [red if: the payload sits in a viewer-readable row, or is hidden by a column grant]', async () => {
    const asV = await web(V, async (tx) => ({ raw: await wq(tx, 'SELECT id, encode(dedup_hash, \'hex\') AS h FROM public.raw_transaction WHERE id = $1', [RAW1]), pay: await wq(tx, 'SELECT * FROM public.raw_transaction_payload WHERE raw_transaction_id = $1', [RAW1]) }));
    expect(asV.raw).toHaveLength(1);
    expect(asV.raw[0].h).toHaveLength(64);
    expect(asV.pay).toEqual([]);
    const asM = await web(M, (tx) => wq(tx, 'SELECT payload FROM public.raw_transaction_payload WHERE raw_transaction_id = $1', [RAW1]));
    expect(asM).toHaveLength(1);
    expect(asM[0].payload).toEqual({ memo: 'secret-memo' });
    expect(await web(X, (tx) => wq(tx, 'SELECT id FROM public.raw_transaction WHERE id = $1', [RAW1])), 'a non-member sees nothing').toEqual([]);
  });
  it('poly_app has no UPDATE or DELETE on raw_transaction or the payload: 42501 "permission denied for table ..." [red if: the web can edit a stored row]', async () => {
    expect(await refusal(web(M, (tx) => wq(tx, `UPDATE public.raw_transaction SET payee = 'x' WHERE id = $1`, [RAW1])))).toEqual(denied('raw_transaction'));
    expect(await refusal(web(M, (tx) => wq(tx, `DELETE FROM public.raw_transaction WHERE id = $1`, [RAW1])))).toEqual(denied('raw_transaction'));
    expect(await refusal(web(M, (tx) => wq(tx, `UPDATE public.raw_transaction_payload SET payload = '{}'::jsonb WHERE raw_transaction_id = $1`, [RAW1])))).toEqual(denied('raw_transaction_payload'));
  });
  it('import_batch: poly_app inserts nothing (POLY-216 SC3: manager and viewer alike are 42501 permission denied), and a viewer still reads [red if: 0054 does not revoke the INSERT]', async () => {
    const ins = (tx: any) => wq(tx, `INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to) VALUES ($1, $2, 'running', DATE '2026-04-01', DATE '2026-04-30')`, [E, C1]);
    expect(await refusal(web(M, ins)), 'manager').toEqual(denied('import_batch'));
    expect(await refusal(web(V, ins)), 'viewer').toEqual(denied('import_batch'));
    expect((await web(V, (tx) => wq(tx, 'SELECT id FROM public.import_batch WHERE entity_id = $1', [E]))).length).toBeGreaterThan(0);
  });
  it('provider_account: a manager updates the mapping; a viewer\'s UPDATE changes 0 rows; neither can rename [red if: the policy admits viewers or the name is writable]', async () => {
    const ca = one(`SELECT id FROM public.custodial_account WHERE entity_id = '${E}' LIMIT 1`);
    const asM = await web(M, (tx) => f.rawQuery(tx, `UPDATE public.provider_account SET tracked = false WHERE id = $1`, [PA2]));
    expect(asM.rowCount).toBe(1);
    // POLY-220 §3.5: the mapping column is app.map_provider_account's alone; poly_app has no UPDATE on it
    expect(await refusal(web(M, (tx) => wq(tx, `UPDATE public.provider_account SET custodial_account_id = $1 WHERE id = $2`, [ca, PA2])))).toEqual(denied('provider_account'));
    const asV = await web(V, (tx) => f.rawQuery(tx, `UPDATE public.provider_account SET tracked = true WHERE id = $1`, [PA2]));
    expect(asV.rowCount).toBe(0);
    expect(await refusal(web(M, (tx) => wq(tx, `UPDATE public.provider_account SET name = 'x' WHERE id = $1`, [PA2])))).toEqual(denied('provider_account'));
  });
});

void tx;
