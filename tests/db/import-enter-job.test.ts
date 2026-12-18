// POLY-64c area (b): app.enter_job(p_job, p_entity, p_connection, p_grant), the marker's scope, job_schedule and mint_job_grant, as poly_worker
// and poly_app over the extended protocol on a real database. Texts and SQLSTATEs come from security-conditions.md "Exact texts" (and its
// added rows), arch-ruling.md 1.2 and 8.1, security-review.md RC5, RC6, RC13. Titles end [red if: <wrong build>].
// The fixture: entity E, with a manager M seated as the linker; the grant is seeded as the superuser (helpers/job.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tx } from './helpers/auth-tx';
import { ENTER, JOB, asWorker, enter, marked, seedGrant } from './helpers/job';
import { ID, importFixture, must, psql, seedAccount, seedConnection, type ImportFx } from './helpers/import';
import { codeOf, fails, msgOf } from './helpers/second-step';
import { sessionWithHandle } from './helpers/handle';
import { openSuper } from './helpers/ledger';
import { enrolAgain } from './helpers/locked';
import { fakePublic, keyRows, lockWaiters as waiters, publishKeys } from './helpers/credential-keys';

let f: ImportFx;
let withSession: (handle: string, fn: (tx: any) => Promise<any>) => Promise<any>;
let db: string;
let E: string;
let C: string; // E's connection, linked by M
let G: Buffer; // its grant
const K1 = fakePublic(); // POLY-205: the published key every mint here names (mint_job_grant refuses a key_id that is not published)
const M = ID.manager;
const ALONE = 'an identity definer must be called on its own';

beforeAll(async () => {
  f = await importFixture();
  db = f.db;
  ({ withSession } = (await import('../../packages/db/src/index.ts')) as any);
  E = f.S.entity;
  C = seedConnection(db, E, M);
  G = seedGrant(db, E, C);
  await publishKeys(db, ['k1'], [K1]);
});
afterAll(async () => { await f?.close(); });

/** The error a statement raised, as [SQLSTATE, message]; fails the test when it succeeded. */
async function refusal(p: Promise<unknown>): Promise<[string | undefined, string]> {
  const x = await fails(p);
  if (!x) throw new Error('expected a refusal, but the statement succeeded');
  return [codeOf(x), msgOf(x)];
}
const one = (sql: string) => must(sql, db).rows[0]![0]!;
let seq = 0;
/** A fresh linker seated as manager of `entity`, a connection they link, and its grant (so one case's change leaks into no other). */
function isolated(entity = E) {
  const n = ++seq;
  const uid = `00000000-0000-4000-8000-00000064${String(n).padStart(4, '0')}`;
  must(`INSERT INTO public."user" (id, name, email) VALUES ('${uid}', 'L${n}', 'l64-${n}@qa.test')`, db);
  enrolAgain(db, uid); // POLY-166: a linker with no MFA method is locked, which would refuse every case here for another reason
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${uid}', 'manager')`, db);
  const conn = seedConnection(db, entity, uid);
  return { uid, conn, grant: seedGrant(db, entity, conn) };
}

describe('the function: one four-argument enter_job (wrong build 1)', () => {
  it('exactly one app.enter_job exists, with arguments p_job text, p_entity uuid, p_connection uuid, p_grant bytea, owner poly_authz, search_path empty, EXECUTE poly_worker only [red if: the three-argument form is left as an overload]', () => {
    const r = must(`SELECT pg_get_function_identity_arguments(p.oid), pg_get_userbyid(p.proowner), p.prosecdef, (p.proconfig = ARRAY['search_path=""']), pg_get_function_result(p.oid)
      FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'enter_job'`, db).rows;
    expect(r).toEqual([['p_job text, p_entity uuid, p_connection uuid, p_grant bytea', 'poly_authz', 't', 't', 'text']]);
    const who = must(`SELECT r.rolname FROM pg_roles r, pg_proc p WHERE p.proname = 'enter_job' AND p.pronamespace = 'app'::regnamespace
      AND has_function_privilege(r.oid, p.oid, 'EXECUTE') AND r.rolcanlogin AND NOT r.rolsuper ORDER BY 1`, db).rows;
    expect(who).toEqual([['poly_worker']]);
  });
});

