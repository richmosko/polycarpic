// POLY-216f, SC1 and ruling §2, §10.3, §10.4: the database refuses an entry with no marker (journal_entry_marked, migration 0054).
// Red before 0054: the constraint does not exist, so an unmarked non-reversal entry inserts. Every refusal asserts SQLSTATE 23514 and the exact
// message of the constraint; every guard has a positive case that it admits. Each case runs twice, as poly_app (a manager session) and as the
// superuser under session_replication_role = replica (a CHECK fires there, a trigger does not), and once more with USER triggers disabled.
// Planted fault shown red (the NULL trap, SC1): the ruling's first text `(reverses IS NULL AND source_ref IN (...)) OR (...)` is NULL on a NULL
// marker and admits it; `semantics control` runs both expressions on a scratch table so the difference is a measured fact, not a claim.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { openSuper, failOf } from './helpers/ledger';
import { world, type World } from './helpers/posting';
import { asUser, one, rawEntry, rawLine, rowsOf } from './helpers/manual';
import { MARKERS, T216 } from './helpers/adjust';

let db: string;
let w: World;
let orig: string; // a committed, marked, balanced original to reverse
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  orig = await asUser(w.manager, async (q) => {
    const id = await rawEntry(q, w, 'manual');
    await rawLine(q, w, id, 1, w.expenses, '10.0000');
    await rawLine(q, w, id, 2, w.income, '-10.0000');
    return id;
  });
});
afterAll(() => disconnect());

const INSERT = `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref, reverses_entry_id) VALUES ($1, DATE '2026-01-15', 'qa', $2, $3) RETURNING id`;
type Mode = 'poly_app' | 'replica' | 'triggers-off';
const SENTINEL = 'qa-rollback';
const MODES: Mode[] = ['poly_app', 'replica', 'triggers-off'];

/** One insert in the given mode. Resolves to the failure (code and message) or null when the statement was admitted. Nothing is kept: every mode rolls back. */
async function insertIn(mode: Mode, marker: string | null, reverses: string | null): Promise<{ code: string; message: string } | null> {
  if (mode === 'poly_app') {
    // The insert runs, then the callback throws a sentinel so nothing commits; a different error is the insert's own refusal.
    try {
      await asUser(w.manager, async (q) => { await q(INSERT, [w.e, marker, reverses]); throw new Error(SENTINEL); });
    } catch (e: any) {
      const x = e?.code ? e : (e?.cause ?? e);
      if (String(x.message) === SENTINEL || String(e?.message) === SENTINEL) return null;
      return { code: String(x.code ?? ''), message: String(x.message ?? e) };
    }
    return null;
  }
  const c = await openSuper(db, w.manager.id);
  try {
    if (mode === 'replica') await c.q(`SET LOCAL session_replication_role = replica`);
    else await c.q(`ALTER TABLE public.journal_entry DISABLE TRIGGER USER`);
    if (mode === 'replica') return await failOf(c.q(INSERT, [w.e, marker, reverses]));
    // `DISABLE TRIGGER USER` also switches off the stamp trigger (ENABLE ALWAYS is disabled too), which fills the NOT NULL stamp columns; the fixture supplies them,
    // so the only thing left to refuse the row is the constraint (a missing column would answer 23502 first: a fixture fault, not a build fault).
    return await failOf(c.q(
      `INSERT INTO public.journal_entry (entity_id, journal_number, posting_date, description, actor_kind, actor_id, source_ref, reverses_entry_id, created_txid)
       VALUES ($1, 900000000 + (random() * 1000000)::bigint, DATE '2026-01-15', 'qa', 'user', $4, $2, $3, pg_current_xact_id()) RETURNING id`,
      [w.e, marker, reverses, w.manager.id]));
  } finally {
    await c.end();
  }
}
describe.each(MODES)('journal_entry_marked as %s', (mode) => {
  const refuses = async (marker: string | null, reverses: string | null) => {
    const got = await insertIn(mode, marker, reverses);
    expect(got, `an entry marked ${JSON.stringify(marker)}${reverses ? ' (a reversal)' : ''} must be refused`).not.toBeNull();
    expect(got!.code).toBe('23514');
    expect(got!.message).toContain(T216.CHECK_MESSAGE);
  };
  // The first assertion of the file (SC1): the one thing criterion 6 names.
  it('a non-reversal entry with source_ref NULL is refused', () => refuses(null, null));
  it.each(['Manual', '', 'other'])('a non-reversal entry marked %j (outside the four) is refused', (m) => refuses(m, null));
  it('a reversal carrying a marker is refused, even import', () => refuses('import', orig));
  it('a reversal carrying no marker passes the constraint', async () => {
    const got = await insertIn(mode, null, orig);
    // poly_app's insert may still meet the hand triggers later (commit time); the CHECK is what is asserted: no 23514 from this constraint.
    if (got) expect(got.message).not.toContain(T216.CHECK_NAME);
    else expect(got).toBeNull();
  });
  it.each(MARKERS)('a non-reversal entry marked %s passes the constraint', async (m) => {
    const got = await insertIn(mode, m, null);
    if (got) expect(got.message).not.toContain(T216.CHECK_NAME);
  });
});

describe('the constraint as the catalog holds it (SC1 pin)', () => {
  it('exists, is not validated, and is a CASE that is never NULL on a NULL marker', () => {
    const row = rowsOf(db, `SELECT convalidated::text, pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = '${T216.CHECK_NAME}' AND conrelid = 'public.journal_entry'::regclass`)[0];
    expect(row, 'journal_entry_marked does not exist').toBeDefined();
    expect(row![0], 'NOT VALID: older unmarked rows stay readable and a restore loads them').toBe('false');
    const def = row![1]!.replace(/\s+/g, ' ');
    expect(def).toMatch(/CASE WHEN \(?reverses_entry_id IS NULL\)? THEN/);
    expect(def).toContain('source_ref IS NOT NULL');
    for (const m of MARKERS) expect(def, m).toContain(`'${m}'`);
    expect(def).toMatch(/ELSE \(?source_ref IS NULL\)? END/);
    expect(def).toMatch(/NOT VALID$/);
  });
  it('is the only constraint of that name and is attached to journal_entry only', () => {
    expect(rowsOf(db, `SELECT conrelid::regclass::text FROM pg_constraint WHERE conname = '${T216.CHECK_NAME}'`)).toEqual([['journal_entry']]);
  });
});

describe('semantics control (why SC1 is a blocker): the ruling\'s first expression admits a NULL marker, SC1\'s does not', () => {
  it('on a scratch table, §2 as first written admits (NULL, NULL); the SC1 form refuses it', async () => {
    const c = await openSuper(db, null, null);
    try {
      await c.q(`CREATE TEMP TABLE t_first (reverses uuid, source_ref text, CHECK ((reverses IS NULL AND source_ref IN ('import','manual','opening','adjustment')) OR (reverses IS NOT NULL AND source_ref IS NULL)))`);
      await c.q(`CREATE TEMP TABLE t_sc1 (reverses uuid, source_ref text, CHECK (CASE WHEN reverses IS NULL THEN source_ref IS NOT NULL AND source_ref IN ('import','manual','opening','adjustment') ELSE source_ref IS NULL END))`);
      await c.q(`INSERT INTO t_first VALUES (NULL, NULL)`); // admitted: the fault the test guards against
      const refusedSc1 = await failOf(c.q(`INSERT INTO t_sc1 VALUES (NULL, NULL)`));
      expect(refusedSc1?.code).toBe('23514');
      expect(one(db, `SELECT 1`)).toBe('1'); // the connection used above is still sane
    } finally {
      await c.end();
    }
  });
});
