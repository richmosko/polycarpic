// POLY-107 test seam for the ledger files: one migrated database, the tenancy seed (O owner, M manager, V viewer of E; X
// outsider with own Person F), accounts seeded as superuser, and posting through the real withSession as poly_app.
// Objects the build must provide (names from arch-ruling.md and security-conditions.md): public.ledger_account,
// public.journal_entry, public.journal_line, public.entity_journal_counter; migrations 0033 (tables) and 0034 (rules).
import { expect, vi } from 'vitest';
import { REAL_MIGRATIONS, dbEnv, freshDb, migrateCli } from './api';
import { must, psql, server } from './pg';
import { pgmod } from './second-step';
import { ID, seedTenancy, type Seed } from './tenancy';
import { tenantBy } from './handle';

const SID = '22222222-2222-4222-8222-222222222222';
export type Tx = any;
export type Fail = { code: string; message: string; constraint?: string };

export type LedgerFx = {
  db: string;
  S: Seed;
  tenant: <T>(uid: string, fn: (tx: Tx) => Promise<T>) => Promise<T>;
  /** As tenant, but every call enters on its own session: concurrent calls for one user do not replace each other's handle. */
  tenantFresh: <T>(uid: string, fn: (tx: Tx) => Promise<T>) => Promise<T>;
  q: (tx: Tx, text: string, p?: unknown[]) => Promise<any[]>;
  rawQuery: (tx: Tx, text: string, p: unknown[]) => Promise<{ rowCount: number | null; rows: unknown[] }>;
  close: () => Promise<void>;
};

export async function ledgerFixture(): Promise<LedgerFx> {
  const db = freshDb();
  const r = migrateCli(db, REAL_MIGRATIONS);
  expect(r.code, r.err + r.out).toBe(0);
  vi.resetModules();
  const st: any = await import('../../../packages/db/src/startup.ts');
  await st.close();
  st.configure({ app: dbEnv('poly_app', db), auth: dbEnv('poly_auth', db), worker: dbEnv('poly_worker', db), max: 4 });
  const m: any = await import('../../../packages/db/src/index.ts');
  const auth: any = await import('../../../packages/db/src/auth.ts');
  const { provisionPerson } = await import('../../../packages/tenancy/src/index.ts');
  const q = (tx: Tx, text: string, p?: unknown[]) => auth.clientOf(tx).query(text, p).then((x: any) => x.rows);
  const tenant = tenantBy(m, db, SID);
  const S = await seedTenancy({ db, tenant, q, provisionPerson });
  const rawQuery = (tx: Tx, text: string, p: unknown[]) => auth.clientOf(tx).query(text, p);
  const tenantFresh = tenantBy(m, db);
  return { db, S, tenant, tenantFresh, q, rawQuery, close: async () => { await st?.close?.(); } };
}

export { ID };

/** Resolve to the failure's SQLSTATE, message and constraint, or fail the test when nothing was refused. */
export async function fail(p: Promise<unknown>): Promise<Fail> {
  try { await p; } catch (e: any) {
    const x = e?.code ? e : (e?.cause ?? e);
    return { code: String(x.code ?? ''), message: String(x.message ?? e), constraint: x.constraint };
  }
  throw new Error('expected a refusal, but the statement and commit succeeded');
}

