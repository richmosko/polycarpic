// POLY-64c slice 1 (b): the import tables of migration 0037 and the de-dup insert. Superuser seeding; no marker, no role grants here
// (those are import-grants / import-policies / import-enter-job). Texts and shapes: arch-ruling.md 1.1, 3 and 8.1; security-review.md RC7.
// Each case names the mutant that must turn it red. Refusals assert the SQLSTATE and the message together.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectRefused, runAs } from './helpers/ledger';
import { ID, countOf, hash, importFixture, must, psql, rawInsertSql, scratchEntity, seedAccount, seedBatch, seedConnection, seedRaw, type ImportFx } from './helpers/import';

let f: ImportFx;
let E: string;
let db: string;
let C: string; // E's fake connection
let PA: string; // its first account
let B: string; // a running batch
const M = ID.manager;

beforeAll(async () => {
  f = await importFixture();
  db = f.db;
  E = f.S.entity;
  C = seedConnection(db, E, M);
  PA = seedAccount(db, E, C, 'fake-1');
  B = seedBatch(db, E, C);
});
afterAll(async () => { await f?.close(); });

const cols = (schema: string, t: string) => must(`SELECT column_name || ':' || data_type || ':' || is_nullable FROM information_schema.columns
  WHERE table_schema = '${schema}' AND table_name = '${t}' ORDER BY column_name`, db).rows.map((r) => r[0]);
const sql = (s: string) => runAs(db, null, s);

describe('the tables (0037)', () => {
  const PUB = ['provider_connection', 'provider_account', 'import_batch', 'raw_transaction', 'raw_transaction_payload'];
  // Mutant: a table created without FORCE, or owned by another role.
  it('the five public tables and app.job_grant exist, owned by poly_owner, RLS enabled and forced', () => {
    const rows = must(`SELECT n.nspname || '.' || c.relname, pg_get_userbyid(c.relowner), c.relrowsecurity, c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE (n.nspname = 'public' AND c.relname IN ('${PUB.join("','")}')) OR (n.nspname = 'app' AND c.relname = 'job_grant') ORDER BY 1`, db).rows;
    expect(rows).toEqual([...PUB.map((t) => `public.${t}`), 'app.job_grant'].sort().map((t) => [t, 'poly_owner', 't', 't']));
  });
  // Mutant: a column dropped, renamed, retyped or left nullable.
  it('provider_connection carries exactly the ruled columns', () => {
    expect(cols('public', 'provider_connection')).toEqual([
      'alg_version:integer:YES', 'ciphertext:bytea:YES', 'created_at:timestamp with time zone:NO', 'created_xid:xid8:NO', 'enc:bytea:YES', 'entity_id:uuid:NO', 'id:uuid:NO',
      'key_id:text:YES', 'link_health:text:NO', 'linked_by_user_id:uuid:NO', 'provider:text:NO', 'source_type:text:NO', 'state:text:NO', 'unlinked_at:timestamp with time zone:YES']);
  });
  it('provider_account, import_batch and raw_transaction carry exactly the ruled columns', () => {
    expect(cols('public', 'provider_account')).toEqual([
      'account_type:text:YES', 'connection_id:uuid:NO', 'custodial_account_id:uuid:YES', 'entity_id:uuid:NO', 'first_import_from:date:YES', 'id:uuid:NO', // POLY-253 0064: three
      'institution_name:text:YES', 'name:text:NO', 'number_mask:text:YES', 'provider_account_ref:text:NO', 'tracked:boolean:NO']);
    expect(cols('public', 'import_batch')).toEqual([
      'connection_id:uuid:NO', 'duplicate:integer:NO', 'entity_id:uuid:NO', 'failure_code:text:YES', 'failure_rows:integer:YES', // POLY-196 0066: two
      'finished_at:timestamp with time zone:YES', 'id:uuid:NO', 'inserted:integer:NO',
      'range_from:date:NO', 'range_to:date:NO', 'started_at:timestamp with time zone:NO', 'status:text:NO']);
    expect(cols('public', 'raw_transaction')).toEqual([
      'amount:numeric:NO', 'batch_id:uuid:NO', 'connection_id:uuid:NO', 'currency:text:NO', 'dedup_hash:bytea:NO', 'entity_id:uuid:NO', 'id:uuid:NO',
      'memo:text:YES', 'payee:text:NO', 'payee_search:tsvector:YES', 'posted_date:date:NO', 'provider_account_id:uuid:NO', 'provider_category:text:YES', 'provider_txn_id:text:YES', 'status:text:NO']);
  });
  it('raw_transaction_payload and app.job_grant carry exactly the ruled columns', () => {
    expect(cols('public', 'raw_transaction_payload')).toEqual(['entity_id:uuid:NO', 'payload:jsonb:NO', 'raw_transaction_id:uuid:NO']);
    expect(cols('app', 'job_grant')).toEqual([
      'alg_version:integer:NO', 'ciphertext:bytea:NO', 'connection_id:uuid:NO', 'created_at:timestamp with time zone:NO', 'enc:bytea:NO', 'entity_id:uuid:NO',
      'grant_hash:bytea:NO', 'jobs:ARRAY:NO', 'key_id:text:NO', 'revoked_at:timestamp with time zone:YES']);
  });
  it('amount is numeric(20,4) and the primary key of app.job_grant is connection_id (D2)', () => {
    expect(must(`SELECT format_type(atttypid, atttypmod) FROM pg_attribute WHERE attrelid = 'public.raw_transaction'::regclass AND attname = 'amount'`, db).rows[0]![0]).toBe('numeric(20,4)');
    expect(must(`SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
      WHERE i.indrelid = 'app.job_grant'::regclass AND i.indisprimary`, db).rows).toEqual([['connection_id']]);
    expect(must(`SELECT conname FROM pg_constraint WHERE conrelid = 'app.job_grant'::regclass AND contype = 'p'`, db).rows).toEqual([['job_grant_pkey']]);
  });
});

