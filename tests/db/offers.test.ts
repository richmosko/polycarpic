// POLY-174 (ruling process/cairn/reviews/POLY-174/ruling.md R1, R8; seceng-conditions.md §7; seceng-ruling-review.md O1, O2): the
// offer definers, guards and triggers on a real database, as poly_app. Every refusal asserts its SQLSTATE AND message, and has a
// positive case. Titles end [red if: <mutation>].
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, cloneMigrated, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { tx } from './helpers/auth-tx';
import { business, businessOf, caught, claimAsSuper, enrol, expectAt, newUser, open, pidOf, seat, stage, twoOwners, waitingOnLock } from './helpers/founder';
import { sessionWithHandle } from './helpers/handle';
import { newToken, tokenHash } from './helpers/invitation';
import { must } from './helpers/sql';
import {
  ACCEPT_OFFER, DECLINE_OFFER, MY_OFFERS, OPEN, WITHDRAW, accept, address, appSession, arm, byToken, emailOf, expire, household, issue, liveRow, myOffers, notices, offer, offered, ownerList, queuedTo,
  sent, state, tryAccept, tryDecline, tryIssue, tryOffer, tryWithdraw, uncapInstanceMail, withSetting, writes,
} from './helpers/offers';

let db: string;
let seeded: string[][];
beforeAll(() => {
  db = cloneMigrated();
  seeded = must('SELECT key, value FROM app.instance_setting ORDER BY key COLLATE "C"', db).rows; // read before the lift below
  uncapInstanceMail(db);
});

const seated = (entity: string, user: string): string => must(`SELECT role FROM public.membership WHERE entity_id = '${entity}' AND user_id = '${user}'`, db).rows[0]?.[0] ?? '';
const nameOf = (entity: string) => must(`SELECT name FROM public.entity WHERE id = '${entity}'`, db).rows[0]![0]!;
const rowsOn = (entity: string) => Number(must(`SELECT count(*) FROM public.invitation WHERE entity_id = '${entity}'`, db).rows[0]![0]);
const NOWHERE = '00000000-0000-4000-8000-00000000dead';
const GATE = /governance path/;
const PASSED = { at: 'none', refusal: null };
/** A refusal at the statement, with the whole write set unchanged (R8.1, R8.2). */
async function refusedWithNothingWritten(attempt: () => ReturnType<typeof tryIssue>, code: string, message: string, what = '') {
  const before = writes(db);
  const got = await attempt();
  expect({ at: got.at, code: got.refusal?.code, message: got.refusal?.message }, what).toEqual({ at: 'statement', code, message });
  expect(writes(db), `${what}: nothing written`).toEqual(before);
}

