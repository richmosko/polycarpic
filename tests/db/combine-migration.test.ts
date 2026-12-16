// POLY-223: migration 0058 over rows that already exist (ruling §2.8, §8.2, §8.3; seceng SC1; AC 5, 6). The chain is migrated to 0057 and a world is
// planted through the product: imports of one date, a grouped import, an ungroup, a 1→1 correction and a hand entry and its correction, every chain
// row at version 1. Then 0058 runs. Expected: no row and no stored hash changes; the old rows verify under verify.sql and verify-v1.sql; the
// pre-0058 imports combine after it; every row written after the cut-over, of every kind, is version 2; the chain holding both verifies.
// Red before 0058: the chain has no 0058.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { must } from './helpers/pg';
import { fedWorld } from './helpers/feeds';
import { debit, rowsOf, type World } from './helpers/posting';
import { correctRoute, line, pair, posted } from './helpers/manual';
import { correctImportRoute, importBody } from './helpers/import-correct';
import { eachAlone, grouped, ungroupRoute, type Grouped } from './helpers/import-ungroup';
import { algOf, body, combineLedger, combineRoute, recomputed, verify } from './helpers/import-combine';
import { verifyWithFile } from './helpers/chain';

let db: string;
let dir: string;
let w: World;
let A: Grouped;
let B: Grouped;
let G: Grouped;
let before: Record<string, string[][]>;
let run: { code: number; out: string; err: string };

const snapshot = (): Record<string, string[][]> => ({
  entries: rowsOf(db, `SELECT id, journal_number::text, posting_date::text, description, coalesce(source_ref, ''), coalesce(reverses_entry_id::text, ''), coalesce(replaces_entry_id::text, ''), actor_id, created_at::text FROM public.journal_entry ORDER BY id`),
  lines: rowsOf(db, `SELECT entry_id, line_no::text, account_id, native_amount::text, base_amount::text, coalesce(memo, '') FROM public.journal_line ORDER BY entry_id, line_no`),
  drafts: rowsOf(db, `SELECT id, coalesce(entry_id::text, ''), version::text, actor_id, coalesce(memo, ''), updated_at::text FROM public.draft ORDER BY id`),
  raws: rowsOf(db, `SELECT id, status, encode(dedup_hash, 'hex') FROM public.raw_transaction ORDER BY id`),
  chain: rowsOf(db, `SELECT entity_id, journal_number::text, entry_id, encode(prev_hash, 'hex'), encode(entry_hash, 'hex'), alg_version::text FROM public.journal_chain ORDER BY 1, 2`),
  heads: rowsOf(db, `SELECT entity_id, last_number::text, head_number::text, encode(head_hash, 'hex') FROM public.entity_journal_counter ORDER BY 1`),
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'poly223-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  db = freshDb();
  setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0058') });
  const first = migrateCli(db, dir);
  if (first.code !== 0) throw new Error(`migrate to 0057 failed: ${first.err}${first.out}`);
  // POLY-215 Addendum 3 point 3: a schema shim at the cut. HEAD's code reads and writes ledger_account.contra (0059); the shim supplies only that, with
  // the value 0059 gives every existing row, and is dropped before the migration under test, so it and then 0059 run on the schema they were written for.
  must('ALTER TABLE public.ledger_account ADD COLUMN contra boolean NOT NULL DEFAULT false; GRANT INSERT (contra) ON public.ledger_account TO poly_app;', db);
  // POLY-209: the same shim for entity.chart_template (0060), which HEAD's createEntity writes; dropped with contra before the second migrate.
  must('ALTER TABLE public.entity ADD COLUMN chart_template text; GRANT INSERT (chart_template) ON public.entity TO poly_app;', db);
  connect(db);
  w = await fedWorld(db);
  A = await grouped(w, [{ amount: '-10.00', payee: 'Before A' }]);
  B = await grouped(w, [{ amount: '-20.00', payee: 'Before B' }]);
  G = await grouped(w, [{ amount: '-1.00', payee: 'Before G1' }, { amount: '-2.00', payee: 'Before G2' }]);
  const U = await grouped(w, [{ amount: '-3.00', payee: 'Before U1' }, { amount: '-4.00', payee: 'Before U2' }]);
  const u = await ungroupRoute(w, w.manager, U.entry, eachAlone(U.rows, w.suspense));
  if (u.status !== 201) throw new Error(`ungroup at 0057: ${u.status} ${u.text}`);
  const K = await grouped(w, [{ amount: '-5.00', payee: 'Before K' }]);
  const k = await correctImportRoute(w, w.manager, K.entry, importBody([line(w.suspense, 'debit', '5.00')]));
  if (k.status !== 201) throw new Error(`correction at 0057: ${k.status} ${k.text}`);
  const o = await posted(w, pair(w.expenses, w.suspense));
  const c = await correctRoute(w, w.manager, o.entryId, { kind: 'entry', postingDate: '2026-01-15', description: 'hand, corrected', lines: pair(w.expenses, w.suspense, '11.00') });
  if (c.status !== 201) throw new Error(`hand correction at 0057: ${c.status} ${c.text}`);
  before = snapshot();
  expect(full.entries.some((e: { tag: string }) => e.tag.startsWith('0058_')), 'the chain has 0058').toBe(true);
  must('ALTER TABLE public.entity DROP COLUMN chart_template;', db); // POLY-209: the 0060 shim goes first
  must('ALTER TABLE public.ledger_account DROP COLUMN contra;', db); // POLY-215 Addendum 3 point 3: the shim is gone before the second migrate
  setJournal(dir, full);
  run = migrateCli(db, dir);
}, 300_000);
afterAll(async () => { await disconnect(); });

