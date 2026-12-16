// POLY-219: migration 0056 over rows that already exist (ruling §2.5, seceng SC10, SC11). The chain is migrated to 0055, a world is planted through
// the product (routes and @poly/ledger): a posted import, a grouped import of two bank rows, a hand entry and its correction, and one import
// reversed alone by the old reverse-only writer (the shape X4 now refuses, which only an older ledger can hold). Then 0056 runs.
// Expected: the migration reads and writes no row, so every planted row is unchanged; the older shape stays and is counted by SC11's query (the
// count a populated ledger reports to the Principal); the planted imports correct after it. Red before 0056: the chain has no 0056.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { must } from './helpers/pg';
import { fedWorld } from './helpers/feeds';
import { asUser, rowsOf, type World } from './helpers/posting';
import { correctRoute, line, pair, posted } from './helpers/manual';
import { bankTotal, correctImport, draftsOf, importBody, postedImport } from './helpers/import-correct';
import { correctEntry } from '../../packages/ledger/src/index.ts';

let db: string;
let dir: string;
let full: any;
let w: World;
let single: Awaited<ReturnType<typeof postedImport>>;
let grouped: Awaited<ReturnType<typeof postedImport>>;
let older: Awaited<ReturnType<typeof postedImport>>;
let hand: { original: string; replacement: string };
let before: Record<string, string[][]>;
let run: { code: number; out: string; err: string };

const SC11 = `SELECT count(*) FROM public.draft d WHERE d.entry_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = d.entity_id AND r.reverses_entry_id = d.entry_id)`;
const snapshot = (): Record<string, string[][]> => ({
  entries: rowsOf(db, `SELECT id, journal_number::text, posting_date::text, description, coalesce(source_ref, ''), coalesce(reverses_entry_id::text, ''), coalesce(replaces_entry_id::text, ''), actor_id, created_at::text FROM public.journal_entry ORDER BY id`),
  lines: rowsOf(db, `SELECT entry_id, line_no::text, account_id, native_amount::text, base_amount::text, coalesce(memo, '') FROM public.journal_line ORDER BY entry_id, line_no`),
  drafts: rowsOf(db, `SELECT id, coalesce(entry_id::text, ''), version::text, actor_id, coalesce(memo, ''), updated_at::text FROM public.draft ORDER BY id`),
  raws: rowsOf(db, `SELECT id, status FROM public.raw_transaction ORDER BY id`),
  chain: rowsOf(db, `SELECT * FROM public.journal_chain ORDER BY 1, 2`),
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'poly219-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  full = journalOf(dir);
  const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
  db = freshDb();
  setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0056') });
  const first = migrateCli(db, dir);
  if (first.code !== 0) throw new Error(`migrate to 0055 failed: ${first.err}${first.out}`);
  // POLY-215 Addendum 3 point 3: a schema shim at the cut. HEAD's code reads and writes ledger_account.contra (0059); the shim supplies only that, with
  // the value 0059 gives every existing row, and is dropped before the migration under test, so it and then 0059 run on the schema they were written for.
  must('ALTER TABLE public.ledger_account ADD COLUMN contra boolean NOT NULL DEFAULT false; GRANT INSERT (contra) ON public.ledger_account TO poly_app;', db);
  // POLY-209: the same shim for entity.chart_template (0060), which HEAD's createEntity writes; dropped with contra before the second migrate.
  must('ALTER TABLE public.entity ADD COLUMN chart_template text; GRANT INSERT (chart_template) ON public.entity TO poly_app;', db);
  connect(db);
  w = await fedWorld(db);
  single = await postedImport(w, 1);
  grouped = await postedImport(w, 2);
  older = await postedImport(w, 2);
  await asUser(w.manager, (_q, tx) => correctEntry(tx, older.entry, null)); // admitted at 0055: no X4 yet
  const o = await posted(w, pair(w.expenses, w.suspense));
  const c = await correctRoute(w, w.manager, o.entryId, { kind: 'entry', postingDate: '2026-01-15', description: 'hand, corrected', lines: pair(w.expenses, w.suspense, '11.00') });
  if (c.status !== 201) throw new Error(`hand correction at 0055: ${c.status} ${c.text}`);
  hand = { original: o.entryId, replacement: c.body.replacement.entryId };
  before = snapshot();
  expect(tags.some((t) => t.startsWith('0056_')), 'the chain has 0056').toBe(true);
  must('ALTER TABLE public.entity DROP COLUMN chart_template;', db); // POLY-209: the 0060 shim goes first
  must('ALTER TABLE public.ledger_account DROP COLUMN contra;', db); // POLY-215 Addendum 3 point 3: the shim is gone before the second migrate
  setJournal(dir, full);
  run = migrateCli(db, dir);
}, 300_000);
afterAll(async () => { await disconnect(); });

describe('0056 over a ledger that already holds imports and corrections (§2.5)', () => {
  it('applies with exit 0  [red if: a postcondition reads or refuses an existing row]', () => {
    expect(run.code, run.err + run.out).toBe(0);
    expect(rowsOf(db, `SELECT count(*) FROM pg_trigger WHERE tgname IN ('journal_entry_41_import_repoint', 'journal_entry_49_reversed_drafts', 'draft_49_entry_live') AND tgenabled = 'A'`)).toEqual([['3']]);
  });
  it('changes no journal row, line, draft, bank row or chain link  [red if: the migration backfills or re-points]', () => {
    expect(snapshot()).toEqual(before);
  });
  it('SC11: the older shape (an import reversed alone, its two drafts left on it) stays and is counted by the staging query: 2  [red if: the migration fails on it, or silently moves the drafts]', () => {
    expect(rowsOf(db, SC11)).toEqual([['2']]);
    expect(draftsOf(db, older.entry)).toHaveLength(2);
  });
  it('the planted single and grouped imports correct after 0056, every draft moving to R; the hand correction is still its chain\'s live end  [red if: a pre-0056 entry is not correctable]', async () => {
    const a = await correctImport(w, w.manager, single.entry, importBody([line(w.suspense, 'debit', bankTotal(single.rows))]));
    expect(draftsOf(db, a.replacement.entryId)).toEqual([...single.drafts].sort());
    const b = await correctImport(w, w.manager, grouped.entry, importBody([line(w.income, 'debit', bankTotal(grouped.rows))]));
    expect(draftsOf(db, b.replacement.entryId)).toEqual([...grouped.drafts].sort());
    expect(rowsOf(db, `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id = '${hand.replacement}'`)).toEqual([['0']]);
    expect(rowsOf(db, `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id = '${hand.original}'`)).toEqual([['1']]);
  });
});

describe('0059 after the migration under test (POLY-215 Addendum 3 point 3; seceng S13)', () => {
  it('ledger_account.contra exists, NOT NULL, false on every row: 0059\'s CHECK validated a populated ledger  [red if: the shim outlives the cut or 0059 aborts]', () => {
    expect(run.code, run.err + run.out).toBe(0);
    expect(rowsOf(db, `SELECT attnotnull::text FROM pg_attribute WHERE attrelid = 'public.ledger_account'::regclass AND attname = 'contra' AND NOT attisdropped`)).toEqual([['true']]);
    expect(rowsOf(db, `SELECT count(*)::text, count(*) FILTER (WHERE contra)::text FROM public.ledger_account`)[0]![1]).toBe('0');
    expect(Number(rowsOf(db, `SELECT count(*)::text FROM public.ledger_account`)[0]![0])).toBeGreaterThan(0);
  });
});
