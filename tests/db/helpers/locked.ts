// POLY-166 test seam (ruling process/cairn/reviews/POLY-166/ruling.md, with Addendum 1). Test code only.
//  - Every statement under test runs as poly_app through the real app.enter_session on a new session (founder.ts open/stage).
//  - Expected SQLSTATEs and messages are the ruling's, written here once; a test never copies a builder's output.
//  - The reset member is made by the operator path (app.reset_second_step as poly_operator). The locked-only member (no MFA method,
//    shared seat, no reset row) has no real path today, so it is a superuser fixture with triggers off.
import { acct, plantCategory } from './chart';
import { expect } from 'vitest';
// It imports nothing that reaches packages/tenancy: locked-routes is in the `ops` area (tests/ci/db-filter-imports).
import { ENTER_SESSION, sessionWithHandle } from './handle';
import { pgmod, type Q } from './second-step';
import { url } from './pg';
import { must } from './sql';

export const RLS = (table: string) => ({ code: '42501', message: `new row violates row-level security policy for table "${table}"` });
export const NOT_FOUND = { code: 'P0001', message: 'not_found' };
export const ON_ITS_OWN = { code: '42501', message: 'an identity definer must be called on its own' };
export const GOVERNANCE = { code: '42501', message: 'owners and invitations change through the governance path while an entity has several owners' };

export const ROLE_NAMES = ['viewer', 'manager', 'owner'] as const;
export type Role = (typeof ROLE_NAMES)[number];
export type Member = { id: string; email: string; person: string };

export const val = (db: string, sql: string): string => must(sql, db).rows[0]?.[0] ?? '';
export const num = (db: string, sql: string): number => Number(val(db, sql));

export type Refusal = { code: string; message: string };
export type Staged = { at: 'statement' | 'none'; refusal: Refusal | null };
const refusalOf = (x: any): Refusal => ({ code: x?.code, message: String(x?.message) });
/** One poly_app transaction entered as `user` by the real app.enter_session on a new session; `fn` decides its fate. */
async function asApp<T>(db: string, user: string, fresh: boolean, fn: (q: Q) => Promise<T>): Promise<T> {
  const { handle } = sessionWithHandle(db, user, { fresh });
  const c = new pgmod.Client({ connectionString: url('poly_app', db) });
  await c.connect();
  const q: Q = (text, values) => c.query({ text, values, queryMode: 'extended' });
  try {
    await q('BEGIN');
    await q(ENTER_SESSION, [handle]);
    return await fn(q);
  } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
}
/** The same, committed; any refusal throws. */
const commit = <T>(db: string, user: string, fn: (q: Q) => Promise<T>, fresh = false): Promise<T> =>
  asApp(db, user, fresh, async (q) => { const r = await fn(q); await q('COMMIT'); return r; });

let n = 0;
const tag = () => `${process.pid}-${++n}-${Math.random().toString(36).slice(2, 7)}`;
const enrolSql = (id: string) => `BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${id}', true);
  UPDATE public."user" SET two_factor_enabled = true WHERE id = '${id}'; COMMIT;`;
function enrolledUser(db: string): { id: string; email: string } {
  const email = `lk-${tag()}@qa.test`;
  const id = val(db, `INSERT INTO public."user" (name, email, email_verified) VALUES ('U', '${email}', true) RETURNING id`);
  must(enrolSql(id), db);
  return { id, email };
}
/** A Business created through poly_app by a fresh enrolled owner: the sole owner. */
export async function company(db: string): Promise<{ owner: string; entity: string }> {
  const owner = enrolledUser(db).id;
  const name = `qa-lk-${tag()}`;
  const entity = await commit(db, owner, async (q) => {
    // POLY-209: bare keeps this fixture's chart as before 0060
    await q(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), $1, 'business_pass_through', 'bare')`, [name]);
    return (await q('SELECT id FROM public.entity WHERE name = $1', [name])).rows[0].id as string;
  });
  return { owner, entity };
}

/** An enrolled user with their own, unshared Person. */
export async function member(db: string): Promise<Member> {
  const u = enrolledUser(db);
  const person = await commit(db, u.id, async (q) => {
    await q(`INSERT INTO public.entity (type_id, name, tax_classification, self_user_id) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'person'), $1, 'individual', $2)`, [`P-${tag()}`, u.id]);
    return (await q('SELECT id FROM public.entity WHERE self_user_id = $1', [u.id])).rows[0].id as string;
  });
  return { ...u, person };
}
/** A seat of any role as superuser, on an enrolled user. */
export function seatAs(db: string, entity: string, user: string, role: Role): void {
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${user}', '${role}')`, db);
}