describe('0058 over a ledger that already holds every kind of entry (§2.8; §8.3)', () => {
  it('applies with exit 0  [red if: a postcondition reads or refuses an existing row]', () => {
    expect(run.code, run.err + run.out).toBe(0);
  });
  it('every chain row before the migration was version 1; after it no entry, line, draft, bank row, chain row or head changed, stored hashes byte for byte  [red if: the migration re-hashes old rows]', () => {
    expect(new Set(before.chain!.map((r) => r[5]))).toEqual(new Set(['1']));
    expect(before.chain!.length).toBeGreaterThanOrEqual(10);
    expect(snapshot()).toEqual(before);
  });
  it('the link table starts empty', () => {
    expect(rowsOf(db, `SELECT count(*)::text FROM public.journal_entry_original`)).toEqual([['0']]);
  });
  it('the all-v1 chain verifies under verify.sql (app.verify_chain) and under verify-v1.sql from the checkout', () => {
    expect(verify(db, w.e)[0]).toBe('ok');
    expect(verifyWithFile(db, 'verify-v1.sql', w.e)[0]).toBe('ok');
  });
});

describe('after the cut-over (SC1; §8.2; AC 5)', () => {
  it('two pre-0058 imports combine; R and the reversals are version 2  [red if: an old entry cannot be an original]', async () => {
    const out = await combineLedger(w, w.manager, body([A.entry, B.entry], [debit(w.expenses, '30.00')]));
    expect(algOf(db, out.entry.entryId)).toBe(2);
    for (const v of out.reversals) expect(algOf(db, v.entryId)).toBe(2);
  });
  it('a plain posting, a hand entry, a 1→1 correction, an ungroup and a combine written now are all version 2  [red if: the cut-over applies to combine rows only]', async () => {
    const plain = await grouped(w, [{ amount: '-6.00' }]);
    expect(algOf(db, plain.entry), 'plain posting').toBe(2);
    const hand = await posted(w, pair(w.expenses, w.suspense));
    expect(algOf(db, hand.entryId), 'hand entry').toBe(2);
    const k = await correctImportRoute(w, w.manager, plain.entry, importBody([line(w.suspense, 'debit', '6.00')]));
    expect(k.status, k.text).toBe(201);
    expect(algOf(db, k.body.replacement.entryId), 'correction').toBe(2);
    const u = await ungroupRoute(w, w.manager, G.entry, eachAlone(G.rows, w.suspense));
    expect(u.status, u.text).toBe(201);
    for (const e of u.body.entries) expect(algOf(db, e.entryId), 'ungroup successor').toBe(2);
    const X = await grouped(w, [{ amount: '-7.00' }]);
    const Y = await grouped(w, [{ amount: '-8.00' }]);
    const cmb = await combineRoute(w.e, w.manager, body([X.entry, Y.entry], [line(w.expenses, 'debit', '15.00')]));
    expect(cmb.status, cmb.text).toBe(201);
    expect(algOf(db, cmb.body.entry.entryId), 'combine').toBe(2);
  });
  it('the chain holds 1…1 then 2…2, never 2 before 1; it verifies ok; every stored hash is the reference encoder\'s at its own version  [red if: the verifier judges every row at one version]', () => {
    const algs = rowsOf(db, `SELECT alg_version::text FROM public.journal_chain WHERE entity_id = '${w.e}' ORDER BY journal_number`).map((r) => r[0]);
    const firstTwo = algs.indexOf('2');
    expect(firstTwo).toBeGreaterThan(0);
    expect(algs.slice(0, firstTwo).every((a) => a === '1') && algs.slice(firstTwo).every((a) => a === '2')).toBe(true);
    expect(verify(db, w.e)[0]).toBe('ok');
    for (const r of recomputed(db, w.e)) expect(r.stored, `journal number ${r.number} at version ${r.alg}`).toBe(r.expected);
  });
  it('verify-v1.sql on the mixed chain: unknown_alg at the first v2 row (an old verifier never passes a v2 row)', () => {
    const first = Number(rowsOf(db, `SELECT min(journal_number)::text FROM public.journal_chain WHERE entity_id = '${w.e}' AND alg_version = 2`)[0]![0]);
    expect(verifyWithFile(db, 'verify-v1.sql', w.e).slice(0, 2)).toEqual(['unknown_alg', String(first)]);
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
