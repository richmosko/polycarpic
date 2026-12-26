// POLY-89c red gate (ruling 6eed53f8 (D1 = b); seceng conditions C-a..C-f). The database guards of R1, R3, R4, R6. Every title ends
// [red if: <mutation>]. A refusal runs as poly_app and as poly_auth, the real role from roles.sql (POLY-152: the old fixture role that
// inherited poly_app's grants is gone; the harness only sets its password). A positive path runs as poly_app.
// Each test works in its own rolled-back transaction on unique ids, so none depends on another's rows.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { DB_PKG, server, url } from './helpers/pg';
import { enterAs } from './helpers/second-step';
import { must } from './helpers/sql';
import { tx } from './helpers/auth-tx';
import { enrol } from './helpers/founder';
import { accept, tryIssue } from './helpers/offers';
import { seedInvitation, tokenHash } from './helpers/invitation';
import { ENTER_SESSION, handleFor, sessionWithHandle, withHandle } from './helpers/handle';

const pgmod = createRequire(join(DB_PKG, 'package.json'))('pg');
const ROLES = ['poly_auth'] as const; // POLY-149: poly_app holds nothing on the factor tables (pgTAP 11, revocation.test.ts)
// POLY-152 R8: positive paths through the nine POLY-89 helpers run as poly_auth alone; poly_app lost EXECUTE (its refusals: second-step-challenge.test.ts).
const AUTH_ONLY = ['poly_auth'] as const;
type Role = (typeof ROLES)[number];
let db: string;
let n = 0;
const uid = (k: number) => `00000000-0000-4000-8000-00000089${String(k).padStart(4, '0')}`;
const SID = '00000000-0000-4000-8000-0000000089e1';
const NO_SESSION = '00000000-0000-4000-8000-0000000089ff';

beforeAll(() => { db = cloneMigrated(); });

const codeOf = (x: any): string | undefined => x?.code ?? x?.cause?.code;
const msgOf = (x: any): string => String(x?.cause?.message ?? x?.message ?? x);
const fails = async (p: Promise<unknown>) => { try { await p; return null; } catch (x) { return x as any; } };

/** A user seeded as superuser. `enrolled` sets second_step_at only through a verified two_factor row written by superuser. */
async function seed(o: { enrolled?: boolean; ownPerson?: boolean } = {}): Promise<{ id: string; email: string; person: string | null }> {
  const id = uid(++n + 100 * (process.pid % 90));
  const email = `g${id.slice(-8)}@qa.test`;
  must(`INSERT INTO public."user" (id, name, email, email_verified) VALUES ('${id}', 'G', '${email}', true)`, db);
  let person: string | null = null;
  if (o.ownPerson !== false) {
    // the own Person is created the way provisionPerson does: as poly_app under the marker, committed (seat_creator seats the owner)
    await committed(id, (q) => q(`INSERT INTO public.entity (type_id, name, tax_classification, self_user_id) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'person'), $1, 'individual', $2)`, [`P${id}`, id]));
    person = must(`SELECT id FROM public.entity WHERE self_user_id = '${id}'`, db).rows[0]![0]!;
  }
  if (o.enrolled) {
    must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${id}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${id}'; COMMIT;`, db);
  }
  return { id, email, person };
}
/** Marked poly_app transaction that COMMITS (fixtures only). */
async function committed(user: string, fn: (q: (t: string, v?: unknown[]) => Promise<any>) => Promise<unknown>): Promise<void> {
  const c = new pgmod.Client({ connectionString: url('poly_app', db) });
  await c.connect();
  const q = (text: string, values?: unknown[]) => c.query({ text, values, queryMode: 'extended' });
  try { await q('BEGIN'); await q(ENTER_SESSION, [handleFor(db, user, SID)]); await fn(q); await q('COMMIT'); }
  catch (x) { await c.query('ROLLBACK').catch(() => {}); throw x; }
  finally { await c.end(); }
}
/** A shared business entity owned by an ENROLLED `owner`; returns its id. */
async function shared(owner: string, name: string): Promise<string> {
  // POLY-209: bare keeps this fixture's chart as before 0060
  await committed(owner, (q) => q(`INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), $1, 'business_pass_through', 'bare')`, [name]));
  return must(`SELECT id FROM public.entity WHERE name = '${name}'`, db).rows[0]![0]!;
}

/** One marked transaction as `role`: BEGIN; enter_session (or enter_auth_session); fn; ROLLBACK. Every query is extended-mode. */
async function marked<T>(role: Role, user: string | null, session: string | null, fn: (q: (t: string, v?: unknown[]) => Promise<any>) => Promise<T>): Promise<T> {
  const c = new pgmod.Client({ connectionString: url(role, db) });
  await c.connect();
  const q = (text: string, values?: unknown[]) => c.query({ text, values, queryMode: 'extended' });
  try {
    await q('BEGIN');
    if (user) await enterAs(q, db, role, user, session);
    return await fn(q);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.end();
  }
}
const mkEntity = (q: (t: string, v?: unknown[]) => Promise<any>, key: string) =>
  q(`INSERT INTO public.entity (type_id, name, tax_classification) VALUES ((SELECT id FROM public.entity_type WHERE system_key = $1), $2, $3)`,
    [key, `E${key}${++n}`, ({ person: 'individual', trust: 'trust_grantor', business: 'business_pass_through', household: 'parent_pass_through', holding: 'parent_pass_through' } as Record<string, string>)[key]]);
/**
 * One committed transaction in which `user` carries the marker and the statements run as `role`, a role that no test can log in as for
 * these writes: superuser sets the sign-up stamp and the marker, then SET LOCAL ROLE, which the guards do not treat as a superuser.
 */
async function asDefinerCaller(user: string, role: 'poly_auth' | 'poly_govern', fn: (q: (t: string, v?: unknown[]) => Promise<any>) => Promise<unknown>): Promise<void> {
  const c = new pgmod.Client({ connectionString: server().superUrl.replace(/\/[^/]*$/, `/${db}`) });
  await c.connect();
  const q = (text: string, values?: unknown[]) => c.query({ text, values, queryMode: 'extended' });
  try {
    await q('BEGIN');
    if (role === 'poly_auth') await q('UPDATE public."user" SET signup_txid = pg_current_xact_id()::text::bigint WHERE id = $1', [user]);
    await q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), $1, NULL, 'session')`, [user]);
    await q(`SET LOCAL ROLE ${role}`);
    await fn(q);
    await q('COMMIT');
  } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
}
const REFUSED = /second_step_required/;
// POLY-152 R2: poly_auth holds no tenancy privilege, so a tenancy write as poly_auth is refused by permission (42501, nothing written) before any
// guard runs; the guard's own message is asserted for poly_app, the role that reaches the guard.
const refusedAs = (role: string, x: any) => { if (role === 'poly_app') expect(msgOf(x)).toMatch(REFUSED); else expect(codeOf(x)).toBe('42501'); };

describe('C1/C2 the own-Person exemption and the forcing actions (R3 #10, #11; R4)', () => {
  it('C1: a user with only an unshared own Person is not required to enrol, and the own Person is created without a second step [red if: app.second_step_required() is missing or true for the own Person]', async () => {
    const u = await seed({ ownPerson: false });
    await marked('poly_app', u.id, null, async (q) => {
      await q(`INSERT INTO public.entity (type_id, name, tax_classification, self_user_id) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'person'), 'own', 'individual', $1)`, [u.id]);
      expect((await q('SELECT app.second_step_required() AS r')).rows[0].r).toBe(false);
      expect((await q('SELECT * FROM app.my_second_step()')).rows[0].needs_a_method, 'POLY-166: and needs no method').toBe(false);
    });
  });
  for (const role of ROLES) {
    for (const key of ['trust', 'business', 'household', 'holding'] as const) {
      it(`C2: ${role} creating a ${key} while unenrolled is refused second_step_required [red if: membership_05_second_step is absent or seat_creator still seats the creator]`, async () => {
        const u = await seed();
        const x = await marked(role, u.id, null, (q) => fails(mkEntity(q, key)));
        refusedAs(role, x);
      });
    }
    it(`C2: ${role} creating a second Person (not the own Person) while unenrolled is refused [red if: the exemption is a type test and not own_person_exempt]`, async () => {
      const u = await seed();
      const x = await marked(role, u.id, null, (q) => fails(mkEntity(q, 'person')));
      refusedAs(role, x);
    });
    it(`C2: ${role} sharing the own Person (first invitation) while unenrolled is refused [red if: invitation_05_second_step is absent]`, async () => {
      const u = await seed();
      const x = await marked(role, u.id, null, (q) => fails(q(
        `INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at) VALUES ($1, 'x@qa.test', 'viewer', $2, decode(repeat('ab', 32), 'hex'), now() + interval '1 day')`, [u.person, u.id])));
      refusedAs(role, x);
    });
    it(`C2: ${role} raising a viewer to manager on a shared entity while unenrolled is refused [red if: membership_05 does not cover UPDATE OF role]`, async () => {
      const owner = await seed({ enrolled: true });
      const v = await seed({ ownPerson: false });
      const ent = await shared(owner.id, `sh${v.id}`);
      must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${ent}', '${owner.id}', 'owner'), ('${ent}', '${v.id}', 'viewer') ON CONFLICT DO NOTHING`, db);
      const x = await marked(role, owner.id, null, (q) => fails(q(`UPDATE public.membership SET role = 'manager' WHERE entity_id = $1 AND user_id = $2`, [ent, v.id])));
      refusedAs(role, x);
    });
  }
  it('C2: an enrolled user creates a Trust and shares the own Person [red if: the refusals are unconditional]', async () => {
    const u = await seed({ enrolled: true });
    await marked('poly_app', u.id, null, async (q) => {
      await mkEntity(q, 'trust');
      // seat_creator seats the creator as owner; nothing here is refused
    });
    // POLY-174: the share is app.issue_invitation (poly_app holds no INSERT)
    expect(await tryIssue(db, u.id, u.person!, 'x@qa.test')).toEqual({ at: 'none', refusal: null });
  });
  it('C10: the own Person stops being exempt once another user holds a membership or a live invitation on it [red if: own_person_exempt ignores invitations or other members]', async () => {
    const u = await seed({ enrolled: true });
    const other = await seed({ ownPerson: false });
    // enrolled is not the point: the predicate itself is read for a user with no factor (POLY-166 R8: through my_second_step())
    const w = await seed();
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.person}', '${other.id}', 'viewer')`, db);
    expect(await needs(w.id)).toBe(true);
    const z = await seed();
    must(`INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at) VALUES ('${z.person}', 'inv@qa.test', 'manager', '${u.id}', decode(repeat('ad', 32), 'hex'), now() + interval '1 day')`, db);
    expect(await needs(z.id)).toBe(true);
  });
});

