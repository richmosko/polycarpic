// POLY-190 C11 (ruling §5 C11, seceng S8, S9): an exact pin of every row-level-security policy in public and app, and of the RLS and FORCE flags of
// every table in those schemas, against tests/db/helpers/rls-policies.json. The fixture is read from the migrations' text (every CREATE, ALTER and
// DROP POLICY, and every ENABLE/FORCE ROW LEVEL SECURITY, in migration order), never from a catalog. Each policy's USING and WITH CHECK are compared
// by deparse: the fixture's expression is created as a twin policy on the same table in a rolled-back transaction, and the server's text of the
// twin must equal the live policy's. Each weakening S9 and S8 name is planted in a rolled-back transaction and shown red. Titles end [red if: <fault>].
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { psql, ROOT } from './helpers/pg';

type Policy = { schema: string; table: string; name: string; permissive: 'PERMISSIVE' | 'RESTRICTIVE'; cmd: string; roles: string[]; qual: string | null; with_check: string | null };
const FX: { policies: Policy[]; tables: [string, 'on' | 'off', 'force' | 'noforce'][] } = JSON.parse(readFileSync(join(ROOT, 'tests', 'db', 'helpers', 'rls-policies.json'), 'utf8'));

const key = (p: { schema: string; table: string; name: string }) => `${p.schema}.${p.table}.${p.name}`;
const head = (p: Policy) => `${key(p)} ${p.permissive} ${p.cmd} {${[...p.roles].map((r) => r.toLowerCase()).sort().join(',')}}`;
const twin = (p: Policy, i: number) =>
  `CREATE POLICY qa_pin_${i} ON ${p.schema}.${p.table} AS ${p.permissive} FOR ${p.cmd} TO ${p.roles.join(', ')}${p.qual === null ? '' : ` USING (${p.qual})`}${p.with_check === null ? '' : ` WITH CHECK (${p.with_check})`};`;

type Snapshot = { heads: string[]; deparse: string[]; flags: string[] };
/** The live policies, the deparse comparison and the flags, read after `setup` in one transaction that is rolled back. */
function snapshot(db: string, setup = ''): Snapshot {
  const r = psql(`BEGIN;
    ${setup}
    CREATE TEMP TABLE qa_live ON COMMIT DROP AS
      SELECT schemaname::text AS s, tablename::text AS t, policyname::text AS n, permissive, cmd, ARRAY(SELECT lower(x) FROM unnest(roles) x ORDER BY 1) AS roles, qual, with_check
        FROM pg_policies WHERE schemaname IN ('public', 'app');
    ${FX.policies.map(twin).join('\n')}
    SELECT 'H', s || '.' || t || '.' || n || ' ' || permissive || ' ' || cmd || ' {' || array_to_string(roles, ',') || '}' FROM qa_live ORDER BY 2;
    SELECT 'D', l.s || '.' || l.t || '.' || l.n, (md5(coalesce(l.qual, '-')) = md5(coalesce(p.qual, '-')) AND md5(coalesce(l.with_check, '-')) = md5(coalesce(p.with_check, '-')))::text
      FROM qa_live l JOIN (VALUES ${FX.policies.map((p, i) => `('${p.schema}', '${p.table}', '${p.name}', 'qa_pin_${i}')`).join(', ')}) f(s, t, n, twin) ON f.s = l.s AND f.t = l.t AND f.n = l.n
      JOIN pg_policies p ON p.schemaname = f.s AND p.tablename = f.t AND p.policyname = f.twin ORDER BY 2;
    SELECT 'T', n.nspname || '.' || c.relname || ' ' || CASE WHEN c.relrowsecurity THEN 'on' ELSE 'off' END || ' ' || CASE WHEN c.relforcerowsecurity THEN 'force' ELSE 'noforce' END
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname IN ('public', 'app') AND c.relkind IN ('r', 'p') ORDER BY 2;
    ROLLBACK;`, db);
  expect(r.ok, r.err.slice(-800)).toBe(true);
  const of = (k: string) => r.rows.filter((x) => x[0] === k).map((x) => x.slice(1).join(' '));
  return { heads: of('H'), deparse: of('D'), flags: of('T') };
}
const want = {
  heads: FX.policies.map(head).sort(),
  flags: FX.tables.map((t) => t.join(' ')).sort(),
};
/** The differences of a snapshot from the fixture, empty when it holds. */
const diff = (s: Snapshot) => ({
  missing: want.heads.filter((h) => !s.heads.includes(h)),
  extra: s.heads.filter((h) => !want.heads.includes(h)),
  expression: s.deparse.filter((d) => !d.endsWith(' true')).map((d) => d.split(' ')[0]),
  unmatched: FX.policies.length - s.deparse.length,
  flags: { missing: want.flags.filter((f) => !s.flags.includes(f)), extra: s.flags.filter((f) => !want.flags.includes(f)) },
});
const CLEAN = { missing: [], extra: [], expression: [], unmatched: 0, flags: { missing: [], extra: [] } };