/** Locked-only: no MFA method, no second_step_at, no reset row. Seats and invitations stay as they were. */
export function lockOnly(db: string, user: string): void {
  must(`BEGIN; SET LOCAL session_replication_role = replica;
    DELETE FROM public.two_factor WHERE user_id = '${user}';
    DELETE FROM public.passkey WHERE user_id = '${user}';
    UPDATE public."user" SET two_factor_enabled = false, second_step_at = NULL WHERE id = '${user}';
    COMMIT;`, db);
  expect(val(db, `SELECT second_step_at IS NULL FROM public."user" WHERE id = '${user}'`), 'locked-only fixture: no second step').toBe('t');
  expect(num(db, `SELECT count(*) FROM app.reset_code WHERE user_id = '${user}'`), 'locked-only fixture: no reset row').toBe(0);
}
/** Back to enrolled, as superuser, with no sign-in or session written. */
export function enrolAgain(db: string, user: string): void {
  must(enrolSql(user), db);
  expect(val(db, `SELECT second_step_at IS NOT NULL FROM public."user" WHERE id = '${user}'`), 'enrolled again').toBe('t');
}
/** The operator's reset, the real definer as poly_operator: factors, sessions and second_step_at go; a reset row stays. */
export async function operatorReset(db: string, email: string): Promise<void> {
  const c = new pgmod.Client({ connectionString: url('poly_operator', db) });
  await c.connect();
  try { await c.query({ text: 'SELECT app.reset_second_step($1)', values: [email], queryMode: 'extended' }); }
  finally { await c.end(); }
}

export type Shared = {
  entity: string;
  /** The enrolled founder (an owner that is never locked). */
  founder: string;
  /** One seat per role whose holder is locked-only by `lockAll`. */
  locked: Record<Role, Member>;
  /** The positive case: an enrolled member of the same role on the same entity. */
  twin: Record<Role, Member>;
};
/** A Business with, per role, one user to be locked and an enrolled twin. Nobody is locked yet. */
export async function sharedEntity(db: string): Promise<Shared> {
  const b = await company(db);
  const locked = {} as Shared['locked'];
  const twin = {} as Shared['twin'];
  for (const role of ROLE_NAMES) {
    seatAs(db, b.entity, (locked[role] = await member(db)).id, role);
    seatAs(db, b.entity, (twin[role] = await member(db)).id, role);
  }
  return { entity: b.entity, founder: b.owner, locked, twin };
}

/** One transaction as `user` (poly_app, session marker, no step-up unless `fresh`), committed; returns the rows. */
export const rowsAs = (db: string, user: string, sql: string, values: unknown[] = [], o: { fresh?: boolean } = {}): Promise<any[]> =>
  commit(db, user, async (q) => (await q(sql, values)).rows, o.fresh === true);
/** The same statement, always rolled back: where and how it was refused (a write that wrongly passes leaves nothing behind). */
export const tryAs = (db: string, user: string, sql: string, values: unknown[] = [], o: { fresh?: boolean } = {}): Promise<Staged> =>
  asApp(db, user, o.fresh === true, async (q): Promise<Staged> => {
    try { await q(sql, values); } catch (e) { return { at: 'statement', refusal: refusalOf(e) }; }
    return { at: 'none', refusal: null };
  });
/** Asserts the refusal is exactly `want`, at the statement. */
export async function expectRefusal(got: Promise<{ at: string; refusal: { code?: string; message?: string } | null }>, want: Refusal, label = ''): Promise<void> {
  const g = await got;
  expect({ at: g.at, code: g.refusal?.code, message: g.refusal?.message }, label).toEqual({ at: 'statement', ...want });
}

/** Superuser: a provider account, a finished batch and one imported bank transaction under `connection`. */
export function bankRow(db: string, entity: string, connection: string): { providerAccount: string; batch: string; raw: string } {
  const providerAccount = val(db, `INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name) VALUES ('${entity}', '${connection}', 'ref-${tag()}', 'Acct') RETURNING id`);
  const batch = val(db, `INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${entity}', '${connection}', 'done', DATE '2026-01-01', DATE '2026-01-31', now()) RETURNING id`);
  const raw = val(db, `INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, dedup_hash)
    VALUES ('${entity}', '${connection}', '${batch}', '${providerAccount}', DATE '2026-01-05', -12.5000, 'USD', 'Cafe', '', sha256(convert_to('${tag()}', 'UTF8'))) RETURNING id`);
  return { providerAccount, batch, raw };
}