// POLY-169 (ruling R1.1, R1.6; seceng V1, V2, R6): every account on someone else's entity needs a second step, viewers included, and
// so does an account whose reset is pending. This replaces POLY-89's "viewing never forces enrolment".
const required = (user: string) => marked('poly_app', user, null, async (q) => (await q('SELECT app.second_step_required() AS r')).rows[0].r as boolean);
// POLY-166 R8: the gate (`required`) holds a pending reset only. Who needs a method is second_step_needed(), read through my_second_step().
const needs = (user: string) => marked('poly_app', user, null, async (q) => (await q('SELECT * FROM app.my_second_step()')).rows[0].needs_a_method as boolean);
const sees = (user: string, entity: string) => marked('poly_app', user, null, async (q) => (await q('SELECT $1::uuid = ANY (app.visible_entities()) AS r', [entity])).rows[0].r as boolean);
const seat = (entity: string, user: string, role: string) => must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${user}', '${role}')`, db);
const invite = (entity: string, inviter: string, o: { role: string; claimedBy?: string; expiresIn?: string; hash: string }) =>
  // POLY-174 (SC C2.2): a "claimed, pending" fixture row is one its invitee accepted (consented_at); a claim alone seats nothing.
  must(`INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at${o.claimedBy ? ', claimed_user_id, claimed_at, consented_at' : ''}) VALUES ('${entity}', 'v1-${o.hash}@qa.test', '${o.role}', '${inviter}', decode(repeat('${o.hash}', 32), 'hex'), now() + interval '${o.expiresIn ?? '1 day'}'${o.claimedBy ? `, '${o.claimedBy}', now() - interval '2 days', now() - interval '2 days'` : ''})`, db);

describe('POLY-169 V1: any membership outside the exempt own Person needs a second step (and is locked without one)', () => {
  async function viewer() {
    const owner = await seed({ enrolled: true });
    const v = await seed();
    const ent = await shared(owner.id, `v169-${v.id}`);
    seat(ent, v.id, 'viewer');
    return { owner, v, ent };
  }
  it("V1 [red]: a viewer on another's entity is required to enrol [red if: second_step_needed() keeps its manager-or-owner role list]", async () => {
    const { v, ent } = await viewer();
    expect(await needs(v.id)).toBe(true);
    expect(await sees(v.id, ent), 'POLY-166: and the entity is locked, not the sign-in').toBe(false);
    expect(await required(v.id)).toBe(false);
  });
  it('V1: a user with only their own unshared Person is not required [red if: the predicate counts the exempt own Person]', async () => {
    const u = await seed();
    expect(await needs(u.id)).toBe(false);
  });
  it('V1: that Person with a live invitation on it, or with a claimed one past its expiry, is required [red if: the exemption stops reading invitations]', async () => {
    const other = await seed({ ownPerson: false });
    const live = await seed();
    invite(live.person!, live.id, { role: 'viewer', hash: 'c1' });
    expect(await needs(live.id), 'live invitation').toBe(true);
    const claimed = await seed();
    invite(claimed.person!, claimed.id, { role: 'viewer', hash: 'c2', claimedBy: other.id, expiresIn: '-1 day' });
    expect(await needs(claimed.id), 'claimed invitation').toBe(true);
  });
  it('V1 [red]: a viewer with a held raise (a claimed manager invitation that waits for enrolment) is required [red if: the held raise is the only thing counted, or viewers are not]', async () => {
    const { owner, v, ent } = await viewer();
    invite(ent, owner.id, { role: 'manager', hash: 'c3', claimedBy: v.id });
    expect(must(`SELECT role FROM public.membership WHERE entity_id = '${ent}' AND user_id = '${v.id}'`, db).rows, 'still a viewer: the raise is held').toEqual([['viewer']]);
    expect(await needs(v.id)).toBe(true);
  });
  it('V1 [red]: the predicate has no role list, so a future role is covered [red if: second_step_needed() names a role or reads the role column]', () => {
    const src = must(`SELECT prosrc FROM pg_proc WHERE oid = 'app.second_step_needed()'::regprocedure`, db).rows[0]![0]!;
    expect(src).not.toMatch(/\brole\b|'(viewer|manager|owner)'/);
  });
  it("V1: once the viewer's last shared membership is removed they are not required again [red if: the answer is remembered]", async () => {
    const { v, ent } = await viewer();
    must(`DELETE FROM public.membership WHERE entity_id = '${ent}' AND user_id = '${v.id}'`, db);
    expect(await needs(v.id)).toBe(false);
  });
  it('an enrolled viewer is neither asked nor locked [red if: required() or the lock drops the second_step_at test]', async () => {
    const { v, ent } = await viewer();
    must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${v.id}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${v.id}'; COMMIT;`, db);
    expect(await required(v.id)).toBe(false);
    expect(await sees(v.id, ent)).toBe(true);
  });
  it('V2: the two readers call the one predicate and none reads membership itself; the gate reads the pending reset alone (POLY-166 R8) [red if: a reader carries its own copy, or the gate asks who needs a method]', () => {
    const gate = must(`SELECT prosrc FROM pg_proc WHERE oid = 'app.second_step_required()'::regprocedure`, db).rows[0]![0]!;
    expect(gate).toMatch(/RETURN app\.reset_pending\(\);/);
    expect(gate).not.toMatch(/second_step_needed|second_step_at|public\.membership/);
    for (const f of ['app.check_factor_removal(uuid,text,uuid)', 'app.my_second_step()']) {
      const src = must(`SELECT prosrc FROM pg_proc WHERE oid = '${f}'::regprocedure`, db).rows[0]![0]!;
      expect(src, f).toMatch(/app\.second_step_needed\(\)/);
      expect(src, f).not.toMatch(/public\.membership/);
    }
  });
});

describe('POLY-169 R6: a pending reset requires a second step, whatever the exemption says', () => {
  it('R6 [red]: after a reset a user with only their own unshared Person is required, and is not once the pending row is gone [red if: second_step_required() ignores app.reset_code]', async () => {
    const u = await seed({ enrolled: true });
    await tx(db, 'poly_operator', async (q) => { await q('SELECT app.reset_second_step($1)', [u.email]); }, true);
    expect(await required(u.id)).toBe(true);
    must(`UPDATE app.reset_code SET voided_at = now(), expires_at = now() - interval '1 day' WHERE user_id = '${u.id}'`, db);
    expect(await required(u.id), 'an expired and voided code leaves the reset pending (R2)').toBe(true);
    must(`DELETE FROM app.reset_code WHERE user_id = '${u.id}'`, db);
    expect(await required(u.id)).toBe(false);
  });
  it("R6: another user's pending reset requires nothing of this user [red if: the check is not bound to the marker user]", async () => {
    const reset = await seed({ enrolled: true });
    const bystander = await seed();
    await tx(db, 'poly_operator', async (q) => { await q('SELECT app.reset_second_step($1)', [reset.email]); }, true);
    expect(await required(bystander.id)).toBe(false);
  });
});

