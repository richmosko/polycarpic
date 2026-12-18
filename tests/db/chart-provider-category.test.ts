// POLY-65f row 7a: the bank's category in the database (ruling §1, §7, §10.6, Addendum 2 "§8 answer"; S14, S19, S21). The column and its
// two CHECKs, the code-point parity with the cleaner, the map table, its grants and RLS, and the audit payloads. Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, expectRefused, fail, ledgerFixture, runAs, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType, plantCategory } from './helpers/chart';
import { createCategory } from './helpers/chart-product';
import { cleanBankText } from '../../packages/posting/src/text.ts';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner, V = ID.viewer, M = ID.manager;
const n = (sql: string) => Number(must(sql, f.db).rows[0]![0]);
let tag = 0;
/** An entity (the fixture's own, so owner, manager and viewer are seated) with a connection, provider account and batch. */
function bank(e = f.S.entity) {
  const c = must(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${e}', 'fake', 'aggregator', '${O}') RETURNING id`, f.db).rows[0]![0]!;
  const pa = must(`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name) VALUES ('${e}', '${c}', 'pc-${++tag}', 'Acct') RETURNING id`, f.db).rows[0]![0]!;
  const b = must(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${e}', '${c}', 'done', DATE '2026-01-01', DATE '2026-01-31', now()) RETURNING id`, f.db).rows[0]![0]!;
  const ins = (cat: string | null) => runAs(f.db, null, `INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, provider_category, dedup_hash)
    VALUES ('${e}', '${c}', '${b}', '${pa}', DATE '2026-01-05', -1, 'USD', 'P', ${cat === null ? 'NULL' : `E'${cat.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)}'`}, sha256(convert_to(gen_random_uuid()::text, 'UTF8')));`);
  return { e, ins };
}

describe('raw_transaction.provider_category (§1, S14)', () => {
  // Mutants: the column missing; NOT NULL; no length floor or ceiling; the bounds off by one.
  it('NULL, 1 character and 100 characters are stored; 0 and 101 are refused 23514 on a check of that column', () => {
    const { ins } = bank();
    for (const v of [null, 'a', 'x'.repeat(100)]) expect(ins(v).ok, String(v?.length)).toBe(true);
    for (const v of ['', 'x'.repeat(101)]) expectRefused(ins(v), '23514', /^new row for relation "raw_transaction" violates check constraint "[a-z_]*provider_category[a-z_]*"$/, `${v.length} chars`);
  });
  // Mutant: the DB class narrower than the cleaner's (a bank string then aborts a whole import) or wider (control text stored).
  it('S14 parity: the database refuses exactly the code points cleanBankText removes (U+0001 to U+3000 and the bidi ranges), accepts the rest', () => {
    const removed = new Set<number>();
    for (let cp = 1; cp <= 0x3000; cp++) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      const s = `a${String.fromCodePoint(cp)}b`;
      if (cleanBankText(s, 100) !== s.normalize('NFC')) removed.add(cp);
    }
    expect(removed.size, 'the cleaner removes something').toBeGreaterThan(30);
    // The database side is the table's own CHECK expressions on provider_category, read from the catalog and evaluated over every code point in one statement
    // (a row is refused when a CHECK is FALSE). One INSERT per code point cost 140 s on a loaded runner; this is the same refusal rule without the inserts.
    const checks = n(`SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.raw_transaction'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ~ 'provider_category'`);
    expect(checks, 'the column has its CHECKs').toBeGreaterThanOrEqual(2);
    const refused = new Set(must(`DO $do$ DECLARE d text; ex text; BEGIN
      CREATE TEMP TABLE qa_cp_refused (cp int);
      FOR d IN SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.raw_transaction'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ~ 'provider_category' LOOP
        ex := regexp_replace(d, '^CHECK \\((.*)\\)( NOT VALID)?$', '\\1');
        ex := regexp_replace(ex, '\\mprovider_category\\M', '(''a'' || chr(cp) || ''b'')', 'g');
        EXECUTE format('INSERT INTO qa_cp_refused SELECT cp FROM generate_series(1, 12288) cp WHERE cp NOT BETWEEN 55296 AND 57343 AND (%s) IS FALSE', ex);
      END LOOP; END $do$;
      SELECT DISTINCT cp FROM qa_cp_refused ORDER BY cp`, f.db).rows.map((r) => Number(r[0])));
    expect([...refused].filter((x) => !removed.has(x)), 'refused by the database but kept by the cleaner').toEqual([]);
    expect([...removed].filter((x) => !refused.has(x)), 'removed by the cleaner but accepted by the database').toEqual([]);
  }, 30_000);
  // S14/§1: the grant is INSERT-only for the two writers and SELECT for the app (a viewer reads it like payee).
  it('only poly_worker may INSERT the column (poly_app lost it in 0054, POLY-216 SC3); neither may UPDATE it; poly_journal has no INSERT; poly_app can SELECT it', () => {
    const p = (role: string, priv: string) => must(`SELECT has_column_privilege('${role}', 'public.raw_transaction', 'provider_category', '${priv}')`, f.db).rows[0]![0];
    expect([p('poly_app', 'INSERT'), p('poly_worker', 'INSERT'), p('poly_app', 'UPDATE'), p('poly_worker', 'UPDATE'), p('poly_journal', 'INSERT'), p('poly_app', 'SELECT')]).toEqual(['f', 't', 'f', 'f', 'f', 't']);
  });
  it('the old import_batch.needs_category column is gone (§1)', () => {
    expect(n(`SELECT count(*) FROM information_schema.columns WHERE table_name = 'import_batch' AND column_name = 'needs_category'`)).toBe(0);
  });
});

// POLY-196 (d2a19d6fb): the bank-text class includes the tag block (U+E0000-E007F, outside the parity test's U+3000 bound). Mutant: the escape
// in BANK_TEXT_CONTROLS mistyped, so a tag character is stored.
describe('POLY-196: a tag character in a bank category is refused', () => {
  it('raw_transaction: U+E0001 and U+E007F are refused 23514 on raw_transaction_provider_category_text_check; plain text passes  [red if: the tag block is not in the class]', () => {
    const { ins } = bank();
    expect(ins('FOOD').ok, 'control').toBe(true);
    for (const ch of ['\u{E0001}', '\u{E007F}']) expectRefused(ins(`FO${ch}OD`), '23514', /^new row for relation "raw_transaction" violates check constraint "raw_transaction_provider_category_text_check"$/, ch.codePointAt(0)!.toString(16));
  });
  it('provider_category_map: the same two are refused 23514 on provider_category_map_category_text_check; plain text passes', async () => {
    const e = await entityOfType(f, O, 'trust');
    const cat = plantCategory(f.db, e, 'living_expense', 'Groceries', 'not_deductible');
    const map = (pc: string) => f.tenant(O, (tx) => f.q(tx, `INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id) VALUES ($1, 'fake', $2, $3) RETURNING id`, [e, pc, cat]));
    await map('FOOD'); // control
    for (const ch of ['\u{E0001}', '\u{E007F}']) {
      const x = await fail(map(`FO${ch}OD`));
      expect([x.code, x.message], ch.codePointAt(0)!.toString(16)).toEqual(['23514', 'new row for relation "provider_category_map" violates check constraint "provider_category_map_category_text_check"']);
    }
  });
});

describe('provider_category_map (§1, S19)', () => {
  const world = async () => {
    const e = await entityOfType(f, O, 'trust');
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${M}', 'manager'), ('${e}', '${V}', 'viewer')`, f.db);
    return { e, cat: plantCategory(f.db, e, 'living_expense', 'Groceries', 'not_deductible') };
  };
  const map = (uid: string, e: string, account: string, pc = 'FOOD_AND_DRINK_GROCERIES', provider = 'fake') =>
    f.tenant(uid, (tx) => f.q(tx, `INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id) VALUES ($1, $2, $3, $4) RETURNING id`, [e, provider, pc, account]));
  // Mutants: no surrogate id (S21 needs it), a missing unique key, nullable columns.
  it('has a uuid id primary key and a unique (entity_id, provider, provider_category); a duplicate pair is refused 23505', async () => {
    const { e, cat } = await world();
    expect(must(`SELECT data_type FROM information_schema.columns WHERE table_name = 'provider_category_map' AND column_name = 'id'`, f.db).rows).toEqual([['uuid']]);
    await map(O, e, cat);
    const x = await fail(map(O, e, cat));
    expect(x.code).toBe('23505');
    await map(O, e, cat, 'OTHER'); // the passing case: another category text
  });
  // Mutant: the map points at another entity's account (the composite FK is the guard).
  it("an account of another entity is refused 23503 (composite foreign key), and an own account passes", async () => {
    const { e, cat } = await world();
    const foreign = plantCategory(f.db, f.S.otherEntity, 'living_expense', 'Foreign', 'not_deductible');
    expect((await fail(map(O, e, foreign))).code).toBe('23503');
    await map(O, e, cat);
  });
  // Mutant: viewer writes allowed, or the refusal text differs from the row policy's own (an oracle).
  it('a viewer may read and may not write: INSERT refused 42501 with the row policy text; a manager inserts', async () => {
    const { e, cat } = await world();
    await map(M, e, cat);
    const seen = await f.tenant(V, (tx) => f.q(tx, `SELECT count(*)::int AS c FROM public.provider_category_map WHERE entity_id = $1`, [e]));
    expect(seen[0].c).toBe(1);
    const x = await fail(map(V, e, cat, 'VIEWER_TRIES'));
    expect([x.code, x.message]).toEqual(['42501', 'new row violates row-level security policy for table "provider_category_map"']);
  });
  it('a non-member sees no row (RLS read), and cannot write', async () => {
    const { e, cat } = await world();
    await map(O, e, cat);
    const seen = await f.tenant(ID.outsider, (tx) => f.q(tx, `SELECT count(*)::int AS c FROM public.provider_category_map WHERE entity_id = $1`, [e]));
    expect(seen[0].c).toBe(0);
    expect((await fail(map(ID.outsider, e, cat, 'X'))).code).toBe('42501');
  });
  // Mutant: poly_worker or PUBLIC can touch the table; TRUNCATE allowed; the table not forced.
  it('poly_worker holds nothing; TRUNCATE is refused; the table is RLS-enabled and forced', () => {
    for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(must(`SELECT has_table_privilege('poly_worker', 'public.provider_category_map', '${p}')`, f.db).rows[0]![0], p).toBe('f');
    expect(must(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'public.provider_category_map'::regclass`, f.db).rows).toEqual([['t', 't']]);
    const r = runAs(f.db, null, `TRUNCATE public.provider_category_map;`);
    expect(r.ok).toBe(false);
    expect(['42501', 'P0001', '0A000']).toContain(r.sqlstate);
  });
  // S19: at most 500 rows per entity, refused 23514 (message unspecified in the ruling: SQLSTATE pinned).
  it('the 501st row of one entity is refused 23514; 500 are accepted; another entity is unaffected', async () => {
    const { e, cat } = await world();
    await f.tenant(O, (tx) => f.q(tx, `INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id) SELECT $1, 'fake', 'C' || i, $2 FROM generate_series(1, 500) i`, [e, cat]));
    expect(n(`SELECT count(*) FROM public.provider_category_map WHERE entity_id = '${e}'`)).toBe(500);
    expect((await fail(map(O, e, cat, 'ONE_TOO_MANY'))).code).toBe('23514');
    const w2 = await world();
    await map(O, w2.e, w2.cat);
  }, 120_000);
});

describe('S21: audit payloads carry ids, never the bank text', () => {
  const CANARY = 'CANARY_PHARMACY_TEXT_9137';
  const keys = (kind: string, id: string) => must(`SELECT string_agg(k, ',' ORDER BY k) FROM public.audit_event a, LATERAL jsonb_object_keys(a.payload) k WHERE a.kind = '${kind}' AND a.payload::text LIKE '%${id}%' GROUP BY a.id`, f.db).rows.map((r) => r[0]);
  // Mutants: the category text in the payload; extra keys; a missing old account on a remap; no event on clear.
  it('mapped (first, remap) and cleared carry exactly the ruled keys and no canary text', async () => {
    const e = await entityOfType(f, O, 'trust');
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${M}', 'manager')`, f.db);
    const a1 = plantCategory(f.db, e, 'living_expense', 'One', 'not_deductible');
    const a2 = plantCategory(f.db, e, 'living_expense', 'Two', 'not_deductible');
    const id = (await f.tenant(M, (tx) => f.q(tx, `INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id) VALUES ($1, 'fake', $2, $3) RETURNING id`, [e, CANARY, a1])))[0].id as string;
    await f.tenant(M, (tx) => f.q(tx, `UPDATE public.provider_category_map SET account_id = $1 WHERE id = $2`, [a2, id]));
    await f.tenant(M, (tx) => f.q(tx, `DELETE FROM public.provider_category_map WHERE id = $1`, [id]));
    expect(keys('provider_category.mapped', id)).toEqual(['map_id,new_account_id,old_account_id,provider', 'map_id,new_account_id,old_account_id,provider']);
    expect(keys('provider_category.cleared', id)).toEqual(['map_id,old_account_id,provider']);
    const rows = must(`SELECT payload->>'old_account_id', payload->>'new_account_id', kind FROM public.audit_event WHERE payload->>'map_id' = '${id}' ORDER BY created_at, id`, f.db).rows;
    expect(rows).toEqual([['', a1, 'provider_category.mapped'], [a1, a2, 'provider_category.mapped'], [a2, '', 'provider_category.cleared']].map((r) => r.map((x) => x ?? '')));
    expect(n(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${e}' AND (payload::text LIKE '%${CANARY}%' OR kind LIKE '%${CANARY}%')`)).toBe(0);
  });
  it('account.created carries exactly {account_id, class, number, parent_id, tax_tag} and account.renamed {account_id}; the seed writes none', async () => {
    const e = await entityOfType(f, O, 'person');
    expect(n(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${e}' AND kind LIKE 'account.%'`), 'the template seed writes no audit event').toBe(0);
    const made = await f.tenant(O, (tx) => createCategory(tx, e, { parentId: acct(f.db, e, 'deductible_expense').id, name: 'Audit me', taxTag: 'charitable' }));
    expect(keys('account.created', made.id)).toEqual(['account_id,class,contra,number,parent_id,tax_tag']); // POLY-215 §2.6
    await f.tenant(O, (tx) => f.q(tx, `UPDATE public.ledger_account SET name = 'Renamed' WHERE id = $1`, [made.id]));
    expect(keys('account.renamed', made.id)).toEqual(['account_id']);
    expect(n(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${e}' AND payload::text LIKE '%Audit me%'`), 'no account name in the audit').toBe(0);
    expect(L).toBeTruthy();
  });
});
