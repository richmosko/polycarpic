// POLY-225 migration 0062_search (ruling.md §2 steps 1–6 @ c5a0a87f5; security.md SC3). The chain is migrated to 0061, rows are made
// through the product and by superuser SQL, then 0062 runs. Expected: the three generated columns exactly as ruled, every old row carrying
// its vector, the partial index, no index of any kind on a *_search column or using full text, ts_match_* not leakproof, no definer reading
// a *_search column, the one column grant, and app.refuse_raw_change as 0040's body with the one compare changed, so a bank row still posts
// and a payee still cannot change. Titles end [red if: <wrong build>]. Red before 0062: the chain has no 0062.
import { cpSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { ROOT, psql } from './helpers/pg';
import { fedWorld } from './helpers/feeds';
import { one, rowsOf, statusOf, type World } from './helpers/posting';
import { handEntry, postedBank, waiting } from './helpers/search';

const SEARCH_COLUMNS = [
  { table: 'raw_transaction', column: 'payee_search', source: 'payee' },
  { table: 'journal_entry', column: 'description_search', source: 'description' },
  { table: 'journal_line', column: 'memo_search', source: 'memo' },
] as const;
const FIVE = ['raw_transaction', 'journal_entry', 'journal_line', 'ledger_account', 'custodial_account'];
const OLD_COMPARE = "(pg_catalog.to_jsonb(NEW) - 'status') IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - 'status')";
const NEW_COMPARE = "(pg_catalog.to_jsonb(NEW) - 'status' - 'payee_search') IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - 'status' - 'payee_search')";
const RAW_REFUSAL = { code: '42501', message: 'a raw transaction changes only from unposted to posted' };

let db: string;
let dir: string;
let w: World;
let fnBefore: string[];
let trigBefore: string[][];
let run: { code: number; out: string; err: string };
const fnMeta = () => rowsOf(db, `SELECT p.proowner::regrole::text, coalesce(array_to_string(p.proconfig, ','), ''), coalesce(p.proacl::text, ''), p.prosecdef::text, p.provolatile::text
  FROM pg_proc p WHERE p.oid = 'app.refuse_raw_change()'::regprocedure`)[0]!;
const trigs = () => rowsOf(db, `SELECT tgname, tgfoid::regprocedure::text, tgtype::text, tgenabled FROM pg_trigger WHERE tgrelid = 'public.raw_transaction'::regclass AND tgname = 'raw_transaction_80_change'`);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'poly225-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  db = freshDb();
  setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0062') });
  const first = migrateCli(db, dir);
  if (first.code !== 0) throw new Error(`migrate to 0061 failed: ${first.err}${first.out}`);
  connect(db);
  w = await fedWorld(db);
  // before 0062: a posted bank row (entry description from its memo, a line memo), a hand entry with a memo, a hand line with none, a waiting row
  await postedBank(w, 'Before Bank', { memo: 'Before described', lineMemo: 'Before line memo' });
  await handEntry(w, 'Before hand', { memo: null });
  waiting(w, 'Before Waiting');
  fnBefore = fnMeta();
  trigBefore = trigs();
  setJournal(dir, full);
  run = migrateCli(db, dir);
}, 240_000);
afterAll(async () => { await disconnect(); });

