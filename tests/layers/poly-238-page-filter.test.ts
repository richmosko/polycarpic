// POLY-238 (the lead's plan on POLY-238.md, item 2; SECURITY C-97 "Timing"): every table read in a statement behind the Dashboard, General
// Ledger (chart and register) and Transactions pages carries the page's entity filter, joins and subqueries included: `<alias>.entity_id =
// ${entityId}::uuid` (public.entity: `<alias>.id = …`), or the bound array as search writes it. A join on another alias's entity_id does not
// count: the planner may not carry the constant across it, and a read under the policy alone scans other entities' rows (seceng-sc6.md).
// Static, so it covers reads added later to a listed function. The functions are those the page loads were seen to run
// (process/cairn/reviews/POLY-238/reads.md, from tests/db/page-reads-plan.test.ts QA_PAGE_READS_OUT). Titles end [red if: <wrong build>].
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ARRAY, calls, reads, type Call, type Read } from './helpers/entity-filter';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** file → the functions (and sql fragments bound to a const) whose statements the pages run. */
export const PAGE_READS: Record<string, string[]> = {
  'packages/ledger/src/dashboard.ts': ['classSums', 'netWorth', 'netWorthSeries', 'balanceSheet', 'NATURE_LISTED', 'CARD_LEAVES', 'RECENT_COUNTED', 'accountGroups', 'liabilityAccounts', 'rowSeries', 'lastFed', 'recentHandEntries'],
  'packages/ledger/src/custodial.ts': ['natureTotals'],
  'packages/ledger/src/chart.ts': ['chartTree'],
  'packages/ledger/src/gl-reads.ts': ['chartBalances', 'accountRegister'],
  'packages/ledger/src/manual-reads.ts': ['entryAccounts', 'LIVE', 'manualEntries', 'linesFor', 'parents', 'bankLinesOf', 'manualEntryCount', 'liveOpenings'],
  'packages/ledger/src/reads.ts': ['tree', 'lockedLegAccounts', 'entrySummaries', 'inactiveAccounts'],
  'packages/ledger/src/review-reads.ts': ['adjustmentMatches', 'openingsBefore', 'heldInfo'],
  'packages/posting/src/recent.ts': ['recentActivity'],
  'packages/posting/src/list.ts': ['rawRead', 'savedLines', 'reviewList'],
  'packages/posting/src/reads.ts': ['categoryMapsOf', 'rulesOf'],
};

/** `<file>:<function>:<alias>` → the reason it may read without the page's filter. Every entry must match a read (no stale exceptions). */
export const EXCEPTIONS: Record<string, string> = {
  'packages/ledger/src/chart.ts:chartTree:t': 'public.tax_tag is the global list of tax codes: it has no entity_id and holds no entity\'s rows',
};

/** The page's filter: `= ${entityId}::uuid`; search's bound array is accepted too. */
const FORMS = [String.raw`=\s*\$\{\s*entityId\s*\}\s*::uuid\b`, String.raw`=\s*ANY\(\s*${ARRAY}`];

const all: Read[] = Object.entries(PAGE_READS).flatMap(([f, fns]) => reads(f, readFileSync(join(root, f), 'utf8'), FORMS).filter((r) => fns.includes(r.fn)));
const key = (r: Read) => `${r.file}:${r.fn}:${r.alias ?? r.table}`;

describe('POLY-238: every base table a page statement names carries the page\'s entity filter, or is a named exception', () => {
  it('the scan finds a table read in every listed function  [red if: a listed function is renamed or moved, so the scan misses it]', () => {
    for (const [f, fns] of Object.entries(PAGE_READS)) for (const fn of fns) expect(all.some((r) => r.file === f && r.fn === fn), `${f}:${fn}`).toBe(true);
  });
  it.each(all.map((r) => [`${r.file}:${r.line} ${r.fn}: public.${r.table}${r.alias ? ` ${r.alias}` : ''}`, r] as const))(
    '%s  [red if: read under the policy alone]', (_t, r) => {
      if (EXCEPTIONS[key(r)]) return;
      expect(r.ok, `${key(r)} needs ${r.alias ?? ''}${r.alias ? '.' : ''}${r.table === 'entity' ? 'id' : 'entity_id'} = \${entityId}::uuid, or an entry in EXCEPTIONS with its reason`).toBe(true);
    });
  it('no stale exception: each names a read the scan finds  [red if: an exception outlives its read]', () => {
    const keys = new Set(all.map(key));
    for (const k of Object.keys(EXCEPTIONS)) expect(keys.has(k), k).toBe(true);
  });
});