describe('the canonical call', () => {
  it('a valid grant, a connection whose linker is a manager: succeeds, writes the marker with kind system:import_poll, the linker as user, and the scope  [red if: the marker lacks the scope or the kind]', async () => {
    const t = isolated();
    const got = await asWorker(db, async (q) => {
      await enter(q, E, t.conn, t.grant);
      return (await q(`SELECT user_id::text, kind, job_entity_id::text, job_connection_id::text FROM app.tx_identity WHERE xid = pg_current_xact_id_if_assigned()`)).rows[0];
    });
    expect(got).toEqual({ user_id: t.uid, kind: 'system:import_poll', job_entity_id: E, job_connection_id: t.conn });
  });
  it('the two scope readers answer the entity and the connection under the marker, and NULL without one  [red if: they read a setting, or leak outside a marker]', async () => {
    const t = isolated();
    const inside = await marked(db, E, t.conn, t.grant, async (q) => (await q('SELECT app.job_entity_id()::text AS e, app.job_connection_id()::text AS c')).rows[0]);
    expect(inside).toEqual({ e: E, c: t.conn });
    const outside = await asWorker(db, async (q) => (await q('SELECT app.job_entity_id() IS NULL AS e, app.job_connection_id() IS NULL AS c')).rows[0]);
    expect(outside).toEqual({ e: true, c: true });
  });
});

describe('refusals, in the ruled order, each with SQLSTATE and message', () => {
  const run = (grant: Buffer | null, job = JOB, conn: string | null = C, entity = E) => asWorker(db, (q) => enter(q, entity, conn, grant, job));
  it('1. not called on its own: 42501 "an identity definer must be called on its own", for three shapes, beside the canonical call [red if: the exact-call check is missing]', async () => {
    for (const sql of [`${ENTER}, 1`, `SELECT * FROM (${ENTER}) s`, `SELECT app.enter_job('import_poll', '${E}', '${C}', '\\x00'::bytea)`]) {
      const [code, msg] = await refusal(asWorker(db, (q) => q(sql, sql.includes('$1') ? [JOB, E, C, G] : [])));
      expect([code, msg], sql).toEqual(['42501', ALONE]);
    }
    await expect(run(G)).resolves.toBeDefined();
  });
  it('2. a bad job name: 22023 "invalid job name"  [red if: the name is not checked]', async () => {
    for (const bad of ['Bad-Name', '', '1job', 'a'.repeat(64)]) expect(await refusal(run(G, bad)), bad).toEqual(['22023', 'invalid job name']);
  });
  it('3. a null grant: 22004 "a job grant is required"  [red if: NULL falls through to the lookup]', async () => {
    expect(await refusal(run(null))).toEqual(['22004', 'a job grant is required']);
  });
  it('4. a grant that is not 32 bytes: 22023 "invalid job grant", for 0, 31 and 33 bytes, beside 32 [red if: the length is not checked]', async () => {
    for (const n of [0, 31, 33]) expect(await refusal(run(Buffer.alloc(n, 7))), `${n} bytes`).toEqual(['22023', 'invalid job grant']);
    await expect(run(G)).resolves.toBeDefined();
  });
  // K1: the list of no-connection jobs is empty in this loop. Isolating: a NULL connection with a VALID grant for a real connection, and with import_poll
  // (on K2's list), is refused with K1's text, not the allowlist's and not "grant refused".
  it('5. no connection: 42501 "job import_poll requires a connection", for every job name this loop, and it is not "job grant refused" [red if: a NULL connection reaches the grant lookup or an earliest-owner path]', async () => {
    for (const job of [JOB, 'verifier', 'tax_freeze']) expect(await refusal(run(G, job, null)), job).toEqual(['42501', `job ${job} requires a connection`]);
  });
  // K2: with a connection, a job not on the list is refused with the allowlist's text, though the grant is valid for the connection.
  it('6. a job not on the list, with a connection and a valid grant: 42501 "job verifier is not allowed" [red if: any job name opens with a valid grant]', async () => {
    expect(await refusal(run(G, 'verifier'))).toEqual(['42501', 'job verifier is not allowed']);
    await expect(run(G)).resolves.toBeDefined();
  });
  it('7. a wrong grant, a grant of another connection, a grant of another entity, and no grant row: each 42501 "job grant refused" [red if: the row is matched on the hash alone (wrong build 4)]', async () => {
    const wrong = Buffer.alloc(32, 9);
    expect(await refusal(run(wrong)), 'wrong plaintext').toEqual(['42501', 'job grant refused']);
    // connection X's valid grant presented for connection Y of the same entity
    const y = isolated();
    expect(await refusal(run(y.grant, JOB, C)), 'grant of Y for X').toEqual(['42501', 'job grant refused']);
    expect(await refusal(run(G, JOB, y.conn)), 'grant of X for Y').toEqual(['42501', 'job grant refused']);
    // the same grant for the right connection under another entity
    const e2 = must(`SELECT id FROM public.entity WHERE id <> '${E}' LIMIT 1`, db).rows[0]![0]!;
    expect(await refusal(run(y.grant, JOB, y.conn, e2)), 'another entity').toEqual(['42501', 'job grant refused']);
    // a connection with no job_grant row at all
    const bare = seedConnection(db, E, M);
    expect(await refusal(run(Buffer.alloc(32, 3), JOB, bare)), 'no grant row').toEqual(['42501', 'job grant refused']);
    await expect(run(y.grant, JOB, y.conn)).resolves.toBeDefined();
  });
  // seceng (second batch row 3, "no entry by hash"): enter_job takes the plaintext and hashes it, so the stored hash itself is not a grant.
  it('7b. the stored grant_hash presented as the grant: 42501 "job grant refused", beside the plaintext that enters [red if: the lookup compares the grant to the hash column directly]', async () => {
    const t = isolated();
    const stored = Buffer.from(one(`SELECT encode(grant_hash, 'hex') FROM app.job_grant WHERE connection_id = '${t.conn}'`), 'hex');
    expect(stored.length, 'the stored hash is 32 bytes, so the length check passes and the lookup is what refuses').toBe(32);
    expect(await refusal(run(stored, JOB, t.conn))).toEqual(['42501', 'job grant refused']);
    await expect(run(t.grant, JOB, t.conn)).resolves.toBeDefined();
  });
  it('8. a revoked grant: the CORRECT plaintext of a revoked row is 42501 "job grant refused" (wrong build 3) [red if: revoked_at is not checked]', async () => {
    const g = Buffer.alloc(32, 0x5a);
    const conn = seedConnection(db, E, M);
    seedGrant(db, E, conn, { grant: g, revoked: true });
    expect(await refusal(run(g, JOB, conn))).toEqual(['42501', 'job grant refused']);
  });
  it('9. a grant whose jobs list does not name the job: 42501 "job grant refused" [red if: the jobs array is ignored]', async () => {
    const g = Buffer.alloc(32, 0x6b);
    const conn = seedConnection(db, E, M);
    seedGrant(db, E, conn, { grant: g, jobs: '{other_job}' });
    expect(await refusal(run(g, JOB, conn))).toEqual(['42501', 'job grant refused']);
  });
  it('10. identity already set, and not the first write: the existing texts, unchanged  [red if: the guards were dropped in the rewrite]', async () => {
    expect(await refusal(asWorker(db, async (q) => { await enter(q, E, C, G); await enter(q, E, C, G); }))).toEqual(['42501', 'this transaction already has an identity']);
    expect(await refusal(asWorker(db, async (q) => { await q('SELECT pg_current_xact_id()'); await enter(q, E, C, G); }))).toEqual(['42501', 'the identity marker must be the first write of its transaction']);
  });
});

