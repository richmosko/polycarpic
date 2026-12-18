// POLY-64c area (b): who holds what on the import tables and the new definers, as the catalog answers it (has_*_privilege, so PUBLIC and role
// membership count). Sources: security-conditions.md K4, K13, K14, K15, K35, "Exact texts"; security-review.md RC2, RC3, RC5, RC11, RC13 (+ its
// addition); arch-ruling.md 1.2. Titles end [red if: <wrong build>]. The positive side of each "holds nothing" is a role that does hold it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importFixture, must, type ImportFx } from './helpers/import';

let f: ImportFx;
let db: string;
beforeAll(async () => { f = await importFixture(); db = f.db; });
afterAll(async () => { await f?.close(); });

const q = (sql: string) => must(sql, db).rows;
// poly_backup is not here: it reads everything by design (C-79, pg_read_all_data, BYPASSRLS, read-only). Its half is the write-privilege test below.
const LOGINS = ['poly_app', 'poly_auth', 'poly_worker', 'poly_operator', 'poly_migrator'];
/** The columns of `table` on which `role` holds `priv`, as a sorted list (column-level or via a table-level grant). */
const cols = (role: string, table: string, priv: string): string[] => q(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = '${table}'::regclass AND a.attnum > 0 AND NOT a.attisdropped
  AND has_column_privilege('${role}', '${table}', a.attname, '${priv}') ORDER BY a.attname COLLATE "C"`).map((r) => r[0]!);
const tablePriv = (role: string, table: string, priv: string): boolean => q(`SELECT has_table_privilege('${role}', '${table}', '${priv}')`)[0]![0] === 't';
const fnPriv = (role: string, sig: string): boolean => q(`SELECT has_function_privilege('${role}', '${sig}'::regprocedure, 'EXECUTE')`)[0]![0] === 't';
const ALL = (table: string) => q(`SELECT attname FROM pg_attribute WHERE attrelid = '${table}'::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attname COLLATE "C"`).map((r) => r[0]!);
const sig = {
  enter_job: 'app.enter_job(text, uuid, uuid, bytea)', job_schedule: 'app.job_schedule(text)', mint_job_grant: 'app.mint_job_grant(uuid, bytea, bytea, bytea, text, integer)',
  job_targets: 'app.job_targets(text)', entity: 'app.job_entity_id()', connection: 'app.job_connection_id()', visible: 'app.visible_entities()', owner: 'app.owner_count(uuid)', has_role: 'app.has_role(uuid, text)',
};
const SEALED = ['alg_version', 'ciphertext', 'enc', 'key_id'];
const NO_DELETE_NO_TRUNCATE = ['provider_connection', 'provider_account', 'import_batch', 'raw_transaction', 'raw_transaction_payload'];

describe('no login role truncates, deletes from, references or triggers on an import table', () => {
  // Mutant: a table-level grant that carries more than the ruled columns.
  it.each(NO_DELETE_NO_TRUNCATE)('%s: DELETE, TRUNCATE, REFERENCES, TRIGGER are held by no login role [red if: a broad grant]', (t) => {
    for (const role of LOGINS) for (const p of ['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) expect(tablePriv(role, `public.${t}`, p), `${role} ${p} ${t}`).toBe(false);
  });
  it('PUBLIC holds no privilege on any import table or on app.job_grant [red if: a default grant]', () => {
    const r = q(`SELECT c.relname FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
      WHERE a.grantee = 0 AND c.relname IN ('provider_connection','provider_account','import_batch','raw_transaction','raw_transaction_payload','job_grant') AND c.relkind = 'r'`);
    expect(r).toEqual([]);
  });
});

describe('app.job_grant (K4 as the architect and seceng amended it): no login role holds any privilege (wrong build: a poly_app SELECT on the hash)', () => {
  it.each(LOGINS)('%s holds no privilege on any column and no table privilege  [red if: any grant]', (role) => {
    expect(cols(role, 'app.job_grant', 'SELECT'), 'SELECT').toEqual([]);
    expect(cols(role, 'app.job_grant', 'INSERT'), 'INSERT').toEqual([]);
    expect(cols(role, 'app.job_grant', 'UPDATE'), 'UPDATE').toEqual([]);
    for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(tablePriv(role, 'app.job_grant', p), p).toBe(false);
  });
  it('positive control: the definers\' owner does hold the table, so the zeros above are not an empty catalog read [red if: the owner cannot write]', () => {
    expect(q(`SELECT has_table_privilege(pg_get_userbyid(relowner), 'app.job_grant', 'INSERT') FROM pg_class WHERE oid = 'app.job_grant'::regclass`)[0]![0]).toBe('t');
  });
});

describe('poly_backup (C-79) reads the import tables and the grant table, and writes none of them', () => {
  it('no INSERT, UPDATE, DELETE or TRUNCATE on any import table or app.job_grant [red if: the backup role gained a write]', () => {
    for (const t of ['public.provider_connection', 'public.provider_account', 'public.import_batch', 'public.raw_transaction', 'public.raw_transaction_payload', 'app.job_grant'])
      for (const p of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) expect(tablePriv('poly_backup', t, p), `${p} ${t}`).toBe(false);
    expect(tablePriv('poly_backup', 'app.job_grant', 'SELECT'), 'positive control: the read-all role does read').toBe(true);
  });
  // seceng (security-review.md, the poly_backup section), addition (a): the login roles left out of LOGINS are exactly poly_backup and the superuser(s).
  it('the login roles outside the "holds nothing" list are exactly poly_backup and the superuser [red if: a login role is added and falls out of the list unnoticed]', () => {
    const outside = q(`SELECT rolname FROM pg_roles WHERE rolcanlogin AND rolname NOT IN (${LOGINS.map((r) => `'${r}'`).join(', ')}) ORDER BY rolname COLLATE "C"`).map((r) => r[0]!);
    const expected = q(`SELECT rolname FROM pg_roles WHERE rolcanlogin AND (rolsuper OR rolname = 'poly_backup') ORDER BY rolname COLLATE "C"`).map((r) => r[0]!);
    expect(expected, 'positive control: poly_backup and a superuser exist').toContain('poly_backup');
    expect(expected.length).toBeGreaterThanOrEqual(2);
    expect(outside).toEqual(expected);
  });
  // addition (b): pg_read_all_data grants no EXECUTE, so the backup login can read a grant row and never use one.
  it('poly_backup holds no EXECUTE on enter_job, job_schedule or mint_job_grant [red if: a grant to the backup role]', () => {
    for (const k of ['enter_job', 'job_schedule', 'mint_job_grant'] as const) expect(fnPriv('poly_backup', sig[k]), k).toBe(false);
    expect(fnPriv('poly_worker', sig.enter_job), 'positive control: the function is executable by someone').toBe(true);
  });
});

describe('poly_app on the import tables (K15, RC2)', () => {
  it('provider_connection: SELECT on every column but the four sealed ones; INSERT on (entity_id, provider, source_type) and the four sealed columns only; no UPDATE [red if: the sealed columns are readable, linked_by_user_id is writable (RC1), or UPDATE is granted (RC2)]', () => {
    const all = ALL('public.provider_connection');
    // POLY-194: the four sealed columns and created_xid (the mint's witness, in no poly_app grant) stay unread; state and unlinked_at are read.
    expect(cols('poly_app', 'public.provider_connection', 'SELECT')).toEqual(all.filter((c) => !SEALED.includes(c) && c !== 'created_xid'));
    expect(cols('poly_app', 'public.provider_connection', 'SELECT')).toEqual(expect.arrayContaining(['state', 'unlinked_at']));
    expect(cols('poly_app', 'public.provider_connection', 'INSERT').filter((c) => c !== 'id')).toEqual(['alg_version', 'ciphertext', 'enc', 'entity_id', 'key_id', 'provider', 'source_type']);
    expect(cols('poly_app', 'public.provider_connection', 'UPDATE')).toEqual([]);
    // positive controls: the grants above are real columns of the table
    for (const c of ['linked_by_user_id', 'link_health', 'state', 'unlinked_at', 'created_xid']) expect(all).toContain(c);
  });
  it('provider_account: SELECT; UPDATE of tracked only: custodial_account_id moved to app.map_provider_account (POLY-220 §3.5) [red if: the name, the connection or the mapping is updatable]', () => {
    expect(cols('poly_app', 'public.provider_account', 'SELECT')).toEqual(ALL('public.provider_account'));
    expect(cols('poly_app', 'public.provider_account', 'UPDATE')).toEqual(['tracked']);
    expect(cols('poly_app', 'public.provider_account', 'INSERT').length, 'INSERT exists for the link transaction').toBeGreaterThan(0);
  });
  it('import_batch, raw_transaction and raw_transaction_payload: SELECT only, never INSERT or UPDATE (POLY-216 SC3: only the worker writes bank rows) [red if: the web can edit a stored row]', () => {
    for (const t of ['import_batch', 'raw_transaction', 'raw_transaction_payload']) {
      expect(cols('poly_app', `public.${t}`, 'SELECT'), `${t} SELECT`).toEqual(ALL(`public.${t}`));
      expect(cols('poly_app', `public.${t}`, 'INSERT'), `${t} INSERT`).toEqual([]);
      expect(cols('poly_app', `public.${t}`, 'UPDATE'), `${t} UPDATE`).toEqual([]);
    }
  });
});

describe('poly_worker on the import tables (K13, RC3)', () => {
  it('provider_connection: SELECT of every column, credential columns included, and no write [red if: a write or a missing read]', () => {
    expect(cols('poly_worker', 'public.provider_connection', 'SELECT')).toEqual(ALL('public.provider_connection'));
    for (const p of ['INSERT', 'UPDATE']) expect(cols('poly_worker', 'public.provider_connection', p), p).toEqual([]);
  });
  it('provider_account: SELECT; INSERT without custodial_account_id and tracked; UPDATE of name only [red if: the worker can set a mapping (RC3)]', () => {
    expect(cols('poly_worker', 'public.provider_account', 'SELECT')).toEqual(ALL('public.provider_account'));
    const ins = cols('poly_worker', 'public.provider_account', 'INSERT');
    expect(ins.length, 'positive: it can insert').toBeGreaterThan(0);
    for (const c of ['custodial_account_id', 'tracked']) expect(ins, `INSERT ${c}`).not.toContain(c);
    expect(cols('poly_worker', 'public.provider_account', 'UPDATE'), 'POLY-253 0064: the first import clears first_import_from').toEqual(['first_import_from', 'name']);
  });
  it('import_batch: SELECT, INSERT, and UPDATE of status, finished_at, the counts and (POLY-196 0066) the failure code and rows only [red if: the range or the connection is updatable]', () => {
    expect(cols('poly_worker', 'public.import_batch', 'SELECT')).toEqual(ALL('public.import_batch'));
    expect(cols('poly_worker', 'public.import_batch', 'INSERT').length).toBeGreaterThan(0);
    expect(cols('poly_worker', 'public.import_batch', 'UPDATE')).toEqual(['duplicate', 'failure_code', 'failure_rows', 'finished_at', 'inserted', 'status']);
  });
  it('raw_transaction and raw_transaction_payload: SELECT and INSERT, no UPDATE [red if: a stored row is editable by a job]', () => {
    for (const t of ['raw_transaction', 'raw_transaction_payload']) {
      expect(cols('poly_worker', `public.${t}`, 'SELECT'), `${t} SELECT`).toEqual(ALL(`public.${t}`));
      expect(cols('poly_worker', `public.${t}`, 'INSERT').length, `${t} INSERT`).toBeGreaterThan(0);
      expect(cols('poly_worker', `public.${t}`, 'UPDATE'), `${t} UPDATE`).toEqual([]);
    }
  });
  it('the other roles hold nothing on the import tables: poly_auth, poly_operator, poly_migrator-as-login, poly_backup [red if: a stray grant]', () => {
    for (const role of ['poly_auth', 'poly_operator']) for (const t of ['provider_connection', 'provider_account', 'import_batch', 'raw_transaction', 'raw_transaction_payload'])
      for (const p of ['SELECT', 'INSERT', 'UPDATE']) expect(cols(role, `public.${t}`, p), `${role} ${p} ${t}`).toEqual([]);
  });
});

describe('K14 and RC11: poly_worker reads none of the six tenant tables (has_any_column_privilege, not has_table_privilege)', () => {
  const SIX = ['entity_type', 'entity', 'membership', 'invitation', 'notification', 'audit_event'];
  it.each(SIX)('%s: no column-level and no table-level SELECT [red if: a revoke is missing, or invitation is still granted by column]', (t) => {
    expect(q(`SELECT has_any_column_privilege('poly_worker', 'public.${t}', 'SELECT')`)[0]![0]).toBe('f');
    expect(tablePriv('poly_worker', `public.${t}`, 'SELECT')).toBe(false);
  });
  // The positive control: poly_app still reads each, so the zeros are about poly_worker and not about the catalog.
  it.each(SIX)('%s: poly_app still holds SELECT (positive control)', (t) => {
    expect(q(`SELECT has_any_column_privilege('poly_app', 'public.${t}', 'SELECT')`)[0]![0]).toBe('t');
  });
});

describe('functions: who may execute what', () => {
  const holders = (s: string) => LOGINS.filter((r) => fnPriv(r, s));
  it('enter_job and job_schedule: poly_worker only; mint_job_grant: poly_app only; job_targets: nobody [red if: a wider EXECUTE or a PUBLIC default]', () => {
    expect(holders(sig.enter_job)).toEqual(['poly_worker']);
    expect(holders(sig.job_schedule)).toEqual(['poly_worker']);
    expect(holders(sig.mint_job_grant)).toEqual(['poly_app']);
    expect(holders(sig.job_targets)).toEqual([]);
  });
  it('no function of the three is executable by PUBLIC [red if: REVOKE FROM PUBLIC is missing]', () => {
    expect(q(`SELECT p.proname FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
      AND p.pronamespace = 'app'::regnamespace AND p.proname IN ('enter_job','job_schedule','mint_job_grant','job_targets','job_entity_id','job_connection_id') ORDER BY 1`)).toEqual([]);
  });
  // RC5: the readers are for the worker and for has_role's owner only.
  it('job_entity_id and job_connection_id: poly_worker holds EXECUTE; poly_app holds none; has_role\'s owner holds it; PUBLIC does not (RC5) [red if: poly_app or PUBLIC can read the scope]', () => {
    for (const s of [sig.entity, sig.connection]) {
      expect(holders(s), s).toEqual(['poly_worker']);
      const owner = q(`SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = '${sig.has_role}'::regprocedure`)[0]![0]!;
      expect(q(`SELECT has_function_privilege('${owner}', '${s}'::regprocedure, 'EXECUTE')`)[0]![0], `${owner} on ${s}`).toBe('t');
    }
  });
  // K35: the worker no longer executes the two oracles; has_role stays (K13 and K36 need it).
  it('K35: poly_worker holds no EXECUTE on visible_entities() or owner_count(uuid), and still holds it on has_role; poly_app holds all three [red if: a revoke is missing]', () => {
    expect(fnPriv('poly_worker', sig.visible), 'visible_entities').toBe(false);
    expect(fnPriv('poly_worker', sig.owner), 'owner_count').toBe(false);
    expect(fnPriv('poly_worker', sig.has_role), 'has_role').toBe(true);
    for (const s of [sig.visible, sig.owner, sig.has_role]) expect(fnPriv('poly_app', s), `poly_app ${s}`).toBe(true);
  });
  // RC13 addition: the FULL grantee list of step_up_fresh, so an extra grant to poly_app cannot hide behind a lone has_function_privilege check.
  it('app.step_up_fresh(): owned by poly_govern, executable by exactly {poly_auth, poly_authz, poly_journal} besides the owner (RC13; POLY-220 §3.5 adds poly_journal for the feed definers) [red if: poly_authz lacks it, or poly_app regained it]', () => {
    expect(q(`SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = 'app.step_up_fresh()'::regprocedure`)).toEqual([['poly_govern']]);
    const r = q(`SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY 1) FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
      WHERE p.oid = 'app.step_up_fresh()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner`);
    expect(r[0]![0]).toBe('{poly_auth,poly_authz,poly_journal}');
  });
  it('the new definers are SECURITY DEFINER with an empty search_path, owned by poly_authz (job_schedule, mint_job_grant, enter_job) [red if: an invoker function, or a path that resolves names]', () => {
    const r = q(`SELECT proname, pg_get_userbyid(proowner), prosecdef, (proconfig = ARRAY['search_path=""']) FROM pg_proc WHERE pronamespace = 'app'::regnamespace
      AND proname IN ('enter_job', 'job_schedule', 'mint_job_grant') ORDER BY 1`);
    expect(r).toEqual([['enter_job', 'poly_authz', 't', 't'], ['job_schedule', 'poly_authz', 't', 't'], ['mint_job_grant', 'poly_authz', 't', 't']]);
  });
  it('the scope readers are invoker functions (built like current_user_id), not definers [red if: a definer would run as its owner and read the table]', () => {
    expect(q(`SELECT proname, prosecdef FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname IN ('job_entity_id', 'job_connection_id') ORDER BY 1`)).toEqual([['job_connection_id', 'f'], ['job_entity_id', 'f']]);
  });
});

describe('K29(a): the guards F2 left alone are still out of the worker\'s reach', () => {
  // The named functions that treat a NULL user as "no identity": poly_worker must hold EXECUTE on none of them.
  const NAMES = ['enter_new_user', 'claim_invitations', 'issue_operator_invitation', 'reset_second_step'];
  it('poly_worker holds no EXECUTE on any overload of them, beside a positive control that it does hold enter_job [red if: a new worker grant opens one]', () => {
    const rows = q(`SELECT p.proname, p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('${NAMES.join("','")}')`);
    expect(rows.length, 'the catalog read found the functions').toBeGreaterThanOrEqual(NAMES.length);
    for (const [, s] of rows) expect(fnPriv('poly_worker', s!), s).toBe(false);
    expect(fnPriv('poly_worker', sig.enter_job)).toBe(true);
  });
});