/**
 * `<file>:<function>:<app function>` → what it reads. A function a page statement calls reads tables the scan cannot see, so each is named here
 * with its reason, as a table read without the filter is in EXCEPTIONS. A definer among them reads past the caller's policies: its entry says
 * why that is safe.
 */
export const CALLS: Record<string, string> = {
  'packages/ledger/src/chart.ts:chartTree:app.has_role': 'the caller\'s own membership row for the entity it names (a definer; every policy calls it)',
  'packages/ledger/src/chart.ts:chartTree:app.template_treatments': 'a definer over system data: entity_type by id and the template tables by key. Nothing of an entity is read, a user\'s own type answers as an unknown id does, and the answer is the same for every caller',
  'packages/ledger/src/review-reads.ts:heldInfo:app.feed_start_at': 'an invoker: the feed ranges of the entity and account it is given, under the caller\'s policies',
};
const allCalls: Call[] = Object.entries(PAGE_READS).flatMap(([f, fns]) => calls(f, readFileSync(join(root, f), 'utf8')).filter((c) => fns.includes(c.fn)));
const callKey = (c: Call) => `${c.file}:${c.fn}:app.${c.name}`;

describe('POLY-259: every app function a page statement calls is named with what it reads', () => {
  it.each(allCalls.map((c) => [`${c.file}:${c.line} ${c.fn}: app.${c.name}()`, c] as const))('%s  [red if: a page reads through a function nobody looked at]', (_t, c) => {
    expect(CALLS[callKey(c)], `${callKey(c)} needs an entry in CALLS saying what the function reads`).toBeTruthy();
  });
  it('no stale entry: each names a call the scan finds  [red if: an entry outlives its call]', () => {
    const keys = new Set(allCalls.map(callKey));
    for (const k of Object.keys(CALLS)) expect(keys.has(k), k).toBe(true);
  });
  it('the scan finds a call in a planted statement, whatever the spacing', () => {
    expect(calls('plant.ts', 'async function p(tx, entityId) { await tx.execute(sql`SELECT app . peek (1), public.f(2) FROM public.entity e WHERE e.id = ${entityId}::uuid`); }').map((c) => [c.fn, c.name])).toEqual([['p', 'peek']]);
  });
});

describe('the page check bites on planted text', () => {
  const plant = (body: string) => reads('plant.ts', `async function p(tx, entityId) { await tx.execute(sql\`${body}\`); }`, FORMS);
  it('a join on the other alias\'s entity_id is a miss; the page\'s own filter on each alias is a pass', () => {
    expect(plant('SELECT 1 FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id WHERE l.entity_id = ${entityId}::uuid').map((r) => [r.alias, r.ok])).toEqual([['l', true], ['e', false]]);
    expect(plant('SELECT 1 FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id WHERE l.entity_id = ${entityId}::uuid').map((r) => [r.alias, r.ok])).toEqual([['l', true], ['e', false]]);
    expect(plant('SELECT 1 FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = ${entityId}::uuid AND e.id = l.entry_id WHERE l.entity_id = ${entityId}::uuid').map((r) => r.ok)).toEqual([true, true]);
  });
  it('a correlated subquery does not borrow the outer filter; another variable does not count', () => {
    expect(plant('SELECT 1 FROM public.journal_entry e WHERE e.entity_id = ${entityId}::uuid AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)').map((r) => [r.alias, r.ok])).toEqual([['e', true], ['r', false]]);
    expect(plant('SELECT 1 FROM public.draft d WHERE d.entity_id = ${otherId}::uuid')[0]!.ok).toBe(false);
  });
});