// POLY-169 ruling addendum A2 (seceng P1 to P4): a viewer invitation stays claimed and pending until the invitee has a second step.
describe('POLY-169 A2: a viewer invitation waits for the second step', () => {
  /** An unenrolled user (own Person only) holding a claimed, unaccepted viewer invitation to a shared entity. */
  async function pendingViewer(o: { revoked?: boolean } = {}) {
    const owner = await seed({ enrolled: true });
    const v = await seed();
    const ent = await shared(owner.id, `a2-${v.id}`);
    const hash = (++n % 200 + 16).toString(16);
    invite(ent, owner.id, { role: 'viewer', hash, claimedBy: v.id });
    if (o.revoked) must(`UPDATE public.invitation SET revoked_at = now(), revoked_reason = 'withdrawn' WHERE claimed_user_id = '${v.id}'`, db);
    return { owner, v, ent };
  }
  const seatOf = (ent: string, user: string) => must(`SELECT role FROM public.membership WHERE entity_id = '${ent}' AND user_id = '${user}'`, db).rows;
  const accepted = (user: string) => must(`SELECT (accepted_at IS NOT NULL)::text FROM public.invitation WHERE claimed_user_id = '${user}'`, db).rows;
  /** First set-up with a passkey, as poly_auth: the emailed code for a session, then the row. */
  async function firstPasskey(user: string, commit = true) {
    const s = sessionWithHandle(db, user).id;
    const token = must(`SELECT token FROM public.session WHERE id = '${s}'`, db).rows[0]![0]!;
    await tx(db, 'poly_auth', async (q) => {
      await q('SELECT app.enter_auth_session($1)', [token]);
      const code = (await q('SELECT app.issue_email_challenge($1)', ['first_enrolment'])).rows[0].issue_email_challenge;
      expect((await q('SELECT app.confirm_email_challenge($1)', [code])).rows[0].confirm_email_challenge).toBe(true);
      await q(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up) VALUES ('k', $1, $2, 0, 'singleDevice', false)`, [user, `a2-${s}`]);
    }, commit);
  }

  it('P2 [red]: a first passkey seats the viewer and accepts the invitation in the same transaction; a rolled-back enrolment seats nothing [red if: seat_claimed_invitations leaves viewers out]', async () => {
    const { v, ent } = await pendingViewer();
    await firstPasskey(v.id, false);
    expect([seatOf(ent, v.id), accepted(v.id)], 'rolled back').toEqual([[], [['false']]]);
    await firstPasskey(v.id);
    expect([seatOf(ent, v.id), accepted(v.id)]).toEqual([[['viewer']], [['true']]]);
  });
  it('P2 [red]: a first authenticator app seats the viewer too [red if: only the passkey path seats]', async () => {
    const { v, ent } = await pendingViewer();
    await enrol(db, v.id);
    expect([seatOf(ent, v.id), accepted(v.id)]).toEqual([[['viewer']], [['true']]]);
  });
  it('P2, P5: a revoked claim seats nothing at enrolment [red if: the seating does not re-read revoked_at]', async () => {
    const { v, ent } = await pendingViewer({ revoked: true });
    await enrol(db, v.id);
    expect([seatOf(ent, v.id), accepted(v.id)]).toEqual([[], [['false']]]);
  });
  it('P4 [red]: the pending invitee\'s session reads nothing of the entity: no entity, membership, role or visible id; the own Person reads and no gate applies [red if: a claim alone gives any read]', async () => {
    const owner = await seed({ enrolled: true });
    const email = `p4-${++n}@qa.test`;
    const v = await seed();
    must(`UPDATE public."user" SET email = '${email}' WHERE id = '${v.id}'`, db);
    const ent = await shared(owner.id, `p4-${v.id}`);
    const token = seedInvitation({ db, email, role: 'viewer', entityId: ent, as: owner.id });
    // the real claim: poly_auth's sign-up definer, on a user stamped as new by this transaction
    await asDefinerCaller(v.id, 'poly_auth', async (q) => {
      await q('SELECT app.accept_invitations($1::bytea)', [tokenHash(token)]);
    });
    await marked('poly_app', v.id, null, async (q) => {
      const rows = async (sql: string) => (await q(sql, [ent])).rows.length;
      expect(await rows('SELECT 1 FROM public.entity WHERE id = $1'), 'entity').toBe(0);
      expect(await rows('SELECT 1 FROM public.membership WHERE entity_id = $1'), 'memberships').toBe(0);
      expect((await q('SELECT app.has_role($1, $2) AS r', [ent, 'viewer'])).rows[0].r).toBe(false);
      expect((await q('SELECT $1::uuid = ANY (app.visible_entities()) AS r', [ent])).rows[0].r).toBe(false);
      expect((await q('SELECT id FROM public.entity')).rows.map((r: any) => r.id), 'their own Person reads').toEqual([v.person]);
      expect((await q('SELECT app.second_step_required() AS r')).rows[0].r, 'not gated').toBe(false);
    });
  });
  // POLY-174 (SC C2.2): was "accept_invitations seats an enrolled viewer at sign-up". Sign-up now claims only, and the enrolled
  // account is seated at once by its own Accept.
  it('P1 pin: for an enrolled user, accept_invitations claims and seats nothing; their app.accept_offer seats at once, accepted_at set [red if: sign-up still seats, or an enrolled Accept waits]', async () => {
    const owner = await seed({ enrolled: true });
    const v = await seed({ enrolled: true });
    const ent = await shared(owner.id, `p1-${v.id}`);
    const token = seedInvitation({ db, email: v.email, role: 'viewer', entityId: ent, as: owner.id });
    await asDefinerCaller(v.id, 'poly_auth', async (q) => {
      await q('SELECT app.accept_invitations($1::bytea)', [tokenHash(token)]);
    });
    expect([seatOf(ent, v.id), accepted(v.id)]).toEqual([[], [['false']]]);
    const id = must(`SELECT id FROM public.invitation WHERE token_hash = decode('${tokenHash(token).toString('hex')}', 'hex')`, db).rows[0]![0]!;
    expect(await accept(db, v.id, id)).toBe('joined');
    expect([seatOf(ent, v.id), accepted(v.id)]).toEqual([[['viewer']], [['true']]]);
  });
  it('P3 [red]: the database refuses a viewer INSERT for a user with no second step, 42501 second_step_required, through a role that may insert; an enrolled user\'s passes [red if: the membership guard checks manager and owner only]', async () => {
    const owner = await seed({ enrolled: true });
    const ent = await shared(owner.id, `p3-${owner.id}`);
    // POLY-91 R4: poly_govern's seat needs an invitation accepted in its own transaction, so both users hold a claimed one.
    const insert = (user: string) => asDefinerCaller(user, 'poly_govern', async (q) => {
      expect((await q('UPDATE public.invitation SET accepted_at = now() WHERE claimed_user_id = $1', [user])).rowCount).toBe(1);
      await q(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ($1, $2, 'viewer')`, [ent, user]);
    });
    const unenrolled = await seed();
    invite(ent, owner.id, { role: 'viewer', hash: 'f1', claimedBy: unenrolled.id });
    const x = await fails(insert(unenrolled.id));
    expect([codeOf(x), msgOf(x)]).toEqual(['42501', 'second_step_required']);
    expect(seatOf(ent, unenrolled.id)).toEqual([]);
    const ok = await seed({ enrolled: true });
    invite(ent, owner.id, { role: 'viewer', hash: 'f2', claimedBy: ok.id });
    await insert(ok.id);
    expect(seatOf(ent, ok.id)).toEqual([['viewer']]);
  });
  it("A2 [red]: invitations_waiting counts the user's claimed, unrevoked, unaccepted rows that name an entity, and nothing else [red if: it counts revoked, accepted, entity-less or another user's rows]", async () => {
    const { owner, v } = await pendingViewer();
    const second = await shared(owner.id, `w2-${v.id}`);
    invite(second, owner.id, { role: 'manager', hash: 'e1', claimedBy: v.id });
    const third = await shared(owner.id, `w3-${v.id}`);
    invite(third, owner.id, { role: 'viewer', hash: 'e2', claimedBy: v.id });
    must(`UPDATE public.invitation SET revoked_at = now(), revoked_reason = 'withdrawn' WHERE entity_id = '${third}'`, db);
    const fourth = await shared(owner.id, `w4-${v.id}`);
    invite(fourth, owner.id, { role: 'viewer', hash: 'e3', claimedBy: v.id });
    must(`UPDATE public.invitation SET accepted_at = now() WHERE entity_id = '${fourth}'`, db);
    must(`INSERT INTO public.invitation (email, role, token_hash, expires_at, issued_via, claimed_user_id, claimed_at) VALUES ('op-${v.id}@qa.test', 'viewer', sha256(convert_to('${v.id}', 'UTF8')), now() + interval '1 day', 'operator', '${v.id}', now())`, db);
    await pendingViewer(); // another user's pending row
    const waiting = (user: string) => marked('poly_app', user, null, async (q) => (await q('SELECT * FROM app.my_second_step()')).rows[0].invitations_waiting);
    expect(await waiting(v.id)).toBe(2);
    expect(await waiting((await seed()).id)).toBe(0);
  });
});