describe('wrong build 2: the grant is checked before the principal (no P0002 oracle)', () => {
  // A wrong grant on a connection whose linker has lost membership must be 42501 "job grant refused", not P0002. A right grant on the same one is P0002.
  it('wrong grant, linker gone: 42501 "job grant refused"; right grant, linker gone: P0002 "job import_poll resolved no single principal" [red if: job_targets runs first]', async () => {
    const t = isolated();
    must(`DELETE FROM public.membership WHERE entity_id = '${E}' AND user_id = '${t.uid}'`, db);
    expect(await refusal(asWorker(db, (q) => enter(q, E, t.conn, Buffer.alloc(32, 1)))), 'wrong grant').toEqual(['42501', 'job grant refused']);
    expect(await refusal(asWorker(db, (q) => enter(q, E, t.conn, t.grant))), 'right grant').toEqual(['P0002', 'job import_poll resolved no single principal']);
  });
});

describe('C-60: a valid grant and no principal is P0002 (K19, W14, RC9)', () => {
  const p0002 = ['P0002', 'job import_poll resolved no single principal'];
  it('the linker holds manager: resolves; owner: resolves (positive twins)', async () => {
    const t = isolated();
    await expect(asWorker(db, (q) => enter(q, E, t.conn, t.grant))).resolves.toBeDefined();
    must(`UPDATE public.membership SET role = 'owner' WHERE entity_id = '${E}' AND user_id = '${t.uid}'`, db);
    await expect(asWorker(db, (q) => enter(q, E, t.conn, t.grant))).resolves.toBeDefined();
  });
  it('the linker downgraded to viewer: P0002 and the job writes 0 rows  [red if: job_targets checks membership but not the role]', async () => {
    const t = isolated();
    must(`UPDATE public.membership SET role = 'viewer' WHERE entity_id = '${E}' AND user_id = '${t.uid}'`, db);
    expect(await refusal(asWorker(db, (q) => enter(q, E, t.conn, t.grant)))).toEqual(p0002);
  });
  // RC9: the user row stays, the memberships are removed (the tombstone's effect, POLY-115). The FK refusal itself is in import-tables.test.ts.
  it('the linker\'s memberships removed, the user row kept (the tombstone as POLY-115 will leave it): P0002 [red if: the membership term is missing]', async () => {
    const t = isolated();
    must(`DELETE FROM public.membership WHERE user_id = '${t.uid}'`, db);
    expect(await refusal(asWorker(db, (q) => enter(q, E, t.conn, t.grant)))).toEqual(p0002);
  });
  for (const health of ['token_expired', 'principal_invalid', 'stale']) {
    it(`link_health ${health}: P0002  [red if: link_health is not checked]`, async () => {
      const t = isolated();
      must(`UPDATE public.provider_connection SET link_health = '${health}' WHERE id = '${t.conn}'`, db);
      expect(await refusal(asWorker(db, (q) => enter(q, E, t.conn, t.grant)))).toEqual(p0002);
    });
  }
});

