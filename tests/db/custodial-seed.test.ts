// POLY-108d slice 1: the per-entity chart seeded by entity_91_seed_chart (arch-ruling.md 1.3, S4). Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must, psql } from './helpers/pg';
import { ID, expectRefused, fail, ledgerFixture, runAs, scratchEntity, type LedgerFx } from './helpers/ledger';
import { CHART, chartOf, chartWant } from './helpers/custodial';
import { cloneMigrated } from './helpers/api';
import { seedInvitation, tokenHash } from './helpers/invitation';
import { signUpEntry, tx } from './helpers/auth-tx';

let f: LedgerFx;
const n = (sql: string) => Number(must(sql, f.db).rows[0]![0]);
const total = (e: string) => n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`);
beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

describe('the seeded chart', () => {
  // Mutants: a wrong parent, number, name, class, side, nature class or tax tag; a missing row (a count alone would pass).
  it('a created entity holds all 19 base rows, row for row, and nothing else', async () => {
    const e = await scratchEntity(f, ID.owner);
    expect(chartOf(f.db, e)).toEqual(chartWant());
    expect(total(e)).toBe(19);
    expect(CHART.length).toBe(19);
  });
  // Mutant: the seed writes into the caller's current entity or a fixed one (S7.12).
  it('every row carries the new entity id, and no other entity gained a row', async () => {
    const before = n(`SELECT count(*) FROM public.ledger_account WHERE entity_id <> '${f.S.entity}'`);
    const other = n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${f.S.entity}'`);
    const e = await scratchEntity(f, ID.owner);
    expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id <> '${f.S.entity}'`)).toBe(before + 19);
    expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${f.S.entity}'`)).toBe(other);
    expect(n(`SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = '${e}' AND a.parent_id IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM public.ledger_account p WHERE p.id = a.parent_id AND p.entity_id = a.entity_id)`)).toBe(0);
    expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND custodial_account_id IS NOT NULL`)).toBe(0);
  });
  // Mutant: the backfill and the trigger drifting apart (item 2): the backfilled entity's chart equals a trigger-seeded one.
  it('the fixture entity (made before the backfill ran or by the trigger) has the same chart', () => {
    expect(chartOf(f.db, f.S.entity)).toEqual(chartWant());
    expect(chartOf(f.db, f.S.otherEntity)).toEqual(chartWant());
  });
  // Mutant: the trigger fires for the poly_app path only (S7.13). The sign-up Person is made by poly_auth's definer.
  it('a sign-up Person (poly_auth provision_person path) has its chart', async () => {
    const db = cloneMigrated();
    const id = crypto.randomUUID();
    const email = `${id}@qa.test`;
    const tok = seedInvitation({ db, email });
    await tx(db, 'poly_auth', async (q) => {
      await q('SELECT app.claim_invitations($1::bytea, $2::text)', [tokenHash(tok), email]);
      await signUpEntry(q, id, email, 'Ada Lovelace');
      await q('SELECT app.provision_person()');
      await q('SELECT app.accept_invitations($1::bytea)', [tokenHash(tok)]);
    }, true);
    const e = must(`SELECT id FROM public.entity WHERE self_user_id = '${id}'`, db).rows[0]![0]!;
    expect(chartOf(db, e)).toEqual(chartWant());
  });
  // Mutant: the trigger left ordinary (O): replica mode skips it, and "a chart with no counter" is a half-made entity.
  it('an entity inserted under session_replication_role = replica is still seeded', () => {
    // POLY-209: bare keeps this fixture's chart as before 0060 (Addendum 2 point 6: the test is about the replica-mode trigger)
    const r = runAs(f.db, null, `INSERT INTO public.entity (type_id, name, tax_classification, founding_owner_user_id, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), 'qa-replica-seed', 'business_pass_through', '${ID.owner}', 'bare');`, { replica: true });
    expect(r.ok, r.err).toBe(true);
    const e = must(`SELECT id FROM public.entity WHERE name = 'qa-replica-seed'`, f.db).rows[0]![0]!;
    expect(total(e)).toBe(19);
    expect(n(`SELECT count(*) FROM public.entity_journal_counter WHERE entity_id = '${e}'`)).toBe(1);
  });
});

describe('the seed trigger and function (S0.2, S4.2, S4.3)', () => {
  it('entity_91_seed_chart is AFTER INSERT, FOR EACH ROW, ENABLE ALWAYS, on entity, calling app.seed_chart', () => {
    const r = must(`SELECT tgenabled, (tgtype & 1) = 1 AS row_level, (tgtype & 4) = 4 AS ins, (tgtype & 2) = 0 AS after, tgfoid::regproc::text
      FROM pg_trigger WHERE tgrelid = 'public.entity'::regclass AND tgname = 'entity_91_seed_chart'`, f.db).rows;
    expect(r).toEqual([['A', 't', 't', 't', 'app.seed_chart']]);
    // it fires after the counter trigger, by name order
    expect('entity_90_journal_counter' < 'entity_91_seed_chart').toBe(true);
    expect(n(`SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.entity'::regclass AND tgname = 'entity_90_journal_counter'`)).toBe(1);
  });
  // Mutants: invoker; open search_path; executable by PUBLIC; attached to a second table.
  it('app.seed_chart is a SECURITY DEFINER owned by poly_journal, search_path empty, no EXECUTE for PUBLIC or poly_app, on entity only', () => {
    expect(must(`SELECT pg_get_userbyid(proowner), prosecdef, proconfig = ARRAY['search_path=""']::text[] FROM pg_proc WHERE oid = 'app.seed_chart()'::regprocedure`, f.db).rows[0])
      .toEqual(['poly_journal', 't', 't']);
    expect(must(`SELECT has_function_privilege('public', 'app.seed_chart()', 'EXECUTE'), has_function_privilege('poly_app', 'app.seed_chart()', 'EXECUTE')`, f.db).rows[0]).toEqual(['f', 'f']);
    expect(must(`SELECT DISTINCT tgrelid::regclass::text FROM pg_trigger WHERE tgfoid = 'app.seed_chart()'::regprocedure`, f.db).rows).toEqual([['entity']]);
  });
  it('a direct call by poly_app is refused (the SQLSTATE is observed, not ruled)', async () => {
    const r = await fail(f.tenant(ID.owner, (tx) => f.q(tx, 'SELECT app.seed_chart()')));
    expect(r.code).toBe('42501');
  });
  // Mutant: table SELECT, UPDATE or DELETE granted to poly_journal on ledger_account to make RETURNING work.
  // POLY-191 addendum 2, seceng D1: since 0040 it also reads exactly five columns, through one SELECT policy.
  it('poly_journal holds INSERT on eleven named columns (system_key added), SELECT on ten (parent_id, system_key, tax_tag, then inactive_at and currency added), and nothing else on ledger_account; no *_backfill policy remains', () => {
    const cols = must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.ledger_account'::regclass AND attnum > 0 AND NOT attisdropped
      AND has_column_privilege('poly_journal', 'public.ledger_account', attname, 'INSERT') ORDER BY 1`, f.db).rows.map((r) => r[0]);
    expect(cols).toEqual(['class', 'contra', 'currency', 'entity_id', 'id', 'name', 'nature_class', 'normal_side', 'number', 'parent_id', 'system_key', 'tax_tag']); // POLY-215 §2.3: 11 -> 12
    expect(must(`SELECT ${['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'].map((p) => `has_table_privilege('poly_journal', 'public.ledger_account', '${p}')`).join(', ')}, has_any_column_privilege('poly_journal', 'public.ledger_account', 'UPDATE')`, f.db).rows[0]).toEqual(['f', 'f', 'f', 't', 'f', 't']); /* POLY-212 §2a: UPDATE (parent_id, number, nature_class) for the move writer */ // POLY-210 §4: DELETE (the remove definer), through the one policy below
    expect(must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.ledger_account'::regclass AND attnum > 0 AND NOT attisdropped
      AND has_column_privilege('poly_journal', 'public.ledger_account', attname, 'SELECT') ORDER BY 1`, f.db).rows.map((r) => r[0])).toEqual(['class', 'contra', 'currency', 'custodial_account_id', 'entity_id', 'id', 'inactive_at', 'nature_class', 'number', 'parent_id', 'system_key', 'tax_tag']); /* POLY-212 §2a: number */ // POLY-215 §2.3: SELECT (contra)
    expect(must(`SELECT polname, polcmd FROM pg_policy WHERE polrelid = 'public.ledger_account'::regclass AND 'poly_journal'::regrole = ANY(polroles) ORDER BY 1`, f.db).rows).toEqual([['ledger_account_journal_delete', 'd'], ['ledger_account_journal_select', 'r'], ['ledger_account_journal_update', 'w'], ['ledger_account_seed_insert', 'a']]);
    expect(must(`SELECT polname FROM pg_policy WHERE polrelid IN ('public.ledger_account'::regclass, 'public.entity'::regclass) AND polname LIKE '%\\_backfill' ORDER BY 1`, f.db).rows).toEqual([]);
    expect(must(`SELECT polname, polcmd FROM pg_policy WHERE polrelid = 'public.ledger_account'::regclass AND polname = 'ledger_account_seed_insert'`, f.db).rows).toEqual([['ledger_account_seed_insert', 'a']]);
  });
  // Mutant: a second poly_journal function inserting into ledger_account (S4.2 pin).
  it('only app.seed_chart and app.apply_chart_template are poly_journal-owned functions whose body inserts into ledger_account', () => {
    const names = must(`SELECT proname FROM pg_proc WHERE proowner = 'poly_journal'::regrole AND prosrc ~* 'insert\\s+into\\s+(public\\.)?ledger_account' ORDER BY 1`, f.db).rows.map((r) => r[0]);
    expect(names).toContain('apply_chart_template');
    expect(names.filter((x) => x !== 'apply_chart_template' && x !== 'seed_chart')).toEqual([]);
  });
  // Mutant: the seeded accounts share a number within an entity (the unique index is the guard); positive: the same number in two entities.
  it('the same seed number exists in two entities (positive), and a repeat in one is refused 23505', () => {
    expect(n(`SELECT count(*) FROM public.ledger_account WHERE number = '1100'`)).toBeGreaterThanOrEqual(2);
    const r = psql(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency) VALUES ('${f.S.entity}', '1100', 'dup', 'asset', 'debit', 'USD');`, f.db);
    expect(r.sqlstate).toBe('23505');
  });
});

describe('seeded structure the ledger relies on', () => {
  // Mutants: two accounts of one nature for the entity (S: ledger_account_entity_nature_key), a non-asset nature account.
  // POLY-210 K10: the index is narrowed to seeded rows (system_key IS NOT NULL), so a hand-added row of a nature passes; the seeded one still holds its place.
  it('the entity-level nature index is narrowed to seeded rows: a second entity-level cash account without a system key passes', () => {
    const e = f.S.entity;
    expect(must(`SELECT indexdef FROM pg_indexes WHERE indexname = 'ledger_account_entity_nature_key'`, f.db).rows[0]![0]).toMatch(/system_key IS NOT NULL/);
    const cash = must(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = 'cash'`, f.db).rows[0]![0];
    const r = psql(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, nature_class) VALUES ('${e}', '1105', 'second cash', 'asset', 'debit', 'USD', '${cash}', 'cash');`, f.db);
    expect(r.ok, r.err).toBe(true);
  });
  it('a nature_class on a non-asset account is refused 23514 (ledger_account_nature_asset_check)', () => {
    const r = psql(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, nature_class) VALUES ('${f.S.entity}', '4000-912', 'bad', 'income', 'credit', 'USD', 'alternative');`, f.db);
    expectRefused(r, '23514', 'new row for relation "ledger_account" violates check constraint "ledger_account_nature_asset_check"', 'asset check');
  });
});