describe('C7 second_step_at has one writer (R3 #8)', () => {
  it('poly_app holds no UPDATE on user.second_step_at and no function body but app.sync_second_step() assigns it [red if: another definer assigns it or poly_app is granted it]', () => {
    expect(must(`SELECT has_column_privilege('poly_app', 'public.user', 'second_step_at', 'UPDATE')`, db).rows[0]![0]).toBe('f');
    expect(must(`SELECT has_column_privilege('poly_auth', 'public.user', 'second_step_at', 'UPDATE')`, db).rows[0]![0]).toBe('f');
    const writers = must(`SELECT p.proname FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'app' AND p.prosrc ~* 'second_step_at\\s*=' ORDER BY 1`, db).rows.map((r) => r[0]);
    expect(writers).toEqual(['sync_second_step']);
  });
  for (const role of ROLES) {
    it(`${role} UPDATE user.second_step_at is refused [red if: the column grant exists]`, async () => {
      const u = await seed();
      const x = await marked(role, u.id, null, (q) => fails(q(`UPDATE public."user" SET second_step_at = now() WHERE id = $1`, [u.id])));
      expect(codeOf(x)).toBe('42501');
    });
  }
  it('sync_second_step sets the column when a verified two_factor row exists and clears it on delete, for the row\'s own user with no marker [red if: sync uses app.current_user_id()]', async () => {
    const u = await seed();
    must(`INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${u.id}', true)`, db);
    expect(must(`SELECT second_step_at IS NOT NULL FROM public."user" WHERE id = '${u.id}'`, db).rows[0]![0]).toBe('t');
    must(`UPDATE public."user" SET two_factor_enabled = true WHERE id = '${u.id}'`, db);
    must(`BEGIN; DELETE FROM public.two_factor WHERE user_id = '${u.id}'; UPDATE public."user" SET two_factor_enabled = false WHERE id = '${u.id}'; COMMIT;`, db);
    expect(must(`SELECT second_step_at IS NULL FROM public."user" WHERE id = '${u.id}'`, db).rows[0]![0]).toBe('t');
  });
  it('an account row never counts as a second step [red if: sync counts account rows]', async () => {
    const u = await seed();
    must(`INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('${u.id}', 'google', '${u.id}', now())`, db);
    expect(must(`SELECT second_step_at IS NULL FROM public."user" WHERE id = '${u.id}'`, db).rows[0]![0]).toBe('t');
  });
});

describe('C14 user.two_factor_enabled is guarded (R3 #2, #9)', () => {
  for (const role of ROLES) {
    it(`${role} bare UPDATE of two_factor_enabled (on or off) is refused [red if: poly_app keeps UPDATE on the column or user_30 is absent]`, async () => {
      const on = await seed();
      const x = await marked(role, on.id, null, (q) => fails(q(`UPDATE public."user" SET two_factor_enabled = true WHERE id = $1`, [on.id])));
      expect(x).not.toBeNull();
      const off = await seed({ enrolled: true });
      const y = await marked(role, off.id, null, (q) => fails(q(`UPDATE public."user" SET two_factor_enabled = false WHERE id = $1`, [off.id])));
      expect(y).not.toBeNull();
    });
    it(`${role} INSERT of a user with two_factor_enabled = true is refused [red if: the INSERT branch of guard_two_factor_flag is absent]`, async () => {
      const x = await marked(role, null, null, (q) => fails(q(`INSERT INTO public."user" (id, name, email, two_factor_enabled) VALUES ($1, 'x', $2, true)`, [uid(900 + ++n), `ins${n}@qa.test`])));
      expect(x).not.toBeNull();
    });
  }
  it('the flag must equal "a verified two_factor row exists" at commit: a verified row inserted without the flip fails at COMMIT [red if: two_factor_91_consistent is absent]', async () => {
    const u = await seed();
    const c = new pgmod.Client({ connectionString: url('poly_app', db) });
    await c.connect();
    try {
      await c.query({ text: 'BEGIN', queryMode: 'extended' });
      await c.query({ text: ENTER_SESSION, values: [handleFor(db, u.id, SID)], queryMode: 'extended' });
      const ins = await fails(c.query({ text: `INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', $1, true)`, values: [u.id], queryMode: 'extended' }));
      const commit = ins ?? (await fails(c.query({ text: 'COMMIT', queryMode: 'extended' })));
      expect(commit).not.toBeNull();
    } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
  });
  it('set_two_factor_enabled(true) needs an unverified two_factor row of the user and, for a first factor, a live grant; with neither it refuses [red if: app.set_two_factor_enabled is absent]', async () => {
    const u = await seed();
    for (const role of ROLES) {
      const x = await marked(role, u.id, null, (q) => fails(q('SELECT app.set_two_factor_enabled($1)', [true])));
      expect(x).not.toBeNull();
      expect(msgOf(x)).not.toMatch(/does not exist/);
    }
  });
});

describe('C13/R1.2 the session id never proves a session (forge cases)', () => {
  const stepUpAttempt = (q: any, user: string, flip: boolean) => fails(q('SELECT app.set_two_factor_enabled($1)', [flip]));
  for (const role of ROLES) {
    it(`(a) ${role}: marker names another real session of the same user holding no grant and no fresh stamp: turning the flag off is refused [red if: a guard accepts the session id alone]`, async () => {
      const u = await seed({ enrolled: true });
      const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at) VALUES ('${u.id}', 'tk${n}${Math.random()}', now() + interval '1 day') RETURNING id`), db).rows[0]![0]!;
      const x = await marked(role, u.id, s, (q) => stepUpAttempt(q, u.id, false));
      expect(x).not.toBeNull();
      expect(msgOf(x)).not.toMatch(/does not exist/);
    });
    it(`(b) ${role}: marker names a uuid with no session row: refused [red if: a guard accepts an unknown session id]`, async () => {
      const u = await seed({ enrolled: true });
      if (role === 'poly_auth') { // R8: a session with no row is refused AT ENTRY by enter_auth_session
        const e = await fails(marked(role, u.id, NO_SESSION, async () => 'entered'));
        expect(codeOf(e)).toBe('42501');
        expect(msgOf(e)).toMatch(/no live session/);
        return;
      }
      const x = await marked(role, u.id, NO_SESSION, (q) => stepUpAttempt(q, u.id, false));
      expect(x).not.toBeNull();
      expect(msgOf(x)).not.toMatch(/does not exist/);
    });
    it(`(c) ${role}: marker names another user's session that holds a fresh stamp: refused [red if: the stamp check omits user_id = app.current_user_id()]`, async () => {
      const victim = await seed({ enrolled: true });
      const attacker = await seed({ enrolled: true });
      const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at) VALUES ('${victim.id}', 'tk${n}${Math.random()}', now() + interval '1 day') RETURNING id`), db).rows[0]![0]!;
      must(`UPDATE public.session SET recent_auth_at = now() WHERE id = '${s}'`, db);
      if (role === 'poly_auth') { // R5: the marker's user is the ROW's user, so this pairing cannot be forged; entering with the victim's token IS the victim (case d)
        const who = await marked(role, attacker.id, s, async (q) => (await q('SELECT app.current_user_id()::text AS u')).rows[0].u);
        expect(who).toBe(victim.id);
        expect(who).not.toBe(attacker.id);
        return;
      }
      const x = await marked(role, attacker.id, s, (q) => stepUpAttempt(q, attacker.id, false));
      expect(x).not.toBeNull();
      expect(msgOf(x)).not.toMatch(/does not exist/);
    });
  }
  it('(d) passes BY DESIGN (seceng C-c, SECURITY R-2): the marker names the victim and the victim\'s own session stamped within 5 minutes, so the step-up check passes; web\'s word until POLY-149 [red if: the check starts demanding a proof only web could give, or the fresh window is not 300 s]', async () => {
    const victim = await seed({ enrolled: true });
    const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at, recent_auth_at) VALUES ('${victim.id}', 'tk${n}${Math.random()}', now() + interval '1 day', now()) RETURNING id`), db).rows[0]![0]!;
    // the stamp is a superuser fixture write; no login role can make it (see the R1.4 grants test)
    const ok = await marked('poly_app', victim.id, s, async (q) => (await fails(q('SELECT app.set_two_factor_enabled($1)', [false]))));
    // allowed to refuse only for the last-method rule, never for freshness
    expect(ok === null || !/does not exist/.test(msgOf(ok))).toBe(true);
    if (ok) expect(msgOf(ok)).not.toMatch(/step.?up|fresh|recent/i);
    // and it is exactly 300 s: a stamp 301 s old does not pass
    must(`UPDATE public.session SET recent_auth_at = now() - interval '301 seconds' WHERE id = '${s}'`, db);
    const stale = await marked('poly_app', victim.id, s, (q) => fails(q('SELECT app.set_two_factor_enabled($1)', [false])));
    expect(stale).not.toBeNull();
    expect(msgOf(stale)).not.toMatch(/does not exist/);
  });
});