/** Superuser: two accounts (asset "cash", income "sales") for an entity, in USD. Returns their ids. */
let seedN = 100;
export function seedAccounts(db: string, entity: string, _tag = ''): { cash: string; sales: string } {
  // POLY-65: the base chart owns 1000 and 4000 and every number matches ^[1-7][0-9]{3}(-[0-9]{3})*$, so a fixture account takes a unique
  // suffix form under those roots' numbers. `_tag` is kept for the callers; uniqueness now comes from a counter. No parent, no tag:
  // fixtures insert as the superuser, which the shape guard's poly_app branch does not bind, and the numbers are never read back.
  const n = String(++seedN % 900 + 100);
  // POLY-216 (SC8, ruling §11): `postEntry` below now writes the `manual` marker, whose guards (L3) admit only an account with a parent, so the
  // two accounts hang under the assets root and the income group (the tax tag a category needs). Fixture change recorded: process/cairn/reviews/POLY-216/qa-fixture-changes.md.
  const one = (number: string, name: string, cls: string, side: string, parentKey: string, tag: string | null) =>
    must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id${tag ? ', tax_tag' : ''})
      SELECT '${entity}', '${number}-${n}', '${name}', '${cls}', '${side}', 'USD', id${tag ? `, '${tag}'` : ''} FROM public.ledger_account
       WHERE entity_id = '${entity}' AND system_key = '${parentKey}' RETURNING id`, db).rows[0][0];
  return { cash: one('1000', `Cash ${n}`, 'asset', 'debit', 'assets', null), sales: one('4000', `Sales ${n}`, 'income', 'credit', 'income', 'ordinary_income') };
}

export type LineSpec = { account: string; amount: string; native?: string; line?: number; entity?: string };

/** Insert one entry as the caller (poly_app, real marker). Lines are inserted one statement each, so deferral is exercised. */
export async function postEntry(f: LedgerFx, tx: Tx, entity: string, lines: LineSpec[], o: { date?: string; description?: string; marker?: 'import' | 'manual' | 'opening' | 'adjustment' } = {}): Promise<string> {
  // POLY-216 (SC1, SC8): every non-reversal entry carries a marker; `manual` unless the test names another.
  const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, $2, $3, $4) RETURNING id`,
    [entity, o.date ?? '2026-01-15', o.description ?? 'qa', o.marker ?? 'manual'])) [0].id as string;
  let n = 0;
  for (const l of lines) await addLine(f, tx, entity, id, l, ++n);
  return id;
}
export async function addLine(f: LedgerFx, tx: Tx, entity: string, entry: string, l: LineSpec, n: number): Promise<void> {
  await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount)
    VALUES ($1, $2, $3, $4, 'USD', $5, $6)`, [entry, l.entity ?? entity, l.line ?? n, l.account, l.native ?? l.amount, l.amount]);
}

/** A superuser psql run, optionally as `role` (SET ROLE) and optionally under session_replication_role = replica. */
export function runAs(db: string, role: string | null, sql: string, o: { replica?: boolean } = {}) {
  return psql(`${o.replica ? 'SET session_replication_role = replica;\n' : ''}${role ? `SET ROLE ${role};\n` : ''}${sql}`, db);
}
/** Assert a psql result is a refusal with this SQLSTATE and exactly this message (the err line is `ERROR:  <state>: <message>`). */
export function expectRefused(r: ReturnType<typeof psql>, code: string, message: string | RegExp, label = ''): void {
  expect(r.ok, `${label}: expected a refusal, got success: ${r.out}`).toBe(false);
  expect(r.sqlstate, `${label}: ${r.err}`).toBe(code);
  const m = /ERROR:\s+[0-9A-Z]{5}:\s+(.*)/.exec(r.err)?.[1] ?? '';
  if (typeof message === 'string') expect(m, label).toBe(message); else expect(m, label).toMatch(message);
}

/**
 * A raw superuser connection in an open transaction with an identity marker of `kind` for `uid` (default 'session', the kind
 * enter_session writes: the tree dropped 'web' in 0017). Superuser holds every column and bypasses RLS, so this is the way to
 * test "a role that holds the column" and the stamp's own refusals. `kind: null` writes no marker.
 */
/** POLY-64 K12: a `system:*` marker carries job_entity_id, so `entity` is the test entity for those kinds; job_connection_id stays NULL (allowed unless the kind is system:import_poll). */
export async function openSuper(db: string, uid: string | null, kind: string | null = 'session', iso?: string, entity?: string) {
  const c = new pgmod.Client({ connectionString: server().superUrl.replace(/\/[^/]*$/, `/${db}`) });
  await c.connect();
  const q = (text: string, values?: unknown[]) => c.query({ text, values, queryMode: 'extended' });
  await q(iso ? `BEGIN ISOLATION LEVEL ${iso}` : 'BEGIN');
  if (uid && kind?.startsWith('system:')) await q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind, job_entity_id, job_connection_id) VALUES (pg_current_xact_id(), $1, NULL, $2, $3, NULL)`, [uid, kind, entity]);
  else if (uid && kind) await q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), $1, NULL, $2)`, [uid, kind]);
  return {
    q: async (text: string, values?: unknown[]) => (await q(text, values)).rows as any[],
    commit: () => q('COMMIT'),
    end: async () => { await c.query('ROLLBACK').catch(() => {}); await c.end(); },
  };
}
export type SuperTx = Awaited<ReturnType<typeof openSuper>>;
/** The failure of a statement run on a raw connection, or null. */
export async function failOf(p: Promise<unknown>): Promise<Fail | null> {
  try { await p; return null; } catch (e: any) { return { code: String(e.code ?? ''), message: String(e.message), constraint: e.constraint }; }
}

let scratchN = 0;
/** A Business created by `owner` through poly_app, as tenancy.test.ts does; its counter row comes from the entity trigger. */
export async function scratchEntity(f: LedgerFx, owner: string): Promise<string> {
  const name = `qa-ledger-scratch-${++scratchN}`;
  return f.tenant(owner, async (tx) => {
    await f.q(tx, `INSERT INTO public.entity (type_id, name, tax_classification) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), $1, 'business_c_corp')`, [name]);
    return (await f.q(tx, `SELECT id FROM public.entity WHERE name = $1`, [name]))[0].id as string;
  });
}
/** Superuser: tombstone an entity as the purge will (name, type, classification and founder cleared, purged_at set). */
export function tombstone(db: string, entity: string): void {
  must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${entity}'`, db);
}

/**
 * POLY-216 SC §4.1 (guard exemption, recorded in qa-fixture-changes.md): run `fn` with the hand-entry guards `journal_line_13_manual` and `journal_entry_45_manual` disabled, for the
 * test that needs a line no marker admits (an FX or zero-base line: L2 refuses it under every marker). Bracketed: ENABLE ALWAYS in `finally`. It runs in
 * a per-file cloned database, tests of a file run one at a time, and the calling file pins `tgenabled = 'A'` in its afterAll (`expectGuardsArmed`).
 */
export async function withLineGuardOff<T>(db: string, fn: () => Promise<T>): Promise<T> {
  must(`ALTER TABLE public.journal_line DISABLE TRIGGER journal_line_13_manual`, db);
  must(`ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_45_manual`, db); // its C1 (currency) is the same rule at commit
  try {
    return await fn();
  } finally {
    must(`ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_13_manual`, db);
    must(`ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_45_manual`, db);
  }
}
export function expectGuardsArmed(db: string): void {
  const r = must(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgname IN ('journal_line_13_manual', 'journal_entry_45_manual') ORDER BY 1`, db).rows;
  expect(r, 'the hand-entry guards are armed again').toEqual([['journal_entry_45_manual', 'A'], ['journal_line_13_manual', 'A']]);
}
