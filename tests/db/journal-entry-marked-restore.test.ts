// POLY-216f, SC7 (seceng-conditions.md) and ruling §2 "Existing rows": journal_entry_marked is NOT VALID so a ledger that holds older unmarked rows
// still restores, and a restore that skips triggers (pg_restore --disable-triggers) does not remove the constraint.
// The older ledger is built in a cloned database: the constraint is dropped, one unmarked non-reversal entry is inserted, and the constraint is put
// back with the catalog's own definition (NOT VALID). Then the real tools: pg_dump -Fc, pg_restore into a fresh database, as the restore script does.
// Red before 0054: there is no constraint to carry, so the first assertion (the definition exists) fails.
// Local runs need the pgtap server container (pg_dump and pg_restore run inside it); CI runs the same through POLY_TEST_PG_URL with the runner's tools.
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { openSuper } from './helpers/ledger';
import { psql, server } from './helpers/pg';
import { connect, disconnect } from './helpers/web-api';
import { world, rowsOf, type World } from './helpers/posting';
import { T216 } from './helpers/adjust';

let db: string;
let w: World;
let unmarked: string;
let def = '';
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  def = rowsOf(db, `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = '${T216.CHECK_NAME}' AND conrelid = 'public.journal_entry'::regclass`)[0]?.[0] ?? ''; // '' before 0054: the first case then fails on the missing constraint
  const c = await openSuper(db, w.manager.id);
  try {
    if (def) await c.q(`ALTER TABLE public.journal_entry DROP CONSTRAINT ${T216.CHECK_NAME}`);
    unmarked = (await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description) VALUES ($1, DATE '2026-01-15', 'older unmarked') RETURNING id`, [w.e]))[0].id;
    await c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 10, 10), ($1, $2, 2, $4, 'USD', -10, -10)`, [unmarked, w.e, w.expenses, w.income]);
    await c.commit(); // the deferred triggers fire here; an ALTER TABLE in the same transaction would refuse with pending trigger events
  } finally {
    await c.end();
  }
  if (def) {
    const d = await openSuper(db, w.manager.id);
    try {
      await d.q(`ALTER TABLE public.journal_entry ADD CONSTRAINT ${T216.CHECK_NAME} ${def}`);
      await d.commit();
    } finally {
      await d.end();
    }
  }
}, 120_000);
afterAll(() => disconnect());

const tool = (name: 'pg_dump' | 'pg_restore', args: string[], input?: Buffer) => {
  const s = server();
  const [cmd, argv] = s.container ? ['docker', ['exec', '-i', s.container, name, '-U', 'postgres', ...args]] : [name, [...args, '--dbname', s.superUrl]];
  const r = spawnSync(cmd as string, argv as string[], { input, maxBuffer: 256 * 1024 * 1024, timeout: 300_000 });
  return { code: r.status ?? 127, out: r.stdout as Buffer, err: String(r.stderr ?? '') };
};
let n = 0;
function restoreInto(flags: string[]): string {
  const target = `qa_restore_${Date.now().toString(36)}_${++n}`;
  const dump = tool('pg_dump', ['-Fc', '-d', db]);
  expect(dump.code, dump.err).toBe(0);
  const made = psql(`CREATE DATABASE ${target}`, 'postgres');
  expect(made.ok, made.err).toBe(true);
  const back = tool('pg_restore', [...flags, '-d', target], dump.out);
  expect(back.code, back.err).toBe(0);
  return target;
}

describe('SC7: the older ledger carries the constraint through a restore', () => {
  it('the fixture is an older ledger: the constraint exists NOT VALID and one unmarked non-reversal entry is stored', () => {
    expect(def, 'journal_entry_marked does not exist yet (0054)').not.toBe('');
    expect(def).toMatch(/NOT VALID$/);
    expect(rowsOf(db, `SELECT source_ref IS NULL FROM public.journal_entry WHERE id = '${unmarked}'`)).toEqual([['t']]);
  });
  it('a plain restore loads the unmarked row; the constraint is present afterwards and still convalidated = false', () => {
    const target = restoreInto([]);
    expect(rowsOf(target, `SELECT count(*) FROM public.journal_entry WHERE id = '${unmarked}' AND source_ref IS NULL`)).toEqual([['1']]);
    expect(rowsOf(target, `SELECT convalidated::text FROM pg_constraint WHERE conname = '${T216.CHECK_NAME}' AND conrelid = 'public.journal_entry'::regclass`)).toEqual([['false']]);
  });
  it('after a restore with --disable-triggers an unmarked insert is refused 23514 by the constraint (a trigger would not have fired)', () => {
    const target = restoreInto(['--disable-triggers']);
    // the stamp trigger is ENABLE ALWAYS (it fires in replica mode too) and wants an identity marker; the transaction is rolled back
    const r = psql(`BEGIN;\nSET LOCAL session_replication_role = replica;\nINSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${w.manager.id}', NULL, 'session');\nINSERT INTO public.journal_entry (entity_id, posting_date, description) VALUES ('${w.e}', DATE '2026-01-16', 'after the restore');\nROLLBACK;`, target);
    expect(r.ok, 'the insert must be refused').toBe(false);
    expect(r.sqlstate, r.err).toBe('23514');
    expect(r.err).toContain(T216.CHECK_MESSAGE);
  });
});