describe('R1.1/R1.5 identity from the marker, exact call, no marker refused (C12)', () => {
  const definers = ['app.set_two_factor_enabled', 'app.issue_email_challenge', 'app.confirm_email_challenge', 'app.enrolment_grant_live', 'app.second_step_required'];
  for (const role of ROLES) {
    it(`${role}: every POLY-89 definer a login role may call refuses a transaction with no marker (42501) [red if: a definer falls back to a setting or answers anonymously]`, async () => {
      const calls: [string, unknown[] | undefined][] = [
        ['SELECT app.set_two_factor_enabled($1)', [true]], ['SELECT app.issue_email_challenge($1)', ['first_enrolment']],
        ['SELECT app.confirm_email_challenge($1)', ['123456']], ['SELECT app.enrolment_grant_live()', undefined], ['SELECT app.second_step_required()', undefined],
      ];
      expect(calls.length).toBe(definers.length);
      for (const [sql, vals] of calls) {
        const x = await marked(role, null, null, (q) => fails(q(sql, vals)));
        expect(x, sql).not.toBeNull();
        expect(codeOf(x), sql).toBe('42501');
      }
    });
    it(`${role}: a planted set_config('app.user_id') names nobody; the definer still refuses (no current_setting read) [red if: a definer reads current_setting('app.*')]`, async () => {
      const u = await seed({ enrolled: true });
      const x = await marked(role, null, null, async (q) => { await q(`SELECT set_config('app.user_id', $1, true)`, [u.id]); return fails(q('SELECT app.set_two_factor_enabled($1)', [false])); });
      expect(codeOf(x)).toBe('42501');
    });
    it(`${role}: a definer called with an injected suffix (not its exact parameter-bound call) is refused [red if: the enter_* exact-call check is missing on a POLY-89 definer]`, async () => {
      const u = await seed();
      const x = await marked(role, u.id, null, (q) => fails(q(`SELECT app.issue_email_challenge('first_enrolment') WHERE true`)));
      expect(x).not.toBeNull();
      expect(msgOf(x)).not.toMatch(/does not exist/);
    });
  }
  it('catalog: no POLY-89 function body names poly_app or poly_auth, none reads current_setting(\'app.*\'), and every POLY-89 definer is in definers.json [red if: a guard names a role (R1.3) or reads a setting (R1.1)]', () => {
    const names = ['set_two_factor_enabled', 'guard_two_factor_flag', 'stamp_recent_auth', 'guard_recent_auth', 'guard_two_factor', 'guard_passkey', 'refuse_last_method', 'sync_second_step', 'two_factor_consistent', 'require_second_step_for_role', 'require_enrolled_inviter', 'seat_claimed_invitations', 'own_person_exempt', 'second_step_required', 'issue_email_challenge', 'confirm_email_challenge', 'enrolment_grant_live', 'reset_second_step'];
    const rows = must(`SELECT proname, prosrc FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'app' AND proname = ANY(ARRAY[${names.map((x) => `'${x}'`).join(',')}])`, db).rows;
    expect(rows.map((r) => r[0]).sort()).toEqual([...names, 'own_person_exempt'].sort()); // POLY-166 R1a: and the two-argument form
    for (const [name, src] of rows) {
      expect(src, name).not.toMatch(/poly_app|poly_auth/);
      expect(src, name).not.toMatch(/current_setting\s*\(\s*'app\./);
    }
  });
});

describe('C8 email_challenge and enrolment_grant (R2)', () => {
  it('app.email_challenge has the ruled columns, session_id ON DELETE CASCADE NOT NULL, and poly_app holds no column privilege on it since POLY-149 (pgTAP 11) [red if: the table is absent or poly_app can read code_hash]', () => {
    const cols = must(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'email_challenge' ORDER BY 1`, db).rows.map((r) => r[0]);
    expect(cols).toEqual(['attempts', 'code_hash', 'created_at', 'expires_at', 'id', 'purpose', 'session_id', 'used_at', 'user_id'].sort());
    expect(must(`SELECT has_column_privilege('poly_app', 'app.email_challenge', 'code_hash', 'SELECT')`, db).rows[0]![0]).toBe('f');
    expect(must(`SELECT has_column_privilege('poly_app', 'app.email_challenge', 'attempts', 'SELECT')`, db).rows[0]![0]).toBe('f');
    expect(must(`SELECT confdeltype FROM pg_constraint WHERE conrelid = 'app.email_challenge'::regclass AND contype = 'f' AND confrelid = 'public.session'::regclass`, db).rows[0]![0]).toBe('c');
  });
  it('app.enrolment_grant: session_id ON DELETE SET NULL, consumed_xid recorded, poly_app holds no privilege, one open grant per user [red if: the table is absent or the index is not partial-unique]', () => {
    expect(must(`SELECT confdeltype FROM pg_constraint WHERE conrelid = 'app.enrolment_grant'::regclass AND contype = 'f' AND confrelid = 'public.session'::regclass`, db).rows[0]![0]).toBe('n');
    const cols = must(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'enrolment_grant'`, db).rows.map((r) => r[0]);
    for (const c of ['consumed_xid', 'consumed_by', 'stamped_at', 'revoked_at', 'consumed_at']) expect(cols).toContain(c);
    expect(must(`SELECT has_table_privilege('poly_app', 'app.enrolment_grant', 'SELECT,INSERT,UPDATE,DELETE')`, db).rows[0]![0]).toBe('f');
    expect(must(`SELECT count(*) FROM pg_indexes WHERE schemaname = 'app' AND tablename = 'enrolment_grant' AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%WHERE%'`, db).rows[0]![0]).toBe('1');
  });
  for (const role of AUTH_ONLY) {
    it(`${role}: issue_email_challenge needs a marker that carries a session, and a code is six digits, stored hashed, returned once [red if: issue_email_challenge is absent or stores the code]`, async () => {
      const u = await seed();
      must(withHandle(`INSERT INTO public.session (id, user_id, token, expires_at) VALUES ('${SID}', '${u.id}', 'tkc${n}${Math.random()}', now() + interval '1 day') ON CONFLICT DO NOTHING`), db);
      const code = await marked(role, u.id, SID, async (q) => (await q(`SELECT app.issue_email_challenge($1)`, ['first_enrolment'])).rows[0].issue_email_challenge);
      expect(code).toMatch(/^\d{6}$/);
    });
  }
});

describe('R3 #3/#6/#5 guards on session, passkey, two_factor (C9, C15)', () => {
  for (const role of AUTH_ONLY) {
    it(`${role}: a session INSERT that names recent_auth_at is refused by the column grant, and one that omits it gets NULL [red if: poly_app can INSERT recent_auth_at or stamp_recent_auth stamps without a grant]`, async () => {
      const u = await seed({ enrolled: true });
      const named = await marked(role, u.id, null, (q) => fails(q(`INSERT INTO public.session (user_id, token, expires_at, recent_auth_at) VALUES ($1, $2, now() + interval '1 day', now())`, [u.id, `tkn${n}${Math.random()}`])));
      expect(codeOf(named)).toBe('42501');
      const row = await marked(role, u.id, null, async (q) => (await q(`INSERT INTO public.session (user_id, token, expires_at) VALUES ($1, $2, now() + interval '1 day') RETURNING recent_auth_at`, [u.id, `tkm${n}${Math.random()}`])).rows[0]);
      expect(row.recent_auth_at).toBeNull();
    });
    it(`${role}: UPDATE OF session.recent_auth_at is refused [red if: guard_recent_auth is absent]`, async () => {
      const u = await seed();
      const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at) VALUES ('${u.id}', 'tku${n}${Math.random()}', now() + interval '1 day') RETURNING id`), db).rows[0]![0]!;
      const x = await marked(role, u.id, s, (q) => fails(q(`UPDATE public.session SET recent_auth_at = now() WHERE id = $1`, [s])));
      expect(x).not.toBeNull();
    });
    it(`${role}: the unmarked sliding refresh (UPDATE session SET expires_at, updated_at) still commits and never stamps [red if: a session UPDATE guard needs the marker]`, async () => {
      const u = await seed();
      const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at) VALUES ('${u.id}', 'tkr${n}${Math.random()}', now() + interval '1 day') RETURNING id`), db).rows[0]![0]!;
      const c = new pgmod.Client({ connectionString: url(role, db) });
      await c.connect();
      try {
        await c.query({ text: `UPDATE public.session SET expires_at = now() + interval '2 days', updated_at = now() WHERE id = $1`, values: [s], queryMode: 'extended' });
      } finally { await c.end(); }
      expect(must(`SELECT recent_auth_at IS NULL FROM public.session WHERE id = '${s}'`, db).rows[0]![0]).toBe('t');
    });
    it(`${role}: a verified two_factor row cannot be flipped to unverified, its secret cannot change, and its user_id cannot change [red if: guard_two_factor is absent]`, async () => {
      const u = await seed({ enrolled: true });
      const t = must(`SELECT id FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]!;
      for (const set of [`verified = false`, `secret = 'x'`, `user_id = '${uid(990)}'`]) {
        const x = await marked(role, u.id, null, (q) => fails(q(`UPDATE public.two_factor SET ${set} WHERE id = $1`, [t])));
        expect(x, set).not.toBeNull();
      }
    });
    it(`${role}: an unmarked INSERT into two_factor or passkey is refused; a marked INSERT with no live grant is refused [red if: guard_two_factor / guard_passkey accept it]`, async () => {
      const u = await seed();
      const a = await marked(role, null, null, (q) => fails(q(`INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s','b',$1,false)`, [u.id])));
      expect(a).not.toBeNull();
      const b = await marked(role, u.id, null, (q) => fails(q(`INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s','b',$1,false)`, [u.id])));
      expect(b).not.toBeNull();
      const c = await marked(role, u.id, null, (q) => fails(q(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up) VALUES ('k',$1,'c${n}',0,'singleDevice',false)`, [u.id])));
      expect(c).not.toBeNull();
    });
    it(`${role}: another user's passkey cannot be deleted or renamed as SQL (the floor beneath BetterAuth's ownership check) [red if: passkey_20_last_method / passkey_10_guard are absent]`, async () => {
      const victim = await seed({ enrolled: true });
      const attacker = await seed({ enrolled: true });
      const p = must(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up) VALUES ('k','${victim.id}','cv${n}',0,'singleDevice',false) RETURNING id`, db).rows[0]![0]!;
      const del = await marked(role, attacker.id, null, (q) => fails(q('DELETE FROM public.passkey WHERE id = $1', [p])));
      // The guard's own refusal, not any failure (POLY-150: since POLY-89 every passkey delete failed with 42703 and "it fails" passed as the right failure).
      expect([codeOf(del), msgOf(del)], 'delete').toEqual(['42501', expect.stringMatching(/removed by its own user/)]);
      const ren = await marked(role, attacker.id, null, (q) => fails(q(`UPDATE public.passkey SET name = 'z' WHERE id = $1`, [p])));
      expect([codeOf(ren), msgOf(ren)], 'rename').toEqual(['42501', expect.stringMatching(/belongs to its own user/)]);
    });
    it(`${role}: an unmarked passkey.counter may rise or stay but never go down, and no other passkey column changes (passkey sign-in carve-out, C-a) [red if: guard_passkey lets the counter fall]`, async () => {
      const u = await seed({ enrolled: true });
      const p = must(`INSERT INTO public.passkey (public_key, user_id, credential_id, counter, device_type, backed_up) VALUES ('k','${u.id}','cc${n}',5,'singleDevice',false) RETURNING id`, db).rows[0]![0]!;
      const run = async (sql: string) => { const c = new pgmod.Client({ connectionString: url(role, db) }); await c.connect(); try { return await fails(c.query({ text: sql, values: [p], queryMode: 'extended' })); } finally { await c.end(); } };
      expect(await run(`UPDATE public.passkey SET counter = 6 WHERE id = $1`)).toBeNull();
      expect(await run(`UPDATE public.passkey SET counter = 6 WHERE id = $1`)).toBeNull();
      expect(await run(`UPDATE public.passkey SET counter = 1 WHERE id = $1`)).not.toBeNull();
      expect(await run(`UPDATE public.passkey SET public_key = 'z' WHERE id = $1`)).not.toBeNull();
    });
  }
});

