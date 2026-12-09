// POLY-194f seam slice: ruling.md §1.1-1.3 and §7 T1, T2, T15 (security-conditions N12-N14, N26). Titles end [red if: <wrong build>].
// created_xid is the one mint witness: xmin moves on every UPDATE of the row, created_xid never does.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './helpers/pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakePublic, publishKey } from './helpers/credential-keys';
import { ID, importFixture, must, seedConnection, type ImportFx } from './helpers/import';
import { failOf, openSuper } from './helpers/ledger';
import { enrolAgain } from './helpers/locked';
import { sessionWithHandle } from './helpers/handle';

let f: ImportFx;
let db: string;
let E: string;
let withSession: (handle: string, fn: (tx: any) => Promise<any>) => Promise<any>;
const q = (sql: string) => must(sql, db).rows;

beforeAll(async () => {
  f = await importFixture();
  db = f.db;
  ({ withSession } = (await import('../../packages/db/src/index.ts')) as any);
  E = f.S.entity;
  await publishKey(db, 'k1', fakePublic()); // POLY-205: mint_job_grant refuses an unpublished key_id
});
afterAll(async () => { await f?.close(); });

let seq = 0;
function manager(): string {
  const n = ++seq;
  const uid = `00000000-0000-4000-8000-00000194${String(n).padStart(4, '0')}`;
  must(`INSERT INTO public."user" (id, name, email) VALUES ('${uid}', 'X${n}', 'x194-${n}@qa.test')`, db);
  enrolAgain(db, uid);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${E}', '${uid}', 'manager')`, db);
  return uid;
}
const MINT = 'SELECT app.mint_job_grant($1, $2, $3, $4, $5, $6)';
const margs = (c: string) => [c, Buffer.alloc(32, 9), Buffer.from([1, 2, 3]), Buffer.from([4, 5, 6]), 'k1', 1];

