// POLY-110 R3 (arch-ruling.md; security-conditions S24, S25, A1, A2, B4): the exported table list is derived from the catalog and held
// two-way against `packages/ledger/export/lists.json`; columns likewise; a table with `entity_id` and no RLS is picked up; the six
// exclusions are exactly the ruled ones. Red first: a hand-typed list, a table not placed, a newly granted column not placed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as ledger from '../../packages/ledger/src/index.ts';
import { ROOT, must } from './helpers/pg';
import { ID, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { EXCLUDED_TABLES, EXPORT_TABLES } from './helpers/export';

let f: LedgerFx;
beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

const rows = (sql: string) => must(sql, f.db).rows;
const lists = (): { excludedTables: unknown; neverExport: unknown; exported: Record<string, string[]> } =>
  JSON.parse(readFileSync(join(ROOT, 'packages/ledger/export/lists.json'), 'utf8'));
/** The file's exclusion list as {table → reason}: an object keyed by table, or an array of {table, reason}. */
const excluded = (): Record<string, string> => {
  const x = lists().excludedTables;
  return Array.isArray(x) ? Object.fromEntries(x.map((e: any) => [e.table, e.reason])) : (x as Record<string, string>);
};
const neverExport = (): string[] => {
  const x = lists().neverExport;
  return Array.isArray(x) ? x.map((e: any) => (typeof e === 'string' ? e : `${e.table}.${e.column}`)) : Object.keys(x as object);
};
/** Every relation (kinds r, p) in public and app with an entity_id column: the catalog's side of the list, no RLS filter (A1). */
const catalogTables = (): string[] => rows(`SELECT n.nspname || '.' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'entity_id' AND NOT a.attisdropped
  WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'app') ORDER BY 1`).map((r) => r[0]!);
/** What a table's list entry leaves unplaced: in the catalog but in neither list, or in a list but not in the catalog. */
const unplaced = (catalog: string[], exported: string[], excl: string[]) => ({
  missing: catalog.filter((t) => !exported.includes(t) && !excl.includes(t)),
  stale: [...exported, ...excl].filter((t) => !catalog.includes(t)),
});
const tableNames = (x: unknown[]): string[] => x.map((t: any) => (typeof t === 'string' ? t : t.schema ? `${t.schema}.${t.table}` : t.table ?? t.name)).sort();

describe('R3 the derived list against the catalog (S24)', () => {
  it('the catalog tables with entity_id are exactly the exported and the excluded lists, counted from the two helper lists  [red: a table not placed, a stale entry]', () => {
    const cat = catalogTables();
    expect(cat).toHaveLength(EXPORT_TABLES.length + EXCLUDED_TABLES.length);
    expect(unplaced(cat, Object.keys(lists().exported), Object.keys(excluded()))).toEqual({ missing: [], stale: [] });
    expect(Object.keys(lists().exported).sort()).toEqual([...EXPORT_TABLES].sort());
  });
  it('the exclusion list is exactly the ruled tables of the helper (POLY-194: app.connection_request, the revoke queue, is the seventh), each with a reason', () => {
    const ex = excluded();
    expect(Object.keys(ex).sort()).toEqual([...EXCLUDED_TABLES].sort());
    for (const [t, reason] of Object.entries(ex)) expect(String(reason).trim().length, `reason for ${t}`).toBeGreaterThan(10);
  });
  it('exportTables(tx) on the live catalog returns the 18 tables (POLY-223: + journal_entry_original; POLY-204: + entity_import_settings), nothing hand-typed  [red: a list typed by hand]', async () => {
    const got = tableNames(await f.tenant(ID.owner, (tx) => (ledger as any).exportTables(tx)));
    expect(got).toEqual([...EXPORT_TABLES].sort());
  });
  it('INVERSION CANARY: a table with entity_id and no RLS, made after the migration, is derived and is reported unplaced', async () => {
    const before = tableNames(await f.tenant(ID.owner, (tx) => (ledger as any).exportTables(tx)));
    expect(before).not.toContain('public.qa_canary_no_rls');
    must(`CREATE TABLE public.qa_canary_no_rls (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL)`, f.db);
    try {
      const after = tableNames(await f.tenant(ID.owner, (tx) => (ledger as any).exportTables(tx)));
      expect(after).toContain('public.qa_canary_no_rls');
      const cat = catalogTables();
      expect(cat).toContain('public.qa_canary_no_rls');
      expect(unplaced(cat, Object.keys(lists().exported), Object.keys(excluded())).missing, 'CI must fail until it is placed').toEqual(['public.qa_canary_no_rls']);
    } finally { must(`DROP TABLE public.qa_canary_no_rls`, f.db); }
  });
});

describe('R3 columns (S25, A1)', () => {
  const columns = (t: string): { name: string; granted: boolean }[] => {
    const [s, n] = t.split('.');
    return rows(`SELECT a.attname, has_column_privilege('poly_app', c.oid, a.attnum, 'SELECT')::text FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = '${s}' AND c.relname = '${n}' AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`)
      .map((r) => ({ name: r[0]!, granted: r[1] === 'true' }));
  };
  it('per exported table: catalog columns = exported ∪ neverExport ∪ not-granted, both ways  [red: a column newly granted to poly_app and not placed]', () => {
    const never = neverExport();
    for (const t of EXPORT_TABLES) {
      const cols = columns(t);
      const exp = lists().exported[t] ?? [];
      const wantExported = cols.filter((c) => c.granted && !never.includes(`${t}.${c.name}`)).map((c) => c.name);
      expect([...exp].sort(), `${t} exported columns`).toEqual(wantExported.sort());
      const placed = new Set([...exp, ...never.filter((x) => x.startsWith(`${t}.`)).map((x) => x.slice(t.length + 1)), ...cols.filter((c) => !c.granted).map((c) => c.name)]);
      expect(cols.map((c) => c.name).filter((c) => !placed.has(c)), `${t} columns not placed`).toEqual([]);
    }
  });
  it('sealed provider_connection columns are not granted to poly_app, so they are not exported (S7)', () => {
    const exp = lists().exported['public.provider_connection']!;
    for (const c of ['enc', 'ciphertext', 'key_id']) expect(exp, c).not.toContain(c);
    expect(exp).toContain('id');
  });
  it('a column newly granted to poly_app is not exported until placed  [red fault: grant a sealed column, then the two-way check above fails]', () => {
    const sealed = columns('public.provider_connection').find((c) => !c.granted);
    expect(sealed, 'provider_connection has at least one column poly_app cannot read (the sealed ones)').toBeDefined();
    must(`GRANT SELECT (${sealed!.name}) ON public.provider_connection TO poly_app`, f.db);
    try {
      const now = columns('public.provider_connection').find((c) => c.name === sealed!.name)!;
      expect(now.granted).toBe(true);
      expect(lists().exported['public.provider_connection']).not.toContain(sealed!.name);
      expect(neverExport()).not.toContain(`public.provider_connection.${sealed!.name}`);
    } finally { must(`REVOKE SELECT (${sealed!.name}) ON public.provider_connection FROM poly_app`, f.db); }
  });
});

describe('A1 export and purge are separate lists (D1)', () => {
  it('the tables the purge deletes by policy today leave raw imports and drafts out; the export carries them', () => {
    const purged = rows(`SELECT DISTINCT schemaname || '.' || tablename FROM pg_policies WHERE cmd IN ('DELETE', 'ALL') AND 'poly_purge' = ANY (roles::text[]) ORDER BY 1`).map((r) => r[0]!);
    expect(purged.length).toBeGreaterThan(0);
    for (const t of ['public.raw_transaction', 'public.draft']) {
      expect(EXPORT_TABLES).toContain(t);
      expect(purged, `${t} has no poly_purge DELETE policy today; the export list is not the purge-policy list`).not.toContain(t);
    }
    // the export excludes audit_event, which the purge keeps, and four tables the purge deletes (A1)
    for (const t of ['public.membership', 'public.invitation', 'public.notification']) expect(excluded()).toHaveProperty([t]);
  });
});