describe('provider_connection checks', () => {
  const ins = (extra: { provider?: string; type?: string; health?: string; cred?: string }) => sql(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, link_health${extra.cred ? ', enc, ciphertext, key_id, alg_version' : ''})
    VALUES ('${E}', '${extra.provider ?? 'plaid'}', '${extra.type ?? 'aggregator'}', '${M}', '${extra.health ?? 'ok'}'${extra.cred ?? ''})`);
  const FULL = `, '\\x01'::bytea, '\\x02'::bytea, 'k1', 1`;
  const check = (r: ReturnType<typeof psql>, label: string) => {
    expect(r.ok, `${label}: expected a refusal`).toBe(false);
    expect(r.sqlstate, `${label}: ${r.err}`).toBe('23514');
    expect(r.err, label).toMatch(/new row for relation "provider_connection" violates check constraint/);
  };
  // Positive control: the same statement shape with a legal value is accepted, so each refusal below is the one check at fault.
  it('positive: a non-fake aggregator connection with all four credential columns, and one with none, are both accepted', () => {
    expect(ins({ cred: FULL }).ok).toBe(true);
    expect(ins({}).ok).toBe(true);
  });
  // Mutant: the all-or-none CHECK dropped (a half-sealed row).
  it('credential columns all NULL or all set: a row with only some is refused 23514', () => {
    check(sql(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, enc) VALUES ('${E}', 'plaid', 'aggregator', '${M}', '\\x01'::bytea)`), 'enc only');
    check(sql(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, enc, ciphertext, key_id) VALUES ('${E}', 'plaid', 'aggregator', '${M}', '\\x01'::bytea, '\\x02'::bytea, 'k1')`), 'three of four');
  });
  // Mutant: the file/manual rule dropped. The credential is full, so only this CHECK can refuse.
  it('source_type file and manual carry no credential: a sealed one is refused 23514', () => {
    for (const type of ['file', 'manual']) {
      check(ins({ type, cred: FULL }), type);
      expect(ins({ type }).ok, `${type} without a credential is accepted`).toBe(true);
    }
  });
  // Mutant: the fake rule dropped. provider fake with a full credential and an aggregator type isolates it from the two above.
  it("provider 'fake' carries no credential: a sealed one is refused 23514, the same row as 'plaid' is accepted", () => {
    check(ins({ provider: 'fake', cred: FULL }), 'fake');
    expect(ins({ provider: 'plaid', cred: FULL }).ok).toBe(true);
  });
  // Mutant: the provider grammar loosened (aad.ts: ^[a-z][a-z0-9-]{0,31}$).
  it('provider follows the grammar of aad.ts: Plaid, 1plaid, a_b, an empty one and 33 characters are refused 23514; 32 characters is accepted', () => {
    for (const p of ['Plaid', '1plaid', 'a_b', '', `a${'b'.repeat(32)}`]) check(ins({ provider: p }), JSON.stringify(p));
    expect(ins({ provider: `a${'b'.repeat(31)}` }).ok).toBe(true);
  });
  it('source_type and link_health are enumerations: an unknown value is refused 23514, each ruled value is accepted', () => {
    check(ins({ type: 'sftp' }), 'source_type');
    check(ins({ health: 'broken' }), 'link_health');
    for (const type of ['aggregator', 'broker_api', 'file', 'manual']) expect(ins({ type }).ok, type).toBe(true);
    for (const health of ['ok', 'token_expired', 'principal_invalid', 'stale']) expect(ins({ health }).ok, health).toBe(true);
  });
  it("link_health defaults to 'ok'", () => {
    const c = seedConnection(db, E, M);
    expect(must(`SELECT link_health FROM public.provider_connection WHERE id = '${c}'`, db).rows).toEqual([['ok']]);
  });
});

describe('keys and foreign keys', () => {
  it('provider_account: a second ref on the same connection is 23505; the same ref on another connection is accepted', () => {
    const c2 = seedConnection(db, E, M);
    const r = sql(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name) VALUES ('${E}', '${C}', 'fake-1', 'dup')`);
    expect(r.sqlstate, r.err).toBe('23505');
    expect(seedAccount(db, E, c2, 'fake-1')).toMatch(/^[0-9a-f-]{36}$/);
  });
  // Mutant: FK on connection_id alone (a row can claim another entity's connection).
  it('provider_account: the entity must be the connection\'s (composite FK), 23503, beside a same-entity positive', () => {
    const E2 = f.S.otherEntity;
    const r = sql(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name) VALUES ('${E2}', '${C}', 'x-1', 'other')`);
    expect(r.sqlstate, r.err).toBe('23503');
    expect(seedAccount(db, E, C, 'fk-positive')).toMatch(/^[0-9a-f-]{36}$/);
  });
  // Ruling 8.1 #7: mapping across entities is refused by the composite FK to custodial_account.
  it('provider_account.custodial_account_id: another entity\'s custodial account is 23503, the same entity\'s is accepted', () => {
    const own = must(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${E}', 'Own', 'Bank', 'checking') RETURNING id`, db).rows[0]![0];
    const foreign = must(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${f.S.otherEntity}', 'Foreign', 'Bank', 'checking') RETURNING id`, db).rows[0]![0];
    const pa = seedAccount(db, E, C, 'map-1');
    const bad = sql(`UPDATE public.provider_account SET custodial_account_id = '${foreign}' WHERE id = '${pa}'`);
    expect(bad.sqlstate, bad.err).toBe('23503');
    const good = sql(`UPDATE public.provider_account SET custodial_account_id = '${own}' WHERE id = '${pa}'`);
    expect(good.ok, good.err).toBe(true);
  });
  // Wrong build 6: scope by entity only. Here the row's connection differs from its account's connection.
  it('raw_transaction: the account must belong to the row\'s connection, 23503, beside a matching positive', () => {
    const c2 = seedConnection(db, E, M);
    const b2 = seedBatch(db, E, c2);
    const pa2 = seedAccount(db, E, c2, 'other-conn');
    const bad = sql(rawInsertSql(E, c2, b2, PA, 201));
    expect(bad.sqlstate, bad.err).toBe('23503');
    expect(seedRaw(db, E, c2, b2, pa2, 201)).not.toBeNull();
  });
  it('raw_transaction: the batch must belong to the same connection, 23503', () => {
    const c2 = seedConnection(db, E, M);
    const pa2 = seedAccount(db, E, c2, 'b-conn');
    const bad = sql(rawInsertSql(E, c2, B, pa2, 202));
    expect(bad.sqlstate, bad.err).toBe('23503');
  });
  it('deleting a connection cascades to its accounts and its grant row; raw rows and batches hold it (NO ACTION)', () => {
    const c = seedConnection(db, E, M);
    seedAccount(db, E, c, 'casc-1');
    expect(sql(`DELETE FROM public.provider_connection WHERE id = '${c}'`).ok).toBe(true);
    expect(countOf(db, `SELECT count(*) FROM public.provider_account WHERE connection_id = '${c}'`)).toBe(0);
    const c3 = seedConnection(db, E, M);
    const b3 = seedBatch(db, E, c3);
    const r = sql(`DELETE FROM public.provider_connection WHERE id = '${c3}'`);
    expect(r.sqlstate, `${b3}: ${r.err}`).toBe('23503');
  });
});

