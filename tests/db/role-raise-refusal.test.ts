// POLY-91 (ruling process/cairn/reviews/POLY-91/ruling.md @ da3492b3, §3 T1-T12, and its Addendum 1; seceng conditions D, N, P @ b537231c
// and Addendum 1 AD1-AD6 @ 2a173967): a raise into
// manager or owner without MFA is refused, a claimed invitation applies as a raise and never lowers, and the seating policies are narrow.
// The act under test never runs as a superuser. Superuser SQL builds fixtures only. Titles end [red if: <mutation>].
// One exception, which the ruling (T10c, D5) asks for: a superuser session that has switched role must still be refused.
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import {
  RAISE, business, claimAsSuper, committed, enrol, expectAt, invState, invite, newUser, personOf, raise, roleOf, seat, stage,
  type Inv,
} from './helpers/founder';
import type { Role } from './helpers/invitation';
import { pgmod, type Q } from './helpers/second-step';
import { server, url } from './helpers/pg';
import { tx } from './helpers/auth-tx';
import { enrolAgain } from './helpers/locked';
import { must } from './helpers/sql';

let db: string;
beforeAll(() => { db = cloneMigrated(); });

const REFUSED = 'second_step_required';
const NEEDS_OFFER = 'raise_needs_offer';
const RLS = 'new row violates row-level security policy for table "membership"';
const RANK: Record<string, number> = { viewer: 1, manager: 2, owner: 3 };
const app = (user: string) => ({ role: 'poly_app', user }) as const;

// ---------------------------------------------------------------------------- fixtures (superuser)
/** A seat of any role, owner included (founder.ts `seat` stops at manager). */
const seatAs = (entity: string, user: string, role: Role) =>
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${user}', '${role}')`, db);
/** Removes the user's factor, so second_step_at clears. No reset code is left pending, so a later first enrolment can run. */
const unenrol = (user: string) =>
  must(`BEGIN; DELETE FROM public.two_factor WHERE user_id = '${user}'; UPDATE public."user" SET two_factor_enabled = false WHERE id = '${user}'; COMMIT;`, db);
const secondStep = (user: string) => must(`SELECT (second_step_at IS NOT NULL)::text FROM public."user" WHERE id = '${user}'`, db).rows[0]![0];
/** The operator's real reset: the one way a seated member ends up with no MFA. */
async function reset(user: { id: string; email: string }): Promise<void> {
  await tx(db, 'poly_operator', async (q) => { await q('SELECT app.reset_second_step($1)', [user.email]); }, true);
  expect(secondStep(user.id), 'reset cleared second_step_at').toBe('false');
}
const totals = () => must('SELECT (SELECT count(*) FROM public.audit_event), (SELECT count(*) FROM public.notification)', db).rows[0];
const auditIds = (entity: string) => new Set(must(`SELECT id FROM public.audit_event WHERE entity_id = '${entity}'`, db).rows.map((r) => r[0]!));
/** The entity's audit rows written since `before`, as [kind, subject, payload]. */
const newAudits = (entity: string, before: Set<string>) =>
  must(`SELECT id, kind, coalesce(subject_user_id::text, ''), payload::text FROM public.audit_event WHERE entity_id = '${entity}' ORDER BY created_at, id`, db)
    .rows.filter((r) => !before.has(r[0]!))
    .map((r) => ({ kind: r[1]!, subject: r[2]!, payload: JSON.parse(r[3]!) as Record<string, unknown> }));

/** A sole-owner Business with an unenrolled member seated at `role` (a superuser seat: no write path can make one). */
function withUnenrolled(role: 'viewer' | 'manager') {
  const b = business(db);
  const u = newUser(db, { enrolled: false });
  seat(db, b.entity, u.id, role);
  return { ...b, member: u.id };
}

