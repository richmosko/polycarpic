// POLY-225 ruling §3 ("every searched read carries the bound array") and SC1/SC6 (security.md), after verdict.md @ 6d0815d7e: three reads
// in searchPosted (draft d, the final journal_entry j, rv in live()) ran under the policy alone and were missed by reading. This check is
// static, so it covers tables added later: in the search sources, every base table a statement names (FROM or JOIN public.<table> <alias>)
// carries its own `<alias>.entity_id = ANY(<the bound array>)` (for public.entity, `<alias>.id = ANY(…)`), or is a named exception below
// with its reason. A statement is any sql`…` or sql.raw(`…`) template. Titles end [red if: <wrong build>].
//
// linkedLegs (packages/ledger/src/manual-reads.ts, one entity per statement, seceng-225's SC1 ruling) is outside the search sources and so
// outside this scan; it needs no entry here.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCES = ['packages/ledger/src/search.ts', 'packages/posting/src/search.ts'];

/** `<file>:<function>:<alias>` → the reason it may read without the array. Every entry must match a read (no stale exceptions). */
export const EXCEPTIONS: Record<string, string> = {};

import { reads, type Read } from './helpers/entity-filter';

const key = (r: Read) => `${r.file}:${r.fn}:${r.alias ?? r.table}`;
const all = SOURCES.flatMap((f) => reads(f, readFileSync(join(root, f), 'utf8')));

describe('§3: every base table a search statement names carries the bound entity array, or is a named exception', () => {
  it('the scan finds the search statements (at least the three groups, the Journal ID and the entity list)', () => {
    expect(all.length).toBeGreaterThanOrEqual(10);
    for (const fn of ['searchAccounts', 'searchPosted', 'searchJournal', 'searchUnposted', 'search']) expect(all.some((r) => r.fn === fn), fn).toBe(true);
  });
  it.each(all.map((r) => [`${r.file}:${r.line} ${r.fn}: public.${r.table}${r.alias ? ` ${r.alias}` : ''}`, r] as const))(
    '%s  [red if: read under the policy alone]', (_t, r) => {
      if (EXCEPTIONS[key(r)]) return;
      expect(r.ok, `${key(r)} needs ${r.alias ?? ''}${r.alias ? '.' : ''}${r.table === 'entity' ? 'id' : 'entity_id'} = ANY(<bound array>), or an entry in EXCEPTIONS with its reason`).toBe(true);
    });
  it('no stale exception: each names a read the scan finds  [red if: an exception outlives its read]', () => {
    const keys = new Set(all.map(key));
    for (const k of Object.keys(EXCEPTIONS)) expect(keys.has(k), k).toBe(true);
  });
});

describe('the check bites on planted text', () => {
  const plant = (body: string) => reads('plant.ts', `async function p(tx, entityIds) { await tx.execute(sql\`${body}\`); }`);
  it('a join without the array is a miss; with it, a pass', () => {
    expect(plant('SELECT 1 FROM public.raw_transaction r JOIN public.draft d ON d.entity_id = r.entity_id WHERE r.entity_id = ANY(${ids(entityIds)})').map((r) => [r.alias, r.ok])).toEqual([['r', true], ['d', false]]);
    expect(plant('SELECT 1 FROM public.draft d WHERE d.entity_id = ANY(${ids(entityIds)})')[0]!.ok).toBe(true);
  });
  it('another alias\'s array does not count; a literal list does not count; an EXISTS inside sql.raw is scanned', () => {
    expect(plant('SELECT 1 FROM public.journal_entry j WHERE x.entity_id = ANY(${ids(entityIds)})')[0]!.ok).toBe(false);
    expect(plant("SELECT 1 FROM public.journal_entry j WHERE j.entity_id = ANY('{}')")[0]!.ok).toBe(false);
    const raw = reads('plant.ts', 'const live = (e) => sql.raw(`NOT EXISTS (SELECT 1 FROM public.journal_entry rv WHERE rv.entity_id = ${e}.entity_id)`);');
    expect(raw.map((r) => [r.fn, r.alias, r.ok])).toEqual([['live', 'rv', false]]);
  });
  it('an alias reused by a correlated subquery does not borrow the outer read\'s array; an alias reused for another table neither', () => {
    expect(plant('SELECT 1 FROM public.journal_line l WHERE l.entity_id = ANY(${ids(entityIds)}) AND (SELECT 1 FROM public.journal_line l WHERE l.entry_id = x.id)').map((r) => r.ok)).toEqual([true, false]);
    expect(plant('SELECT 1 FROM public.ledger_account c WHERE c.entity_id = ANY(${ids(entityIds)}) UNION SELECT 1 FROM public.custodial_account c WHERE c.id = $1').map((r) => [r.table, r.ok])).toEqual([['ledger_account', true], ['custodial_account', false]]);
  });
  it('the entity table counts its id; an unaliased read counts the bare column', () => {
    expect(plant('SELECT id FROM public.entity WHERE id = ANY(${sql.param(visible)}::uuid[])')[0]!.ok).toBe(true);
    expect(plant('SELECT 1 FROM public.entity en WHERE en.name = $1')[0]!.ok).toBe(false);
  });
});