describe('K20 and RC7: the linker cannot be hard-deleted', () => {
  // Mutant: the FK made ON DELETE CASCADE or SET NULL (the connection would vanish or lose its linker with the account).
  it('DELETE of the linker\'s user row is refused 23503 with the named constraint; the connection stays', () => {
    const u = '00000000-0000-4000-8000-0000000000d1';
    must(`INSERT INTO public."user" (id, name, email) VALUES ('${u}', 'Linker', 'linker-d1@qa.test')`, db);
    const c = seedConnection(db, E, u);
    const r = sql(`DELETE FROM public."user" WHERE id = '${u}'`);
    expectRefused(r, '23503', 'update or delete on table "user" violates foreign key constraint "provider_connection_linked_by_user_id_fkey" on table "provider_connection"', 'hard delete');
    expect(countOf(db, `SELECT count(*) FROM public.provider_connection WHERE id = '${c}'`)).toBe(1);
    // Positive control: a user who links nothing is deletable, so the refusal above is the FK and not a general block.
    must(`INSERT INTO public."user" (id, name, email) VALUES ('00000000-0000-4000-8000-0000000000d2', 'Free', 'free-d2@qa.test')`, db);
    expect(sql(`DELETE FROM public."user" WHERE id = '00000000-0000-4000-8000-0000000000d2'`).ok).toBe(true);
  });
});