type Outcome = { code: string; message: string } | { rows: number };
const outcome = (p: Promise<any>): Promise<Outcome> => p.then((r) => ({ rows: r.rowCount as number }), (x) => ({ code: x.code as string, message: String(x.message) }));
/** The one superuser session in this file: it switches role before the act, which must therefore not get the superuser pass. */
async function switched(role: 'poly_app' | 'poly_govern', marker: string, values: unknown[]): Promise<Outcome> {
  const c = new pgmod.Client({ connectionString: server().superUrl.replace(/\/[^/]*$/, `/${db}`) });
  await c.connect();
  const q: Q = (text, v) => c.query({ text, values: v, queryMode: 'extended' });
  try {
    await q('BEGIN');
    await q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), $1, NULL, 'session')`, [marker]);
    await q(`SET LOCAL ROLE ${role}`);
    return await outcome(q(RAISE, values));
  } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
}
/** poly_app's own UPDATE, committed: a lowering or an equal-rank write (a rise is refused, S2). */
const write = (by: string, entity: string, user: string, role: Role) =>
  committed(db, app(by), async (q) => expect((await q(RAISE, [entity, user, role])).rowCount).toBe(1));

// ---------------------------------------------------------------------------- the direct path (R1; D1-D5)
// POLY-174 (SC C2.1, R8.19): was "poly_app's raise is 42501 second_step_required". poly_app's raise is now refused first, by
// raise_needs_offer; the second-step guard stays as the backstop under the accept definer, so it is asserted as poly_govern.
describe('T1 a raise of an unenrolled viewer is refused', () => {
  for (const to of ['manager', 'owner'] as const) {
    it(`T1: owner raises an unenrolled viewer to ${to}: 42501 second_step_required, row unchanged, no audit or notification row [red if: the guard passes an UPDATE out of viewer]`, async () => {
      const f = withUnenrolled('viewer');
      const before = totals();
      expectAt(await stage(db, app(f.owner), (q) => q(RAISE, [f.entity, f.member, to])), 'statement', '42501', NEEDS_OFFER);
      expect(await switched('poly_govern', f.member, [f.entity, f.member, to]), 'past S2, as poly_govern').toEqual({ code: '42501', message: REFUSED });
      expect(roleOf(db, f.entity, f.member)).toBe('viewer');
      expect(totals(), 'no audit_event and no notification row').toEqual(before);
    });
  }
});

describe('T2 a raise of an unenrolled manager to owner is refused', () => {
  it('T2: owner raises a reset manager to owner: 42501 second_step_required, row unchanged, no audit or notification row [red if: the early return still passes any UPDATE whose OLD.role is manager (0027)]', async () => {
    const b = business(db);
    const m = newUser(db);
    seat(db, b.entity, m.id, 'manager');
    await reset(m);
    const before = totals();
    expectAt(await stage(db, app(b.owner), (q) => q(RAISE, [b.entity, m.id, 'owner'])), 'statement', '42501', NEEDS_OFFER);
    expect(await switched('poly_govern', m.id, [b.entity, m.id, 'owner']), 'past S2, as poly_govern').toEqual({ code: '42501', message: REFUSED });
    expect(roleOf(db, b.entity, m.id)).toBe('manager');
    expect(totals(), 'no audit_event and no notification row').toEqual(before);
  });
});

describe('T3 the same raises apply for an enrolled member', () => {
  for (const [from, to] of [['viewer', 'manager'], ['viewer', 'owner'], ['manager', 'owner']] as const) {
    it(`T3: enrolled ${from} to ${to}: applied, one membership audit row${to === 'owner' ? ', outstanding direct invitations revoked' : ''} [red if: the refusal does not read second_step_at]`, async () => {
      const b = business(db);
      const u = newUser(db).id;
      seat(db, b.entity, u, from);
      const out = invite(db, b.entity, b.owner, { role: 'viewer' });
      const before = auditIds(b.entity);
      await raise(db, b.owner, b.entity, u, to);
      expect(roleOf(db, b.entity, u)).toBe(to);
      const rows = newAudits(b.entity, before);
      expect(rows.filter((r) => r.kind.startsWith('membership.'))).toEqual([{ kind: 'membership.role_changed', subject: u, payload: { from, to } }]);
      expect(invState(db, out.id).revoked !== '', 'revoked only when the raise makes a second owner').toBe(to === 'owner');
    });
  }
});

describe('T4 lowering an unenrolled member stays allowed (D3)', () => {
  // POLY-166 R2: a locked owner holds no role, so their own step-down changes no row until they set up MFA again.
  it('T4: an unenrolled owner cannot step down (0 rows); enrolled they can, and the remaining owner lowers them to viewer once unenrolled again [red if: a locked owner writes, or the guard refuses a write whose rank does not rise]', async () => {
    const b = business(db);
    const co = newUser(db);
    seat(db, b.entity, co.id, 'viewer');
    await raise(db, b.owner, b.entity, co.id);
    unenrol(co.id);
    // with two owners the gate lets an owner lower only their own owner row
    await committed(db, app(co.id), async (q) => expect((await q(RAISE, [b.entity, co.id, 'manager'])).rowCount).toBe(0));
    expect(roleOf(db, b.entity, co.id), 'unchanged').toBe('owner');
    enrolAgain(db, co.id);
    await write(co.id, b.entity, co.id, 'manager');
    expect(roleOf(db, b.entity, co.id)).toBe('manager');
    unenrol(co.id);
    await write(b.owner, b.entity, co.id, 'viewer');
    expect(roleOf(db, b.entity, co.id)).toBe('viewer');
    expect(secondStep(co.id), 'still unenrolled').toBe('false');
  });
  it('T4: an unenrolled manager written as manager again passes: no rise [red if: the guard refuses an equal rank]', async () => {
    const f = withUnenrolled('manager');
    await write(f.owner, f.entity, f.member, 'manager');
    expect(roleOf(db, f.entity, f.member)).toBe('manager');
  });
});

// ---------------------------------------------------------------------------- a claimed invitation applies as a raise (R3; N1-N5)
/**
 * An unenrolled invitee of a sole-owner Business holding a claimed, unaccepted invitation of `role`, seated at `held` or not at all.
 * A held owner seat is the founder's own: the invitation is written while they are enrolled, then their factor is removed.
 */
function claimant(role: Role, held: Role | null) {
  const b = business(db);
  const u = held === 'owner' ? b.owner : newUser(db, { enrolled: false }).id;
  if (held && held !== 'owner') seat(db, b.entity, u, held);
  const inv = invite(db, b.entity, b.owner, { role, claimedBy: u });
  if (held === 'owner') unenrol(u);
  return { ...b, user: u, inv };
}
const accepted = (i: Inv) => invState(db, i.id).accepted !== '';
const noChange = (i: Inv, role: Role) => ({ invitation_id: i.id, role, no_change: true });

describe('T5 an invitation to a higher role raises the seat (N1)', () => {
  it('T5: a seated viewer holding a claimed manager invitation enrols: manager, accepted, one audit row [red if: the seating is ON CONFLICT DO NOTHING alone (0027)]', async () => {
    const f = claimant('manager', 'viewer');
    const before = auditIds(f.entity);
    await enrol(db, f.user);
    expect(roleOf(db, f.entity, f.user)).toBe('manager');
    expect(accepted(f.inv)).toBe(true);
    expect(newAudits(f.entity, before)).toEqual([{ kind: 'membership.role_changed', subject: f.user, payload: { from: 'viewer', to: 'manager' } }]);
  });
});

describe('T6 an invitation never lowers a seat (N2)', () => {
  it('T6: a seated owner holding a claimed viewer invitation enrols: still owner, accepted, one invitation.accepted audit row with no_change [red if: the raise has no rank test, or a no-change acceptance writes no audit row]', async () => {
    const f = claimant('viewer', 'owner');
    const before = auditIds(f.entity);
    await enrol(db, f.user);
    expect(roleOf(db, f.entity, f.user)).toBe('owner');
    expect(accepted(f.inv)).toBe(true);
    const rows = newAudits(f.entity, before);
    expect(rows.map((r) => [r.kind, r.payload])).toEqual([['invitation.accepted', noChange(f.inv, 'viewer')]]);
  });
});

describe('T6b every accepted invitation has a seat at or above its role (N5)', () => {
  const ROLES_ALL = ['viewer', 'manager', 'owner'] as const;
  const cases = ROLES_ALL.flatMap((role) => ([null, ...ROLES_ALL] as const).map((held) => ({ role, held })));
  for (const { role, held } of cases) {
    const final = held && RANK[held]! >= RANK[role]! ? held : role;
    it(`T6b: ${role} invitation, ${held ?? 'no'} seat: ends ${final}, accepted, one audit row of the right kind [red if: a lower seat is kept, a higher one lowered, or an acceptance leaves no record]`, async () => {
      const f = claimant(role, held);
      const before = auditIds(f.entity);
      await enrol(db, f.user);
      expect(roleOf(db, f.entity, f.user)).toBe(final);
      expect(accepted(f.inv)).toBe(true);
      const expected = held === null ? ['membership.created', { role }]
        : final !== held ? ['membership.role_changed', { from: held, to: role }]
        : ['invitation.accepted', noChange(f.inv, role)];
      expect(newAudits(f.entity, before).map((r) => [r.kind, r.payload])).toEqual([expected]);
    });
  }
  for (const [first, second] of [['viewer', 'manager'], ['manager', 'viewer']] as const) {
    it(`T6b: two claimed invitations, ${first} read first then ${second}, no seat: ends manager, both accepted [red if: the second insert's conflict is ignored (F4)]`, async () => {
      const b = business(db);
      const u = newUser(db, { enrolled: false }).id;
      // the loop reads invitations in id order, so the ids are set to fix the order
      const ordered = (role: Role, k: number) => {
        const i = invite(db, b.entity, b.owner, { role, claimedBy: u });
        const id = `0000000${k}-0091-4000-8000-${u.slice(-12)}`;
        must(`UPDATE public.invitation SET id = '${id}' WHERE id = '${i.id}'`, db);
        return { ...i, id };
      };
      const a = ordered(first, 1);
      const c = ordered(second, 2);
      await enrol(db, u);
      expect(roleOf(db, b.entity, u)).toBe('manager');
      expect([accepted(a), accepted(c)]).toEqual([true, true]);
    });
  }
});

