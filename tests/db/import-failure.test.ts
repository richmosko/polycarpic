// POLY-196 (ruling.md §3, Addendum 1; seceng SC9): migration 0066_import_failure. import_batch gains failure_code and failure_rows; a failed batch always
// has a code, a running or done one never; the row codes carry a count >= 1 and the others none; old failed batches are backfilled
// 'unrecorded'; poly_worker may update the two columns. Refusals assert the SQLSTATE and the constraint name, each beside an admitted twin.
// Titles end [red if: <wrong build>]. Red today: there is no migration 0066.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { psql } from './helpers/pg';
import { ID, importFixture, must, seedBatch, seedConnection, type ImportFx } from './helpers/import';

const CODES = [
  'parser_unavailable', 'parser_timeout', 'parser_crashed', 'parse_failed', 'input_too_large', 'answer_too_large', 'too_many_rows', 'answer_invalid',
  'row_shape', 'row_field', 'row_range', 'row_account', 'row_duplicate', 'run_timeout', 'internal', 'unrecorded',
];
const ROW_CODES = ['row_shape', 'row_field', 'row_range', 'row_account', 'row_duplicate'];

let f: ImportFx;
let db: string;
let conn: string;
beforeAll(async () => {
  f = await importFixture();
  db = f.db;
  conn = seedConnection(db, f.S.entity, ID.manager);
});
afterAll(async () => { await f?.close(); });

/** Sets a batch's status and failure fields as the superuser; the result carries the SQLSTATE. */
const set = (status: string, code: string | null, rows: number | null) => {
  const b = seedBatch(db, f.S.entity, conn, 'running');
  const lit = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v}'`);
  return psql(`UPDATE public.import_batch SET status = '${status}', finished_at = now(), failure_code = ${lit(code)}, failure_rows = ${lit(rows)} WHERE id = '${b}'`, db);
};
const refusedBy = (r: ReturnType<typeof psql>, constraint: string) => { expect(r.sqlstate, r.err).toBe('23514'); expect(r.err).toContain(constraint); };