describe('job_schedule (K3, wrong build 16)', () => {
  const CALL = 'SELECT * FROM app.job_schedule($1)';
  const COLS = ['entity_id', 'connection_id', 'provider', 'grant_enc', 'grant_ciphertext', 'grant_key_id', 'grant_alg_version',
    // POLY-204 (ruling R4): the due facts, read by isDue; no linker, no hash
    'schedule', 'last_run_at', 'allowance_run_at', 'reserve_run_at', 'sync_requested', 'first_import_pending'];
  it('returns exactly the thirteen named columns in order (POLY-204: the six due facts after the seven), one row per resolvable grant, as poly_worker  [red if: it returns the linker or the hash, or the order differs]', async () => {
    const t = isolated();
    const r = await asWorker(db, (q) => q(CALL, [JOB]));
    expect(r.fields.map((x: any) => x.name)).toEqual(COLS);
    const mine = r.rows.filter((x: any) => x.connection_id === t.conn);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ entity_id: E, connection_id: t.conn, provider: 'fake', grant_key_id: 'k1', grant_alg_version: 1 });
  });
  it('lists nothing that enter_job would refuse: a revoked grant, a linker who lost the role, an unhealthy link  [red if: it lists unresolvable targets]', async () => {
    const gone = isolated(); const viewer = isolated(); const sick = isolated();
    must(`DELETE FROM public.membership WHERE user_id = '${gone.uid}'`, db);
    must(`UPDATE public.membership SET role = 'viewer' WHERE user_id = '${viewer.uid}'`, db);
    must(`UPDATE public.provider_connection SET link_health = 'stale' WHERE id = '${sick.conn}'`, db);
    const revoked = seedConnection(db, E, M);
    seedGrant(db, E, revoked, { revoked: true });
    const ok = isolated();
    const ids = (await asWorker(db, (q) => q(CALL, [JOB]))).rows.map((x: any) => x.connection_id);
    expect(ids).toContain(ok.conn);
    for (const t of [gone, viewer, sick]) expect(ids, t.uid).not.toContain(t.conn);
    expect(ids).not.toContain(revoked);
  });
  it('a job name not on K2\'s list returns 0 rows, not an error  [red if: another name lists the same targets]', async () => {
    isolated();
    expect((await asWorker(db, (q) => q(CALL, ['verifier']))).rows).toEqual([]);
  });
  it('not called on its own: 42501 as the other definers; as poly_app: 42501 "permission denied for function job_schedule" [red if: PUBLIC holds EXECUTE]', async () => {
    expect(await refusal(asWorker(db, (q) => q('SELECT * FROM app.job_schedule($1), (SELECT 1) x', [JOB])))).toEqual(['42501', ALONE]);
    expect(await refusal(tx(db, 'poly_app', (q) => q(CALL, [JOB])))).toEqual(['42501', 'permission denied for function job_schedule']);
  });
  it('it needs no marker: it runs before any identity exists, and writes nothing  [red if: it requires or writes a marker]', async () => {
    isolated();
    const r = await asWorker(db, async (q) => { await q(CALL, [JOB]); return (await q('SELECT count(*) AS n FROM app.tx_identity')).rows[0].n; });
    expect(Number(r)).toBe(0);
  });
});