describe('T6c a claim the 1 -> 2 transition revoked seats and raises nothing (N4)', () => {
  for (const held of ['viewer', null] as const) {
    it(`T6c: claimed manager invitation revoked by a second owner, ${held ?? 'no'} seat: enrolment leaves it unaccepted and the seat as it was [red if: the seating does not re-read revoked_at]`, async () => {
      const f = claimant('manager', held);
      const co = newUser(db).id;
      seat(db, f.entity, co, 'viewer');
      await raise(db, f.owner, f.entity, co);
      expect(invState(db, f.inv.id).revoked, 'the transition revoked it').not.toBe('');
      const before = auditIds(f.entity);
      await enrol(db, f.user);
      expect(roleOf(db, f.entity, f.user)).toBe(held ?? '');
      expect(accepted(f.inv)).toBe(false);
      expect(newAudits(f.entity, before)).toEqual([]);
    });
  }
});

describe('T7 a raise by claim to owner runs the owner transition', () => {
  for (const held of ['viewer', 'manager'] as const) {
    it(`T7: seated ${held}, claimed owner invitation, another direct invitation outstanding: owner, and the other is revoked with its audit row and inviter notice [red if: the raise is not an UPDATE OF role]`, async () => {
      const f = claimant('owner', held);
      const other = invite(db, f.entity, f.owner, { role: 'viewer' });
      await enrol(db, f.user);
      expect(roleOf(db, f.entity, f.user)).toBe('owner');
      expect(accepted(f.inv)).toBe(true);
      expect(invState(db, f.inv.id).revoked, 'the claimed one is not revoked').toBe('');
      expect(invState(db, other.id).revoked).not.toBe('');
      expect(must(`SELECT payload::text FROM public.audit_event WHERE kind = 'invitation.revoked' AND payload->>'invitation_id' = '${other.id}'`, db).rows.map((r) => JSON.parse(r[0]!)))
        .toEqual([{ invitation_id: other.id, reason: 'owner_transition' }]);
      expect(must(`SELECT recipient_user_id FROM public.notification WHERE kind = 'invitation.revoked' AND payload->>'invitation_id' = '${other.id}'`, db).rows).toEqual([[f.owner]]);
    });
  }
});