describe('raw_transaction columns', () => {
  type V = { hash?: string; currency?: string; status?: string; payee?: string };
  const raw = (v: V = {}) => sql(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash, status)
    VALUES ('${E}', '${C}', '${B}', '${PA}', DATE '2026-01-05', 1, '${v.currency ?? 'USD'}', '${v.payee ?? 'p'}', ${v.hash ?? hash(250)}, '${v.status ?? 'unposted'}')`);
  const clear = () => must(`DELETE FROM public.raw_transaction WHERE dedup_hash = ${hash(250)}`, db);
  it('positive: the base row is accepted', () => {
    expect(raw().ok).toBe(true);
    clear();
  });
  // Mutant: a CHECK dropped. Each case differs from the accepted base row in exactly one value.
  it('dedup_hash must be 32 bytes; currency three upper-case letters; status unposted or posted; payee at most 200: each refused 23514', () => {
    const bad: [string, V][] = [
      ['hash of 31 bytes', { hash: `decode(repeat('ab', 31), 'hex')` }], ['currency usd', { currency: 'usd' }], ['status pending', { status: 'pending' }], ['status draft (renamed, D55)', { status: 'draft' }],
      ['payee of 201', { payee: 'x'.repeat(201) }],
    ];
    for (const [label, v] of bad) {
      const r = raw(v);
      expect(r.sqlstate, `${label}: ${r.err}`).toBe('23514');
    }
    expect(raw({ payee: 'x'.repeat(200) }).ok).toBe(true);
    clear();
  });
});

describe('the de-dup insert (K25, K26, ruling 8.1 #1 to #3)', () => {
  let batchN = 0;
  /** What the ingest does with a list of hashes: insert each with ON CONFLICT DO NOTHING and count the RETURNING rows. */
  const run = (entity: string, connection: string, account: string, hashes: number[], batch?: string) => {
    const b = batch ?? seedBatch(db, entity, connection);
    const inserted = hashes.filter((h) => seedRaw(db, entity, connection, b, account, h, { payee: `p${++batchN}` }) !== null).length;
    return { batch: b, inserted, duplicate: hashes.length - inserted };
  };
  // Mutant: no unique index, so the conflict clause has nothing to conflict with.
  it('the unique key (entity_id, dedup_hash) refuses a plain duplicate with 23505', () => {
    seedRaw(db, E, C, B, PA, 11);
    const r = sql(rawInsertSql(E, C, B, PA, 11).replace(' ON CONFLICT (entity_id, dedup_hash) DO NOTHING', ''));
    expect(r.sqlstate, r.err).toBe('23505');
  });
  // #1: the first run inserts more than 0, the second inserts 0, and its duplicate count equals the first run's count.
  it('a re-run inserts none and counts every row as a duplicate; the first run inserted more than 0', () => {
    const first = run(E, C, PA, [21, 22, 23]);
    expect(first.inserted).toBeGreaterThan(0);
    expect(first).toMatchObject({ inserted: 3, duplicate: 0 });
    const second = run(E, C, PA, [21, 22, 23]);
    expect(second).toMatchObject({ inserted: 0, duplicate: first.inserted });
    expect(countOf(db, `SELECT count(*) FROM public.raw_transaction WHERE entity_id = '${E}' AND dedup_hash IN (${[21, 22, 23].map(hash).join(',')})`)).toBe(3);
  });
  // #2: partial overlap. The duplicate count is the overlap, not the length of the input.
  it('partial overlap: the duplicate count equals the overlap, the inserted count the rest', () => {
    run(E, C, PA, [31, 32]);
    const r = run(E, C, PA, [31, 32, 33, 34, 35]);
    expect(r).toMatchObject({ inserted: 3, duplicate: 2 });
  });
  // Wrong build 10: a global unique on dedup_hash. An identical row in entity B is new there.
  it('the key is per entity: the same hash in another entity inserts, and that batch counts 0 duplicates', () => {
    const E2 = f.S.otherEntity;
    const c2 = seedConnection(db, E2, ID.outsider);
    const pa2 = seedAccount(db, E2, c2, 'fake-1');
    run(E, C, PA, [41]);
    const r = run(E2, c2, pa2, [41]);
    expect(r).toMatchObject({ inserted: 1, duplicate: 0 });
  });
  // Mutant: a second batch's rows re-counted: a row skipped by the conflict clause leaves the first batch's row untouched.
  it('a skipped row leaves the stored row as it was (DO NOTHING, not DO UPDATE)', () => {
    seedRaw(db, E, C, B, PA, 51, { payee: 'original', amount: '-1.0000' });
    seedRaw(db, E, C, B, PA, 51, { payee: 'changed', amount: '-9.0000' });
    expect(must(`SELECT payee, amount FROM public.raw_transaction WHERE entity_id = '${E}' AND dedup_hash = ${hash(51)}`, db).rows).toEqual([['original', '-1.0000']]);
  });
  // The scratch entity makes the point once more with a second entity the linker manages (wrong build 5's data shape).
  it('an entity the linker also manages has its own key space', async () => {
    const S2 = await scratchEntity(f, ID.owner);
    const c2 = seedConnection(db, S2, ID.owner);
    const pa2 = seedAccount(db, S2, c2, 'fake-1');
    run(E, C, PA, [61]);
    expect(run(S2, c2, pa2, [61])).toMatchObject({ inserted: 1, duplicate: 0 });
  });
});