describe('the columns and the grant', () => {
  it('failure_code text NULL and failure_rows integer NULL exist [red if: a column is missing or typed otherwise]', () => {
    expect(must(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'import_batch' AND column_name IN ('failure_code', 'failure_rows') ORDER BY 1`, db).rows)
      .toEqual([['failure_code', 'text', 'YES'], ['failure_rows', 'integer', 'YES']]);
  });
  it('poly_worker may UPDATE both columns; poly_app may not [red if: the grant is missing, or given to web]', () => {
    const priv = (role: string, col: string) => must(`SELECT has_column_privilege('${role}', 'public.import_batch', '${col}', 'UPDATE')`, db).rows[0]![0];
    expect([priv('poly_worker', 'failure_code'), priv('poly_worker', 'failure_rows')]).toEqual(['t', 't']);
    expect([priv('poly_app', 'failure_code'), priv('poly_app', 'failure_rows')]).toEqual(['f', 'f']);
  });
  it('an UPDATE of failure_code by poly_app is 42501 (SC9) [red if: the columns are granted to web]', () => {
    const r = psql(`UPDATE public.import_batch SET failure_code = 'internal'`, db, { role: 'poly_app' });
    expect(r.sqlstate, r.err).toBe('42501');
    expect(r.err).toMatch(/permission denied/i);
  });
  it('the three named CHECKs exist on import_batch [red if: a check is dropped or renamed]', () => {
    const names = must(`SELECT conname FROM pg_constraint WHERE conrelid = 'public.import_batch'::regclass AND contype = 'c' AND conname LIKE 'import_batch_failure%' ORDER BY 1`, db).rows.map((r) => r[0]);
    expect(names).toEqual(['import_batch_failure_check', 'import_batch_failure_code_check', 'import_batch_failure_rows_check']);
  });
});

describe('import_batch_failure_check: failed if and only if a code', () => {
  it('failed with a code is admitted', () => expect(set('failed', 'internal', null).ok).toBe(true));
  it('failed with no code is 23514 [red if: a failed batch can say nothing about why]', () => refusedBy(set('failed', null, null), 'import_batch_failure_check'));
  it('done with a code is 23514 [red if: a finished batch can carry a failure]', () => refusedBy(set('done', 'internal', null), 'import_batch_failure_check'));
  it('running with a code is 23514', () => refusedBy(set('running', 'parser_timeout', null), 'import_batch_failure_check'));
  it('done with no code is admitted', () => expect(set('done', null, null).ok).toBe(true));
});

describe('import_batch_failure_code_check: the 16 codes', () => {
  for (const code of CODES) {
    it(`${code} is admitted [red if: the CHECK lacks it]`, () => expect(set('failed', code, ROW_CODES.includes(code) ? 1 : null).ok).toBe(true));
  }
  it('any other code is 23514 [red if: the column takes free text]', () => refusedBy(set('failed', 'bogus', null), 'import_batch_failure_code_check'));
  it('the CHECK admits exactly the codes the package exports [red if: the two lists drift]', async () => {
    const { IMPORT_FAILURE_CODES } = await import('../../packages/import/src/failure.ts');
    expect([...IMPORT_FAILURE_CODES].sort()).toEqual([...CODES].sort());
  });
});

describe('import_batch_failure_rows_check: a count for row codes only', () => {
  for (const code of ROW_CODES) {
    it(`${code} with 1 row is admitted; with NULL or 0 it is 23514 [red if: a row refusal can record no count]`, () => {
      expect(set('failed', code, 1).ok).toBe(true);
      refusedBy(set('failed', code, null), 'import_batch_failure_rows_check');
      refusedBy(set('failed', code, 0), 'import_batch_failure_rows_check');
    });
  }
  it('a non-row code with a count is 23514; with NULL it is admitted [red if: a count can sit beside a timeout]', () => {
    refusedBy(set('failed', 'parser_timeout', 2), 'import_batch_failure_rows_check');
    expect(set('failed', 'parser_timeout', null).ok).toBe(true);
  });
});

describe('the backfill (0066 over existing batches)', () => {
  let old: string;
  let dir: string;
  const at = (id: string) => must(`SELECT status, coalesce(failure_code, '-'), coalesce(failure_rows::text, '-') FROM public.import_batch WHERE id = '${id}'`, old).rows[0];
  let ids: { failed: string; done: string; running: string };
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'poly196-mig-'));
    cpSync(REAL_MIGRATIONS, dir, { recursive: true });
    const full = journalOf(dir);
    old = freshDb();
    setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0066') });
    const first = migrateCli(old, dir);
    if (first.code !== 0) throw new Error(`migrate to 0065 failed: ${first.err}${first.out}`);
    // Three batches as 0065 holds them. Seeded as the superuser with session_replication_role = replica, so the foreign keys to an entity and a
    // connection (which this file does not need) do not fire; the table's own CHECKs still apply.
    const e = '00000000-0000-4000-8000-000000196e01';
    const cid = '00000000-0000-4000-8000-000000196c01';
    const b = (s: string) => must(`SET session_replication_role = replica; INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to${s === 'running' ? '' : ', finished_at'}) VALUES ('${e}', '${cid}', '${s}', '2026-01-01', '2026-01-31'${s === 'running' ? '' : ', now()'}) RETURNING id`, old).rows.at(-1)![0]!;
    ids = { failed: b('failed'), done: b('done'), running: b('running') };
    setJournal(dir, full);
    const second = migrateCli(old, dir);
    if (second.code !== 0) throw new Error(`0066 failed over existing rows: ${second.err}${second.out}`);
  });
  it('an old failed batch reads unrecorded with no count; done and running batches have no code [red if: the backfill misses, or runs after the CHECK and fails]', () => {
    expect(at(ids.failed)).toEqual(['failed', 'unrecorded', '-']);
    expect(at(ids.done)).toEqual(['done', '-', '-']);
    expect(at(ids.running)).toEqual(['running', '-', '-']);
  });
});
