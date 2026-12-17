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
import { ARRAY, reads, type Read } from './helpers/entity-filter';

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
