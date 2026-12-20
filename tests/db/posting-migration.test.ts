// POLY-191f: migrations 0039 and 0040 over rows that already exist (ruling §2, §8 A and B; decision 2, decision 11; seceng D31, D55).
// The chain is migrated to 0038, rows are planted as superuser with ordinary triggers off (the ledger's ENABLE ALWAYS triggers still fire,
// so the plant carries a session marker and balances), then the rest runs through the real runner.
// The planted journal rows are superuser SQL on purpose: @poly/ledger refuses this text, and the rows must predate the constraint.
import { cpSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, cloneMigrated, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must, psql } from './helpers/pg';

const U = '00000000-0000-4000-8000-000000191001';
const E = '00000000-0000-4000-8000-000000191011';
const C = '00000000-0000-4000-8000-000000191021';
const PA = '00000000-0000-4000-8000-000000191031';
const B = '00000000-0000-4000-8000-000000191041';
const ACC = '00000000-0000-4000-8000-000000191051';
const ACC_PARENT = '00000000-0000-4000-8000-000000191052';
const J = '00000000-0000-4000-8000-000000191061';
const J2 = '00000000-0000-4000-8000-000000191062';
const SEED = `
INSERT INTO public."user" (id, name, email, second_step_at) VALUES ('${U}', 'Mig Owner', 'mig.owner191@qa.test', now());
INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES
  ('${E}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Migrated', 'business_pass_through', '${U}');
INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${E}', '${U}', 'owner');
INSERT INTO public.provider_connection (id, entity_id, provider, source_type, linked_by_user_id) VALUES ('${C}', '${E}', 'fake', 'aggregator', '${U}');
INSERT INTO public.provider_account (id, entity_id, connection_id, provider_account_ref, name) VALUES ('${PA}', '${E}', '${C}', 'fake-chk-001', 'Fake Checking');
INSERT INTO public.import_batch (id, entity_id, connection_id, status, range_from, range_to) VALUES ('${B}', '${E}', '${C}', 'done', '2026-01-01', '2026-01-31');
INSERT INTO public.ledger_account (id, entity_id, number, name, class, normal_side, currency) VALUES ('${ACC_PARENT}', '${E}', '1-800', 'Planted parent', 'asset', 'debit', 'USD');
INSERT INTO public.ledger_account (id, entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${ACC}', '${E}', '1-900', 'Planted', 'asset', 'debit', 'USD', '${ACC_PARENT}');`; // POLY-216: a parent, so the account is on the hand predicate (the planted entry is marked manual)
const rawRow = (n: number) => `INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
  VALUES ('${E}', '${C}', '${B}', '${PA}', '2026-01-05', -1, 'USD', 'old ${n}', sha256(convert_to('mig-${n}', 'UTF8')));`;
const entryRow = (description: string) => `INSERT INTO public.journal_entry (id, entity_id, journal_number, posting_date, description, actor_kind, actor_id, created_txid, source_ref)
  VALUES ('${J}', '${E}', 1, '2026-01-05', ${description}, 'user', '${U}', pg_current_xact_id(), 'manual');`;
const lineRow = (memo: string, n = 1, amount = '0.01') => `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, memo)
  VALUES ('${J}', '${E}', ${n}, '${ACC}', 'USD', ${amount}, ${amount}, ${memo});`;
const lines = (memo: string) => lineRow(memo) + lineRow('NULL', 2, '-0.01');
const MARKER = `INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');`;
const planted = (plant: string) => `BEGIN; SET LOCAL session_replication_role = replica;\n${SEED}\n${MARKER}\n${plant}\nCOMMIT;`;