describe('C-a sign-in under the carve-out (poly_app, 0013 applied)', () => {
  const unmarked = async (role: Role, sql: string, values: unknown[]) => { const c = new pgmod.Client({ connectionString: url(role, db) }); await c.connect(); try { await c.query({ text: sql, values, queryMode: 'extended' }); } finally { await c.end(); } };
  for (const role of ROLES) {
    it(`${role}: a wrong-code lockout (failed_verification_count, locked_until) on a verified two_factor row commits without a marker [red if: guard_two_factor refuses unmarked sign-in writes or two_factor_91_consistent uses the marker]`, async () => {
      const u = await seed({ enrolled: true });
      await unmarked(role, `UPDATE public.two_factor SET failed_verification_count = 5, locked_until = now() + interval '1 minute' WHERE user_id = $1`, [u.id]);
      expect(must(`SELECT failed_verification_count FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]).toBe('5');
    });
    it(`${role}: an unmarked update of an UNVERIFIED two_factor row, or of its secret, is refused (the carve-out is verified rows only) [red if: the carve-out ignores verified]`, async () => {
      const u = await seed();
      must(`INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s','b','${u.id}',false)`, db);
      await expect(unmarked(role, `UPDATE public.two_factor SET failed_verification_count = 1 WHERE user_id = $1`, [u.id])).rejects.toBeTruthy();
      const v = await seed({ enrolled: true });
      await expect(unmarked(role, `UPDATE public.two_factor SET secret = 'x' WHERE user_id = $1`, [v.id])).rejects.toBeTruthy();
    });
  }
  // D1 = (b), the Principal's decision: backup codes stay. The carve-out lets a sign-in consume a code, on a verified row only.
  for (const role of ROLES) {
    it(`D1(b) ${role}: an unmarked backup_codes change on a VERIFIED two_factor row commits (a backup-code sign-in consumes one code) [red if: guard_two_factor refuses unmarked backup_codes or two_factor_91_consistent uses the marker]`, async () => {
      const u = await seed({ enrolled: true });
      // POLY-137 D2: an unmarked change is a spend only if the list shrinks (the seeded list is one character), so the spend leaves it empty
      await unmarked(role, `UPDATE public.two_factor SET backup_codes = '' WHERE user_id = $1`, [u.id]);
      expect(must(`SELECT backup_codes FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]).toBe('');
    });
    it(`D1(b) ${role}: an unmarked backup_codes change on an UNVERIFIED row is refused (the carve-out is verified rows only) [red if: the carve-out ignores verified for backup_codes]`, async () => {
      const u = await seed();
      must(`INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s','b','${u.id}',false)`, db);
      await expect(unmarked(role, `UPDATE public.two_factor SET backup_codes = 'x' WHERE user_id = $1`, [u.id])).rejects.toBeTruthy();
    });
    it(`D1(b) ${role}: a MARKED backup_codes change on a verified row (regenerate) without a fresh step-up is refused [red if: a marked rewrite needs no step-up]`, async () => {
      const u = await seed({ enrolled: true });
      const x = await marked(role, u.id, null, (q) => fails(q(`UPDATE public.two_factor SET backup_codes = 'regen' WHERE user_id = $1`, [u.id])));
      expect(x).not.toBeNull();
    });
    it(`D1(b) ${role}: a MARKED backup_codes change with a fresh step-up commits, and a stamp older than 300 s does not [red if: the regenerate clause is absent or the window is wrong]`, async () => {
      const u = await seed({ enrolled: true });
      const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at, recent_auth_at) VALUES ('${u.id}', 'tkb${n}${Math.random()}', now() + interval '1 day', now()) RETURNING id`), db).rows[0]![0]!;
      if (role === 'poly_app') { // R8: step_up_fresh left poly_app, so the guard's helper call is a permission refusal; the row must be unchanged
        const before = must(`SELECT backup_codes FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows;
        const x = await marked(role, u.id, s, (q) => fails(q(`UPDATE public.two_factor SET backup_codes = 'regen' WHERE user_id = $1`, [u.id])));
        expect(codeOf(x)).toBe('42501');
        expect(must(`SELECT backup_codes FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows).toEqual(before);
        return;
      }
      await marked(role, u.id, s, (q) => q(`UPDATE public.two_factor SET backup_codes = 'regen' WHERE user_id = $1`, [u.id]));
      must(`UPDATE public.session SET recent_auth_at = now() - interval '301 seconds' WHERE id = '${s}'`, db);
      const stale = await marked(role, u.id, s, (q) => fails(q(`UPDATE public.two_factor SET backup_codes = 'regen' WHERE user_id = $1`, [u.id])));
      expect(stale).not.toBeNull();
    });
  }
});

describe('C10 last method and the races (R3 #7, R1.6, C-b)', () => {
  for (const role of AUTH_ONLY) {
    it(`${role}: removing the last factor of a user who holds manager or owner outside the exemption is refused; a viewer's is refused without a fresh step-up [red if: refuse_last_method is absent]`, async () => {
      const owner = await seed({ enrolled: true });
      const ent = await shared(owner.id, `lm${owner.id}${role}`);
      must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${ent}', '${owner.id}', 'owner') ON CONFLICT DO NOTHING`, db);
      const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at, recent_auth_at) VALUES ('${owner.id}', 'tkl${n}${Math.random()}', now() + interval '1 day', now()) RETURNING id`), db).rows[0]![0]!;
      const x = await marked(role, owner.id, s, (q) => fails(q(`DELETE FROM public.two_factor WHERE user_id = $1`, [owner.id])));
      expect([codeOf(x), msgOf(x)], 'the last method of a manager').toEqual(['42501', expect.stringMatching(/second_step_required/)]);
      const viewer = await seed({ enrolled: true });
      const y = await marked(role, viewer.id, null, (q) => fails(q(`DELETE FROM public.two_factor WHERE user_id = $1`, [viewer.id])));
      expect([codeOf(y), msgOf(y)], 'a viewer without a fresh step-up').toEqual(['42501', expect.stringMatching(/step_up_required/)]);
    });
  }
  it('the own-Person user with only an exempt Person may remove the last factor after a fresh step-up, and second_step_at clears [red if: refuse_last_method does not call own_person_exempt]', async () => {
    const u = await seed({ enrolled: true });
    const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at, recent_auth_at) VALUES ('${u.id}', 'tke${n}${Math.random()}', now() + interval '1 day', now()) RETURNING id`), db).rows[0]![0]!;
    await marked('poly_auth', u.id, s, async (q) => {
      await q(`DELETE FROM public.two_factor WHERE user_id = $1`, [u.id]);
      await q('SELECT app.set_two_factor_enabled($1)', [false]);
      expect((await q(`SELECT second_step_at IS NULL AS c FROM public."user" WHERE id = $1`, [u.id])).rows[0].c).toBe(true);
    });
  });
  it('race 1 (C-b): a last-factor delete racing a first invitation on the own Person: exactly one commits [red if: refuse_last_method does not lock the user row or reads before its lock]', async () => {
    const u = await seed({ enrolled: true });
    const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at, recent_auth_at) VALUES ('${u.id}', 'tkx${n}${Math.random()}', now() + interval '1 day', now()) RETURNING id`), db).rows[0]![0]!;
    // POLY-174: the stamp is made before BEGIN; made after, it is in the future of this transaction's now() and recent_auth_ok refuses it
    const open = async () => { const { handle } = sessionWithHandle(db, u.id, { fresh: true }); const c = new pgmod.Client({ connectionString: url('poly_app', db) }); await c.connect(); const q = (t: string, v?: unknown[]) => c.query({ text: t, values: v, queryMode: 'extended' }); await q('BEGIN'); await q(ENTER_SESSION, [handle]); return { c, q }; }; // one session each: a shared one would serialise the two entries on the slide's row lock
    const a = await open();
    const b = await open();
    const outcomes: string[] = [];
    try {
      const del = (async () => { await a.q(`DELETE FROM public.two_factor WHERE user_id = $1`, [u.id]); await a.q('SELECT app.set_two_factor_enabled($1)', [false]); })();
      await del.catch((x) => outcomes.push(`a-refused:${msgOf(x)}`));
      // POLY-174: the first invitation is the definer's insert (b's session carries a fresh stamp)
      const inv = b.q('SELECT app.issue_invitation($1, $2, $3)', [u.person, 'r1@qa.test', 'manager']).catch(() => { outcomes.push('b-refused'); });
      await Promise.race([inv, new Promise((r) => setTimeout(r, 1500))]);
      const ca = await fails(a.q('COMMIT'));
      if (ca) outcomes.push('a-commit-refused');
      await inv;
      const cb = await fails(b.q('COMMIT'));
      if (cb) outcomes.push('b-commit-refused');
    } finally { await a.c.end().catch(() => {}); await b.c.end().catch(() => {}); }
    expect(outcomes.join('|')).not.toMatch(/does not exist/);
    // exactly one of the two stays: either the factor is gone and no invitation exists, or the invitation exists and the factor stays
    const factor = Number(must(`SELECT count(*) FROM public.two_factor WHERE user_id = '${u.id}'`, db).rows[0]![0]);
    const invs = Number(must(`SELECT count(*) FROM public.invitation WHERE email = 'r1@qa.test' AND inviter_user_id = '${u.id}'`, db).rows[0]![0]);
    expect(factor === 0 && invs === 0 ? 'a' : factor === 1 && invs === 1 ? 'b' : `both-or-neither:${factor}/${invs}`).toMatch(/^(a|b)$/);
  });
});

describe('C6 reset-mfa (R6; seceng C-f)', () => {
  it('app.reset_second_step is EXECUTE poly_operator only and refuses a user marker [red if: the definer is absent or granted to a runtime role]', () => {
    expect(must(`SELECT has_function_privilege('poly_operator', 'app.reset_second_step(text)', 'EXECUTE')`, db).rows[0]![0]).toBe('t');
    for (const r of ['poly_app', 'poly_worker', 'poly_auth'])
      expect(must(`SELECT has_function_privilege('${r}', 'app.reset_second_step(text)', 'EXECUTE')`, db).rows[0]![0]).toBe('f');
  });
});

describe('R1.4 grants', () => {
  it('no login role has gained UPDATE on user.two_factor_enabled or session.recent_auth_at, and no role has INSERT on session.recent_auth_at [red if: a grant was added instead of a hook]', () => {
    for (const r of ['poly_app', 'poly_auth'])
      for (const [t, c, p] of [['public.user', 'two_factor_enabled', 'UPDATE'], ['public.session', 'recent_auth_at', 'UPDATE'], ['public.session', 'recent_auth_at', 'INSERT']])
        expect(must(`SELECT has_column_privilege('${r}', '${t}', '${c}', '${p}')`, db).rows[0]![0], `${r} ${p} ${t}.${c}`).toBe('f');
  });
  it('two_factor.verified is NOT NULL DEFAULT false [red if: the 0004 default (true) is still in force]', () => {
    const r = must(`SELECT is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'two_factor' AND column_name = 'verified'`, db).rows[0]!;
    expect(r[0]).toBe('NO');
    expect(r[1]).toBe('false');
  });
});

describe('R1.3 amended (35e375b5): a superuser passes every guard; a superuser acting through SET LOCAL ROLE poly_app does not', () => {
  const asSuper = async <T>(setRole: boolean, user: string | null, fn: (q: (t: string, v?: unknown[]) => Promise<any>) => Promise<T>, commit = false): Promise<T> => {
    const c = new pgmod.Client({ connectionString: server().superUrl.replace(/\/[^/]*$/, `/${db}`) });
    await c.connect();
    const q = (text: string, values?: unknown[]) => c.query({ text, values, queryMode: 'extended' });
    try {
      await q('BEGIN');
      if (setRole) await q('SET LOCAL ROLE poly_app');
      if (user) await q(ENTER_SESSION, [handleFor(db, user, SID)]);
      const r = await fn(q);
      if (commit) await q('COMMIT');
      return r;
    } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
  };
  it('an unenrolled manager seat: refused under SET LOCAL ROLE poly_app, passes with no SET ROLE [red if: a guard exempts by session_user alone, or does not exempt a superuser]', async () => {
    const owner = await seed({ enrolled: true });
    const v = await seed({ enrolled: false });
    const ent = await shared(owner.id, `r13a${v.id}`);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${ent}', '${v.id}', 'viewer')`, db);
    const x = await asSuper(true, owner.id, (q) => fails(q(`UPDATE public.membership SET role = 'manager' WHERE entity_id = $1 AND user_id = $2`, [ent, v.id])));
    // POLY-174 S2 (was second_step_required): the switched role gets no superuser pass at the first guard, raise_needs_offer. The
    // second-step guard under a switched role is pinned as poly_govern in role-raise-refusal T10c.
    expect([codeOf(x), msgOf(x)]).toEqual(['42501', 'raise_needs_offer']);
    const seat = await asSuper(false, null, (q) => fails(q(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ($1, $2, 'manager') ON CONFLICT (entity_id, user_id) DO UPDATE SET role = 'manager'`, [ent, v.id])));
    expect(seat).toBeNull();
  });
  // POLY-174: the switched role is poly_govern, the one role that now inserts (poly_app's INSERT is revoked, so as poly_app the
  // refusal would be the grant's and would not reach the guard).
  it('an invitation from an unenrolled inviter: refused under SET LOCAL ROLE poly_govern, passes with no SET ROLE [red if: invitation_05_second_step has no superuser pass or keys it on session_user]', async () => {
    const u = await seed({ enrolled: false });
    const ins = (q: any) => q(`INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at) VALUES ($1, 'r13b@qa.test', 'viewer', $2, decode(repeat('b1', 32), 'hex'), now() + interval '1 day')`, [u.person, u.id]);
    expect(msgOf(await asSuper(false, null, async (q) => {
      await q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), $1, NULL, 'session')`, [u.id]);
      await q('SET LOCAL ROLE poly_govern');
      return fails(ins(q));
    }))).toMatch(REFUSED);
    expect(await asSuper(false, null, (q) => fails(ins(q)))).toBeNull();
  });
  it('an inconsistent two_factor_enabled: a user INSERT with the flag on is refused under SET LOCAL ROLE poly_app, and passes with no SET ROLE [red if: guard_two_factor_flag or the commit-time check has no superuser pass]', async () => {
    const ins = (q: any, id: string) => q(`INSERT INTO public."user" (id, name, email, two_factor_enabled) VALUES ($1, 'x', $2, true)`, [id, `r13c${id.slice(-6)}@qa.test`]);
    const a = uid(7000 + ++n); // a range no fixed uid in this file uses (960 + n reached uid(990) at line 359 once n grew)
    const b = uid(7000 + ++n);
    expect(await asSuper(true, null, (q) => fails(ins(q, a)))).not.toBeNull();
    expect(await asSuper(false, null, (q) => fails(ins(q, b).then(() => q('SET CONSTRAINTS ALL IMMEDIATE'))))).toBeNull();
  });
  it('MEASURED: a definer call leaves current_setting(\'role\') unchanged, so the guards can read it [red if: a SECURITY DEFINER call reports role none inside the guard, or a guard names SET ROLE]', async () => {
    const u = await seed({ enrolled: false });
    const roles = await asSuper(true, u.id, async (q) => {
      const before = (await q(`SELECT current_setting('role') AS r`)).rows[0].r;
      await q('SELECT app.second_step_required() AS r');
      const after = (await q(`SELECT current_setting('role') AS r`)).rows[0].r;
      return [before, after];
    });
    expect(roles).toEqual(['poly_app', 'poly_app']);
    expect(must(`SELECT count(*) FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'app' AND p.prosrc ~* 'set\\s+(local\\s+)?role|set_config\\(\\s*''role''' AND p.proname IN ('guard_two_factor_flag','guard_two_factor','guard_passkey','guard_recent_auth','stamp_recent_auth','refuse_last_method','sync_second_step','two_factor_consistent','require_second_step_for_role','require_enrolled_inviter')`, db).rows[0]![0]).toBe('0');
  });
});