describe('T1: mint_job_grant reads created_xid, not xmin (ruling 1.3, N13)', () => {
  /** A marker transaction for `uid` in which the earlier-committed connection `c` is UPDATEd (its xmin becomes this transaction's) and then minted. */
  async function mintAfterTouch(uid: string, c: string) {
    const t = await openSuper(db, uid, 'session');
    try {
      await t.q(`UPDATE public.provider_connection SET link_health = link_health WHERE id = $1`, [c]);
      await t.q(MINT, margs(c));
    } finally { await t.end(); }
  }
  it('a connection from an earlier transaction, updated in the minting transaction: 42501 "job grant mint refused"; a connection created in the minting transaction passes the precondition and stops at step_up_required [red if: the check reads xmin]', async () => {
    const uid = manager();
    const earlier = seedConnection(db, E, uid);
    expect(await failOf(mintAfterTouch(uid, earlier))).toMatchObject({ code: '42501', message: 'job grant mint refused' });
    const t = await openSuper(db, uid, 'session');
    try {
      const id = (await t.q(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ($1, 'fake', 'aggregator', $2) RETURNING id`, [E, uid]))[0].id as string;
      expect(await failOf(t.q(MINT, margs(id)))).toMatchObject({ code: '42501', message: 'step_up_required' });
    } finally { await t.end(); }
  });
  it('N13 state: a connection created in this transaction but already unlinking: 42501 "job grant mint refused"; as linked it stops at step_up_required [red if: the state = linked term is missing]', async () => {
    const uid = manager();
    const run = async (state: string) => {
      const t = await openSuper(db, uid, 'session');
      try {
        const id = (await t.q(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, state) VALUES ($1, 'fake', 'aggregator', $2, '${state}') RETURNING id`, [E, uid]))[0].id as string;
        return await failOf(t.q(MINT, margs(id)));
      } finally { await t.end(); }
    };
    expect(await run('unlinking')).toMatchObject({ code: '42501', message: 'job grant mint refused' });
    expect(await run('linked')).toMatchObject({ code: '42501', message: 'step_up_required' });
  });
  it('N13 the restore case: created_xid equals this transaction but created_at is in the past: 42501 "job grant mint refused"; with created_at = now() the call stops at step_up_required [red if: the created_at term is missing]', async () => {
    const uid = manager();
    const run = async (createdAt: string) => {
      const t = await openSuper(db, uid, 'session');
      try {
        const id = (await t.q(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, created_at) VALUES ($1, 'fake', 'aggregator', $2, ${createdAt}) RETURNING id`, [E, uid]))[0].id as string;
        return await failOf(t.q(MINT, margs(id)));
      } finally { await t.end(); }
    };
    expect(await run(`now() - interval '1 day'`)).toMatchObject({ code: '42501', message: 'job grant mint refused' });
    expect(await run('now()')).toMatchObject({ code: '42501', message: 'step_up_required' });
  });
  it('the column is xid8 NOT NULL with default pg_current_xact_id(); a row keeps its created_xid through an UPDATE while xmin moves [red if: the column is missing or is a copy that is rewritten]', () => {
    expect(q(`SELECT format_type(atttypid, atttypmod), attnotnull, pg_get_expr(d.adbin, d.adrelid) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = 'public.provider_connection'::regclass AND a.attname = 'created_xid'`)).toEqual([['xid8', 't', 'pg_current_xact_id()']]);
    const c = seedConnection(db, E, manager());
    const before = q(`SELECT created_xid::text FROM public.provider_connection WHERE id = '${c}'`)[0]![0];
    must(`UPDATE public.provider_connection SET link_health = link_health WHERE id = '${c}'`, db);
    expect(q(`SELECT created_xid::text FROM public.provider_connection WHERE id = '${c}'`)[0]![0]).toBe(before);
  });
});

describe('T2: no login role writes created_xid; poly_authz holds exactly the ruled columns (ruling 1.2, N12, N14)', () => {
  it('poly_app INSERT naming created_xid: 42501 "permission denied for table provider_connection"; the same insert without it succeeds [red if: created_xid is in an INSERT grant]', async () => {
    const uid = manager();
    const s = sessionWithHandle(db, uid, { fresh: true });
    const ins = (cols: string, vals: string, args: unknown[]) => withSession(s.handle, (t: any) => f.q(t, `INSERT INTO public.provider_connection (entity_id, provider, source_type${cols}) VALUES ($1, 'fake', 'aggregator'${vals})`, [E, ...args]));
    expect(await failOf(ins(', created_xid', ', $2::text::xid8', ['1']))).toMatchObject({ code: '42501', message: 'permission denied for table provider_connection' });
    await expect(ins('', '', [])).resolves.toBeDefined();
  });
  it('no login role holds INSERT or UPDATE on created_xid [red if: any grant]', () => {
    for (const r of ['poly_app', 'poly_auth', 'poly_worker', 'poly_operator', 'poly_migrator', 'poly_authz'])
      for (const p of ['INSERT', 'UPDATE']) expect(q(`SELECT has_column_privilege('${r}', 'public.provider_connection', 'created_xid', '${p}')`)[0]![0], `${r} ${p}`).toBe('f');
  });
  it('poly_authz SELECT is exactly the ten ruled columns and UPDATE exactly the grant of 0046 plus link_health (POLY-205), over every column of the table [red if: a table-level SELECT returns, or a column falls outside the list]', () => {
    const cols = (p: string) => q(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.provider_connection'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('poly_authz', 'public.provider_connection', a.attname, '${p}') ORDER BY a.attname COLLATE "C"`).map((r) => r[0]!);
    expect(cols('SELECT')).toEqual(['created_at', 'created_xid', 'entity_id', 'id', 'link_health', 'linked_by_user_id', 'provider', 'source_type', 'state', 'unlinked_at']);
    // derived from the migration that granted them, not typed: 0046's GRANT UPDATE (...) on provider_connection to poly_authz, plus the one column 0048 adds
    const m046 = readFileSync(join(ROOT, 'packages', 'db', 'migrations', '0046_connection_unlink_rules.sql'), 'utf8');
    const held = /GRANT UPDATE \(([^)]*)\) ON public\.provider_connection TO poly_authz/.exec(m046)![1]!.split(',').map((c) => c.trim());
    expect(cols('UPDATE')).toEqual([...held, 'link_health'].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
  });
  it('poly_govern reads exactly id, entity_id and provider; poly_app never reads created_xid (the worker table-wide read is unchanged); no login role holds DELETE [red if: the audit trigger reads more, or a grant is wider]', () => {
    const cols = (r: string, p: string) => q(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.provider_connection'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('${r}', 'public.provider_connection', a.attname, '${p}') ORDER BY a.attname COLLATE "C"`).map((x) => x[0]!);
    expect(cols('poly_govern', 'SELECT')).toEqual(['entity_id', 'id', 'provider']);
    expect(cols('poly_app', 'SELECT'), 'poly_app').not.toContain('created_xid');
    for (const r of ['poly_app', 'poly_auth', 'poly_worker', 'poly_operator', 'poly_migrator', 'poly_authz', 'poly_govern'])
      expect(q(`SELECT has_table_privilege('${r}', 'public.provider_connection', 'DELETE')`)[0]![0], `${r} DELETE`).toBe('f');
  });
  it('poly_authz cannot read a sealed column: 42501 on SELECT enc [red if: a table-level SELECT returns]', async () => {
    const t = await openSuper(db, null, null);
    try {
      await t.q('SET LOCAL ROLE poly_authz');
      await expect(t.q('SELECT id, state FROM public.provider_connection LIMIT 1')).resolves.toBeDefined();
      expect(await failOf(t.q('SELECT enc FROM public.provider_connection'))).toMatchObject({ code: '42501', message: 'permission denied for table provider_connection' });
    } finally { await t.end(); }
  });
});

describe('T15: the tombstone CHECKs (ruling 1.1, N26); the one-way trigger runs first, so each case walks the allowed moves', () => {
  const sealed = `enc = '\\x01', ciphertext = '\\x02', key_id = 'k1', alg_version = 1`;
  /** A plaid connection (credentials allowed), optionally holding a credential and already unlinking. */
  const plaid = (o: { credential?: boolean; unlinking?: boolean } = {}): string => {
    const c = seedConnection(db, E, ID.manager, { provider: 'plaid' });
    if (o.credential) must(`UPDATE public.provider_connection SET ${sealed} WHERE id = '${c}'`, db);
    if (o.unlinking) must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${c}'`, db);
    return c;
  };
  async function upd(c: string, set: string) {
    const t = await openSuper(db, null, null);
    try { return await failOf(t.q(`UPDATE public.provider_connection SET ${set} WHERE id = $1`, [c])); } finally { await t.end(); }
  }
  const CHECK = { code: '23514', constraint: 'provider_connection_unlinked_check' };
  it('unlinked with a credential: 23514 provider_connection_unlinked_check; unlinked with none and unlinked_at set succeeds [red if: the enc term is missing]', async () => {
    const c = plaid({ credential: true, unlinking: true });
    expect(await upd(c, `state = 'unlinked', unlinked_at = now()`)).toMatchObject(CHECK);
    expect(await upd(c, `state = 'unlinked', unlinked_at = now(), enc = NULL, ciphertext = NULL, key_id = NULL, alg_version = NULL`)).toBeNull();
  });
  it('unlinked with unlinked_at NULL: 23514; unlinking with unlinked_at set: 23514 [red if: the (state = unlinked) = (unlinked_at IS NOT NULL) term is missing]', async () => {
    expect(await upd(plaid({ unlinking: true }), `state = 'unlinked'`)).toMatchObject(CHECK);
    expect(await upd(plaid(), `state = 'unlinking', unlinked_at = now()`)).toMatchObject(CHECK);
  });
  it('a state outside the three: 23514 provider_connection_state_check on insert (an UPDATE meets the one-way trigger first) [red if: no state CHECK]', async () => {
    const t = await openSuper(db, null, null);
    try {
      expect(await failOf(t.q(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, state) VALUES ($1, 'plaid', 'aggregator', $2, 'gone')`, [E, ID.manager])))
        .toMatchObject({ code: '23514', constraint: 'provider_connection_state_check' });
    } finally { await t.end(); }
  });
});
