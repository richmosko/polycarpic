// POLY-166 test seam (ruling process/cairn/reviews/POLY-166/ruling.md, with Addendum 1). Test code only.
//  - Every statement under test runs as poly_app through the real app.enter_session on a new session (founder.ts open/stage).
//  - Expected SQLSTATEs and messages are the ruling's, written here once; a test never copies a builder's output.
//  - The reset member is made by the operator path (app.reset_second_step as poly_operator). The locked-only member (no MFA method,
//    shared seat, no reset row) has no real path today, so it is a superuser fixture with triggers off.
import { expect } from 'vitest';
import { business, committed, newUser, personOf, stage, type Refusal } from './founder';
import { appSession } from './offers';
import { seedAccount, seedBatch, seedConnection, seedRaw } from './import';
import { pgmod } from './second-step';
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

/** An enrolled user with their own, unshared Person. */
export async function member(db: string): Promise<Member> {
  const u = newUser(db);
  return { ...u, person: await personOf(db, u.id) };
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
  must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${user}', true);
    UPDATE public."user" SET two_factor_enabled = true WHERE id = '${user}'; COMMIT;`, db);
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
  const b = business(db);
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
  committed(db, appSession(db, user, { fresh: o.fresh === true }), async (q) => (await q(sql, values)).rows);
/** The same statement, rolled back by its refusal or committed: where and how it was refused. */
export const tryAs = (db: string, user: string, sql: string, values: unknown[] = [], o: { fresh?: boolean } = {}) =>
  stage(db, appSession(db, user, { fresh: o.fresh === true }), (q) => q(sql, values));
/** Asserts the refusal is exactly `want`, at the statement. */
export async function expectRefusal(got: Promise<{ at: string; refusal: Refusal | null }>, want: { code: string; message: string }, label = ''): Promise<void> {
  const g = await got;
  expect({ at: g.at, code: g.refusal?.code, message: g.refusal?.message }, label).toEqual({ at: 'statement', ...want });
}

export type Books = { custodial: string; connection: string; providerAccount: string; batch: string; raw: string; entry: string; draft: string; cash: string; income: string };
/**
 * At least one row of every table a `visible_entities` policy guards, for `entity` (the entity row itself included). `owner` is an
 * enrolled owner: journal rows, drafts and rules are written through poly_app by them, the rest as superuser.
 */
export async function seedBooks(db: string, entity: string, owner: string): Promise<Books> {
  const account = (n: string) => val(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND number = '${n}'`);
  const cash = account('11');
  const income = account('4');
  const custodial = val(db, `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${entity}', 'qa checking', 'Bank Q', 'checking') RETURNING id`);
  const connection = seedConnection(db, entity, owner);
  const providerAccount = seedAccount(db, entity, connection, `ref-${entity.slice(-6)}`);
  const batch = seedBatch(db, entity, connection, 'done');
  const raw = seedRaw(db, entity, connection, batch, providerAccount, 7)!;
  const entry = await committed(db, appSession(db, owner, { fresh: false }), async (q) => {
    const id = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description) VALUES ($1, DATE '2026-01-15', 'qa') RETURNING id`, [entity])).rows[0].id as string;
    let n = 0;
    for (const [acct, amount] of [[cash, '10.00'], [income, '-10.00']] as const)
      await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, entity, ++n, acct, amount]);
    return id;
  });
  const draft = await committed(db, appSession(db, owner, { fresh: false }), async (q) => {
    const id = (await q(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2) RETURNING id`, [entity, raw])).rows[0].id as string;
    await q(`INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount) VALUES ($1, $2, 1, $3, 'debit', 10)`, [entity, id, income]);
    await q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id) VALUES ($1, 'equals', 'cafe', $2)`, [entity, income]);
    return id;
  });
  return { custodial, connection, providerAccount, batch, raw, entry, draft, cash, income };
}

/** The tables whose SELECT policy for a login role reads app.visible_entities(), from the catalog, with the column that names the entity. */
export function visibleTables(db: string): { table: string; column: 'id' | 'entity_id' }[] {
  return must(`SELECT DISTINCT tablename FROM pg_policies WHERE schemaname = 'public' AND qual LIKE '%visible_entities%' ORDER BY 1`, db)
    .rows.map(([t]) => ({ table: t!, column: t === 'entity' ? 'id' : 'entity_id' }));
}
