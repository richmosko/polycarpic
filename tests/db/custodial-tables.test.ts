// POLY-108d slice 1: public.custodial_account (migrations 0035/0036): shape, grants, RLS cells, the mask check, delete and truncate.
// Texts and SQLSTATEs are security-conditions.md S6; each case names the mutant that must turn it red.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must, psql } from './helpers/pg';
import { ID, expectRefused, fail, ledgerFixture, runAs, scratchEntity, tombstone, type LedgerFx } from './helpers/ledger';

let f: LedgerFx;
let E: string;
let F: string; // the outsider's own Person
const T = 'public.custodial_account';
const ins = (tx: any, over: Record<string, unknown> = {}) => {
  const v: any = { entity: E, name: 'Main', inst: 'Bank Y', type: 'checking', mask: null, ...over };
  return f.q(tx, `INSERT INTO ${T} (entity_id, name, institution, account_type, number_mask) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [v.entity, v.name, v.inst, v.type, v.mask]);
};
const sup = (sql: string) => must(sql, f.db);
const seed = (name: string, entity = E): string =>
  sup(`INSERT INTO ${T} (entity_id, name, institution, account_type) VALUES ('${entity}', '${name}', 'Bank Y', 'checking') RETURNING id`).rows[0]![0]!;

beforeAll(async () => {
  f = await ledgerFixture();
  E = f.S.entity;
  F = f.S.otherEntity;
});
afterAll(async () => { await f?.close(); });

describe('the table (0035)', () => {
  // Mutant: FORCE omitted, or another owner.
  it('is owned by poly_owner with RLS enabled and forced, and PUBLIC holds nothing', () => {
    expect(sup(`SELECT pg_get_userbyid(relowner), relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = '${T}'::regclass`).rows[0]).toEqual(['poly_owner', 't', 't']);
    expect(sup(`SELECT count(*) FROM information_schema.table_privileges WHERE table_name = 'custodial_account' AND grantee = 'PUBLIC'`).rows[0]![0]).toBe('0');
  });
  // Mutant: a column dropped, a provider column added, nullability wrong, currency not defaulted.
  it('carries exactly the ruled columns (no provider, no full-number column)', () => {
    const cols = sup(`SELECT column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '') FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'custodial_account' ORDER BY column_name`).rows.map((r) => r[0]);
    expect(cols).toEqual([
      'account_type:text:NO:', 'created_at:timestamp with time zone:NO:now()', "currency:text:NO:'USD'::text", 'entity_id:uuid:NO:',
      'id:uuid:NO:gen_random_uuid()', 'institution:text:NO:', 'name:text:NO:', 'number_mask:text:YES:']);
  });
  // Mutant: a check renamed or missing (the names appear in messages).
  it('has the five named checks and the (entity_id, id) unique key', () => {
    const c = sup(`SELECT conname FROM pg_constraint WHERE conrelid = '${T}'::regclass AND contype IN ('c','u') ORDER BY 1`).rows.map((r) => r[0]);
    expect(c).toEqual(['custodial_account_account_type_check', 'custodial_account_currency_check', 'custodial_account_entity_id_id_key',
      'custodial_account_institution_check', 'custodial_account_name_check', 'custodial_account_number_mask_check']);
  });
  // Mutant: CASCADE or SET NULL on any FK touching the table (S0.3, S1.7).
  it('every FK touching it is NO ACTION; the ledger and provider-account links are MATCH SIMPLE on (entity_id, custodial_account_id)', () => {
    const r = sup(`SELECT conname, confdeltype, confupdtype, confmatchtype FROM pg_constraint
      WHERE contype = 'f' AND (conrelid = '${T}'::regclass OR confrelid = '${T}'::regclass) ORDER BY 1`).rows;
    expect(r).toEqual([['custodial_account_entity_id_entity_id_fk', 'a', 'a', 's'], ['custodial_feed_range_custodial_fk', 'a', 'a', 's'], ['ledger_account_custodial_fk', 'a', 'a', 's'], ['provider_account_custodial_fk', 'a', 'a', 's']]);
    expect(sup(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'ledger_account_custodial_fk'`).rows[0]![0])
      .toMatch(/FOREIGN KEY \(entity_id, custodial_account_id\) REFERENCES (public\.)?custodial_account\(entity_id, id\)/);
    // A key on custodial_account_id alone would pass the tuple above and let a mapping point at another entity's account (seceng, POLY-64).
    expect(sup(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'provider_account_custodial_fk'`).rows[0]![0])
      .toMatch(/FOREIGN KEY \(entity_id, custodial_account_id\) REFERENCES (public\.)?custodial_account\(entity_id, id\)/);
  });
  // Mutant: an extra grant (table-level UPDATE, DELETE, a column outside the list), or a grant to poly_worker.
  it('poly_app holds SELECT, INSERT on five columns, UPDATE on name only, no DELETE; poly_worker holds nothing', () => {
    const h = (role: string, p: string) => sup(`SELECT has_table_privilege('${role}', '${T}', '${p}')`).rows[0]![0];
    expect(h('poly_app', 'SELECT')).toBe('t');
    for (const p of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) expect(h('poly_app', p), `poly_app table-level ${p}`).toBe('f');
    const col = (p: string) => sup(`SELECT attname FROM pg_attribute WHERE attrelid = '${T}'::regclass AND attnum > 0 AND NOT attisdropped
      AND has_column_privilege('poly_app', '${T}', attname, '${p}') ORDER BY 1`).rows.map((r) => r[0]);
    expect(col('INSERT')).toEqual(['account_type', 'entity_id', 'institution', 'name', 'number_mask']);
    expect(col('UPDATE')).toEqual(['name']);
    for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) expect(h('poly_worker', p), `poly_worker ${p}`).toBe('f');
  });
  // Mutant: poly_purge gets no DELETE, or any extra.
  it('poly_purge holds SELECT and DELETE only, with both USING (true) policies', () => {
    const p = (x: string) => `has_table_privilege('poly_purge', '${T}', '${x}')`;
    expect(sup(`SELECT ${p('SELECT')}, ${p('DELETE')}, ${p('UPDATE')}, ${p('INSERT')}`).rows[0]).toEqual(['t', 't', 'f', 'f']);
    expect(sup(`SELECT policyname FROM pg_policies WHERE tablename = 'custodial_account' AND 'poly_purge' = ANY (roles) ORDER BY 1`).rows.map((r) => r[0]))
      .toEqual(['custodial_account_purge_delete', 'custodial_account_purge_select']);
  });
  // Mutant: a trigger left ordinary (O) instead of ENABLE ALWAYS, or a missing one.
  it('has the three ENABLE ALWAYS guards (statement refuse, row refuse, truncate refuse)', () => {
    expect(sup(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = '${T}'::regclass AND NOT tgisinternal ORDER BY 1`).rows)
      // POLY-110 Addendum G3: + the three write-sequence triggers (D1), each ENABLE ALWAYS
      .toEqual([['custodial_account_05_refuse', 'A'], ['custodial_account_90_append_only', 'A'], ['custodial_account_91_no_truncate', 'A'],
        ['custodial_account_95_write_seq_del', 'A'], ['custodial_account_95_write_seq_ins', 'A'], ['custodial_account_95_write_seq_upd', 'A']]);
  });
});