describe('mint_job_grant (K33, RC13) as poly_app through a real session', () => {
  it('poly_worker cannot call it: 42501 "permission denied for function mint_job_grant"; poly_app can see the function and the owner is poly_authz [red if: EXECUTE is wider]', async () => {
    expect(await refusal(asWorker(db, (q) => q('SELECT app.mint_job_grant($1, $2, $3, $4, $5, $6)', ['00000000-0000-4000-8000-000000000001', Buffer.alloc(32), Buffer.alloc(1), Buffer.alloc(1), 'k1', 1]))))
      .toEqual(['42501', 'permission denied for function mint_job_grant']);
    expect(must(`SELECT pg_get_userbyid(proowner), prosecdef, (proconfig = ARRAY['search_path=""']) FROM pg_proc WHERE proname = 'mint_job_grant' AND pronamespace = 'app'::regnamespace`, db).rows).toEqual([['poly_authz', 't', 't']]);
  });
  it('the grant row is not writable directly by poly_app or poly_worker: INSERT is 42501 "permission denied for table job_grant" [red if: a login role holds a privilege on the table]', async () => {
    for (const role of ['poly_app', 'poly_worker']) {
      const r = await refusal(tx(db, role, (q) => q(`INSERT INTO app.job_grant (connection_id, entity_id, jobs, grant_hash, enc, ciphertext, key_id, alg_version) VALUES ($1, $2, '{import_poll}', $3, $4, $5, 'k1', 1)`,
        ['00000000-0000-4000-8000-000000000001', E, Buffer.alloc(32), Buffer.alloc(1), Buffer.alloc(1)])));
      expect(r, role).toEqual(['42501', 'permission denied for table job_grant']);
    }
  });
});

