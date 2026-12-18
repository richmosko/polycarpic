// POLY-194f: app.connection_request, the revoke queue (ruling.md e4b0cf99 §1.1, §1.2, §7 T12) and the grants the unlink adds (§1.2, N14, N15).
// Titles end [red if: <wrong build>]. Red today: the table's RLS, grants and triggers are not built to the ruling, or the definers do not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importFixture, must, type ImportFx } from './helpers/import';
import { failOf, openSuper } from './helpers/ledger';

let f: ImportFx;
let db: string;
beforeAll(async () => { f = await importFixture(); db = f.db; });
afterAll(async () => { await f?.close(); });
const q = (sql: string) => must(sql, db).rows;
const LOGINS = ['poly_app', 'poly_auth', 'poly_worker', 'poly_operator', 'poly_migrator'];
const T = 'app.connection_request';
const cols = (role: string, table: string, priv: string): string[] => q(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = '${table}'::regclass AND a.attnum > 0 AND NOT a.attisdropped
  AND has_column_privilege('${role}', '${table}', a.attname, '${priv}') ORDER BY a.attname COLLATE "C"`).map((r) => r[0]!);
const tablePriv = (role: string, table: string, priv: string): boolean => q(`SELECT has_table_privilege('${role}', '${table}', '${priv}')`)[0]![0] === 't';

describe('T12: app.connection_request', () => {
  it('no login role holds any privilege on app.connection_request, table or column, except POLY-204 G5: poly_app SELECT on five columns; PUBLIC holds none; the definers\' owner does (so the zeros are not an empty read) [red if: another grant to a login role or PUBLIC]', () => {
    for (const r of LOGINS) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) expect(tablePriv(r, T, p), `${r} ${p}`).toBe(false);
      expect(cols(r, T, 'SELECT'), `${r} column SELECT`).toEqual(r === 'poly_app' ? ['connection_id', 'done_at', 'entity_id', 'kind', 'requested_at'] : []);
      for (const p of ['INSERT', 'UPDATE']) expect(cols(r, T, p), `${r} column ${p}`).toEqual([]);
    }
    expect(q(`SELECT c.relname FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE a.grantee = 0 AND c.oid = '${T}'::regclass`)).toEqual([]);
    expect(tablePriv('poly_authz', T, 'SELECT') && tablePriv('poly_authz', T, 'INSERT'), 'positive control: poly_authz holds the table').toBe(true);
    expect(cols('poly_authz', T, 'UPDATE')).toEqual(['done_at', 'requested_at', 'requested_by_user_id']);
    expect(tablePriv('poly_authz', T, 'DELETE'), 'no DELETE for the definers either').toBe(false);
  });
  it('row-level security is enabled and forced [red if: RLS is off or not forced]', () => {
    expect(q(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = '${T}'::regclass`)).toEqual([['t', 't']]);
    // POLY-204 G5 / SC1: one SELECT policy for poly_app, has_role(entity_id, 'viewer'); every other policy is poly_authz's.
    expect(q(`SELECT roles::text, cmd, qual FROM pg_policies WHERE schemaname = 'app' AND tablename = 'connection_request' AND NOT ('poly_authz' = ANY(roles))`))
      .toEqual([['{poly_app}', 'SELECT', "app.has_role(entity_id, 'viewer'::text)"]]);
  });
  it('TRUNCATE is refused 42501 or by the guard, even for the owner: connection_request_91_no_truncate is ENABLE ALWAYS [red if: the trigger is missing or not ALWAYS]', async () => {
    expect(q(`SELECT tgenabled FROM pg_trigger WHERE tgrelid = '${T}'::regclass AND tgname = 'connection_request_91_no_truncate'`)).toEqual([['A']]);
    const c = await openSuper(db, null, null);
    try { expect(await failOf(c.q(`TRUNCATE ${T}`))).toMatchObject({ code: expect.stringMatching(/^(42501|P0001)$/) }); } finally { await c.end(); }
  });
  it('the shape: kind CHECK (revoke, sync), one open request per connection and kind, both foreign keys NO ACTION [red if: a constraint is missing or loosened]', async () => {
    expect(q(`SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = '${T}'::regclass AND contype IN ('c', 'f') ORDER BY conname COLLATE "C"`).map((r) => r[0]))
      .toEqual(['connection_request_connection_fk', 'connection_request_kind_check', 'connection_request_requested_by_fkey']);
    expect(q(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'connection_request_kind_check'`)[0]![0]).toMatch(/revoke.*sync|sync.*revoke/);
    expect(q(`SELECT indexdef FROM pg_indexes WHERE schemaname = 'app' AND indexname = 'connection_request_open_key'`)[0]![0]).toMatch(/UNIQUE.*\(connection_id, kind\).*done_at IS NULL/);
    expect(q(`SELECT confdeltype FROM pg_constraint WHERE conrelid = '${T}'::regclass AND contype = 'f' ORDER BY conname COLLATE "C"`).map((r) => r[0])).toEqual(['a', 'a']);
  });
});

describe('the grants and definers the unlink adds (ruling 1.2, 1.3; definers.json; N4, N14, N15)', () => {
  it('poly_app: SELECT gains state and unlinked_at and never the sealed four or created_xid; still no UPDATE or DELETE [red if: a sealed column or created_xid is readable]', () => {
    const sel = cols('poly_app', 'public.provider_connection', 'SELECT');
    expect(sel).toEqual(expect.arrayContaining(['state', 'unlinked_at']));
    for (const c of ['enc', 'ciphertext', 'key_id', 'alg_version', 'created_xid']) expect(sel, c).not.toContain(c);
    expect(cols('poly_app', 'public.provider_connection', 'UPDATE')).toEqual([]);
    expect(tablePriv('poly_app', 'public.provider_connection', 'DELETE')).toBe(false);
  });
  it('poly_authz on app.job_grant: UPDATE on jobs alone and DELETE; nothing for any login role [red if: the UPDATE reaches the hash or the sealed columns]', () => {
    expect(cols('poly_authz', 'app.job_grant', 'UPDATE')).toEqual(['jobs']);
    expect(tablePriv('poly_authz', 'app.job_grant', 'DELETE')).toBe(true);
    for (const r of LOGINS) expect(tablePriv(r, 'app.job_grant', 'DELETE'), r).toBe(false);
  });
  it('unlink_connection: poly_app only, owner poly_authz, SECURITY DEFINER, empty search_path; finish_unlink: poly_worker only; audit_connection_state: nobody [red if: a wider EXECUTE or an invoker function]', () => {
    const fn = (sig: string) => q(`SELECT pg_get_userbyid(p.proowner), p.prosecdef, p.proconfig = ARRAY['search_path=""'],
      (SELECT string_agg(r.rolname, ',' ORDER BY r.rolname) FROM pg_roles r WHERE r.rolcanlogin AND NOT r.rolsuper AND has_function_privilege(r.oid, p.oid, 'EXECUTE'))
      FROM pg_proc p WHERE p.oid = '${sig}'::regprocedure`)[0]!;
    expect(fn('app.unlink_connection(uuid, uuid)')).toEqual(['poly_authz', 't', 't', 'poly_app']);
    expect(fn('app.finish_unlink()')).toEqual(['poly_authz', 't', 't', 'poly_worker']);
    expect(fn('app.audit_connection_state()').slice(0, 3)).toEqual(['poly_govern', 't', 't']);
    expect(fn('app.audit_connection_state()')[3], 'no login role holds EXECUTE').toBe('');
  });
  it('the triggers: provider_connection_40_state (BEFORE UPDATE OF state), provider_connection_51_audit_state (AFTER UPDATE OF state) and connection_request_50_audit are ENABLE ALWAYS [red if: a trigger is missing or not ALWAYS]', () => {
    for (const [t, n] of [['public.provider_connection', 'provider_connection_40_state'], ['public.provider_connection', 'provider_connection_51_audit_state'], [T, 'connection_request_50_audit']])
      expect(q(`SELECT tgenabled FROM pg_trigger WHERE tgrelid = '${t}'::regclass AND tgname = '${n}'`), n).toEqual([['A']]);
  });
  it('tx_identity_connection_revoke_check: a system:connection_revoke marker without a connection is refused 23514 [red if: the CHECK is missing]', async () => {
    const c = await openSuper(db, null, null);
    try {
      expect(await failOf(c.q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind, job_entity_id, job_connection_id) VALUES (pg_current_xact_id(), (SELECT id FROM public."user" LIMIT 1), NULL, 'system:connection_revoke', NULL, NULL)`)))
        .toMatchObject({ code: '23514', constraint: 'tx_identity_connection_revoke_check' });
    } finally { await c.end(); }
  });
});