let db: string;
beforeAll(() => { db = cloneMigrated(); });

describe('C11 / S9 / S8: the policies and flags are exactly the fixture', () => {
  it('every policy in public and app (schema, table, name, kind, command, roles, USING, WITH CHECK) and every table\'s RLS and FORCE flag match  [red if: a policy or a flag differs from what the migrations build]', () => {
    expect(FX.policies.length).toBeGreaterThan(200);
    expect(diff(snapshot(db))).toEqual(CLEAN);
  });
});

describe('each weakening is red (planted in a rolled-back transaction)', () => {
  const a = FX.policies.find((p) => p.schema === 'public' && p.table === 'journal_entry' && p.qual !== null && p.qual !== 'true')!;
  it('a policy dropped  [red if: the pin misses a missing policy]', () => {
    expect(diff(snapshot(db, `DROP POLICY ${a.name} ON public.journal_entry;`)).missing).toEqual([head(a)]);
  });
  it('a qual widened to true  [red if: the pin compares names only]', () => {
    expect(diff(snapshot(db, `ALTER POLICY ${a.name} ON public.journal_entry USING (true);`)).expression).toEqual([key(a)]);
  });
  it('an extra PERMISSIVE policy (it ORs with the others)  [red if: the pin is a subset check]', () => {
    expect(diff(snapshot(db, `CREATE POLICY qa_wide ON public.journal_entry AS PERMISSIVE FOR SELECT TO poly_app USING (true);`)).extra).toEqual(['public.journal_entry.qa_wide PERMISSIVE SELECT {poly_app}']);
  });
  it('a policy flipped PERMISSIVE to RESTRICTIVE, same expression  [red if: the kind is not pinned]', () => {
    const roles = a.roles.join(', ');
    const d = diff(snapshot(db, `DROP POLICY ${a.name} ON public.journal_entry;
      CREATE POLICY ${a.name} ON public.journal_entry AS RESTRICTIVE FOR ${a.cmd} TO ${roles}${a.qual === null ? '' : ` USING (${a.qual})`}${a.with_check === null ? '' : ` WITH CHECK (${a.with_check})`};`));
    expect([d.missing, d.extra]).toEqual([[head(a)], [head({ ...a, permissive: 'RESTRICTIVE' })]]);
  });
  it('one FORCE left off (S8)  [red if: the flags are not pinned]', () => {
    expect(diff(snapshot(db, 'ALTER TABLE public.journal_entry NO FORCE ROW LEVEL SECURITY;')).flags.extra).toEqual(['public.journal_entry on noforce']);
  });
  it('RLS switched off on a pinned table is caught (S8)  [red if: the on/off flag is not pinned]', () => {
    const [t, , force] = FX.tables.find(([x, on]) => on === 'on' && x === 'public.journal_entry')!;
    expect(diff(snapshot(db, `ALTER TABLE ${t} DISABLE ROW LEVEL SECURITY;`)).flags.extra).toEqual([`${t} off ${force}`]);
  });
  it('a new table in public with RLS left off is caught (S8 scope: every table is pinned, not only those with a policy)  [red if: only tables with a policy are pinned]', () => {
    expect(diff(snapshot(db, 'CREATE TABLE public.qa_unpinned (id int);')).flags.extra).toEqual(['public.qa_unpinned off noforce']);
  });
});