describe('thin slice: an owner sends an invitation and the owner list shows it sent', () => {
  it('issue_invitation writes one unarmed owner row, 7 days to expiry, claimed by nobody, and one audit event [red if: a token hash is written at issue, the expiry is not created_at + 7 days, or the send is not audited]', async () => {
    const h = household(db);
    const email = address();
    const id = await issue(db, h.owner, h.entity, email, 'manager');
    const row = must(`SELECT entity_id, email, role, inviter_user_id, issued_via, token_hash IS NULL, expires_at = created_at + interval '7 days',
      num_nonnulls(claimed_user_id, claimed_at, consented_at, accepted_at, revoked_at, declined_at) FROM public.invitation WHERE id = '${id}'`, db).rows[0];
    expect(row).toEqual([h.entity, email, 'manager', h.owner, 'owner', 't', 't', '0']);
    expect(must(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${h.entity}' AND kind = 'invitation.issued' AND actor_user_id = '${h.owner}'`, db).rows[0]![0]).toBe('1');
  });

  it('it queues one mail of kind invitation from the inviter, whose payload is the id, the two names and the role, with no token [red if: no mail is queued, a payload field is added or missing, or a token is put in it]', async () => {
    const h = household(db);
    const email = address();
    must(`UPDATE public."user" SET name = 'Olive Owner' WHERE id = '${h.owner}'`, db);
    const entityName = nameOf(h.entity);
    const id = await issue(db, h.owner, h.entity, email, 'viewer');
    expect(queuedTo(db, email).map((m) => ({ kind: m.kind, userId: m.userId, to: m.to, payload: m.payload, sentAt: m.sentAt }))).toEqual([
      { kind: 'invitation', userId: h.owner, to: email, sentAt: '', payload: { invitation_id: id, inviter_name: 'Olive Owner', entity_name: entityName, role: 'viewer', current_role: null } },
    ]);
  });

  it('entity_invitations answers the owner the row as sent, with these columns and no claim column [red if: a column is added (claimed_user_id) or missing, or a fresh unarmed row is not "sent"]', async () => {
    const h = household(db);
    const email = address();
    const id = await issue(db, h.owner, h.entity, email, 'owner');
    const rows = await ownerList(db, h.owner);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(['email', 'entity_id', 'expires_at', 'id', 'offer_user_id', 'role', 'sent_at', 'status', 'status_at']);
    expect(rows[0]).toMatchObject({ id, entity_id: h.entity, email, role: 'owner', offer_user_id: null, status: 'sent' });
    expect(rows[0].expires_at.getTime() - rows[0].sent_at.getTime()).toBe(7 * 86_400_000);
  });

  it('R8.3: a manager and a viewer of that entity, and the owner of another, read none of it; the owner reads it [red if: the reader is scoped to membership, not to the owner role]', async () => {
    const h = household(db);
    const other = household(db);
    const id = await issue(db, h.owner, h.entity, address());
    for (const [who, user] of [['manager', h.manager], ['viewer', h.viewer], ['another owner', other.owner]] as const) {
      expect((await ownerList(db, user)).map((r) => r.id), who).toEqual([]);
    }
    expect((await ownerList(db, h.owner)).map((r) => r.id)).toEqual([id]);
  });

  it('R8.2: with no fresh stamp the send is 42501 step_up_required and writes no invitation, membership, audit event or mail; with one it sends [red if: the definer does not ask app.recent_auth_ok first]', async () => {
    const h = household(db);
    const email = address();
    const before = writes(db);
    expectAt(await tryIssue(db, h.owner, h.entity, email, 'viewer', { fresh: false }), 'statement', '42501', 'step_up_required');
    expect(writes(db)).toEqual(before);
    expect(await tryIssue(db, h.owner, h.entity, email)).toEqual(PASSED);
    expect(queuedTo(db, email)).toHaveLength(1);
  });
});

describe('issue_invitation: who may send, and to whom', () => {
  it('a manager, a viewer and another entity\'s owner are P0001 not_found with nothing written; the owner sends [red if: the definer checks membership, not the owner role]', async () => {
    const h = household(db);
    const other = household(db);
    for (const [who, user] of [['manager', h.manager], ['viewer', h.viewer], ['another owner', other.owner]] as const) {
      await refusedWithNothingWritten(() => tryIssue(db, user, h.entity, address()), 'P0001', 'not_found', who);
    }
    expect(await tryIssue(db, h.owner, h.entity, address())).toEqual(PASSED);
  });

  it('an address of a seated member is P0001 already_member, whatever its case and outer spaces, the owner\'s own included; the same address sends from another entity [red if: the comparison is exact, or reads the members of every entity]', async () => {
    const h = household(db);
    const other = household(db);
    for (const user of [h.manager, h.viewer, h.owner]) {
      const email = emailOf(db, user);
      await refusedWithNothingWritten(() => tryIssue(db, h.owner, h.entity, `  ${email.toUpperCase()} `), 'P0001', 'already_member', email);
    }
    expect(await tryIssue(db, other.owner, other.entity, emailOf(db, h.viewer))).toEqual(PASSED);
  });

  it('SC C6.4: an address with an account and one without send alike: one row and one queued mail each, the same columns and payload keys [red if: the send branches on whether a user holds the address]', async () => {
    const h = household(db);
    const known = newUser(db);
    const unknown = address();
    const shape = async (email: string) => {
      const id = await issue(db, h.owner, h.entity, email, 'viewer');
      const row = must(`SELECT token_hash IS NULL, offer_user_id IS NULL, claimed_user_id IS NULL, signup_user_id IS NULL, consented_at IS NULL FROM public.invitation WHERE id = '${id}'`, db).rows[0];
      return { row, mails: queuedTo(db, email).map((m) => [m.kind, Object.keys(m.payload).sort(), m.payload.current_role]) };
    };
    const a = await shape(known.email);
    expect(a.mails).toHaveLength(1);
    expect(await shape(unknown)).toEqual(a);
  });

  it('a second send to the address replaces the first (reason replaced) and leaves other addresses and entities alone [red if: the old link stays live, or the replacement reaches another entity]', async () => {
    const h = household(db);
    const other = household(db);
    const email = address();
    const first = await sent(db, h.owner, h.entity, email);
    const elsewhere = await sent(db, other.owner, other.entity, email);
    const bystander = await sent(db, h.owner, h.entity, address());
    expect(liveRow(db, first.token)).toBe(true);
    const second = await issue(db, h.owner, h.entity, email.toUpperCase(), 'manager');
    expect(state(db, first.id)).toEqual({ ...OPEN, revoked: 'replaced' });
    expect(liveRow(db, first.token), 'the replaced link stops at once').toBe(false);
    for (const id of [elsewhere.id, bystander.id, second]) expect(state(db, id), id).toEqual(OPEN);
  });

  it('O1: on a two-owner entity, with a fresh stamp, an invite and an offer are 42501 with the gate\'s message, with no row and no mail; on a one-owner entity both go [red if: the definers rely on gate_owner_changes, which returns at once for poly_govern]', async () => {
    const t = await twoOwners(db);
    const v = newUser(db).id;
    seat(db, t.entity, v, 'viewer');
    const attempts = [
      ['invite', () => tryIssue(db, t.founder, t.entity, address())],
      ['offer', () => tryOffer(db, t.founder, t.entity, v, 'manager')],
      ['invite by the co-owner', () => tryIssue(db, t.co, t.entity, address())],
    ] as const;
    for (const [what, attempt] of attempts) {
      const before = writes(db);
      const got = await attempt();
      expect([got.at, got.refusal?.code], what).toEqual(['statement', '42501']);
      expect(got.refusal?.message, what).toMatch(GATE);
      expect(writes(db), `${what}: nothing written`).toEqual(before);
    }
    const h = household(db);
    expect(await tryIssue(db, h.owner, h.entity, address())).toEqual(PASSED);
    expect(await tryOffer(db, h.owner, h.entity, h.viewer, 'manager')).toEqual(PASSED);
  });
});

describe('issue_offer: only a higher role, only to another seated member', () => {
  it('the same role and a lower one are P0001 not_higher; the owner\'s own row, a non-member and an offer by a manager are not_found; the higher role goes [red if: the checks live only in the route]', async () => {
    const h = household(db);
    const outsider = newUser(db).id;
    await refusedWithNothingWritten(() => tryOffer(db, h.owner, h.entity, h.manager, 'manager'), 'P0001', 'not_higher', 'same role');
    await refusedWithNothingWritten(() => tryOffer(db, h.owner, h.entity, h.manager, 'viewer'), 'P0001', 'not_higher', 'lower role');
    await refusedWithNothingWritten(() => tryOffer(db, h.owner, h.entity, h.viewer, 'viewer'), 'P0001', 'not_higher', 'same, viewer');
    await refusedWithNothingWritten(() => tryOffer(db, h.owner, h.entity, h.owner, 'owner'), 'P0001', 'not_found', 'own row');
    await refusedWithNothingWritten(() => tryOffer(db, h.owner, h.entity, outsider, 'manager'), 'P0001', 'not_found', 'non-member');
    await refusedWithNothingWritten(() => tryOffer(db, h.manager, h.entity, h.viewer, 'manager'), 'P0001', 'not_found', 'by a manager');
    expect(await tryOffer(db, h.owner, h.entity, h.viewer, 'manager')).toEqual(PASSED);
  });

  it('R8.2: with no fresh stamp an offer is 42501 step_up_required and writes nothing; with one it goes [red if: issue_offer does not ask app.recent_auth_ok]', async () => {
    const h = household(db);
    await refusedWithNothingWritten(() => tryOffer(db, h.owner, h.entity, h.viewer, 'manager', { fresh: false }), '42501', 'step_up_required');
    expect(await tryOffer(db, h.owner, h.entity, h.viewer, 'manager')).toEqual(PASSED);
  });

  it('an offer takes the member\'s own address, records the member and queues a role_offer mail with the current role; the owner list shows it with offer_user_id [red if: the caller supplies the address, or the mail is the invitation kind]', async () => {
    const h = household(db);
    const email = emailOf(db, h.viewer);
    const id = await offer(db, h.owner, h.entity, h.viewer, 'manager');
    expect(must(`SELECT lower(email), role, offer_user_id, token_hash IS NULL FROM public.invitation WHERE id = '${id}'`, db).rows[0]).toEqual([email.toLowerCase(), 'manager', h.viewer, 't']);
    expect(queuedTo(db, email).map((m) => [m.kind, m.userId, m.payload.invitation_id, m.payload.role, m.payload.current_role])).toEqual([['role_offer', h.owner, id, 'manager', 'viewer']]);
    expect((await ownerList(db, h.owner)).map((r) => [r.id, r.offer_user_id, r.role, r.status])).toEqual([[id, h.viewer, 'manager', 'sent']]);
  });

  it('A2.7: a new offer replaces the member\'s live one; another member\'s offer stands [red if: two offers to one member stay live]', async () => {
    const h = household(db);
    const first = await offered(db, h.owner, h.entity, h.viewer, 'manager');
    const theirs = await offered(db, h.owner, h.entity, h.manager, 'owner');
    const second = await offered(db, h.owner, h.entity, h.viewer, 'owner');
    expect(state(db, first.id).revoked).toBe('replaced');
    expect([state(db, second.id), state(db, theirs.id)]).toEqual([OPEN, OPEN]);
    expect(liveRow(db, first.token)).toBe(false);
  });
});

describe('withdraw_invitation', () => {
  it('an owner withdraws with no stamp: reason withdrawn, the link dead, no mail and no notice; it leaves the owner list [red if: withdraw asks a step-up, or the link stays live]', async () => {
    const h = household(db);
    const s = await sent(db, h.owner, h.entity, address());
    const mails = must('SELECT count(*) FROM app.mail_outbox', db).rows[0];
    expect(await tryWithdraw(db, h.owner, s.id)).toEqual(PASSED);
    expect(state(db, s.id)).toEqual({ ...OPEN, revoked: 'withdrawn' });
    expect(liveRow(db, s.token)).toBe(false);
    expect(must('SELECT count(*) FROM app.mail_outbox', db).rows[0]).toEqual(mails);
    expect(notices(db, h.entity)).toEqual([]);
    expect(await ownerList(db, h.owner)).toEqual([]);
  });

  it('a manager, another entity\'s owner and an unknown id are P0001 not_found with the row unchanged; so are accepted, declined and already withdrawn rows [red if: withdraw is open to any member, or rewrites an ended row]', async () => {
    const h = household(db);
    const other = household(db);
    const live = await sent(db, h.owner, h.entity, address());
    for (const [who, user, id] of [['manager', h.manager, live.id], ['another owner', other.owner, live.id], ['unknown', h.owner, NOWHERE]] as const) {
      await refusedWithNothingWritten(() => tryWithdraw(db, user, id), 'P0001', 'not_found', who);
    }
    const invitee = newUser(db);
    const done = await sent(db, h.owner, h.entity, invitee.email);
    expect(await accept(db, invitee.id, done.id)).toBe('joined');
    const no = newUser(db);
    const declined = await sent(db, h.owner, h.entity, no.email);
    expect(await tryDecline(db, no.id, declined.id)).toEqual(PASSED);
    for (const [what, id] of [['accepted', done.id], ['declined', declined.id]] as const) await refusedWithNothingWritten(() => tryWithdraw(db, h.owner, id), 'P0001', 'not_found', what);
    expect(await tryWithdraw(db, h.owner, live.id)).toEqual(PASSED);
    await refusedWithNothingWritten(() => tryWithdraw(db, h.owner, live.id), 'P0001', 'not_found', 'twice');
  });
});

describe('accept_offer', () => {
  it('an enrolled invitee with a fresh stamp joins at once: claimed, consented, accepted, seated at the role, one invitation.joined notice to the inviter [red if: accept only records consent for an enrolled account]', async () => {
    const h = household(db);
    for (const role of ['viewer', 'manager'] as const) {
      const u = newUser(db);
      const s = await sent(db, h.owner, h.entity, u.email, role);
      expect(await accept(db, u.id, s.id), role).toBe('joined');
      expect(state(db, s.id), role).toEqual({ claimed: u.id, consented: true, accepted: true, declined: false, revoked: '' });
      expect(seated(h.entity, u.id), role).toBe(role);
    }
    expect(notices(db, h.entity)).toEqual([[h.owner, 'invitation.joined'], [h.owner, 'invitation.joined']]);
  });

  it('SC 7.2: a seated member accepting an offer is raised by poly_govern, past raise_needs_offer: raised [red if: the S2 trigger exempts nobody, or the raise policy is lost]', async () => {
    const h = household(db);
    const s = await offered(db, h.owner, h.entity, h.viewer, 'manager');
    expect(await accept(db, h.viewer, s.id)).toBe('raised');
    expect(seated(h.entity, h.viewer)).toBe('manager');
    expect(state(db, s.id).accepted).toBe(true);
  });

  it('a member who already holds the role or more answers no_change and is never lowered [red if: accept writes the offered role over a higher one]', async () => {
    const h = household(db);
    const u = newUser(db);
    const s = await sent(db, h.owner, h.entity, u.email, 'viewer');
    seat(db, h.entity, u.id, 'manager');
    expect(await accept(db, u.id, s.id)).toBe('no_change');
    expect(seated(h.entity, u.id)).toBe('manager');
  });

  it('SC 7.4: no stamp, one 301 s old, one in the future, and a stamp on another session are 42501 step_up_required with nothing written; 299 s joins [red if: the definer has no step-up check, or reads any session of the user]', async () => {
    const h = household(db);
    const u = newUser(db);
    const s = await sent(db, h.owner, h.entity, u.email);
    sessionWithHandle(db, u.id, { fresh: true }); // another session of the same user holds a fresh stamp
    const by = (recentSecondsAgo?: number) => ({ role: 'poly_app' as const, user: u.id, session: sessionWithHandle(db, u.id, recentSecondsAgo === undefined ? {} : { recentSecondsAgo }).id });
    for (const [what, ago] of [['no stamp', undefined], ['301 s', 301], ['in the future', -600]] as const) {
      await refusedWithNothingWritten(() => stage(db, by(ago), (q) => q(ACCEPT_OFFER, [s.id])), '42501', 'step_up_required', what);
    }
    expect(await stage(db, by(299), (q) => q(ACCEPT_OFFER, [s.id]))).toEqual(PASSED);
    expect(seated(h.entity, u.id)).toBe('viewer');
  });

  it('SC 7.5, R8.7: another account sending the right id, one with offers of its own, is not_found with nothing written, with or without a stamp; the invited account joins [red if: the address check is removed and the id alone binds]', async () => {
    const h = household(db);
    const invitee = newUser(db);
    const thief = newUser(db);
    await sent(db, h.owner, h.entity, thief.email);
    const s = await sent(db, h.owner, h.entity, invitee.email, 'owner');
    for (const fresh of [true, false]) await refusedWithNothingWritten(() => tryAccept(db, thief.id, s.id, { fresh }), 'P0001', 'not_found', `fresh=${fresh}`);
    expect(await accept(db, invitee.id, s.id)).toBe('joined');
  });

  // verdict D1: accept_offer read the entity of ANY invitation id and locked it before the address check, so a crafted id held another
  // entity's row lock, and against a send (entity, then the sender's user row) it could form a cycle with the caller's own request.
  it('D1: an account the invitation is not addressed to takes no lock on its entity: with the entity row held by another transaction, Accept answers not_found at once, not after the lock [red if: the entity is locked before the address check]', async () => {
    const h = household(db);
    const invitee = newUser(db);
    const s = await sent(db, h.owner, h.entity, invitee.email);
    const stranger = newUser(db);
    const holder = await open(db, { role: 'super' });
    const c = await open(db, appSession(db, stranger.id, { fresh: true }));
    try {
      await holder.q('SELECT 1 FROM public.entity WHERE id = $1 FOR UPDATE', [h.entity]);
      await c.q("SET LOCAL lock_timeout = '1500ms'");
      const refused = await caught(c.q(ACCEPT_OFFER, [s.id]));
      expect([refused?.code, refused?.message]).toEqual(['P0001', 'not_found']);
    } finally { await c.end(); await holder.end(); }
    expect(state(db, s.id)).toEqual(OPEN);
  });

  it('D1 positive: the invited account still takes the entity lock: Accept waits for a holder, then joins [red if: the lock is dropped altogether]', async () => {
    const h = household(db);
    const invitee = newUser(db);
    const s = await sent(db, h.owner, h.entity, invitee.email);
    const holder = await open(db, { role: 'super' });
    const c = await open(db, appSession(db, invitee.id, { fresh: true }));
    try {
      await holder.q('SELECT 1 FROM public.entity WHERE id = $1 FOR UPDATE', [h.entity]);
      const pid = await pidOf(c);
      const accepting = caught(c.q(ACCEPT_OFFER, [s.id]));
      await waitingOnLock(db, [pid]);
      expect(await holder.commit()).toBeNull();
      expect(await accepting).toBeNull();
      expect(await c.commit()).toBeNull();
    } finally { await c.end(); await holder.end(); }
    expect(seated(h.entity, invitee.id)).toBe('viewer');
  });

  // The same shape for Decline and Withdraw (lead, after D1): no entity lock until the caller is the invitee, or for a withdraw an owner.
  type Held = { holder: Awaited<ReturnType<typeof open>>; c: Awaited<ReturnType<typeof open>> };
  const lockedEntity = async (entity: string, as: ReturnType<typeof appSession>): Promise<Held> => {
    const holder = await open(db, { role: 'super' });
    const c = await open(db, as);
    await holder.q('SELECT 1 FROM public.entity WHERE id = $1 FOR UPDATE', [entity]);
    return { holder, c };
  };
  const END = async ({ holder, c }: Held) => { await c.end(); await holder.end(); };

  it.each([
    // decline: a stranger and the owner (not the invitee); withdraw: a stranger and a manager (not an owner)
    ['decline_offer', 'DECLINE_OFFER', (h: ReturnType<typeof household>) => [newUser(db).id, h.owner] as const],
    ['withdraw_invitation', 'WITHDRAW', (h: ReturnType<typeof household>) => [newUser(db).id, h.manager] as const],
  ] as const)('D1 shape, %s: an account that is not the invitee (decline) or an owner (withdraw), a stranger or a member included, takes no lock on the entity: under a held entity lock it answers not_found at once [red if: the entity is locked before the caller is known]', async (_fn, which, callers) => {
    const h = household(db);
    const invitee = newUser(db);
    const s = await sent(db, h.owner, h.entity, invitee.email);
    for (const user of callers(h)) {
      const held = await lockedEntity(h.entity, appSession(db, user, { fresh: true }));
      try {
        await held.c.q("SET LOCAL lock_timeout = '1500ms'");
        const refused = await caught(held.c.q(which === 'DECLINE_OFFER' ? DECLINE_OFFER : WITHDRAW, [s.id]));
        expect([refused?.code, refused?.message], `${which} by ${user}`).toEqual(['P0001', 'not_found']);
      } finally { await END(held); }
    }
    expect(state(db, s.id)).toEqual(OPEN);
  });

  it.each([
    ['decline_offer', 'DECLINE_OFFER'],
    ['withdraw_invitation', 'WITHDRAW'],
  ] as const)('D1 shape positive, %s: the invitee (decline) or the owner (withdraw) still takes the entity lock: it waits for a holder, then succeeds [red if: the lock is dropped altogether]', async (_fn, which) => {
    const h = household(db);
    const invitee = newUser(db);
    const s = await sent(db, h.owner, h.entity, invitee.email);
    const held = await lockedEntity(h.entity, appSession(db, which === 'DECLINE_OFFER' ? invitee.id : h.owner, { fresh: true }));
    try {
      const pid = await pidOf(held.c);
      const running = caught(held.c.q(which === 'DECLINE_OFFER' ? DECLINE_OFFER : WITHDRAW, [s.id]));
      await waitingOnLock(db, [pid]);
      expect(await held.holder.commit()).toBeNull();
      expect(await running).toBeNull();
      expect(await held.c.commit()).toBeNull();
    } finally { await END(held); }
    expect(state(db, s.id)).toEqual(which === 'DECLINE_OFFER' ? { ...OPEN, declined: true } : { ...OPEN, revoked: 'withdrawn' });
  });

  it('the address is compared without case [red if: an invitation to a lowercase address is dead for the account that spells it otherwise]', async () => {
    const h = household(db);
    const u = newUser(db);
    const s = await sent(db, h.owner, h.entity, u.email);
    must(`UPDATE public."user" SET email = upper(email) WHERE id = '${u.id}'`, db);
    expect(await accept(db, u.id, s.id)).toBe('joined');
  });

  it('every dead row is the one P0001 not_found with nothing written: unarmed, expired, withdrawn, replaced, declined, already accepted, claimed by another account, an operator row [red if: one of these accepts, or says why it cannot]', async () => {
    const h = household(db);
    const live = async () => { const u = newUser(db); const s = await sent(db, h.owner, h.entity, u.email); return { user: u.id, email: u.email, id: s.id }; };
    const dead: [string, () => Promise<{ user: string; id: string }>][] = [
      ['unarmed', async () => { const u = newUser(db); return { user: u.id, id: await issue(db, h.owner, h.entity, u.email) }; }],
      ['expired', async () => { const x = await live(); expire(db, x.id); return x; }],
      ['withdrawn', async () => { const x = await live(); expect(await tryWithdraw(db, h.owner, x.id)).toEqual(PASSED); return x; }],
      ['replaced', async () => { const x = await live(); await sent(db, h.owner, h.entity, x.email); return x; }],
      ['declined', async () => { const x = await live(); expect(await tryDecline(db, x.user, x.id)).toEqual(PASSED); return x; }],
      ['accepted', async () => { const x = await live(); expect(await accept(db, x.user, x.id)).toBe('joined'); return x; }],
      ['claimed by another', async () => { const x = await live(); claimAsSuper(db, x.id, newUser(db).id); return x; }],
      ['an operator row', async () => {
        const u = newUser(db);
        const id = must(`INSERT INTO public.invitation (email, role, token_hash, expires_at, issued_via) VALUES ('${u.email}', 'viewer', sha256(convert_to('${u.id}', 'UTF8')), now() + interval '1 day', 'operator') RETURNING id`, db).rows[0]![0]!;
        return { user: u.id, id };
      }],
    ];
    for (const [what, make] of dead) {
      const { user, id } = await make();
      await refusedWithNothingWritten(() => tryAccept(db, user, id), 'P0001', 'not_found', what);
    }
  });

  it('SC 7.6: an unenrolled Accept needs no stamp and writes claim and consent only; enrolment then seats once and notifies once [red if: consent seats, or the consented row is not seated at enrolment]', async () => {
    const h = household(db);
    const u = newUser(db, { enrolled: false });
    const s = await sent(db, h.owner, h.entity, u.email, 'manager');
    expect(await tryAccept(db, u.id, s.id, { fresh: false })).toEqual(PASSED);
    expect(state(db, s.id)).toEqual({ claimed: u.id, consented: true, accepted: false, declined: false, revoked: '' });
    expect(seated(h.entity, u.id)).toBe('');
    expect(notices(db, h.entity)).toEqual([]);
    expect(await accept(db, u.id, s.id), 'a second press while waiting').toBe('setup');
    await enrol(db, u.id);
    expect(seated(h.entity, u.id)).toBe('manager');
    expect(state(db, s.id).accepted).toBe(true);
    expect(notices(db, h.entity)).toEqual([[h.owner, 'invitation.joined']]);
  });

  it('SC 7.3, R8.8: enrolment seats nothing for a row claimed without Accept, and seats its consented twin [red if: seat_claimed_invitations seats every claimed row, as 0028 did]', async () => {
    const h = household(db);
    const without = newUser(db, { enrolled: false });
    const a = await sent(db, h.owner, h.entity, without.email, 'viewer');
    claimAsSuper(db, a.id, without.id);
    await enrol(db, without.id);
    expect(seated(h.entity, without.id)).toBe('');
    expect(state(db, a.id).accepted).toBe(false);
    const twin = newUser(db, { enrolled: false });
    const b = await sent(db, h.owner, h.entity, twin.email, 'viewer');
    expect(await tryAccept(db, twin.id, b.id, { fresh: false })).toEqual(PASSED);
    await enrol(db, twin.id);
    expect(seated(h.entity, twin.id)).toBe('viewer');
  });

  it('SC 7.12, R8.9: past expires_at a claimed, unconsented row refuses Accept; a consented one still seats at enrolment and stays waiting_mfa on the owner list [red if: the expiry exemption keys on claimed_at]', async () => {
    const h = household(db);
    const claimedOnly = newUser(db, { enrolled: false });
    const a = await sent(db, h.owner, h.entity, claimedOnly.email);
    claimAsSuper(db, a.id, claimedOnly.id);
    expire(db, a.id);
    await refusedWithNothingWritten(() => tryAccept(db, claimedOnly.id, a.id), 'P0001', 'not_found', 'claimed, not consented');
    expect(await myOffers(db, claimedOnly.id)).toEqual([]);
    expect(liveRow(db, a.token)).toBe(false);

    const waiting = newUser(db, { enrolled: false });
    const b = await sent(db, h.owner, h.entity, waiting.email);
    expect(await tryAccept(db, waiting.id, b.id, { fresh: false })).toEqual(PASSED);
    expire(db, b.id);
    expect((await ownerList(db, h.owner)).find((r) => r.id === b.id)?.status).toBe('waiting_mfa');
    expect((await myOffers(db, waiting.id)).map((r) => [r.id, r.waiting])).toEqual([[b.id, true]]);
    expect(await accept(db, waiting.id, b.id), 'a consented row still answers').toBe('setup');
    await enrol(db, waiting.id);
    expect(seated(h.entity, waiting.id)).toBe('viewer');
  });

  it('R8.13: accepting an owner offer cancels the sender\'s other open rows (owner_transition), never itself, and no other entity\'s [red if: the transition revokes the row being accepted, or misses the others]', async () => {
    const h = household(db);
    const other = household(db);
    const pending = await sent(db, h.owner, h.entity, address(), 'manager');
    const secondOffer = await offered(db, h.owner, h.entity, h.manager, 'owner');
    const mine = await offered(db, h.owner, h.entity, h.viewer, 'owner');
    const elsewhere = await sent(db, other.owner, other.entity, address());
    expect(await accept(db, h.viewer, mine.id)).toBe('raised');
    expect(seated(h.entity, h.viewer)).toBe('owner');
    expect(state(db, mine.id)).toMatchObject({ accepted: true, revoked: '' });
    for (const id of [pending.id, secondOffer.id]) expect(state(db, id).revoked, id).toBe('owner_transition');
    expect(state(db, elsewhere.id)).toEqual(OPEN);
    expect((await ownerList(db, h.owner)).map((r) => [r.id, r.status]).sort()).toEqual([[pending.id, 'cancelled'], [secondOffer.id, 'cancelled']].sort());
  });
});

describe('decline_offer', () => {
  it('SC 7.18: the invited account declines with no stamp: declined_at, one invitation.declined notice to the inviter; it cannot then be accepted or declined [red if: decline asks a step-up, notifies twice, or the row can still be accepted]', async () => {
    const h = household(db);
    const u = newUser(db);
    const s = await sent(db, h.owner, h.entity, u.email);
    expect(await tryDecline(db, u.id, s.id)).toEqual(PASSED);
    expect(state(db, s.id)).toEqual({ ...OPEN, declined: true });
    expect(notices(db, h.entity)).toEqual([[h.owner, 'invitation.declined']]);
    expect(liveRow(db, s.token)).toBe(false);
    await refusedWithNothingWritten(() => tryAccept(db, u.id, s.id), 'P0001', 'not_found', 'accept after decline');
    await refusedWithNothingWritten(() => tryDecline(db, u.id, s.id), 'P0001', 'not_found', 'decline twice');
    expect(notices(db, h.entity)).toHaveLength(1);
  });

  it('SC 7.18: another account, the owner included, cannot decline by id [red if: decline is by id alone]', async () => {
    const h = household(db);
    const u = newUser(db);
    const s = await sent(db, h.owner, h.entity, u.email);
    for (const [who, user] of [['a stranger', newUser(db).id], ['the owner', h.owner]] as const) await refusedWithNothingWritten(() => tryDecline(db, user, s.id), 'P0001', 'not_found', who);
    expect(await tryDecline(db, u.id, s.id)).toEqual(PASSED);
  });

  it('a waiting (consented) invitee declines, and enrolment then seats nothing [red if: decline is refused once consented, or enrolment seats a declined row]', async () => {
    const h = household(db);
    const u = newUser(db, { enrolled: false });
    const s = await sent(db, h.owner, h.entity, u.email);
    expect(await tryAccept(db, u.id, s.id, { fresh: false })).toEqual(PASSED);
    expect(await tryDecline(db, u.id, s.id)).toEqual(PASSED);
    await enrol(db, u.id);
    expect(seated(h.entity, u.id)).toBe('');
  });
});

describe('my_offers and my_offer_by_token: the invitee\'s own rows only', () => {
  it('SC C6.5: one row per open offer to the caller\'s address, with exactly these columns and the caller\'s current role; the owner, a manager and a stranger see none [red if: a column is added (inviter address, token), or rows of other addresses show]', async () => {
    const h = household(db);
    must(`UPDATE public."user" SET name = 'Olive Owner' WHERE id = '${h.owner}'`, db);
    const s = await offered(db, h.owner, h.entity, h.viewer, 'manager');
    const rows = await myOffers(db, h.viewer);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(['current_role', 'entity_id', 'entity_name', 'expires_at', 'id', 'inviter_name', 'role', 'waiting']);
    expect(rows[0]).toMatchObject({ id: s.id, entity_id: h.entity, entity_name: nameOf(h.entity), inviter_name: 'Olive Owner', role: 'manager', current_role: 'viewer', waiting: false });
    for (const user of [h.owner, h.manager, newUser(db).id]) expect(await myOffers(db, user)).toEqual([]);
  });

  it('an unarmed row is not shown; armed, it is [red if: the invitee sees a row whose mail was never sent]', async () => {
    const h = household(db);
    const u = newUser(db);
    const id = await issue(db, h.owner, h.entity, u.email);
    expect(await myOffers(db, u.id)).toEqual([]);
    arm(db, id);
    expect((await myOffers(db, u.id)).map((r) => r.id)).toEqual([id]);
  });

  it('SC C6.5: with no identity marker poly_app gets no row [red if: the reader answers without a signed-in user]', async () => {
    const h = household(db);
    await sent(db, h.owner, h.entity, address());
    expect(await tx(db, 'poly_app', async (q) => (await q(MY_OFFERS)).rows)).toEqual([]);
  });

  it('at most 10 rows, the newest first [red if: the list is unbounded or oldest first]', async () => withSetting(db, 'invite_mails_per_address_day', 100, async () => {
    const u = newUser(db);
    const ids: string[] = [];
    for (let i = 0; i < 11; i++) {
      const b = business(db);
      const s = await sent(db, b.owner, b.entity, u.email);
      must(`UPDATE public.invitation SET created_at = now() - interval '${11 - i} minutes', expires_at = now() - interval '${11 - i} minutes' + interval '7 days' WHERE id = '${s.id}'`, db);
      ids.push(s.id);
    }
    expect((await myOffers(db, u.id)).map((r) => r.id)).toEqual(ids.slice(1).reverse());
  }));

  it('R8.16: the names lose control characters and U+202A-U+202E, U+2066-U+2069 and stop at 80, in my_offers and in the queued mail [red if: a name reaches the invitee or the mail as stored]', async () => {
    const h = household(db);
    const u = newUser(db);
    const marks = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x07, 0x0a].map((n) => `\\u${n.toString(16).padStart(4, '0')}`).join('');
    must(`UPDATE public."user" SET name = E'Oli${marks}ve ${'x'.repeat(100)}' WHERE id = '${h.owner}'`, db);
    must(`UPDATE public.entity SET name = E'Tru${marks}st ${'y'.repeat(100)}' WHERE id = '${h.entity}'`, db);
    await sent(db, h.owner, h.entity, u.email);
    const clean = [`Olive ${'x'.repeat(100)}`.slice(0, 80), `Trust ${'y'.repeat(100)}`.slice(0, 80)];
    const [row] = await myOffers(db, u.id);
    expect([row.inviter_name, row.entity_name]).toEqual(clean);
    const [mail] = queuedTo(db, u.email);
    expect([mail!.payload.inviter_name, mail!.payload.entity_name]).toEqual(clean);
  });

  it('SC C3.3, C19: a token finds the row for the invited account only; after Accept it answers joined_entity; another account, a replaced token and an unknown one find nothing [red if: the lookup is by token alone]', async () => {
    const h = household(db);
    const u = newUser(db);
    const old = await sent(db, h.owner, h.entity, u.email);
    const s = await sent(db, h.owner, h.entity, u.email);
    expect(await byToken(db, u.id, s.token)).toEqual([{ id: s.id, joined_entity: null }]);
    for (const [who, user, token] of [['another account', newUser(db).id, s.token], ['the owner', h.owner, s.token], ['the replaced token', u.id, old.token], ['unknown', u.id, newToken()]] as const) {
      expect(await byToken(db, user, token), who).toEqual([]);
    }
    expect(await accept(db, u.id, s.id)).toBe('joined');
    expect((await byToken(db, u.id, s.token)).map((r) => r.joined_entity)).toEqual([h.entity]);
    expect(await byToken(db, newUser(db).id, s.token)).toEqual([]);
  });
});

describe('entity_invitations: one status per row (R1.3)', () => {
  it('SC 7.15: sent, waiting_mfa, declined, expired and cap_reached, each from its column; withdrawn and accepted rows are not returned [red if: a status is read from the wrong column, or a hidden row shows]', async () => {
    const h = household(db);
    const make = async (shape: (id: string, user: string) => unknown, enrolled = false) => {
      const u = newUser(db, { enrolled });
      const s = await sent(db, h.owner, h.entity, u.email);
      await shape(s.id, u.id);
      return s.id;
    };
    const want = {
      sent: await make(() => {}),
      waiting_mfa: await make((id, u) => tryAccept(db, u, id, { fresh: false })),
      declined: await make((id, u) => tryDecline(db, u, id), true),
      expired: await make((id) => expire(db, id)),
      cap_reached: await make((id) => { must(`UPDATE public.invitation SET cap_refused_at = now() WHERE id = '${id}'`, db); }),
    };
    await make((id) => tryWithdraw(db, h.owner, id));
    await make((id, u) => accept(db, u, id), true);
    const rows = await ownerList(db, h.owner);
    expect(Object.fromEntries(rows.map((r) => [r.status, r.id]))).toEqual(want);
    expect(rows).toHaveLength(5);
  });

  it('an ended row is listed for 30 days after it ended, and only the newest per address [red if: ended rows stay for ever, or every old one shows]', async () => {
    const h = household(db);
    const old = newUser(db);
    const a = await sent(db, h.owner, h.entity, old.email);
    must(`UPDATE public.invitation SET declined_at = now() - interval '31 days' WHERE id = '${a.id}'`, db);
    const recent = newUser(db);
    const b = await sent(db, h.owner, h.entity, recent.email);
    must(`UPDATE public.invitation SET declined_at = now() - interval '29 days', created_at = now() - interval '29 days' WHERE id = '${b.id}'`, db);
    expect((await ownerList(db, h.owner)).map((r) => r.id)).toEqual([b.id]);
    const c = await sent(db, h.owner, h.entity, recent.email);
    expect(await tryDecline(db, recent.id, c.id)).toEqual(PASSED);
    expect((await ownerList(db, h.owner)).map((r) => r.id), 'the newer declined row alone').toEqual([c.id]);
  });
});

describe('S2: poly_app cannot raise a role (membership_03_raise_needs_offer)', () => {
  const SET_ROLE = 'UPDATE public.membership SET role = $3 WHERE entity_id = $1 AND user_id = $2';
  const update = (by: string, entity: string, user: string, role: string) => stage(db, appSession(db, by, { fresh: true }), (q) => q(SET_ROLE, [entity, user, role]));

  it('SC 7.1, R8.5: viewer to manager, viewer to owner and manager to owner by the sole owner are 42501 raise_needs_offer, the row and the audit unchanged; lowering passes [red if: the trigger is dropped]', async () => {
    const h = household(db);
    for (const [user, role] of [[h.viewer, 'manager'], [h.viewer, 'owner'], [h.manager, 'owner']] as const) {
      await refusedWithNothingWritten(() => update(h.owner, h.entity, user, role), '42501', 'raise_needs_offer', role);
    }
    expect(await update(h.owner, h.entity, h.manager, 'viewer')).toEqual(PASSED);
    expect(seated(h.entity, h.manager)).toBe('viewer');
  });

  it('R8.19: raising an unenrolled member answers raise_needs_offer, not second_step_required [red if: the trigger sorts after the second-step guard]', async () => {
    const b = business(db);
    const u = newUser(db, { enrolled: false }).id;
    seat(db, b.entity, u, 'viewer');
    await refusedWithNothingWritten(() => update(b.owner, b.entity, u, 'manager'), '42501', 'raise_needs_offer');
  });

  it('the trigger is first of the BEFORE UPDATE triggers on membership, runs as invoker and is enabled [red if: it is renamed after another guard, made a definer, or disabled]', () => {
    const rows = must(`SELECT t.tgname, p.proname, p.prosecdef, t.tgenabled FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = 'public.membership'::regclass AND NOT t.tgisinternal AND (t.tgtype & 2) = 2 AND (t.tgtype & 16) = 16 ORDER BY t.tgname COLLATE "C"`, db).rows;
    expect(rows[0]).toEqual(['membership_03_raise_needs_offer', 'raise_needs_offer', 'f', 'O']);
  });
});

describe('R7a: lowering or removing a member withdraws their open offers', () => {
  const lower = (by: string, entity: string, user: string) => stage(db, appSession(db, by, { fresh: true }), (q) => q(`UPDATE public.membership SET role = 'viewer' WHERE entity_id = $1 AND user_id = $2`, [entity, user]));
  const remove = (by: string, entity: string, user: string) => stage(db, appSession(db, by, { fresh: true }), (q) => q('DELETE FROM public.membership WHERE entity_id = $1 AND user_id = $2', [entity, user]));

  it.each([['lowering', lower], ['removing', remove]] as const)('SC 7.10, R8.6: %s a member withdraws their live offer, reason withdrawn, and its link is dead; another member\'s offer stands [red if: the trigger has no UPDATE or no DELETE branch, or withdraws by entity alone]', async (_what, act) => {
    const h = household(db);
    const mine = await offered(db, h.owner, h.entity, h.manager, 'owner');
    const theirs = await offered(db, h.owner, h.entity, h.viewer, 'manager');
    expect(await act(h.owner, h.entity, h.manager)).toEqual(PASSED);
    expect(state(db, mine.id)).toEqual({ ...OPEN, revoked: 'withdrawn' });
    expect(liveRow(db, mine.token)).toBe(false);
    expect(state(db, theirs.id)).toEqual(OPEN);
    await refusedWithNothingWritten(() => tryAccept(db, h.manager, mine.id), 'P0001', 'not_found', 'the withdrawn offer');
  });

  it.each(['an invitation by address', 'a row claimed by the member under another address', 'a consented, waiting row'] as const)('R7a: removing a member also withdraws %s [red if: the match uses offer_user_id alone, or skips consented rows]', async (how) => {
    const h = household(db);
    const u = newUser(db, { enrolled: false });
    const s = await sent(db, h.owner, h.entity, u.email, 'manager');
    if (how === 'a consented, waiting row') expect(await tryAccept(db, u.id, s.id, { fresh: false })).toEqual(PASSED);
    if (how === 'a row claimed by the member under another address') {
      claimAsSuper(db, s.id, u.id);
      must(`UPDATE public."user" SET email = 'moved-${u.id}@qa.test' WHERE id = '${u.id}'`, db);
    }
    seat(db, h.entity, u.id, 'viewer');
    expect(await remove(h.owner, h.entity, u.id)).toEqual(PASSED);
    expect(state(db, s.id).revoked).toBe('withdrawn');
    await enrol(db, u.id);
    expect(seated(h.entity, u.id)).toBe('');
  });

  it('SC C2.6: a raise withdraws nothing, the member\'s other open row included [red if: the trigger fires on every role change]', async () => {
    const h = household(db);
    const first = await offered(db, h.owner, h.entity, h.viewer, 'manager');
    // a second open row to the same member, which the definer would have replaced: superuser fixture
    const second = must(`INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at) VALUES ('${h.entity}', '${emailOf(db, h.viewer)}', 'manager', '${h.owner}', sha256(convert_to(gen_random_uuid()::text, 'UTF8')), now() + interval '1 day') RETURNING id`, db).rows[0]![0]!;
    expect(await accept(db, h.viewer, first.id)).toBe('raised');
    expect(state(db, second)).toEqual(OPEN);
  });
});

describe('R1.1 the caps (SC 7.11, R8.12)', () => {
  it('the migration seeds the five limits [red if: a seed value is changed or missing]', () => {
    expect(seeded).toEqual([
      ['invite_live_per_entity', '20'], ['invite_mails_per_address_day', '3'], ['invite_mails_per_instance_day', '50'], ['invite_sends_per_user_day', '10'], ['new_accounts_per_inviter', '5'],
    ]);
  });

  it('a user sends 10 in 24 hours and the 11th is send_limit with nothing written; offers and resends count, across entities; a send over 24 h old does not [red if: the cap is per entity, counts invitations alone, or never expires]', async () => {
    await (async () => {
      const h = household(db);
      const second = await businessOf(db, h.owner);
      const repeat = address();
      const ids = [await issue(db, h.owner, h.entity, repeat), await issue(db, h.owner, h.entity, repeat), await offer(db, h.owner, h.entity, h.viewer, 'manager'), await issue(db, h.owner, second, address())];
      while (ids.length < 10) ids.push(await issue(db, h.owner, h.entity, address()));
      await refusedWithNothingWritten(() => tryIssue(db, h.owner, h.entity, address()), 'P0001', 'send_limit', 'the 11th invite');
      await refusedWithNothingWritten(() => tryOffer(db, h.owner, h.entity, h.manager, 'owner'), 'P0001', 'send_limit', 'the 11th as an offer');
      const other = household(db);
      expect(await tryIssue(db, other.owner, other.entity, address()), 'the cap is the sender\'s').toEqual(PASSED);
      must(`UPDATE public.invitation SET created_at = now() - interval '25 hours' WHERE id = '${ids[0]}'`, db);
      expect(await tryIssue(db, h.owner, h.entity, address())).toEqual(PASSED);
    })();
  });

  it('an entity holds 20 live rows and the 21st is send_limit; expired, declined and withdrawn rows are not live, and a consented row past its expiry is [red if: ended rows count, or a waiting row does not]', async () => {
    await withSetting(db, 'invite_sends_per_user_day', 1000, () => withSetting(db, 'invite_mails_per_instance_day', 10_000, async () => {
      const h = household(db);
      const rows: string[] = [];
      for (let i = 0; i < 20; i++) rows.push(await issue(db, h.owner, h.entity, address()));
      await refusedWithNothingWritten(() => tryIssue(db, h.owner, h.entity, address()), 'P0001', 'send_limit', 'the 21st');
      expire(db, rows[0]!);
      expect(await tryWithdraw(db, h.owner, rows[1]!)).toEqual(PASSED);
      must(`UPDATE public.invitation SET declined_at = now() WHERE id = '${rows[2]}'`, db);
      for (let i = 0; i < 3; i++) await issue(db, h.owner, h.entity, address());
      await refusedWithNothingWritten(() => tryIssue(db, h.owner, h.entity, address()), 'P0001', 'send_limit', 'full again');
      const u = newUser(db, { enrolled: false });
      claimAsSuper(db, rows[3]!, u.id);
      must(`UPDATE public.invitation SET consented_at = now(), expires_at = now() - interval '1 minute' WHERE id = '${rows[3]}'`, db);
      await refusedWithNothingWritten(() => tryIssue(db, h.owner, h.entity, address()), 'P0001', 'send_limit', 'a waiting row counts');
      expect(rowsOn(h.entity)).toBe(23);
    }));
  });

  it('the 4th mail to an address in 24 h, from any sender, is not queued, and the send answers as usual with a row; another address is mailed, and so is this one a day later [red if: the cap is per sender, or the send is refused]', async () => {
    const email = address();
    for (let i = 0; i < 3; i++) { const b = business(db); await issue(db, b.owner, b.entity, email); }
    expect(queuedTo(db, email)).toHaveLength(3);
    const b = business(db);
    const id = await issue(db, b.owner, b.entity, email);
    expect(queuedTo(db, email), 'nothing queued').toHaveLength(3);
    expect(must(`SELECT token_hash IS NULL FROM public.invitation WHERE id = '${id}'`, db).rows[0]).toEqual(['t']);
    expect((await ownerList(db, b.owner)).map((r) => [r.id, r.status])).toEqual([[id, 'sent']]);
    const fresh = address();
    await issue(db, b.owner, b.entity, fresh);
    expect(queuedTo(db, fresh)).toHaveLength(1);
    must(`UPDATE app.mail_outbox SET created_at = now() - interval '25 hours' WHERE lower(to_address) = '${email}'`, db);
    await issue(db, b.owner, b.entity, email);
    expect(queuedTo(db, email), 'a day later it is mailed').toHaveLength(4);
  });

  it('at the instance limit a send answers as usual and queues nothing; one under it queues [red if: the instance cap is missing]', async () => {
    const now = Number(must(`SELECT count(*) FROM app.mail_outbox WHERE kind IN ('invitation', 'role_offer') AND created_at > now() - interval '24 hours'`, db).rows[0]![0]);
    await withSetting(db, 'invite_mails_per_instance_day', now + 1, async () => {
      const h = household(db);
      const [last, over] = [address(), address()];
      await issue(db, h.owner, h.entity, last);
      await issue(db, h.owner, h.entity, over);
      expect([queuedTo(db, last).length, queuedTo(db, over).length]).toEqual([1, 0]);
    });
  });

  it('O2: at the address cap a resend keeps the armed link: not revoked, the old token still live, claimable and acceptable, and nothing queued [red if: the replacement revokes before the mail is decided]', async () => {
    await withSetting(db, 'invite_mails_per_instance_day', 10_000, async () => {
      const h = household(db);
      const u = newUser(db);
      const old = await sent(db, h.owner, h.entity, u.email);
      for (let i = 0; i < 2; i++) { const b = business(db); await issue(db, b.owner, b.entity, u.email); }
      expect(queuedTo(db, u.email)).toHaveLength(3);
      expect(await tryIssue(db, h.owner, h.entity, u.email), 'the resend answers as a send').toEqual(PASSED);
      expect(queuedTo(db, u.email)).toHaveLength(3);
      expect(state(db, old.id)).toEqual(OPEN);
      expect(liveRow(db, old.token)).toBe(true);
      expect(await caught(tx(db, 'poly_auth', (q) => q('SELECT app.claim_invitations($1::bytea, $2)', [tokenHash(old.token), u.email]))), 'claimable').toBeNull();
      expect(await accept(db, u.id, old.id)).toBe('joined');
    });
  });
});

describe('grants: every invitation write goes through a definer', () => {
  it('SC 7.9: poly_app INSERT and UPDATE on invitation, and SELECT of the claim columns and the hash, are 42501 permission denied; the other columns still read for an owner [red if: a grant is left in place]', async () => {
    const h = household(db);
    const s = await sent(db, h.owner, h.entity, address());
    const as = () => appSession(db, h.owner, { fresh: true });
    const attempts: [string, string, unknown[]][] = [
      ['insert', `INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at) VALUES ($1, 'x@qa.test', 'viewer', $2, sha256('x'::bytea), now() + interval '1 day')`, [h.entity, h.owner]],
      ['revoke by update', 'UPDATE public.invitation SET revoked_at = now() WHERE id = $1', [s.id]],
      ['read claimed_user_id', 'SELECT claimed_user_id FROM public.invitation WHERE id = $1', [s.id]],
      ['read claimed_at', 'SELECT claimed_at FROM public.invitation WHERE id = $1', [s.id]],
      ['read token_hash', 'SELECT token_hash FROM public.invitation WHERE id = $1', [s.id]],
    ];
    for (const [what, text, values] of attempts) {
      const got = await stage(db, as(), (q) => q(text, values));
      expect([got.at, got.refusal?.code, got.refusal?.message], what).toEqual(['statement', '42501', 'permission denied for table invitation']);
    }
    expect(await stage(db, as(), async (q) => expect((await q('SELECT email FROM public.invitation WHERE id = $1', [s.id])).rowCount, 'positive').toBe(1))).toEqual(PASSED);
  });

  // seceng on 0031: poly_govern's INSERT is column-exact, so no definer of its can issue a row already claimed, accepted or counted.
  it('poly_govern INSERT naming accepted_at, claimed_user_id, signup_user_id or cap_refused_at is 42501 permission denied; the eight issue columns insert, and are all it holds [red if: INSERT on invitation is granted table-wide]', async () => {
    const h = household(db);
    const EIGHT = ['entity_id', 'email', 'role', 'inviter_user_id', 'token_hash', 'expires_at', 'offer_user_id', 'issued_via'];
    // an issued row is unarmed: invitation_govern_issue admits a NULL token_hash only
    const VALUES = [`'${h.entity}'`, `'govern@qa.test'`, `'viewer'`, `'${h.owner}'`, 'NULL', `now() + interval '1 day'`, 'NULL', `'owner'`];
    const asGovern = (columns: string[], values: string[]) => stage(db, { role: 'super', user: h.owner }, async (q) => {
      await q('SET LOCAL ROLE poly_govern');
      await q(`INSERT INTO public.invitation (${columns.join(', ')}) VALUES (${values.join(', ')})`);
      await q('RESET ROLE');
    });
    for (const [column, value] of [['accepted_at', 'now()'], ['claimed_user_id', `'${h.viewer}'`], ['signup_user_id', `'${h.viewer}'`], ['cap_refused_at', 'now()']] as const) {
      const got = await asGovern([...EIGHT, column], [...VALUES, value]);
      expect([got.at, got.refusal?.code, got.refusal?.message], column).toEqual(['statement', '42501', 'permission denied for table invitation']);
    }
    expect(await asGovern(EIGHT, VALUES), 'positive: the eight').toEqual(PASSED);
    expect(must(`SELECT string_agg(attname::text, ',' ORDER BY attname COLLATE "C") FROM pg_attribute WHERE attrelid = 'public.invitation'::regclass AND attnum > 0 AND NOT attisdropped AND has_column_privilege('poly_govern', attrelid, attnum, 'INSERT')`, db).rows[0]![0]).toBe([...EIGHT].sort().join(','));
  });

  it('each new definer has its owner, an empty search_path, and EXECUTE for its one caller [red if: a definer is granted wider, to PUBLIC, or owned by another role]', () => {
    const got = must(`SELECT p.proname, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig @> ARRAY['search_path=""'], false),
        coalesce((SELECT string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END, ',' ORDER BY 1) FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner), '')
      FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('member_role', 'issue_invitation', 'issue_offer', 'withdraw_invitation', 'arm_invitation', 'accept_offer', 'decline_offer', 'my_offers', 'my_offer_by_token', 'entity_invitations', 'note_new_account_cap', 'my_notices')
      ORDER BY p.proname COLLATE "C"`, db).rows;
    const row = (name: string, owner: string, execute: string) => [name, owner, 't', 't', execute];
    expect(got).toEqual([
      row('accept_offer', 'poly_govern', 'poly_app'), row('arm_invitation', 'poly_govern', 'poly_worker'), row('decline_offer', 'poly_govern', 'poly_app'),
      row('entity_invitations', 'poly_govern', 'poly_app'), row('issue_invitation', 'poly_govern', 'poly_app'), row('issue_offer', 'poly_govern', 'poly_app'),
      row('member_role', 'poly_authz', 'poly_govern,poly_verify'), row('my_notices', 'poly_govern', 'poly_app'), row('my_offer_by_token', 'poly_govern', 'poly_app'), row('my_offers', 'poly_govern', 'poly_app'),
      row('note_new_account_cap', 'poly_govern', 'poly_auth'), row('withdraw_invitation', 'poly_govern', 'poly_app'),
    ]);
  });

  it('no poly login role writes app.instance_setting [red if: a login role can raise its own caps]', () => {
    expect(must(`SELECT r.rolname || ':' || p FROM pg_roles r CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
      WHERE r.rolname IN ('poly_app', 'poly_auth', 'poly_worker', 'poly_operator', 'poly_backup')
        AND CASE WHEN p IN ('INSERT', 'UPDATE') THEN has_any_column_privilege(r.rolname, 'app.instance_setting', p) ELSE has_table_privilege(r.rolname, 'app.instance_setting', p) END`, db).rows).toEqual([]);
  });
});

describe('set once, and the shape checks', () => {
  const asSuperUpdate = async (id: string, set: string) => {
    const got = await stage(db, { role: 'super' }, (q) => q(`UPDATE public.invitation SET ${set} WHERE id = $1`, [id]));
    return [got.at, got.refusal?.code];
  };
  it.each([
    ['consented_at', 'consented_at = now()', `consented_at = now() + interval '1 hour'`],
    ['declined_at', 'declined_at = now()', 'declined_at = NULL'],
    ['revoked_reason', `revoked_at = now(), revoked_reason = 'withdrawn'`, `revoked_reason = 'replaced'`],
    ['signup_user_id', `signup_user_id = claimed_user_id`, 'signup_user_id = NULL'],
    ['cap_refused_at', 'cap_refused_at = now()', 'cap_refused_at = NULL'],
  ])('%s takes its first value and no other [red if: invitation_set_once leaves it open]', async (_col, first, second) => {
    const h = household(db);
    const s = await sent(db, h.owner, h.entity, address());
    claimAsSuper(db, s.id, newUser(db).id);
    must(`UPDATE public.invitation SET ${first} WHERE id = '${s.id}'`, db);
    expect(await asSuperUpdate(s.id, second)).toEqual(['statement', '42501']);
  });

  it('offer_user_id never changes; token_hash changes while the mail is unsent and is frozen once it is sent [red if: an offer can be retargeted, or a sent link can be swapped]', async () => {
    const h = household(db);
    const s = await offered(db, h.owner, h.entity, h.viewer, 'manager');
    expect(await asSuperUpdate(s.id, `offer_user_id = '${h.manager}'`)).toEqual(['statement', '42501']);
    const again = arm(db, s.id);
    must(`UPDATE app.mail_outbox SET sent_at = now() WHERE payload->>'invitation_id' = '${s.id}'`, db);
    expect(await asSuperUpdate(s.id, `token_hash = sha256(convert_to(gen_random_uuid()::text, 'UTF8'))`)).toEqual(['statement', '42501']);
    expect(liveRow(db, again)).toBe(true);
  });

  it('the checks: one end only; a revoked row has a reason and only it; consent needs a claim; the reason is from the list [red if: a check is missing]', async () => {
    const h = household(db);
    const s = await sent(db, h.owner, h.entity, address());
    for (const set of [`declined_at = now(), revoked_at = now(), revoked_reason = 'withdrawn'`, 'revoked_at = now()', `revoked_reason = 'withdrawn'`, 'consented_at = now()', `revoked_at = now(), revoked_reason = 'other'`]) {
      expect(await asSuperUpdate(s.id, set), set).toEqual(['statement', '23514']);
    }
    expect(await asSuperUpdate(s.id, `revoked_at = now(), revoked_reason = 'withdrawn'`)).toEqual(['none', undefined]);
  });
});

describe('A1: app.my_notices, the inviter\'s own notices while they still own the entity (seceng N1, N2)', () => {
  // POLY-303: the seat-change notices have their own file (seat-change-notices.test.ts); these tests read the inviter's.
  const MY_NOTICES = "SELECT * FROM app.my_notices() WHERE kind NOT IN ('member_joined', 'member_role_changed', 'member_removed', 'access_ended')";
  const read = async (user: string): Promise<any[]> => {
    const c = await open(db, appSession(db, user, { fresh: false }));
    try { return (await c.q(MY_NOTICES)).rows; } finally { await c.end(); }
  };
  /** A notice written as superuser: only a definer writes one, so this is a row the reader must judge for itself. */
  const plant = (recipient: string, invitation: string, entity: string, kind = 'invitation.declined', extra = '') =>
    must(`INSERT INTO public.notification (recipient_user_id, kind, payload) VALUES ('${recipient}', '${kind}', jsonb_build_object('invitation_id', '${invitation}', 'entity_id', '${entity}'${extra}))`, db);
  /** An owner with one declined notice. */
  async function declined() {
    const h = household(db);
    const u = newUser(db);
    const s = await sent(db, h.owner, h.entity, u.email, 'manager');
    expect(await tryDecline(db, u.id, s.id)).toEqual(PASSED);
    return { ...h, invitee: u, id: s.id };
  }

  it('joined, declined, cap_reached and cancelled, with exactly these columns; the subject is the member\'s name for joined and the invited address otherwise [red if: a kind is missing, or a name is read from the payload]', async () => {
    const h = household(db);
    const [a, b] = [newUser(db), newUser(db)];
    must(`UPDATE public."user" SET name = 'Joe Joined' WHERE id = '${a.id}'`, db);
    const joined = await sent(db, h.owner, h.entity, a.email, 'viewer');
    expect(await accept(db, a.id, joined.id)).toBe('joined');
    const no = await sent(db, h.owner, h.entity, b.email, 'manager');
    expect(await tryDecline(db, b.id, no.id)).toEqual(PASSED);
    const capped = await sent(db, h.owner, h.entity, address(), 'viewer');
    plant(h.owner, capped.id, h.entity, 'invitation.cap_reached');
    const waiting = await sent(db, h.owner, h.entity, address(), 'viewer');
    const raiseToOwner = await offered(db, h.owner, h.entity, h.manager, 'owner');
    expect(await accept(db, h.manager, raiseToOwner.id)).toBe('raised');
    const rows = await read(h.owner);
    expect(Object.keys(rows[0]).sort()).toEqual(['created_at', 'entity_id', 'entity_name', 'from_role', 'id', 'kind', 'read_at', 'role', 'since', 'subject']); // from_role: POLY-305 (0071); since: POLY-193 (0073)
    const got = rows.map((r) => [r.kind, r.subject, r.role, r.entity_id, r.entity_name === nameOf(h.entity)]);
    const emailOfRow = (id: string) => must(`SELECT email FROM public.invitation WHERE id = '${id}'`, db).rows[0]![0]!;
    expect(got).toEqual(expect.arrayContaining([
      ['joined', 'Joe Joined', 'viewer', h.entity, true],
      ['declined', b.email, 'manager', h.entity, true],
      ['cap_reached', emailOfRow(capped.id), 'viewer', h.entity, true],
      ['cancelled', emailOfRow(waiting.id), 'viewer', h.entity, true],
    ]));
    expect(rows.every((r) => r.read_at === null)).toBe(true);
  });

  it('another recipient\'s notice is not returned: the manager, another owner and a caller with no marker see none [red if: the reader is not scoped to the recipient]', async () => {
    const h = await declined();
    const other = household(db);
    for (const [who, user] of [['manager', h.manager], ['viewer', h.viewer], ['another owner', other.owner]] as const) expect(await read(user), who).toEqual([]);
    expect(await tx(db, 'poly_app', async (q) => (await q(MY_NOTICES)).rows)).toEqual([]);
    expect(await read(h.owner)).toHaveLength(1);
  });

  it('N1: a notice whose invitation another user sent, or whose entity is not the invitation\'s, is not returned [red if: the reader trusts the payload\'s ids]', async () => {
    const mine = await declined();
    const theirs = await declined();
    plant(mine.owner, theirs.id, theirs.entity);
    plant(mine.owner, theirs.id, mine.entity);
    plant(mine.owner, mine.id, theirs.entity);
    plant(mine.owner, 'not-a-uuid', mine.entity);
    const rows = await read(mine.owner);
    expect(rows.map((r) => [r.entity_id, r.subject])).toEqual([[mine.entity, mine.invitee.email]]);
  });

  it.each(['lowered', 'removed'] as const)('N2: once the recipient is %s, their notices for the entity stop being returned [red if: the reader does not ask for the owner role at read time]', async (how) => {
    const h = await declined();
    expect(await read(h.owner)).toHaveLength(1);
    // superuser with triggers off: the last-owner and founder guards are not this test's subject
    must(`BEGIN; SET LOCAL session_replication_role = replica; ${how === 'lowered' ? `UPDATE public.membership SET role = 'manager'` : 'DELETE FROM public.membership'} WHERE entity_id = '${h.entity}' AND user_id = '${h.owner}'; COMMIT;`, db);
    expect(await read(h.owner)).toEqual([]);
  });

  it('N2: a purged entity\'s notices stop being returned [red if: purged_at is not read]', async () => {
    const h = await declined();
    must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${h.entity}'; COMMIT;`, db);
    expect(await read(h.owner)).toEqual([]);
  });

  it('the member\'s and the entity\'s names lose control and bidirectional characters and stop at 80; at most 20 rows, newest first [red if: a name is returned as stored, or the list is unbounded]', async () => {
    const h = household(db);
    const u = newUser(db);
    const s = await sent(db, h.owner, h.entity, u.email);
    expect(await accept(db, u.id, s.id)).toBe('joined');
    must(`UPDATE public."user" SET name = E'Jo\\u202Ee\\u0007 ${'x'.repeat(100)}' WHERE id = '${u.id}'`, db);
    must(`UPDATE public.entity SET name = E'Tr\\u2066ust ${'y'.repeat(100)}' WHERE id = '${h.entity}'`, db);
    const [row] = await read(h.owner);
    expect([row.subject, row.entity_name]).toEqual([`Joe ${'x'.repeat(100)}`.slice(0, 80), `Trust ${'y'.repeat(100)}`.slice(0, 80)]);
    for (let i = 0; i < 24; i++) plant(h.owner, s.id, h.entity);
    must(`UPDATE public.notification SET created_at = now() - interval '1 day' WHERE id = '${row.id}'`, db);
    const rows = await read(h.owner);
    expect(rows).toHaveLength(20);
    expect(rows.map((r) => r.id)).not.toContain(row.id);
  });
});

// POLY-177 (ruling R1 with Addenda 1 and 2; inventory §5 row 177-7): app.my_notices() tells an offer's accepted, declined and cancelled
// notices from an invitation's, and names the offered member, not an address, while that member holds a seat. The positive and the
// negative case sit in the same test, so a CASE that maps every row of a type to the offer kind fails it.
describe('POLY-177 0032: app.my_notices() offer kinds', () => {
  const readOf = async (database: string, user: string): Promise<any[]> => {
    const c = await open(database, appSession(database, user, { fresh: false }));
    try { return (await c.q("SELECT * FROM app.my_notices() WHERE kind NOT IN ('member_joined', 'member_role_changed', 'member_removed', 'access_ended')")).rows; } finally { await c.end(); } // POLY-303: the inviter's notices only
  };
  const read = (user: string) => readOf(db, user);
  const rename = (user: string, name: string) => must(`UPDATE public."user" SET name = '${name}' WHERE id = '${user}'`, db);
  const shape = (rows: any[]) => rows.map((r) => `${r.kind}|${r.subject}|${r.role}`).sort();
  const plant = (recipient: string, invitation: string, entity: string, kind: string, extra = '') =>
    must(`INSERT INTO public.notification (recipient_user_id, kind, payload) VALUES ('${recipient}', '${kind}', jsonb_build_object('invitation_id', '${invitation}', 'entity_id', '${entity}'${extra}))`, db);

  it('one invitation row and one offer row for each of joined, declined and cancelled, each with its exact kind and subject; cap_reached stays cap_reached [red if: a kind is mapped for every row of a type, the subject of an offer is the address, or an invitation row reads as an offer]', async () => {
    const h = household(db);
    const [v1, v2, v3] = [newUser(db).id, newUser(db).id, newUser(db).id];
    for (const [u, name] of [[v1, 'Vera Accepts'], [v2, 'Vic Declines'], [v3, 'Val Cancelled'], [h.manager, 'Mary Manager']] as const) rename(u, name);
    for (const u of [v1, v2, v3]) seat(db, h.entity, u, 'viewer');
    const [ia, ib] = [newUser(db), newUser(db)];
    rename(ia.id, 'Ines Joined');
    // joined: an invitation the stranger accepts, and an offer the seated member accepts
    expect(await accept(db, ia.id, (await sent(db, h.owner, h.entity, ia.email, 'viewer')).id)).toBe('joined');
    expect(await accept(db, v1, (await offered(db, h.owner, h.entity, v1, 'manager')).id)).toBe('raised');
    // declined: an invitation to an address and an offer to a seated member
    expect(await tryDecline(db, ib.id, (await sent(db, h.owner, h.entity, ib.email, 'manager')).id)).toEqual(PASSED);
    expect(await tryDecline(db, v2, (await offered(db, h.owner, h.entity, v2, 'manager')).id)).toEqual(PASSED);
    // cap_reached: one on an invitation, one planted on an offer row; neither is ever an offer kind
    const capInv = await sent(db, h.owner, h.entity, address(), 'viewer');
    plant(h.owner, capInv.id, h.entity, 'invitation.cap_reached');
    const capOffer = await offered(db, h.owner, h.entity, h.viewer, 'manager');
    plant(h.owner, capOffer.id, h.entity, 'invitation.cap_reached');
    // cancelled: an open invitation and an open offer, both ended by the owner count going from 1 to 2
    const open1 = await sent(db, h.owner, h.entity, address(), 'viewer');
    await offered(db, h.owner, h.entity, v3, 'manager');
    expect(await accept(db, h.manager, (await offered(db, h.owner, h.entity, h.manager, 'owner')).id)).toBe('raised');
    const emailOfRow = (id: string) => must(`SELECT email FROM public.invitation WHERE id = '${id}'`, db).rows[0]![0]!;
    expect(shape(await read(h.owner))).toEqual([
      `cancelled|${emailOfRow(open1.id)}|viewer`,
      `cancelled|${emailOfRow(capInv.id)}|viewer`, // the capped invitation is still open at the 1 -> 2 transition, so it is cancelled as well
      `cap_reached|${emailOfRow(capInv.id)}|viewer`,
      `cap_reached|${emailOfRow(capOffer.id)}|manager`,
      `declined|${ib.email}|manager`,
      'joined|Ines Joined|viewer',
      'offer_accepted|Mary Manager|owner',
      'offer_accepted|Vera Accepts|manager',
      'offer_cancelled|U|manager', // the capped offer to the household's viewer (name "U"): open at the transition, so cancelled by name
      'offer_cancelled|Val Cancelled|manager',
      'offer_declined|Vic Declines|manager',
    ].sort());
  });

  /** An offer row and its notice, planted as superuser with triggers off: the notice's kind and the member's seat are the inputs. */
  function plantOffer(h: { owner: string; entity: string }, kind: 'invitation.joined' | 'invitation.declined' | 'invitation.revoked', member: { id: string; email: string }, seatedAs: 'viewer' | null, name: string) {
    must(`UPDATE public."user" SET name = ${name} WHERE id = '${member.id}'`, db);
    if (seatedAs) seat(db, h.entity, member.id, seatedAs);
    const ends = kind === 'invitation.joined' ? ['claimed_user_id, claimed_at, consented_at, accepted_at', `'${member.id}', now(), now(), now()`]
      : kind === 'invitation.declined' ? ['claimed_user_id, claimed_at, declined_at', `'${member.id}', now(), now()`]
      : ['revoked_at, revoked_reason', `now(), 'owner_transition'`];
    const id = randomUUID();
    must(`BEGIN; SET LOCAL session_replication_role = replica;
      INSERT INTO public.invitation (id, entity_id, email, role, inviter_user_id, expires_at, issued_via, offer_user_id, ${ends[0]})
      VALUES ('${id}', '${h.entity}', '${member.email}', 'manager', '${h.owner}', now() + interval '7 days', 'owner', '${member.id}', ${ends[1]}); COMMIT;`, db);
    plant(h.owner, id, h.entity, kind, kind === 'invitation.revoked' ? `, 'reason', 'owner_transition'` : '');
  }

  it.each([['invitation.joined', 'offer_accepted'], ['invitation.declined', 'offer_declined'], ['invitation.revoked', 'offer_cancelled']] as const)('%s on an offer: the member\'s name while they hold a seat; once they have left, the address; a name that strips to nothing gives the address; the name is stripped and capped [red if: the subject is read from the wrong column, the seat is not asked, or the name is returned as stored]', async (kind, want) => {
    const h = household(db);
    const [seatedM, left, blank, noisy] = [newUser(db), newUser(db), newUser(db), newUser(db)];
    plantOffer(h, kind, seatedM, 'viewer', `'Sam Seated'`);
    plantOffer(h, kind, left, null, `'Lee Left'`);
    plantOffer(h, kind, blank, 'viewer', `E'\\u0007\\u202E'`);
    plantOffer(h, kind, noisy, 'viewer', `E'No\\u202Eis\\u2066y ${'z'.repeat(100)}'`);
    const rows = await read(h.owner);
    expect(rows.map((r) => r.kind)).toEqual([want, want, want, want]);
    const subjects = rows.map((r) => r.subject as string);
    expect(subjects).toContain('Sam Seated');
    expect(subjects, 'a member who has left is shown by the address, never the name').toContain(left.email);
    expect(subjects).not.toContain('Lee Left');
    expect(subjects, 'a name that strips to empty falls back to the address').toContain(blank.email);
    expect(subjects).toContain(`Noisy ${'z'.repeat(100)}`.slice(0, 80));
    const BAD = new RegExp(String.raw`[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]`);
    expect(subjects.filter((x) => BAD.test(x))).toEqual([]);
  });

  it('0032 over rows that exist before it runs: a declined invitation and a declined, an accepted and a cancelled role offer, each read through the replaced function; the grants, the signature and the schema CREATE are unchanged [red if: 0032 changes a row, a grant or the signature, or leaves CREATE on app with poly_govern]', async () => {
    const U = '00000000-0000-4000-8000-000000932001';
    const E = '00000000-0000-4000-8000-000000932002';
    const [V1, V2, V3, V4] = [3, 4, 5, 6].map((k) => `00000000-0000-4000-8000-00000093200${k}`);
    const inv = (k: number) => `00000000-0000-4000-8000-0000009321${String(k).padStart(2, '0')}`;
    const T = `timestamptz '2026-06-01 00:00:00+00'`;
    const notice = (k: number, kind: string, extra = '') => `INSERT INTO public.notification (recipient_user_id, kind, payload) VALUES ('${U}', '${kind}', jsonb_build_object('invitation_id', '${inv(k)}', 'entity_id', '${E}'${extra}));`;
    const offerRow = (k: number, v: string, ends: string) => `INSERT INTO public.invitation (id, entity_id, email, role, inviter_user_id, expires_at, issued_via, offer_user_id, ${ends}) VALUES ('${inv(k)}', '${E}', 'v${k}@qa.test', 'manager', '${U}', ${T} + interval '7 days', 'owner', '${v}', %VALS%);`;
    const claimed = (v: string) => `'${v}', ${T}`; // claimed_user_id, claimed_at
    const seed = [
      `INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'Old Owner', 'old.owner@qa.test'), ('${V1}', 'Ola Declined', 'v1@qa.test'), ('${V2}', 'Ana Accepted', 'v2@qa.test'), ('${V3}', 'Cy Cancelled', 'v3@qa.test'), ('${V4}', 'Ida Invited', 'ida@qa.test');`,
      `UPDATE public."user" SET second_step_at = ${T} WHERE id = '${U}';`, // POLY-166 R5: a locked owner reads no notice of a shared entity
      `INSERT INTO public.entity (id, type_id, name, tax_classification, self_user_id, founding_owner_user_id) VALUES ('${E}', (SELECT id FROM public.entity_type WHERE system_key = 'person'), 'Old Books', 'individual', '${U}', '${U}');`,
      `INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${E}', '${U}', 'owner'), ('${E}', '${V1}', 'viewer'), ('${E}', '${V2}', 'manager'), ('${E}', '${V3}', 'viewer');`,
      `INSERT INTO public.invitation (id, entity_id, email, role, inviter_user_id, expires_at, issued_via, claimed_user_id, claimed_at, declined_at) VALUES ('${inv(0)}', '${E}', 'ida@qa.test', 'viewer', '${U}', ${T} + interval '7 days', 'owner', '${V4}', ${T}, ${T});`,
      offerRow(1, V1, 'claimed_user_id, claimed_at, declined_at').replace('%VALS%', claimed(V1) + `, ${T}`),
      offerRow(2, V2, 'claimed_user_id, claimed_at, consented_at, accepted_at').replace('%VALS%', claimed(V2) + `, ${T}, ${T}`),
      offerRow(3, V3, 'revoked_at, revoked_reason').replace('%VALS%', `${T}, 'owner_transition'`),
      notice(0, 'invitation.declined'), notice(1, 'invitation.declined'), notice(2, 'invitation.joined', `, 'user_id', '${V2}'`), notice(3, 'invitation.revoked', `, 'reason', 'owner_transition'`),
    ].join('\n');
    const dir = mkdtempSync(join(tmpdir(), 'poly177-mig-'));
    cpSync(REAL_MIGRATIONS, dir, { recursive: true });
    const full = journalOf(dir);
    const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
    expect(tags.some((x) => x.startsWith('0032_')), 'the chain has 0032').toBe(true);
    const to31 = { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0032') };
    expect(to31.entries.at(-1).tag).toMatch(/^0031_/);
    const old = freshDb();
    setJournal(dir, to31);
    const first = migrateCli(old, dir);
    expect(first.code, first.err + first.out).toBe(0);
    must(`BEGIN; SET LOCAL session_replication_role = replica;\n${seed}\nCOMMIT;`, old);
    const fn = () => must(`SELECT pg_get_function_result(p.oid), p.proacl::text, pg_get_userbyid(p.proowner), p.prosecdef, p.proconfig::text FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'my_notices'`, old).rows;
    const execs = () => must(`SELECT r, has_function_privilege(r, 'app.my_notices()', 'EXECUTE') FROM unnest(ARRAY['poly_app','poly_worker','poly_operator','poly_auth','poly_backup','poly_govern','poly_migrator']) r ORDER BY 1`, old).rows;
    const before = { fn: fn(), execs: execs() };
    expect(shape(await readOf(old, U)), 'at 0031 every end reads as an invitation').toEqual([
      'cancelled|v3@qa.test|manager', 'declined|ida@qa.test|viewer', 'declined|v1@qa.test|manager', 'joined|Ana Accepted|manager',
    ].sort());
    setJournal(dir, full);
    const run = migrateCli(old, dir);
    expect(run.code, run.err + run.out).toBe(0);
    expect(shape(await readOf(old, U)), 'the same four rows now read as they happened').toEqual([
      'declined|ida@qa.test|viewer', 'offer_accepted|Ana Accepted|manager', 'offer_cancelled|Cy Cancelled|manager', 'offer_declined|Ola Declined|manager',
    ].sort());
    // POLY-305: 0071 adds one column at the end of the result (the old role); POLY-193: 0073 adds one after it (since). Nothing else.
    expect(fn().map(([result, ...rest]) => [result!.replace(', from_role text, since timestamp with time zone)', ')'), ...rest]), 'ACL, owner, definer flag and search_path are as they were, and the result type is the old one with from_role and since at its end').toEqual(before.fn);
    expect(fn()[0]![0]).toMatch(/, read_at timestamp with time zone, from_role text, since timestamp with time zone\)$/);
    // seceng S1.5 item 4: the catalog, absolute: definer, empty search_path, owner poly_govern, EXECUTE for poly_app and the owner only, none for PUBLIC.
    expect(must(`SELECT p.prosecdef, p.proconfig @> ARRAY['search_path=""'], pg_get_userbyid(p.proowner), has_function_privilege('public', p.oid, 'EXECUTE') FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'my_notices'`, old).rows).toEqual([['t', 't', 'poly_govern', 'f']]);
    expect(execs(), 'who may execute it is as it was').toEqual(before.execs);
    expect(before.execs.filter((r) => r[1] === 't').map((r) => r[0]), 'poly_app and the owner poly_govern hold EXECUTE, no one else').toEqual(['poly_app', 'poly_govern']);
    expect(must(`SELECT has_schema_privilege('poly_govern', 'app', 'CREATE')`, old).rows[0]![0], 'the schema CREATE 0032 borrowed is given back').toBe('f');
    expect(must(`SELECT count(*) FROM public.invitation`, old).rows[0]![0], 'no row was changed or added').toBe('4');
    expect(must(`SELECT count(*) FROM public.notification`, old).rows[0]![0]).toBe('4');
  });
});