// ---------------------------------------------------------------------------- the seating policies (R4, R5; P1-P3)
/**
 * One rolled-back transaction acting as poly_govern, the definers' owner. The session is poly_migrator, a login with no superuser right,
 * which reaches the definer owners only by SET ROLE: poly_authz writes the identity marker, then poly_govern acts.
 */
async function govern<T>(marker: string | null, fn: (q: Q) => Promise<T>): Promise<T> {
  const c = new pgmod.Client({ connectionString: url('poly_migrator', db) });
  await c.connect();
  const q: Q = (text, values) => c.query({ text, values, queryMode: 'extended' });
  try {
    await q('BEGIN');
    if (marker) {
      await q('SET LOCAL ROLE poly_authz');
      await q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), $1, NULL, 'session')`, [marker]);
    }
    await q('SET LOCAL ROLE poly_govern');
    const who = (await q('SELECT session_user::text AS s, current_user::text AS c')).rows[0];
    expect(who).toEqual({ s: 'poly_migrator', c: 'poly_govern' });
    return await fn(q);
  } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
}
const refusedByRls = { code: '42501', message: RLS };
const ACCEPT = 'UPDATE public.invitation SET accepted_at = now() WHERE id = $1';
const INSERT = 'INSERT INTO public.membership (entity_id, user_id, role) VALUES ($1, $2, $3)';
/** As the definers do it: accept `inv` in this transaction (when given), then write the membership. */
const seatWrite = (marker: string, sql: string, values: unknown[], acceptNow?: Inv) =>
  govern(marker, async (q) => {
    if (acceptNow) expect((await q(ACCEPT, [acceptNow.id])).rowCount, 'the fixture invitation was accepted in this transaction').toBe(1);
    return outcome(q(sql, values));
  });

// No case for "claimed by another user, accepted now": no transaction can make one (poly_govern accepts only the marker user's claim). T10 covers the user.
type Mismatch = 'none' | 'unaccepted' | 'accepted-earlier' | 'role' | 'revoked' | 'other-entity';
const MISMATCH: Mismatch[] = ['none', 'unaccepted', 'accepted-earlier', 'role', 'revoked', 'other-entity'];
/** An enrolled user (so only the policy can refuse), a Business they hold no right to join, and an invitation wrong in one way. */
function almost(role: Role, how: Mismatch) {
  const b = business(db);
  const u = newUser(db).id;
  const otherRole: Role = role === 'viewer' ? 'manager' : 'viewer';
  let inv: Inv | undefined;
  if (how === 'other-entity') {
    const c = business(db);
    inv = invite(db, c.entity, c.owner, { role, claimedBy: u });
  } else if (how !== 'none') {
    inv = invite(db, b.entity, b.owner, { role: how === 'role' ? otherRole : role, claimedBy: u });
  }
  if (how === 'accepted-earlier') must(`UPDATE public.invitation SET accepted_at = now() WHERE id = '${inv!.id}'`, db);
  if (how === 'revoked') must(`UPDATE public.invitation SET revoked_at = now(), revoked_reason = 'withdrawn' WHERE id = '${inv!.id}'`, db);
  // POLY-174: a revoked row can no longer be accepted at all (CHECK invitation_one_end, pinned below), so its case writes the seat alone
  const acceptNow = how === 'role' || how === 'other-entity' ? inv : undefined;
  return { ...b, user: u, acceptNow };
}

describe('T8 a seat by claim needs a matching invitation accepted in this transaction (P1, P3)', () => {
  it('POLY-174: poly_govern cannot accept a revoked invitation: 23514 invitation_one_end [red if: a row can be both revoked and accepted]', async () => {
    const b = business(db);
    const u = newUser(db).id;
    const inv = invite(db, b.entity, b.owner, { role: 'viewer', claimedBy: u });
    must(`UPDATE public.invitation SET revoked_at = now(), revoked_reason = 'withdrawn' WHERE id = '${inv.id}'`, db);
    expect(await govern(u, (q) => outcome(q(ACCEPT, [inv.id])))).toEqual({ code: '23514', message: 'new row for relation "invitation" violates check constraint "invitation_one_end"' });
  });
  for (const role of ['viewer', 'manager', 'owner'] as const) {
    for (const how of MISMATCH) {
      it(`T8: poly_govern INSERT ${role}, invitation: ${how}: refused by row-level security [red if: an INSERT policy admits the seat without this conjunct]`, async () => {
        const f = almost(role, how);
        expect(await seatWrite(f.user, INSERT, [f.entity, f.user, role], f.acceptNow)).toEqual(refusedByRls);
      });
    }
    it(`T8+: poly_govern INSERT ${role} with a matching invitation accepted in this transaction passes [red if: no policy admits it, or the predicate asks for an unaccepted row]`, async () => {
      const b = business(db);
      const u = newUser(db).id;
      const inv = invite(db, b.entity, b.owner, { role, claimedBy: u });
      expect(await seatWrite(u, INSERT, [b.entity, u, role], inv)).toEqual({ rows: 1 });
    });
    it(`D4: poly_govern INSERT ${role} for an unenrolled user is refused second_step_required, matching invitation or not [red if: membership_05_second_step lets a role through]`, async () => {
      const b = business(db);
      const u = newUser(db, { enrolled: false }).id;
      const inv = invite(db, b.entity, b.owner, { role, claimedBy: u });
      expect(await seatWrite(u, INSERT, [b.entity, u, role], inv)).toEqual({ code: '42501', message: REFUSED });
    });
  }
});

describe('T9 a raise by claim needs a matching invitation accepted in this transaction', () => {
  const UPDATE = 'UPDATE public.membership SET role = $3 WHERE entity_id = $1 AND user_id = $2';
  for (const role of ['manager', 'owner'] as const) {
    for (const how of MISMATCH) {
      it(`T9: poly_govern UPDATE to ${role}, invitation: ${how}: refused by row-level security [red if: the UPDATE policy admits the raise without this conjunct]`, async () => {
        const f = almost(role, how);
        seat(db, f.entity, f.user, 'viewer');
        expect(await seatWrite(f.user, UPDATE, [f.entity, f.user, role], f.acceptNow)).toEqual(refusedByRls);
      });
    }
    it(`T9+: poly_govern UPDATE to ${role} with a matching invitation accepted in this transaction passes [red if: UPDATE (role) is not granted or no UPDATE policy admits it]`, async () => {
      const b = business(db);
      const u = newUser(db).id;
      seat(db, b.entity, u, 'viewer');
      const inv = invite(db, b.entity, b.owner, { role, claimedBy: u });
      expect(await seatWrite(u, UPDATE, [b.entity, u, role], inv)).toEqual({ rows: 1 });
    });
  }
});

describe('T10 a definer writes only the marker user\'s seat', () => {
  it('T10: marker user A, INSERT of B\'s seat with B\'s claimed invitation: refused by row-level security [red if: a seat for a user who is not the marker user is admitted]', async () => {
    const b = business(db);
    const target = newUser(db).id;
    invite(db, b.entity, b.owner, { role: 'manager', claimedBy: target });
    const marker = newUser(db).id;
    expect(await seatWrite(marker, INSERT, [b.entity, target, 'manager'])).toEqual(refusedByRls);
  });
  it('T10: marker user A, UPDATE of B\'s seat reaches no row [red if: the UPDATE policy USING is not bound to the marker user]', async () => {
    const b = business(db);
    const target = newUser(db).id;
    seat(db, b.entity, target, 'viewer');
    const marker = newUser(db).id;
    expect(await seatWrite(marker, 'UPDATE public.membership SET role = $3 WHERE entity_id = $1 AND user_id = $2', [b.entity, target, 'manager'])).toEqual({ rows: 0 });
  });
});

/** Deletes seats past the deferred founder check (superuser fixture; no write path leaves an entity like this). */
const strip = (entity: string, where = 'true') =>
  must(`BEGIN; SET LOCAL session_replication_role = replica; DELETE FROM public.membership WHERE entity_id = '${entity}' AND ${where}; COMMIT;`, db);

describe('T10b the creator\'s seat is the founder\'s, on an entity with no members (R5; P2)', () => {
  it('T10b: owner INSERT on an entity with no members that the user did not found: refused [red if: membership_seat has no founder conjunct]', async () => {
    const b = business(db);
    strip(b.entity);
    const u = newUser(db).id;
    expect(await seatWrite(u, INSERT, [b.entity, u, 'owner'])).toEqual(refusedByRls);
  });
  it('T10b: owner INSERT by the founder while another member holds a seat: refused [red if: membership_seat has no NOT EXISTS conjunct, or that subquery cannot see other users\' rows]', async () => {
    const b = business(db);
    const other = newUser(db).id;
    seat(db, b.entity, other, 'viewer');
    strip(b.entity, `user_id = '${b.owner}'`);
    expect(await seatWrite(b.owner, INSERT, [b.entity, b.owner, 'owner'])).toEqual(refusedByRls);
  });
  it('T10b+: owner INSERT by the founder of an entity with no members passes [red if: the narrowed policy cannot read the founder]', async () => {
    const b = business(db);
    strip(b.entity);
    expect(await seatWrite(b.owner, INSERT, [b.entity, b.owner, 'owner'])).toEqual({ rows: 1 });
  });
  it('T10b+: creating an entity through poly_app seats its founder as owner [red if: the narrowed policy refuses seat_creator]', async () => {
    const b = business(db);
    expect(must(`SELECT user_id, role FROM public.membership WHERE entity_id = '${b.entity}'`, db).rows).toEqual([[b.owner, 'owner']]);
  });
});

// ---------------------------------------------------------------------------- poly_govern's reads (seceng Addendum 1, AD1-AD3, AD6)
describe('AD(a) poly_govern reads only the marker user\'s own membership rows', () => {
  const READ = 'SELECT entity_id, user_id, role FROM public.membership WHERE entity_id = $1';
  it('AD(a): with marker U, the entity\'s membership read returns U\'s row and none of the other member\'s [red if: the read policy is USING (true), or there is no read at all]', async () => {
    const b = business(db);
    const u = newUser(db).id;
    seat(db, b.entity, u, 'viewer');
    expect(await govern(u, async (q) => (await q(READ, [b.entity])).rows)).toEqual([{ entity_id: b.entity, user_id: u, role: 'viewer' }]);
  });
  it('AD(a): with no marker it returns no row [red if: the policy admits rows when app.current_user_id() is null]', async () => {
    const b = business(db);
    expect(await govern(null, async (q) => (await q(READ, [b.entity])).rows)).toEqual([]);
  });
});

describe('AD(a) Addendum H2: the owners of an entity poly_govern began exporting in this transaction', () => {
  const READ = 'SELECT entity_id, user_id, role FROM public.membership WHERE entity_id = $1';
  const BEGUN = 'INSERT INTO app.export_begun (xid, user_id, for_entity, marker) VALUES (pg_current_xact_id(), $1, $2, 0)';
  const byUser = (r: { user_id: string }[]) => [...r].sort((x, y) => (x.user_id < y.user_id ? -1 : 1));
  const entityWithSeats = () => {
    const b = business(db); // b.owner is U, who owns E
    const co = newUser(db).id, viewer = newUser(db).id, manager = newUser(db).id;
    seat(db, b.entity, co, 'owner'); seat(db, b.entity, viewer, 'viewer'); seat(db, b.entity, manager, 'manager');
    return { ...b, co, viewer, manager };
  };
  it('H2.1: marker U (an owner of E) with an export of E begun in this transaction reads U\'s own rows plus E\'s owner rows, and no viewer or manager row [red on the as-built USING (role = owner) with no export bound is case 2 and 3; red on a policy without the owner bound: the viewer and manager rows appear]', async () => {
    const e = entityWithSeats();
    const got = await govern(e.owner, async (q) => { await q(BEGUN, [e.owner, e.entity]); return (await q(READ, [e.entity])).rows; });
    expect(byUser(got)).toEqual(byUser([{ entity_id: e.entity, user_id: e.owner, role: 'owner' }, { entity_id: e.entity, user_id: e.co, role: 'owner' }]));
  });
  it('H2.2: in that same transaction a read for another entity F, where U is no member, returns no row [red if: the policy is not bound to the entity begun]', async () => {
    const e = entityWithSeats();
    const f = business(db);
    const got = await govern(e.owner, async (q) => { await q(BEGUN, [e.owner, e.entity]); return (await q(READ, [f.entity])).rows; });
    expect(got).toEqual([]);
  });
  it('H2.3: an export_begun row for E under another xid does not widen the read: marker U reads U\'s own rows only (the row is planted in this rolled-back transaction, I6) [red if: the policy is not bound to this transaction\'s xid]', async () => {
    const e = entityWithSeats();
    const got = await govern(e.owner, async (q) => {
      await q(`INSERT INTO app.export_begun (xid, user_id, for_entity, marker) VALUES (((pg_current_xact_id()::text::bigint) + 1000)::text::xid8, $1, $2, 0)`, [e.owner, e.entity]);
      expect(Number((await q('SELECT count(*) AS n FROM app.export_begun WHERE for_entity = $1', [e.entity])).rows[0].n), 'the planted row is there').toBe(1);
      return (await q(READ, [e.entity])).rows;
    });
    expect(got).toEqual([{ entity_id: e.entity, user_id: e.owner, role: 'owner' }]);
  });
  it('H2.4: a row begun by another user for E does not admit the marker user\'s read of the owners [red if: the policy omits b.user_id = app.current_user_id()]', async () => {
    const e = entityWithSeats();
    const got = await govern(e.viewer, async (q) => { await q(BEGUN, [e.owner, e.entity]); return (await q(READ, [e.entity])).rows; });
    expect(got).toEqual([{ entity_id: e.entity, user_id: e.viewer, role: 'viewer' }]);
  });
});

describe('AD(c) the catalog of poly_govern\'s reach on membership', () => {
  it('AD(c): exactly two policies let poly_govern read membership: its own rows, and the owners of an entity it began exporting in this transaction [red if: a third read policy exists, or either predicate is wider]', () => {
    const rows = must(`SELECT policyname, cmd, permissive, roles::text, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'membership'
      AND cmd IN ('SELECT', 'ALL') AND ('poly_govern' = ANY (roles) OR 'public' = ANY (roles)) ORDER BY policyname`, db).rows;
    expect(rows.map((r) => r.slice(0, 4))).toEqual([
      ['membership_govern_export_owners', 'SELECT', 'PERMISSIVE', '{poly_govern}'],
      ['membership_govern_own_read', 'SELECT', 'PERMISSIVE', '{poly_govern}'],
    ]);
    for (const part of ["(role = 'owner'::text)", 'app.export_begun', 'pg_current_xact_id_if_assigned()', 'membership.entity_id', 'app.current_user_id()']) expect(rows[0]![4], `qual contains ${part}`).toContain(part);
    expect(rows[1]![4]).toBe('(user_id = app.current_user_id())');
  });
  it('AD(c): the column privileges are exactly SELECT (entity_id, user_id, role), UPDATE (role) and INSERT [red if: a grant is wider, table-wide or missing]', () => {
    const held = (priv: string) => must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.membership'::regclass AND attnum > 0 AND NOT attisdropped
      AND has_column_privilege('poly_govern', attrelid, attnum, '${priv}') ORDER BY attname COLLATE "C"`, db).rows.map((r) => r[0]);
    const all = must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.membership'::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attname COLLATE "C"`, db).rows.map((r) => r[0]);
    expect({ select: held('SELECT'), update: held('UPDATE'), insert: held('INSERT'), references: held('REFERENCES') })
      .toEqual({ select: ['entity_id', 'role', 'user_id'], update: ['role'], insert: all, references: [] });
    expect(must(`SELECT p FROM unnest(ARRAY['SELECT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p WHERE has_table_privilege('poly_govern', 'public.membership', p)`, db).rows, 'no table-wide privilege but INSERT').toEqual([]);
  });
  it('AD(c), AD6: poly_govern cannot read entity.founding_owner_user_id [red if: the founder fact is granted to poly_govern]', () => {
    expect(must(`SELECT has_column_privilege('poly_govern', 'public.entity', 'founding_owner_user_id', 'SELECT')`, db).rows).toEqual([['f']]);
  });
});