describe('R1.5 the exact call (seceng early ruling: strict, no alias; architect: the two read definers are exempt)', () => {
  const CALLS: [string, unknown[]][] = [
    ['app.set_two_factor_enabled', [true]],
    ['app.issue_email_challenge', ['first_enrolment']],
    ['app.confirm_email_challenge', ['123456']],
  ];
  // every text below is NOT the definer's exact parameter-bound call; each must be refused by the definer's own check
  const variants = (f: string) => [
    `SELECT ${f}($1) AS c`,
    `select ${f}($1)`,
    `/* x */ SELECT ${f}($1)`,
    `SELECT ${f}($1), 1`,
    `SELECT ${f}($1) WHERE true`,
    `SELECT * FROM ${f}($1)`,
  ];
  for (const role of AUTH_ONLY) {
    it(`${role}: set_two_factor_enabled, issue_email_challenge and confirm_email_challenge refuse every text that is not exactly "SELECT app.<name>($1)": an alias, lower case, a comment, an extra column, a suffix, FROM [red if: the exact-call check admits an alias or is a regex that fails open on NULL]`, async () => {
      const u = await seed({ enrolled: false });
      const s = must(withHandle(`INSERT INTO public.session (user_id, token, expires_at) VALUES ('${u.id}', 'tkx${n}${Math.random()}', now() + interval '1 day') RETURNING id`), db).rows[0]![0]!;
      for (const [f, args] of CALLS) {
        for (const text of variants(f)) {
          const x = await marked(role, u.id, s, (q) => fails(q(text, args)));
          expect(x, text).not.toBeNull();
          expect(msgOf(x), text).toMatch(/on its own|exact|called/i);
        }
      }
    });
  }
  it('app.second_step_required(), app.enrolment_grant_live() and app.reset_pending() are STABLE, return boolean and write nothing, and take no argument but for the POLY-166 one-user form of reset_pending (the exempt read definers; POLY-169 A1.1 adds the third) [red if: one is volatile, takes any argument but that one uuid, or has an INSERT, UPDATE or DELETE in its body]', () => {
    const rows = must(`SELECT proname, provolatile, pronargs, prorettype::regtype::text, prosrc ~* '(insert\\s+into|update\\s+[a-z_".]+\\s+set|delete\\s+from)' FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'app' AND proname IN ('second_step_required', 'enrolment_grant_live', 'reset_pending') ORDER BY 1, 3`, db).rows;
    expect(rows).toEqual([['enrolment_grant_live', 's', '0', 'boolean', 'f'], ['reset_pending', 's', '0', 'boolean', 'f'], ['reset_pending', 's', '1', 'boolean', 'f'], ['second_step_required', 's', '0', 'boolean', 'f']]);
  });
  it('N1 (green today BY DESIGN, a pin): the exact set of app functions poly_app may EXECUTE, so a new one fails until someone reviews it [red if: a function is granted to poly_app, or one of these loses its grant]', () => {
    const got = must(`SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'app' AND p.prokind = 'f' AND has_function_privilege('poly_app', p.oid, 'EXECUTE') ORDER BY 1`, db).rows.map((r) => r[0]);
    const before89 = ['app.accept_invitations(bytea)', 'app.claim_invitations(bytea,text)', 'app.current_session_id()', 'app.current_user_id()', 'app.enter_new_user(uuid)', 'app.has_role(uuid,text)', 'app.owner_count(uuid)', 'app.visible_entities()'];
    const readOnly = ['app.second_step_required()', 'app.enrolment_grant_live()']; // R1.5 exempt: no exact-call check
    const forTriggers = ['app.step_up_fresh()', 'app.enrol_proof(text)', 'app.check_factor_removal(uuid,text,uuid)', 'app.consume_passkey_grant()', 'app.take_recent_auth_stamp(uuid)']; // invoker triggers call them (seceng N1)
    const exactCall = ['app.set_two_factor_enabled(boolean)', 'app.issue_email_challenge(text)', 'app.confirm_email_challenge(text)']; // app.reset_second_step is poly_operator's, not poly_app's
    // POLY-152 R8: after 0014 poly_app keeps only second_step_required of the POLY-89 set, and loses the three sign-up definers; the diff is exactly the twelve.
    const twelve = [...forTriggers, ...exactCall, 'app.enrolment_grant_live()', 'app.enter_new_user(uuid)', 'app.claim_invitations(bytea,text)', 'app.accept_invitations(bytea)'];
    expect(twelve).toHaveLength(12);
    expect(got.filter((g) => twelve.includes(g))).toEqual([]);
    // POLY-153 R2: poly_app gains exactly four, the web-entry and Settings -> Sessions definers (each refuses unless the marker is kind session).
    const handleFour = ['app.enter_session(text)', 'app.my_sessions()', 'app.recent_auth_ok()', 'app.revoke_my_session(uuid)', 'app.my_second_step()']; // POLY-150 RC1 adds my_second_step to the four
    const members = 'app.my_entity_members()'; // POLY-129 R1 (seceng S6): the members list's one definer
    // POLY-174 R1 and addendum A1: nine definers for offers; each reads or writes only what the marker user may.
    const offerNine = ['app.issue_invitation(uuid,text,text)', 'app.issue_offer(uuid,uuid,text)', 'app.withdraw_invitation(uuid)', 'app.accept_offer(uuid)', 'app.decline_offer(uuid)', 'app.my_offers()', 'app.my_offer_by_token(bytea)', 'app.entity_invitations()', 'app.my_notices()'];
    // POLY-64 K33 (seceng second batch row 5): exactly one more, the minting definer the link route calls.
    const mint = 'app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)';
    // POLY-166 R11, Addendum 1 and Addendum 6: the four caller-bound reads of the lock.
    const lockReads = ['app.my_locked_count()', 'app.own_person_present()', 'app.seat_locked_self(uuid)', 'app.role_entities(text)'];
    // POLY-110 Addendum G3: exactly three more, the export definers poly_app calls (begin_export, complete_export, recheck_export).
    const exportThree = ['app.begin_export(uuid)', 'app.complete_export(uuid,text,bigint)', 'app.recheck_export(uuid,bigint,text)'];
    // POLY-194 (ruling 1.3): one more, the user's unlink (no exact-call guard: a user action, like begin_export).
    const unlink = 'app.unlink_connection(uuid,uuid)';
    // POLY-210 §4: one more, the manager's remove of an unused account (the definer checks the role itself; no exact-call guard)
    const removeAccount = 'app.remove_ledger_account(uuid,uuid)';
    // POLY-220 (ruling §3.5): the feed reader and the two manager definers (the definers check the role and step-up themselves; no exact-call guard).
    const feeds = ['app.feed_start_at(uuid,uuid,date)', 'app.map_provider_account(uuid,uuid,uuid,date)', 'app.move_feed_start(uuid,uuid,date,text)'];
    // POLY-222 (ruling §2.3): the draft mover (session, role and draft checks inside; no exact-call guard).
    const mover = 'app.route_import_drafts(uuid,uuid[])';
    // POLY-212 (ruling §2, §4): the move writer and its plan (the writer checks the role itself; the plan is an invoker under row-level security; no exact-call guard).
    const accountMove = ['app.move_ledger_account(uuid,uuid,uuid,text[])', 'app.ledger_account_move_plan(uuid,uuid,uuid)'];
    // POLY-204 (ruling, SC2): Sync now's one writer (session, role, link and allowance checks inside; no exact-call guard).
    const syncNow = 'app.request_sync(uuid,uuid)';
    // POLY-259: a chart template's treatment codes (a definer over system data, the same answer for every caller; no exact-call guard).
    const treatments = 'app.template_treatments(uuid,text)';
    expect([...got].sort()).toEqual([...before89, ...readOnly, ...handleFour, members, ...offerNine, mint, ...lockReads, ...exportThree, unlink, removeAccount, ...feeds, mover, ...accountMove, syncNow, treatments].filter((f) => !twelve.includes(f)).sort());
    expect(must(`SELECT has_function_privilege('poly_auth', 'app.reset_second_step(text)', 'EXECUTE')`, db).rows[0]![0]).toBe('f');
    // R1.5 (d88aa7ae): the group a function is in is part of the pin. The three (and reset_second_step) carry the exact-call check, which
    // reads current_query(); the seven helpers do not, so a function that moves between groups fails here.
    const checks = (names: string[]) => must(`SELECT proname FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'app' AND proname = ANY(ARRAY[${names.map((x) => `'${x}'`).join(',')}]) AND prosrc ~ 'current_query' ORDER BY 1`, db).rows.map((r) => r[0]);
    expect(checks(['set_two_factor_enabled', 'issue_email_challenge', 'confirm_email_challenge', 'reset_second_step']).sort()).toEqual(['confirm_email_challenge', 'issue_email_challenge', 'reset_second_step', 'set_two_factor_enabled']);
    expect(checks(['second_step_required', 'enrolment_grant_live', 'step_up_fresh', 'enrol_proof', 'check_factor_removal', 'consume_passkey_grant', 'take_recent_auth_stamp'])).toEqual([]);
    // poly_operator holds reset_second_step among the POLY-89 functions and none of poly_app's
    const operatorHas = must(`SELECT p.proname FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'app' AND p.prokind = 'f' AND has_function_privilege('poly_operator', p.oid, 'EXECUTE') AND p.proname IN ('reset_second_step', 'second_step_required', 'enrolment_grant_live', 'step_up_fresh', 'enrol_proof', 'check_factor_removal', 'consume_passkey_grant', 'take_recent_auth_stamp', 'set_two_factor_enabled', 'issue_email_challenge', 'confirm_email_challenge') ORDER BY 1`, db).rows.map((r) => r[0]);
    expect(operatorHas).toEqual(['reset_second_step']);
  });
});