describe('the mask check (S2, S6 row 1)', () => {
  const MASK = 'new row for relation "custodial_account" violates check constraint "custodial_account_number_mask_check"';
  // Mutants: no check at all (a bare text column); a length <= 4 check; lower case admitted.
  it.each([['12345678901234'], ['123'], ['12345'], ['abcd'], ['12-4'], ['']])('manager inserting mask %j is refused 23514', async (m) => {
    const r = await fail(f.tenant(ID.manager, (tx) => ins(tx, { mask: m })));
    expect([r.code, r.message]).toEqual(['23514', MASK]);
  });
  it.each([['1234'], ['AB12'], ['ZZZZ'], [null]])('manager inserting mask %j is accepted (positive)', async (m) => {
    const id = (await f.tenant(ID.manager, (tx) => ins(tx, { mask: m })))[0].id;
    expect(sup(`SELECT number_mask IS NOT DISTINCT FROM ${m === null ? 'NULL::text' : `'${m}'`} FROM ${T} WHERE id = '${id}'`).rows[0]![0]).toBe('t');
  });
});

describe('RLS cells (S1)', () => {
  const RLS = 'new row violates row-level security policy for table "custodial_account"';
  const NOGRANT = 'permission denied for table custodial_account';
  it('a manager inserts and renames; an owner too (positive)', async () => {
    const id = (await f.tenant(ID.manager, (tx) => ins(tx, { name: 'M made' })))[0].id;
    await f.tenant(ID.manager, (tx) => f.q(tx, `UPDATE ${T} SET name = 'M renamed' WHERE id = $1`, [id]));
    expect(sup(`SELECT name FROM ${T} WHERE id = '${id}'`).rows[0]![0]).toBe('M renamed');
    const o = (await f.tenant(ID.owner, (tx) => ins(tx, { name: 'O made' })))[0].id;
    await f.tenant(ID.owner, (tx) => f.q(tx, `UPDATE ${T} SET name = 'O renamed' WHERE id = $1`, [o]));
    expect(sup(`SELECT name FROM ${T} WHERE id = '${o}'`).rows[0]![0]).toBe('O renamed');
  });
  // Mutant: INSERT policy at viewer, or none.
  it('a viewer and a non-member insert: 42501 with the RLS text', async () => {
    for (const who of [ID.viewer, ID.outsider]) {
      const r = await fail(f.tenant(who, (tx) => ins(tx)));
      expect([r.code, r.message], who).toEqual(['42501', RLS]);
    }
  });
  // Mutant: SELECT policy at manager+ only, or open to a member of any entity.
  it('select: a viewer sees the row, a non-member sees none', async () => {
    const id = seed('seen by viewer');
    expect((await f.tenant(ID.viewer, (tx) => f.q(tx, `SELECT id FROM ${T} WHERE id = $1`, [id]))).length).toBe(1);
    expect((await f.tenant(ID.outsider, (tx) => f.q(tx, `SELECT id FROM ${T} WHERE id = $1`, [id]))).length).toBe(0);
  });
  // Mutant: UPDATE policy at viewer. The answer is "0 rows and unchanged", never an error.
  it('update by a viewer or non-member touches 0 rows and the row is unchanged', async () => {
    const id = seed('keep me');
    for (const who of [ID.viewer, ID.outsider]) {
      const r = await f.tenant(who, (tx) => f.rawQuery(tx, `UPDATE ${T} SET name = 'hacked' WHERE id = $1`, [id]));
      expect(r.rowCount, who).toBe(0);
    }
    expect(sup(`SELECT name FROM ${T} WHERE id = '${id}'`).rows[0]![0]).toBe('keep me');
  });
  // Mutant: entity_id, id or created_at in the UPDATE grant; any DELETE or TRUNCATE grant.
  it('entity_id UPDATE, DELETE and TRUNCATE by poly_app are 42501 permission denied, for every role', async () => {
    const id = seed('no grant');
    for (const who of [ID.owner, ID.manager, ID.viewer, ID.outsider]) {
      for (const sql of [`UPDATE ${T} SET entity_id = '${F}' WHERE id = '${id}'`, `DELETE FROM ${T} WHERE id = '${id}'`, `TRUNCATE ${T}`]) {
        const r = await fail(f.tenant(who, (tx) => f.q(tx, sql)));
        expect([r.code, r.message], `${who} ${sql}`).toEqual(['42501', NOGRANT]);
      }
    }
    expect(sup(`SELECT entity_id FROM ${T} WHERE id = '${id}'`).rows[0]![0]).toBe(E);
  });
});