describe('AD(e) app.founder_seat_open(p_entity uuid)', () => {
  const CALL = 'SELECT app.founder_seat_open($1) AS open';
  const ask = (marker: string | null, entity: string) => govern(marker, async (q) => (await q(CALL, [entity])).rows[0].open as boolean);
  it('AD(e), AD6: boolean, LANGUAGE sql, STABLE, SECURITY DEFINER, empty search_path, owned by poly_authz [red if: any of these differs]', () => {
    expect(must(`SELECT pg_get_function_identity_arguments(p.oid), p.prorettype::regtype::text, l.lanname, p.provolatile, p.prosecdef::text, p.proconfig::text, pg_get_userbyid(p.proowner)
      FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang WHERE s.nspname = 'app' AND p.proname = 'founder_seat_open'`, db).rows)
      .toEqual([['p_entity uuid', 'boolean', 'sql', 's', 'true', '{"search_path=\\"\\""}', 'poly_authz']]);
  });
  it('AD(e): only poly_govern may execute it, besides its owner [red if: PUBLIC or a login role keeps EXECUTE]', () => {
    expect(must(`SELECT CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      WHERE p.oid = to_regprocedure('app.founder_seat_open(uuid)') AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner`, db).rows).toEqual([['poly_govern']]);
  });
  it('AD(e): poly_app is refused: 42501 permission denied [red if: poly_app can execute it]', async () => {
    const b = business(db);
    expectAt(await stage(db, app(b.owner), (q) => q(CALL, [b.entity])), 'statement', '42501', 'permission denied for function founder_seat_open');
  });
  it('AD(e)+: true for the founder of an entity with no members [red if: it never answers true]', async () => {
    const b = business(db);
    strip(b.entity);
    expect(await ask(b.owner, b.entity)).toBe(true);
  });
  it('AD(e): false while any member holds a seat, another user\'s included [red if: the member test reads only the marker user\'s rows]', async () => {
    const b = business(db);
    expect(await ask(b.owner, b.entity), 'the founder is seated').toBe(false);
    seat(db, b.entity, newUser(db).id, 'viewer');
    strip(b.entity, `user_id = '${b.owner}'`);
    expect(await ask(b.owner, b.entity), 'another user is seated').toBe(false);
  });
  it('AD(e): false for an entity another user founded [red if: the founder is not compared with the marker user]', async () => {
    const b = business(db);
    strip(b.entity);
    expect(await ask(newUser(db).id, b.entity)).toBe(false);
  });
  // A tombstone keeps no founder (entity_founder_tombstone_check), so the founder test alone already answers false: this pins the answer,
  // not the definer's purged_at conjunct, which no row can isolate.
  it('AD(e): false for a purged entity with no members [red if: a tombstone can be claimed]', async () => {
    const b = business(db);
    strip(b.entity);
    must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, self_user_id = NULL, founding_owner_user_id = NULL WHERE id = '${b.entity}'`, db);
    expect(await ask(b.owner, b.entity)).toBe(false);
  });
  it('AD(e): false with no marker [red if: a null user answers true]', async () => {
    const b = business(db);
    strip(b.entity);
    expect(await ask(null, b.entity)).toBe(false);
  });
});

describe('T10c the switched-role and own-Person bypasses stay closed (D5)', () => {
  for (const [from, to] of [['viewer', 'manager'], ['manager', 'owner']] as const) {
    it(`T10c: SET ROLE poly_app from a superuser session, ${from} to ${to} of an unenrolled member: raise_needs_offer (POLY-174; was second_step_required) [red if: a guard passes on session_user alone]`, async () => {
      const f = withUnenrolled(from);
      expect(await switched('poly_app', f.owner, [f.entity, f.member, to])).toEqual({ code: '42501', message: NEEDS_OFFER });
    });
    it(`T10c: SET ROLE poly_govern from a superuser session, ${from} to ${to} of an unenrolled member: second_step_required [red if: the guard passes on session_user alone, or the 0027 early return stands]`, async () => {
      const f = withUnenrolled(from);
      // the marker is the member, whose row the poly_govern UPDATE policy reaches
      expect(await switched('poly_govern', f.member, [f.entity, f.member, to])).toEqual({ code: '42501', message: REFUSED });
    });
    it(`T10c: an owner raising another unenrolled user on the owner's own Person, ${from} to ${to}: raise_needs_offer (POLY-174; was second_step_required) [red if: the own Person lets a direct raise through]`, async () => {
      const owner = newUser(db).id;
      const person = await personOf(db, owner);
      const other = newUser(db, { enrolled: false }).id;
      seatAs(person, other, from);
      expectAt(await stage(db, app(owner), (q) => q(RAISE, [person, other, to])), 'statement', '42501', NEEDS_OFFER);
      expect(roleOf(db, person, other)).toBe(from);
    });
  }
});