// security-review.md @ 0721b030 B1: the other rows of K33's refusal table, as poly_app through a real session (withSession), each asserting SQLSTATE and message
// beside the positive mint. The "red if" of each case is the fault it catches: the check it names removed from app.mint_job_grant (0038:246-276).
describe('B1: mint_job_grant refusals, each alone, beside the positive mint (K33, RC13)', () => {
  const MINT = 'SELECT app.mint_job_grant($1, $2, $3, $4, $5, $6)';
  const GOOD = { hash: Buffer.alloc(32, 9), enc: Buffer.from([1, 2, 3]), ct: Buffer.from([4, 5, 6]), key: 'k1', alg: 1 as number };
  type Args = Partial<typeof GOOD>;
  const margs = (c: string, a: Args = {}) => { const x = { ...GOOD, ...a }; return [c, x.hash, x.enc, x.ct, x.key, x.alg]; };
  const NEWCONN = `INSERT INTO public.provider_connection (entity_id, provider, source_type) VALUES ($1, 'fake', 'aggregator') RETURNING id`;
  const MINT_REFUSED = ['42501', 'job grant mint refused'] as const;
  const wq = (t: any, text: string, v: unknown[] = []) => f.q(t, text, v);
  /** The user's session (fresh step-up unless `fresh` is false), a connection inserted in the SAME transaction under it, then the mint with `a`. */
  async function mintAs(uid: string, a: Args = {}, o: { fresh?: boolean; ageBeforeMint?: boolean; twice?: boolean } = {}): Promise<string> {
    const s = sessionWithHandle(db, uid, { fresh: o.fresh ?? true });
    return withSession(s.handle, async (t: any) => {
      const c = (await wq(t, NEWCONN, [E]))[0].id as string;
      if (o.ageBeforeMint) must(`UPDATE public.session SET recent_auth_at = now() - interval '1 day' WHERE id = '${s.id}'`, db);
      await wq(t, MINT, margs(c, a));
      if (o.twice) await wq(t, MINT, margs(c, a));
      return c;
    });
  }
  /** A superuser transaction with a `kind` marker for `marker`, in which `linker` links a connection under E and the mint is called: the one way to vary the linker, the role or the kind alone. */
  async function mintSuper(marker: string, linker: string, kind: string, a: Args = {}): Promise<void> {
    const c = await openSuper(db, marker, kind);
    try {
      const id = (await c.q(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ($1, 'fake', 'aggregator', $2) RETURNING id`, [E, linker]))[0].id as string;
      await c.q(MINT, margs(id, a));
    } finally { await c.end(); }
  }
  const linkerUser = (role: 'manager' | 'viewer') => {
    const n = ++seq;
    const uid = `00000000-0000-4000-8000-00000064${String(n).padStart(4, '0')}`;
    must(`INSERT INTO public."user" (id, name, email) VALUES ('${uid}', 'L${n}', 'l64-${n}@qa.test')`, db);
    enrolAgain(db, uid); // POLY-166: a linker with no MFA method is locked, which would refuse every case here for another reason
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${E}', '${uid}', '${role}')`, db);
    return uid;
  };

  it('e. the positive mint (a manager, a fresh step-up, a connection linked in the same transaction) stores a row with jobs = {import_poll}, the hash, and no jobs argument to pass [red if: the stored array is not the ruled one]', async () => {
    const c = await mintAs(linkerUser('manager'));
    expect(must(`SELECT jobs::text, encode(grant_hash, 'hex'), entity_id::text, revoked_at IS NULL FROM app.job_grant WHERE connection_id = '${c}'`, db).rows)
      .toEqual([['{import_poll}', GOOD.hash.toString('hex'), E, 't']]);
  });
  // POLY-205 §5.3, §9, KP14: after step_up_fresh() and before the INSERT, a key_id with no row or a retired row is refused 55000 "credential key not published".
  const NOT_PUBLISHED = ['55000', 'credential key not published'] as const;
  it('k. an unpublished key_id: 55000 "credential key not published", no job_grant row; the row is absent first (the fault fired); the published k1 mints beside it [red if: the published check is missing]', async () => {
    expect(keyRows(db).map((r) => r.keyId)).not.toContain('k9');
    const before = one(`SELECT count(*) FROM app.job_grant`);
    expect(await refusal(mintAs(linkerUser('manager'), { key: 'k9' }))).toEqual(NOT_PUBLISHED);
    expect(one(`SELECT count(*) FROM app.job_grant`)).toBe(before);
    await expect(mintAs(linkerUser('manager'))).resolves.toBeDefined();
  });
  it('l. a retired key_id: the same refusal; un-retired by publishing it again, it mints [red if: retired_at is not checked]', async () => {
    const kr = fakePublic();
    await publishKeys(db, ['k1', 'kr'], [K1, kr]);
    await publishKeys(db, ['k1'], [K1]); // kr is retired
    expect(keyRows(db).find((r) => r.keyId === 'kr')?.retired, 'the fault fired: kr is retired').toBe(true);
    expect(await refusal(mintAs(linkerUser('manager'), { key: 'kr' }))).toEqual(NOT_PUBLISHED);
    await publishKeys(db, ['k1', 'kr'], [K1, kr]); // returns: un-retired
    await expect(mintAs(linkerUser('manager'), { key: 'kr' })).resolves.toBeDefined();
    await publishKeys(db, ['k1'], [K1]);
  });
  it('m. the order: with a stale step-up and an unpublished key_id the answer is step_up_required, not the published refusal (the check sits after step_up_fresh) [red if: the key check runs first]', async () => {
    expect(keyRows(db).map((r) => r.keyId)).not.toContain('k9');
    expect(await refusal(mintAs(linkerUser('manager'), { key: 'k9' }, { ageBeforeMint: true }))).toEqual(['42501', 'step_up_required']);
  });
  // KP15 (security-conditions.md): the mint takes FOR SHARE on the key row, so a retirement and a mint on the same key_id wait for each other. Two sessions; the wait is read from pg_stat_activity, never slept on (the probe is in helpers/credential-keys.ts, out of C5's reach).
  const lockWaiters = () => waiters(db);
  const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); };
  it('n. (b) a retirement holding the key row makes a concurrent mint wait; after the retire commits the mint is refused 55000 and writes no job_grant row [red if: the mint takes no lock on the key row]', async () => {
    const uid = linkerUser('manager');
    const grants = one(`SELECT count(*) FROM app.job_grant`);
    let result: unknown;
    try {
      await tx(db, 'poly_worker', async (q) => {
        await q('SELECT * FROM app.publish_credential_keys($1, $2)', [[], []]); // retires k1; the transaction stays open
        const minting = mintAs(uid).then(() => 'minted', (e: unknown) => [codeOf(e), msgOf(e)]);
        await until(() => lockWaiters() > 0);
        expect(lockWaiters(), 'the fault fired: the mint waits on the retire').toBeGreaterThan(0);
        await q('COMMIT');
        result = await minting;
      });
    } finally { await publishKeys(db, ['k1'], [K1]); }
    expect(result).toEqual([...NOT_PUBLISHED]);
    expect(one(`SELECT count(*) FROM app.job_grant`)).toBe(grants);
  });
  it('o. (a) a mint holding its transaction makes a retirement wait; after the mint commits the retire flags that connection key_unavailable (flagged >= 1) [red if: the retire does not wait, or flags before the grant exists]', async () => {
    const uid = linkerUser('manager');
    const s = sessionWithHandle(db, uid, { fresh: true });
    let conn = ''; let retiring: Promise<{ flagged: number }> | undefined;
    await withSession(s.handle, async (t: any) => {
      conn = (await wq(t, NEWCONN, [E]))[0].id as string;
      await wq(t, MINT, margs(conn));
      retiring = publishKeys(db, [], []);
      await until(() => lockWaiters() > 0);
      expect(lockWaiters(), 'the fault fired: the retire waits on the open mint').toBeGreaterThan(0);
      expect(keyRows(db).find((r) => r.keyId === 'k1')?.retired, 'not retired yet').toBe(false);
    });
    try {
      const r = await retiring!;
      expect(r.flagged).toBeGreaterThanOrEqual(1);
      expect(one(`SELECT link_health FROM public.provider_connection WHERE id = '${conn}'`)).toBe('key_unavailable');
    } finally { await publishKeys(db, ['k1'], [K1]); }
  });
  it('a. called inside a larger statement: 42501 "an identity definer must be called on its own", beside the exact call [red if: the exact-call check is missing]', async () => {
    const s = sessionWithHandle(db, linkerUser('manager'), { fresh: true });
    expect(await refusal(withSession(s.handle, async (t: any) => {
      const c = (await wq(t, NEWCONN, [E]))[0].id as string;
      await wq(t, 'SELECT app.mint_job_grant($1, $2, $3, $4, $5, $6), 1', margs(c));
    }))).toEqual(['42501', ALONE]);
    await expect(mintAs(linkerUser('manager'))).resolves.toBeDefined();
  });
  it('b. a stale step-up (the connection inserted while fresh, the session then aged by the superuser): 42501 "step_up_required", beside the fresh mint [red if: step_up_fresh() is not checked in mint]', async () => {
    expect(await refusal(mintAs(linkerUser('manager'), {}, { ageBeforeMint: true }))).toEqual(['42501', 'step_up_required']);
    await expect(mintAs(linkerUser('manager'))).resolves.toBeDefined();
  });
  it('c. a connection inserted in an earlier transaction: 42501 "job grant mint refused" (the xmin check), beside the same-transaction mint [red if: the xmin term is missing]', async () => {
    const uid = linkerUser('manager');
    const earlier = seedConnection(db, E, uid);
    const s = sessionWithHandle(db, uid, { fresh: true });
    expect(await refusal(withSession(s.handle, (t: any) => wq(t, MINT, margs(earlier))))).toEqual([...MINT_REFUSED]);
    await expect(mintAs(uid)).resolves.toBeDefined();
  });
  // The linker, the role and the marker kind are varied alone in a superuser transaction (a poly_app session cannot link a connection as another user, or as a viewer, or under an auth marker).
  // The twin of each is the same call with the one term made right: it gets past the precondition and stops at step_up_required (a superuser marker has no session).
  it('c. another user\'s connection (linked_by_user_id is not the marker user): 42501 "job grant mint refused"; the same call with the marker user as linker passes the precondition [red if: the linker term is missing]', async () => {
    const m1 = linkerUser('manager'); const m2 = linkerUser('manager');
    await expect(mintSuper(m2, m1, 'session')).rejects.toMatchObject({ code: '42501', message: 'job grant mint refused' });
    await expect(mintSuper(m2, m2, 'session')).rejects.toMatchObject({ code: '42501', message: 'step_up_required' });
  });
  it('c. a viewer as linker: 42501 "job grant mint refused"; a manager passes the precondition [red if: has_role(manager) is not checked]', async () => {
    const v = linkerUser('viewer'); const m = linkerUser('manager');
    await expect(mintSuper(v, v, 'session')).rejects.toMatchObject({ code: '42501', message: 'job grant mint refused' });
    await expect(mintSuper(m, m, 'session')).rejects.toMatchObject({ code: '42501', message: 'step_up_required' });
  });
  it('c. a non-session marker (auth): 42501 "job grant mint refused"; the session kind passes the precondition [red if: the marker kind is not checked]', async () => {
    const m = linkerUser('manager');
    await expect(mintSuper(m, m, 'auth')).rejects.toMatchObject({ code: '42501', message: 'job grant mint refused' });
    await expect(mintSuper(m, m, 'session')).rejects.toMatchObject({ code: '42501', message: 'step_up_required' });
  });
  it.each([
    ['p_hash of 31 bytes', { hash: Buffer.alloc(31, 9) }],
    ['an empty p_enc', { enc: Buffer.alloc(0) }],
    ['an empty p_ciphertext', { ct: Buffer.alloc(0) }],
    ["p_key_id 'K1'", { key: 'K1' }],
    ['p_alg_version 2', { alg: 2 }],
  ] as const)('c. %s: 42501 "job grant mint refused" with every other argument right, beside the right call [red if: that argument is not checked]', async (_n, bad) => {
    expect(await refusal(mintAs(linkerUser('manager'), bad as Args))).toEqual([...MINT_REFUSED]);
    await expect(mintAs(linkerUser('manager'))).resolves.toBeDefined();
  });
  it('d. a second mint for the same connection: 23505 duplicate key value violates unique constraint "job_grant_pkey" [red if: the table lets a second grant in for one connection]', async () => {
    expect(await refusal(mintAs(linkerUser('manager'), {}, { twice: true }))).toEqual(['23505', 'duplicate key value violates unique constraint "job_grant_pkey"']);
  });
});