/** A database at 0038 holding SEED plus `plant`; run() applies everything after it in one invocation. */
function at0038(plant: string) {
  const dir = mkdtempSync(join(tmpdir(), 'poly191-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
  expect(tags, 'the chain has 0039 and 0040').toEqual(expect.arrayContaining(['0039_posting_tables', '0040_posting_rules']));
  const upTo = { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0039') };
  expect(upTo.entries.at(-1).tag).toMatch(/^0038_/);
  const db = freshDb();
  setJournal(dir, upTo);
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  must(planted(plant), db);
  // POLY-243: the run stops before 0067, whose postconditions refuse this planted world (P5: the planted root 1-800); 0067 over such a world is chart-reshape-migration's.
  setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0067') });
  return { db, run: () => migrateCli(db, dir) };
}
const n = (db: string, sql: string) => Number(must(sql, db).rows[0]![0]);
const applied = (db: string) => n(db, `SELECT count(*) FROM drizzle.__drizzle_migrations`);

describe('the status rename over existing rows (decision 11, D55)', () => {
  it('rows planted as draft become unposted, nothing else of them changes, and the clean ledger text is accepted [red if: no UPDATE, or the migration rewrites more]', () => {
    const m = at0038(rawRow(1) + rawRow(2) + entryRow(`'Rent — café ›'`) + lines(`'plain memo'`));
    expect(must(`SELECT DISTINCT status FROM public.raw_transaction`, m.db).rows).toEqual([['draft']]);
    const before = must(`SELECT id, payee, amount::text, posted_date::text FROM public.raw_transaction ORDER BY id`, m.db).rows;
    const r = m.run();
    expect(r.code, r.err + r.out).toBe(0);
    expect(must(`SELECT status FROM public.raw_transaction ORDER BY id`, m.db).rows).toEqual([['unposted'], ['unposted']]);
    expect(must(`SELECT id, payee, amount::text, posted_date::text FROM public.raw_transaction ORDER BY id`, m.db).rows).toEqual(before);
  });
});

describe('ledger text that already holds a hidden character fails the migration loudly (decision 2)', () => {
  for (const [label, plant, constraint] of [
    ['a description with U+202E', entryRow(`E'pay \\u202Eolleh'`) + lines(`'fine'`), 'journal_entry_description_text_check'],
    ['a line memo with U+2066', entryRow(`'fine'`) + lines(`E'memo \\u2066x'`), 'journal_line_memo_text_check'],
  ] as const) {
    it(`${label}: the run fails 23514 naming ${constraint} and leaves nothing of 0039 or 0040 [red if: the CHECK is NOT VALID, or the row is rewritten]`, () => {
      const m = at0038(plant);
      const before = applied(m.db);
      const r = m.run();
      expect(r.code, 'the migration must fail').not.toBe(0);
      expect(r.err + r.out).toContain('23514');
      expect(r.err + r.out).toContain(constraint);
      expect(applied(m.db)).toBe(before);
      expect(must(`SELECT to_regclass('public.draft') IS NULL`, m.db).rows[0]![0]).toBe('t');
      expect(n(m.db, `SELECT count(*) FROM public.journal_entry`), 'the planted row is still there').toBe(1);
    });
  }
});

// FORCE may come off around a hand-written statement (as 0023 and 0031 do) and must be back on in the same file; schema tests assert the result.
describe('0039 and 0040 never switch a guard off (D55)', () => {
  it('neither file disables a trigger or sets session_replication_role [red if: the rename or a CHECK gets past a guard that way]', () => {
    const files = readdirSync(REAL_MIGRATIONS).filter((f) => /^00(39|40)_.*\.sql$/.test(f));
    expect(files.length).toBe(2);
    for (const f of files) {
      const sql = readFileSync(join(REAL_MIGRATIONS, f), 'utf8');
      expect(sql, f).not.toMatch(/DISABLE\s+TRIGGER|session_replication_role|DISABLE\s+ROW\s+LEVEL/i);
      const code = sql.replace(/^\s*--.*$/gm, '');
      for (const [, table] of code.matchAll(/ALTER TABLE (\S+) NO FORCE ROW LEVEL SECURITY/gi)) {
        expect(code.slice(code.lastIndexOf(`${table} NO FORCE`)), `${f}: ${table} is forced again`).toContain(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
      }
    }
  });
});

// The constraints on a migrated database, one point from each of D31's ranges (test 12). CHECKs hold in replica mode too.
describe('the two ledger text CHECKs refuse every range of D31', () => {
  let db: string;
  beforeAll(() => {
    db = cloneMigrated();
    must(planted(entryRow(`'base'`) + lines(`'base'`)).replace("'1-900'", "'1950'").replace("'1-800'", "'1940'"), db); // the migrated chart's number rule: the old plant number no longer passes the CHECK
  });
  const POINTS = ['0001', '0009', '001f', '007f', '009f', '061c', '200e', '200f', '202a', '202e', '2066', '2069'];
  // a posted entry takes no line, so each try makes its own entry in the same transaction
  const fresh = (sql: string) => sql.replaceAll(`'${J}'`, `'${J2}'`).replace(`'${E}', 1, '2026-01-05'`, `'${E}', 2, '2026-01-05'`);
  const tryText = (column: 'description' | 'memo', literal: string) => psql(`BEGIN; SET LOCAL session_replication_role = replica;
    ${MARKER}
    ${column === 'description' ? fresh(entryRow(literal)) : fresh(entryRow(`'second'`) + lineRow(literal))}
    ROLLBACK;`, db);
  for (const [column, constraint] of [['description', 'journal_entry_description_text_check'], ['memo', 'journal_line_memo_text_check']] as const) {
    it(`${column}: each point is 23514 on ${constraint}; plain non-ASCII text is accepted`, () => {
      for (const p of POINTS) {
        const r = tryText(column, `E'a\\u${p}b'`);
        expect(r.sqlstate, `U+${p}: ${r.err}`).toBe('23514');
        expect(r.err, `U+${p}`).toContain(constraint);
      }
      const ok = tryText(column, `E'Caf\\u00e9 \\u2014 Assets \\u203a Cash (=1+1) \\u2030'`);
      expect(ok.ok, ok.err).toBe(true);
    });
  }
});