describe('0062 runs over existing rows', () => {
  it('migrates cleanly to the head, whose last entry is 0062_search  [red: no 0062]', () => {
    expect(run.code, `${run.err}${run.out}`).toBe(0);
    const tags = (journalOf(REAL_MIGRATIONS).entries as { tag: string }[]).map((e) => e.tag);
    expect(tags).toContain('0062_search');
    expect(readdirSync(REAL_MIGRATIONS)).toContain('0062_search.sql');
  });
  it.each(SEARCH_COLUMNS)('$table.$column is STORED generated as to_tsvector(\'simple\'::regconfig, $source)  [red if: \'english\', not stored, or another column]', ({ table, column, source }) => {
    const r = rowsOf(db, `SELECT a.attgenerated, pg_get_expr(d.adbin, d.adrelid), format_type(a.atttypid, a.atttypmod) FROM pg_attribute a
      JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = 'public.${table}'::regclass AND a.attname = '${column}' AND NOT a.attisdropped`);
    expect(r).toEqual([['s', `to_tsvector('simple'::regconfig, ${source})`, 'tsvector']]);
  });
  it.each(SEARCH_COLUMNS)('every $table row made before 0062 carries its vector, equal to the simple vector of $source (NULL only where $source is NULL)  [red if: a row skipped]', ({ table, column, source }) => {
    expect(Number(one(db, `SELECT count(*) FROM public.${table}`)), 'the fixture made rows').toBeGreaterThan(0);
    expect(one(db, `SELECT count(*)::text FROM public.${table} WHERE ${column} IS DISTINCT FROM to_tsvector('simple'::regconfig, ${source})`)).toBe('0');
    expect(one(db, `SELECT count(*)::text FROM public.${table} WHERE ${source} IS NOT NULL AND ${column} IS NULL`)).toBe('0');
  });
  it('a line memo that is NULL has a NULL memo_search (step 3), and one exists in the fixture', () => {
    expect(Number(one(db, `SELECT count(*) FROM public.journal_line WHERE memo IS NULL AND memo_search IS NULL`))).toBeGreaterThan(0);
  });
  it('the old payee matches by word prefix in the simple configuration (fixture of the read: "befo" finds Before Bank)', () => {
    expect(one(db, `SELECT count(*)::text FROM public.raw_transaction WHERE payee_search @@ to_tsquery('simple', 'befo:* & bank:*')`)).toBe('1');
  });
});

describe('indexes (step 4; SC3: no full-text index, no content oracle)', () => {
  it('raw_transaction_unposted_idx is (entity_id, posted_date DESC) WHERE status = \'unposted\'  [red if: missing or another shape]', () => {
    const def = one(db, `SELECT pg_get_indexdef('public.raw_transaction_unposted_idx'::regclass)`);
    expect(def).toBe("CREATE INDEX raw_transaction_unposted_idx ON public.raw_transaction USING btree (entity_id, posted_date DESC) WHERE (status = 'unposted'::text)");
  });
  it('no index of any kind names a *_search column, and none on the five tables uses @@, to_tsvector, gin or gist  [red: a planted GIN index]', () => {
    const bad = rowsOf(db, `SELECT c.relname, pg_get_indexdef(i.indexrelid) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
      WHERE i.indrelid = ANY (ARRAY[${FIVE.map((t) => `'public.${t}'::regclass`).join(', ')}])
        AND (pg_get_indexdef(i.indexrelid) ~* '(_search|@@|to_tsvector|using gin|using gist)')`);
    expect(bad).toEqual([]);
    const anyIndex = rowsOf(db, `SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
      WHERE a.attname ~ '_search$'`);
    expect(anyIndex).toEqual([]);
  });
  it('ts_match_vq and ts_match_tq stay proleakproof = false  [red if: either is marked leakproof]', () => {
    expect(rowsOf(db, `SELECT proname, proleakproof::text FROM pg_proc WHERE proname IN ('ts_match_vq', 'ts_match_tq') ORDER BY 1`)).toEqual([['ts_match_tq', 'false'], ['ts_match_vq', 'false']]);
  });
  it('no SECURITY DEFINER function reads a *_search column  [red if: a definer serves search]', () => {
    expect(rowsOf(db, `SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.prosrc ~ '(payee_search|description_search|memo_search)'`)).toEqual([]);
  });
});