export type Books = { custodial: string; connection: string; providerAccount: string; batch: string; raw: string; entry: string; draft: string; cash: string; income: string };
/**
 * At least one row of every table a `visible_entities` policy guards, for `entity` (the entity row itself included). `owner` is an
 * enrolled owner: journal rows, drafts and rules are written through poly_app by them, the rest as superuser.
 */
export async function seedBooks(db: string, entity: string, owner: string): Promise<Books> {
  const cash = acct(db, entity, 'suspense').id; // a postable asset: the nature parent and the roots take no postings (POLY-65 P1)
  const income = plantCategory(db, entity, 'income', 'qa income', 'ordinary_income');
  const custodial = val(db, `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${entity}', 'qa checking', 'Bank Q', 'checking') RETURNING id`);
  const connection = val(db, `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${entity}', 'fake', 'aggregator', '${owner}') RETURNING id`);
  const { providerAccount, batch, raw } = bankRow(db, entity, connection);
  // POLY-220: custodial_feed_range has a visible_entities policy, so the table needs a row to read (as provider_category_map below); a backfilled range from 2000 as 0055's backfill wrote
  must(`SET ROLE poly_journal; WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO public.custodial_feed_range (id, entity_id, custodial_account_id, feed_id, kind, starts_on, actor_user_id)
    SELECT n.id, '${entity}', '${custodial}', n.id, 'backfilled', DATE '2000-01-01', NULL FROM n; RESET ROLE;`, db);
  const entry = await commit(db, owner, async (q) => {
    const id = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, DATE '2026-01-15', 'qa', 'manual') RETURNING id`, [entity])).rows[0].id as string;
    let n = 0;
    for (const [acct, amount] of [[cash, '10.00'], [income, '-10.00']] as const)
      await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, entity, ++n, acct, amount]);
    return id;
  });
  // POLY-223: journal_entry_original has a visible_entities policy, so it needs a row to read. A second entry, and one link row planted behind the
  // link table's triggers (a read probe only: the chain of this entity is not verified here)
  const second = await commit(db, owner, async (q) => {
    const id = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, DATE '2026-01-15', 'qa 2', 'manual') RETURNING id`, [entity])).rows[0].id as string;
    let n = 0;
    for (const [acct, amount] of [[cash, '1.00'], [income, '-1.00']] as const)
      await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, entity, ++n, acct, amount]);
    return id;
  });
  // written inline, not through helpers/chain (this file imports nothing that reaches packages/tenancy, the line below the imports)
  must(`BEGIN; ALTER TABLE public.journal_entry_original DISABLE TRIGGER USER; SET LOCAL session_replication_role = replica;
    INSERT INTO public.journal_entry_original (entity_id, entry_id, original_id) VALUES ('${entity}', '${second}', '${entry}');
    ${['05_refuse', '15_check', '49_count', '90_append_only', '91_no_truncate', '95_write_seq_ins', '95_write_seq_upd', '95_write_seq_del'].map((t) => `ALTER TABLE public.journal_entry_original ENABLE ALWAYS TRIGGER journal_entry_original_${t};`).join(' ')} COMMIT;`, db);
  const draft = await commit(db, owner, async (q) => {
    const id = (await q(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2) RETURNING id`, [entity, raw])).rows[0].id as string;
    await q(`INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount) VALUES ($1, $2, 1, $3, 'debit', 10)`, [entity, id, income]);
    await q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'equals', 'cafe', $2, $3)`, [entity, income, raw]);
    await q(`INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id) VALUES ($1, 'fake', 'LOCKED_PROBE', $2)`, [entity, income]); // POLY-65: a table with a visible_entities policy needs a row to read
    return id;
  });
  return { custodial, connection, providerAccount, batch, raw, entry, draft, cash, income };
}

/** The tables whose SELECT policy for a login role reads app.visible_entities(), from the catalog, with the column that names the entity. */
export function visibleTables(db: string): { table: string; column: 'id' | 'entity_id' }[] {
  return must(`SELECT DISTINCT tablename FROM pg_policies WHERE schemaname = 'public' AND qual LIKE '%visible_entities%' ORDER BY 1`, db)
    .rows.map(([t]) => ({ table: t!, column: t === 'entity' ? 'id' : 'entity_id' }));
}