describe('delete and truncate below poly_app (S1.5, S6 rows 4 and 5)', () => {
  const APPEND = 'journal rows are append-only';
  // Mutant: the row trigger left ordinary, so replica mode deletes; or absent.
  it.each([['poly_owner'], [null]])('DELETE by %s is refused 42501 journal rows are append-only', (role) => {
    const id = seed(`del ${role}`);
    expectRefused(runAs(f.db, role, `DELETE FROM ${T} WHERE id = '${id}';`), '42501', APPEND, String(role));
  });
  it('DELETE by superuser in replica mode is refused as well', () => {
    const id = seed('del replica');
    expectRefused(runAs(f.db, null, `DELETE FROM ${T} WHERE id = '${id}';`, { replica: true }), '42501', APPEND, 'replica');
  });
  // Mutant: a row trigger that always allows poly_purge. The positive case beside it.
  it('poly_purge on a live entity is refused; on a tombstoned entity it deletes', async () => {
    const live = seed('purge live');
    expectRefused(runAs(f.db, 'poly_purge', `DELETE FROM ${T} WHERE id = '${live}';`), '42501', APPEND, 'purge live');
    const e = await scratchEntity(f, ID.owner); // made through poly_app: the creator trigger needs a user in context
    const c = seed('purge dead', e);
    tombstone(f.db, e);
    const r = runAs(f.db, 'poly_purge', `DELETE FROM ${T} WHERE id = '${c}';`);
    expect(r.ok, r.err).toBe(true);
    expect(sup(`SELECT count(*) FROM ${T} WHERE id = '${c}'`).rows[0]![0]).toBe('0');
  });
  it('TRUNCATE is 0A000 on the FK; CASCADE is 42501 "TRUNCATE on custodial_account is not permitted"', () => {
    expectRefused(psql(`TRUNCATE ${T};`, f.db), '0A000', 'cannot truncate a table referenced in a foreign key constraint', 'plain');
    expectRefused(psql(`TRUNCATE ${T} CASCADE;`, f.db), '42501', 'TRUNCATE on custodial_account is not permitted', 'cascade');
  });
});