describe('grants (step 5; SC3)', () => {
  it('poly_app reads all three columns; the only column ACL entry on them is poly_app SELECT on journal_entry.description_search  [red if: the grant is missing or wider]', () => {
    for (const { table, column } of SEARCH_COLUMNS) expect(one(db, `SELECT has_column_privilege('poly_app', 'public.${table}', '${column}', 'SELECT')::text`), `${table}.${column}`).toBe('true');
    const acl = rowsOf(db, `SELECT c.relname, a.attname, x.grantee::regrole::text, x.privilege_type FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid,
      LATERAL aclexplode(a.attacl) x WHERE a.attname ~ '_search$' AND a.attacl IS NOT NULL ORDER BY 1, 2, 3, 4`);
    expect(acl).toEqual([['journal_entry', 'description_search', 'poly_app', 'SELECT']]);
  });
  it('no role but the owner may INSERT or UPDATE a *_search column  [red if: a write grant]', () => {
    const roles = rowsOf(db, `SELECT rolname FROM pg_roles WHERE rolname LIKE 'poly\\_%' ORDER BY 1`).map((r) => r[0]!);
    for (const { table, column } of SEARCH_COLUMNS) {
      const owner = one(db, `SELECT relowner::regrole::text FROM pg_class WHERE oid = 'public.${table}'::regclass`);
      for (const r of roles.filter((x) => x !== owner)) for (const p of ['INSERT', 'UPDATE']) {
        expect(one(db, `SELECT has_column_privilege('${r}', 'public.${table}', '${column}', '${p}')::text`), `${r} ${p} ${table}.${column}`).toBe('false');
      }
    }
  });
  it('the three columns are in neverExport (packages/ledger/export/lists.json)  [red if: one is missing]', () => {
    const x = JSON.parse(readFileSync(join(ROOT, 'packages/ledger/export/lists.json'), 'utf8')).neverExport;
    const never: string[] = Array.isArray(x) ? x.map((e: any) => (typeof e === 'string' ? e : `${e.table}.${e.column}`)) : Object.keys(x);
    for (const { table, column } of SEARCH_COLUMNS) expect(never).toContain(`public.${table}.${column}`);
  });
});

describe('app.refuse_raw_change (step 6; SC3, S8)', () => {
  it('its body is 0040\'s, word for word, with the one compare changed  [red if: any other branch differs]', () => {
    const src040 = readFileSync(join(REAL_MIGRATIONS, readdirSync(REAL_MIGRATIONS).find((f) => f.startsWith('0040'))!), 'utf8');
    const body040 = /CREATE FUNCTION app\.refuse_raw_change\(\)[\s\S]*?AS \$fn\$([\s\S]*?)\$fn\$/.exec(src040)![1]!;
    expect(body040).toContain(OLD_COMPARE);
    const want = body040.replace(OLD_COMPARE, NEW_COMPARE);
    const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
    expect(flat(one(db, `SELECT prosrc FROM pg_proc WHERE oid = 'app.refuse_raw_change()'::regprocedure`))).toBe(flat(want));
  });
  it('owner, search_path, grants, definer flag and the trigger are unchanged  [red if: any moved]', () => {
    expect(fnMeta()).toEqual(fnBefore);
    expect(trigs()).toEqual(trigBefore);
  });
  it('a bank row posts after 0062 (the flip is admitted)  [red if: 0062 without the replacement: 42501 on every post]', async () => {
    const p = await postedBank(w, 'After Bank');
    expect(statusOf(db, p.raw.id)).toBe('posted');
  });
  it('an UPDATE of payee on an unposted row is still 42501 with 0040\'s message  [red if: the compare drops payee]', () => {
    const r = waiting(w, 'Frozen Payee');
    const x = psql(`UPDATE public.raw_transaction SET payee = 'Changed Payee' WHERE id = '${r.id}'`, db);
    // psql's verbose form puts the SQLSTATE before the message: "ERROR:  42501: <message>"
    expect({ code: x.sqlstate, message: /ERROR:\s+(?:[0-9A-Z]{5}:\s+)?(.*)/.exec(x.err)?.[1]?.trim() }).toEqual(RAW_REFUSAL);
    expect(one(db, `SELECT payee FROM public.raw_transaction WHERE id = '${r.id}'`)).toBe('Frozen Payee');
  });
  it('replica mode does not bypass it (ENABLE ALWAYS kept)  [red if: 0062 re-creates the trigger without ENABLE ALWAYS]', () => {
    const r = waiting(w, 'Replica Payee');
    const x = psql(`SET session_replication_role = replica; UPDATE public.raw_transaction SET payee = 'Changed' WHERE id = '${r.id}'`, db);
    expect(x.sqlstate).toBe(RAW_REFUSAL.code);
  });
});