describe('K11: the server never logs bind parameters (RC6)', () => {
  it('as poly_worker: log_statement is none or ddl; log_parameter_max_length_on_error is 0; log_min_duration_statement is -1 or log_parameter_max_length is 0 [red if: a config change would write the grant to the server log]', async () => {
    const s = await asWorker(db, async (q) => Object.fromEntries((await q(`SELECT name, setting FROM pg_settings WHERE name IN ('log_statement', 'log_parameter_max_length_on_error', 'log_min_duration_statement', 'log_parameter_max_length')`)).rows.map((r: any) => [r.name, r.setting])));
    expect(['none', 'ddl'], `log_statement=${s.log_statement}`).toContain(s.log_statement);
    expect(s.log_parameter_max_length_on_error).toBe('0');
    expect(s.log_min_duration_statement === '-1' || s.log_parameter_max_length === '0', `duration ${s.log_min_duration_statement}, param length ${s.log_parameter_max_length}`).toBe(true);
    // positive control: the four settings were all read
    expect(Object.keys(s).sort()).toEqual(['log_min_duration_statement', 'log_parameter_max_length', 'log_parameter_max_length_on_error', 'log_statement']);
  });
});

describe('K12: the marker table carries the scope under CHECKs', () => {
  const tryIt = (kind: string, e: string | null, c: string | null) => psql(`BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind, job_entity_id, job_connection_id)
    VALUES (pg_current_xact_id(), '${M}', NULL, '${kind}', ${e ? `'${e}'` : 'NULL'}, ${c ? `'${c}'` : 'NULL'}); ROLLBACK;`, db);
  it('a system kind needs job_entity_id; a non-system kind may carry neither it nor a connection; import_poll needs a connection; each refusal is 23514 beside an accepted row [red if: a CHECK is missing]', () => {
    const ok = tryIt('system:import_poll', E, C);
    expect(ok.ok, ok.err).toBe(true);
    for (const [kind, e, c, why] of [['system:import_poll', null, null, 'system kind without an entity'], ['system:import_poll', E, null, 'import_poll without a connection'], ['session', E, null, 'session with an entity'], ['session', null, C, 'session with a connection']] as const) {
      const r = tryIt(kind, e, c);
      expect(r.sqlstate, `${why}: ${r.err}`).toBe('23514');
    }
  });
});

void seedAccount; void ID;