describe('T11 the catalog', () => {
  it('T11: the two broad policies are gone [red if: 0028 keeps either]', () => {
    expect(must(`SELECT policyname FROM pg_policies WHERE tablename = 'membership' AND policyname IN ('membership_seat_claimed', 'membership_accept_viewer')`, db).rows).toEqual([]);
  });
  it('T11: the policies that let poly_govern insert or update membership are exactly the three ruled ones [red if: another permissive policy is ORed in (seceng F2)]', () => {
    expect(must(`SELECT policyname, cmd, permissive, roles::text FROM pg_policies WHERE schemaname = 'public' AND tablename = 'membership'
      AND cmd IN ('INSERT', 'UPDATE', 'ALL') AND ('poly_govern' = ANY (roles) OR 'public' = ANY (roles)) ORDER BY policyname`, db).rows).toEqual([
      ['membership_raise_invited', 'UPDATE', 'PERMISSIVE', '{poly_govern}'],
      ['membership_seat', 'INSERT', 'PERMISSIVE', '{poly_govern}'],
      ['membership_seat_invited', 'INSERT', 'PERMISSIVE', '{poly_govern}'],
    ]);
  });
  it('T11: poly_govern may update membership.role and no other column [red if: the grant is table-wide or absent]', () => {
    expect(must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.membership'::regclass AND attnum > 0 AND NOT attisdropped
      AND has_column_privilege('poly_govern', attrelid, attnum, 'UPDATE') ORDER BY 1`, db).rows).toEqual([['role']]);
    expect(must(`SELECT has_table_privilege('poly_govern', 'public.membership', 'DELETE')`, db).rows).toEqual([['f']]);
  });
  it('T11: nothing of the held-raise design exists: no pending_* column on membership, no hold or promote function [red if: a held raise is built]', () => {
    expect(must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.membership'::regclass AND attname LIKE 'pending%'`, db).rows).toEqual([]);
    expect(must(`SELECT proname FROM pg_proc WHERE proname IN ('hold_unenrolled_role', 'promote_held_roles')`, db).rows).toEqual([]);
  });
});
