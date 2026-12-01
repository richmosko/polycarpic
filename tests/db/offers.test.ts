// POLY-174 (ruling process/cairn/reviews/POLY-174/ruling.md R1, R8): the offer definers on a real database, as poly_app.
// Every refusal asserts its SQLSTATE AND message, and has a positive case. Titles end [red if: <mutation>].
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { expectAt } from './helpers/founder';
import { must } from './helpers/sql';
import { address, household, issue, ownerList, queuedTo, tryIssue, writes } from './helpers/offers';

let db: string;
beforeAll(() => { db = cloneMigrated(); });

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
    const entityName = must(`SELECT name FROM public.entity WHERE id = '${h.entity}'`, db).rows[0]![0];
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
    expect(await tryIssue(db, h.owner, h.entity, email)).toEqual({ at: 'none', refusal: null });
    expect(queuedTo(db, email)).toHaveLength(1);
  });
});
