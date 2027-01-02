// POLY-174 (ruling process/cairn/reviews/POLY-174/ruling.md R3, R8): the offer routes on a real database, through the real hooks
// (helpers/web-api.ts). Every refusal asserts its status AND its code, and has a positive case. Titles end [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { claimAsSuper, raise } from './helpers/founder';
import { HANDLE_COOKIE, sessionWithHandle } from './helpers/handle';
import { newToken } from './helpers/invitation';
import { pgmod } from './helpers/second-step';
import { must } from './helpers/sql';
import { ORIGIN, api, connect, disconnect, refusal, refused, signedIn, type Answer, type Opts } from './helpers/web-api';
import { address, arm, emailOf, expire, queuedTo, uncapInstanceMail, withSetting, writes } from './helpers/offers';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); uncapInstanceMail(db); });
afterAll(() => disconnect());

type Person = ReturnType<typeof signedIn>;
const NOWHERE = '00000000-0000-4000-8000-00000000dead';
// A 43-character token carries 258 bits for 256: the last character's two low bits are zero. +4 stays canonical (another token); +1 is not.
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const withLastChar = (token: string, delta: number): string => token.slice(0, 42) + B64URL[(B64URL.indexOf(token[42]!) + delta) % 64];
const invitationsPath = (entity: string) => `/api/v1/entities/${entity}/invitations`;
const send = (who: { handle: string }, entity: string, body: unknown) => api('POST', invitationsPath(entity), { handle: who.handle, body });
const listed = (who: Person, entity: string) => api('GET', invitationsPath(entity), { handle: who.handle });

const create = async (owner: Person, name: string): Promise<string> => {
  // POLY-209: bare keeps this fixture's chart as before 0060
  const made = await api('POST', '/api/v1/entities', { handle: owner.handle, body: { name, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
  expect(made.status, made.text).toBe(201);
  return made.body.id as string;
};
/** An entity created through the API by an enrolled owner, with a manager and a viewer seated (superuser). */
async function trio() {
  const owner = signedIn(db, { name: 'Olive Owner' });
  const manager = signedIn(db, { name: 'Max Manager' });
  const viewer = signedIn(db, { name: 'Vera Viewer' });
  for (const u of [owner, manager, viewer]) expect((await api('GET', '/api/v1/entities', { handle: u.handle })).status).toBe(200);
  const entity = await create(owner, 'The Trio Trust');
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${manager.id}', 'manager'), ('${entity}', '${viewer.id}', 'viewer')`, db);
  return { owner, manager, viewer, entity };
}

describe('thin slice: POST and GET /api/v1/entities/{id}/invitations', () => {
  it('an owner sends: 201 {id} alone, no-store, the address trimmed and lowercased, one mail queued to it [red if: the route stores the address as typed, or answers more than the id]', async () => {
    const t = await trio();
    const email = address();
    const r = await send(t.owner, t.entity, { email: `  ${email.toUpperCase()} `, role: 'manager' });
    expect(r.status, r.text).toBe(201);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(r.body)).toEqual(['id']);
    expect(must(`SELECT email, role FROM public.invitation WHERE id = '${r.body.id}'`, db).rows).toEqual([[email, 'manager']]);
    expect(queuedTo(db, email).map((m) => [m.kind, m.to, m.payload.invitation_id])).toEqual([['invitation', email, r.body.id]]);
  });

  it('the owner list shows it sent, with exactly the PendingInvitation fields, times as ISO strings 7 days apart [red if: a field is added or missing, or a fresh send is not "sent"]', async () => {
    const t = await trio();
    const email = address();
    const made = await send(t.owner, t.entity, { email, role: 'viewer' });
    expect(made.status, made.text).toBe(201);
    const r = await listed(t.owner, t.entity);
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body).toHaveLength(1);
    const [row] = r.body;
    expect(Object.keys(row).sort()).toEqual(['email', 'expiresAt', 'id', 'offerUserId', 'role', 'sentAt', 'status', 'statusAt']);
    expect(row).toMatchObject({ id: made.body.id, email, role: 'viewer', offerUserId: null, status: 'sent' });
    expect(row.sentAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/);
    expect(Date.parse(row.expiresAt) - Date.parse(row.sentAt)).toBe(7 * 86_400_000);
  });

  it('the list holds only the entity in the path, for an owner of two [red if: the route does not filter the definer\'s rows by that entity]', async () => {
    const t = await trio();
    const second = await create(t.owner, 'Second Trust');
    const a = await send(t.owner, t.entity, { email: address(), role: 'viewer' });
    const b = await send(t.owner, second, { email: address(), role: 'viewer' });
    expect([a.status, b.status]).toEqual([201, 201]);
    expect((await listed(t.owner, t.entity)).body.map((x: any) => x.id)).toEqual([a.body.id]);
    expect((await listed(t.owner, second)).body.map((x: any) => x.id)).toEqual([b.body.id]);
  });

  it('R8.3: GET is 404 not_found alike to a manager, a viewer, a non-member, a nonexistent entity and a malformed id; the owner gets 200 [red if: a manager or viewer gets 200, even with an empty list]', async () => {
    const t = await trio();
    expect((await send(t.owner, t.entity, { email: address(), role: 'viewer' })).status).toBe(201);
    const outsider = signedIn(db);
    const got = [];
    for (const [who, id] of [[t.manager, t.entity], [t.viewer, t.entity], [outsider, t.entity], [t.owner, NOWHERE], [t.owner, 'not-a-uuid']] as const) got.push(await listed(who, id));
    for (const r of got) expect(refusal(r)).toEqual(refused(404, 'not_found'));
    expect(new Set(got.map((r) => r.text)).size, 'byte for byte alike').toBe(1);
    const mine = await listed(t.owner, t.entity);
    expect(mine.status, mine.text).toBe(200);
    expect(mine.body).toHaveLength(1);
  });

  it('R8.2: a send with no fresh stamp is 403 step_up_required and writes nothing; the same owner with a stamp sends [red if: the database refusal is not mapped, or nothing asks for the stamp]', async () => {
    const t = await trio();
    const stale = sessionWithHandle(db, t.owner.id);
    const email = address();
    const before = writes(db);
    expect(refusal(await send(stale, t.entity, { email, role: 'viewer' }))).toEqual(refused(403, 'step_up_required'));
    expect(writes(db)).toEqual(before);
    const r = await send(t.owner, t.entity, { email, role: 'viewer' });
    expect(r.status, r.text).toBe(201);
  });
});

// ============================================================================ the rest of R3
type Trio = Awaited<ReturnType<typeof trio>>;
const offerPath = (entity: string) => `/api/v1/entities/${entity}/offers`;
const offerTo = (who: { handle: string }, entity: string, body: unknown) => api('POST', offerPath(entity), { handle: who.handle, body });
const withdraw = (who: { handle: string }, id: string) => api('DELETE', `/api/v1/invitations/${id}`, { handle: who.handle });
const mine = (who: { handle: string }) => api('GET', '/api/v1/me/offers', { handle: who.handle });
const lookup = (who: { handle: string }, token: unknown, o: Opts = {}) => api('POST', '/api/v1/me/offers/lookup', { handle: who.handle, body: { token }, ...o });
const acceptIt = (who: { handle: string }, id: string, o: Opts = {}) => api('POST', `/api/v1/me/offers/${id}/accept`, { handle: who.handle, body: {}, ...o });
const declineIt = (who: { handle: string }, id: string, o: Opts = {}) => api('POST', `/api/v1/me/offers/${id}/decline`, { handle: who.handle, body: {}, ...o });
/** A session of the same account with no step-up stamp. */
const stale = (who: Person): { handle: string } => sessionWithHandle(db, who.id);
const emailFor = (who: Person) => emailOf(db, who.id);
const roleIn = (entity: string, user: string): string => must(`SELECT role FROM public.membership WHERE entity_id = '${entity}' AND user_id = '${user}'`, db).rows[0]?.[0] ?? '';

/** A send through the API, then armed as the worker would arm it. */
async function sentByApi(t: Trio, to: string, role = 'viewer'): Promise<{ id: string; token: string }> {
  const r = await send(t.owner, t.entity, { email: to, role });
  expect(r.status, r.text).toBe(201);
  return { id: r.body.id, token: arm(db, r.body.id) };
}
async function invitedUser(name = 'Ivy Invitee'): Promise<Person> {
  const u = signedIn(db, { name });
  expect((await api('GET', '/api/v1/entities', { handle: u.handle })).status).toBe(200);
  return u;
}

describe('POST /api/v1/entities/{id}/invitations: the other answers', () => {
  const bad: [string, unknown][] = [
    ['no email', { role: 'viewer' }],
    ['not an address', { email: 'ana', role: 'viewer' }],
    ['255 characters', { email: `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(59)}.t`, role: 'viewer' }],
    ['no role', { email: 'ana@qa.test' }],
    ['an unknown role', { email: 'ana@qa.test', role: 'admin' }],
    ['an extra key', { email: 'ana@qa.test', role: 'viewer', expiresAt: '2099-01-01T00:00:00Z' }],
    ['null', null],
  ];
  it.each(bad)('400 invalid with nothing written: %s [red if: the schema is not strict]', async (_what, body) => {
    const t = await trio();
    const before = writes(db);
    expect(refusal(await send(t.owner, t.entity, body))).toEqual(refused(400, 'invalid'));
    expect(writes(db)).toEqual(before);
    expect((await send(t.owner, t.entity, { email: address(), role: 'viewer' })).status).toBe(201);
  });

  it('SC C6.4, R8.4: an address with an account and one without answer byte for byte alike but for the id, each with one queued mail; at the address cap both answer the same and queue nothing [red if: the answer or the mail differs by account]', async () => {
    const t = await trio();
    const known = await invitedUser();
    const addresses = [emailFor(known), address()];
    const answers = [];
    for (const to of addresses) {
      const r = await send(t.owner, t.entity, { email: to, role: 'viewer' });
      answers.push({ status: r.status, body: r.text.replace(r.body.id, 'ID'), mails: queuedTo(db, to).length });
    }
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]).toMatchObject({ status: 201, mails: 1 });
    await withSetting(db, 'invite_mails_per_address_day', 1, async () => {
      const capped = [];
      for (const to of addresses) {
        const r = await send(t.owner, t.entity, { email: to, role: 'viewer' });
        capped.push({ status: r.status, body: r.text.replace(r.body.id, 'ID'), mails: queuedTo(db, to).length });
      }
      expect(capped[0]).toEqual(capped[1]);
      expect(capped[0]).toEqual(answers[0]);
    });
  });

  it('409 already_member for a seated member\'s address; 409 send_limit at the sender cap; each writes nothing [red if: either database refusal is unmapped]', async () => {
    const t = await trio();
    let before = writes(db);
    expect(refusal(await send(t.owner, t.entity, { email: emailFor(t.viewer).toUpperCase(), role: 'manager' }))).toEqual(refused(409, 'already_member'));
    expect(writes(db)).toEqual(before);
    await withSetting(db, 'invite_sends_per_user_day', 0, async () => {
      before = writes(db);
      expect(refusal(await send(t.owner, t.entity, { email: address(), role: 'viewer' }))).toEqual(refused(409, 'send_limit'));
      expect(writes(db)).toEqual(before);
    });
    expect((await send(t.owner, t.entity, { email: address(), role: 'viewer' })).status).toBe(201);
  });

  it('a manager, a viewer, a non-member, an unknown entity and a malformed id are 404 not_found with nothing written [red if: one of them can send]', async () => {
    const t = await trio();
    const outsider = await invitedUser('Otto Out');
    const before = writes(db);
    for (const [who, entity] of [[t.manager, t.entity], [t.viewer, t.entity], [outsider, t.entity], [t.owner, NOWHERE], [t.owner, 'not-a-uuid']] as const) {
      expect(refusal(await send(who, entity, { email: address(), role: 'viewer' }))).toEqual(refused(404, 'not_found'));
    }
    expect(writes(db)).toEqual(before);
  });

  it('O1: on a two-owner entity an invite and an offer are 409 multi_owner with no row and no mail [red if: the definers rely on the gate trigger]', async () => {
    const t = await trio();
    await raise(db, t.owner.id, t.entity, t.manager.id);
    const fresh = sessionWithHandle(db, t.owner.id, { fresh: true });
    const before = writes(db);
    expect(refusal(await send(fresh, t.entity, { email: address(), role: 'viewer' }))).toEqual(refused(409, 'multi_owner'));
    expect(refusal(await offerTo(fresh, t.entity, { userId: t.viewer.id, role: 'manager' }))).toEqual(refused(409, 'multi_owner'));
    expect(writes(db)).toEqual(before);
    const single = await trio();
    expect((await send(single.owner, single.entity, { email: address(), role: 'viewer' })).status).toBe(201);
  });
});

describe('POST /api/v1/entities/{id}/offers', () => {
  it('201 {id}, listed with offerUserId; the same or a lower role is 409 not_higher; the owner\'s own row and a non-member are 404 [red if: the refusals are unmapped or live only in the page]', async () => {
    const t = await trio();
    const outsider = await invitedUser('Otto Out');
    const before = writes(db);
    expect(refusal(await offerTo(t.owner, t.entity, { userId: t.manager.id, role: 'manager' }))).toEqual(refused(409, 'not_higher'));
    for (const userId of [t.owner.id, outsider.id]) expect(refusal(await offerTo(t.owner, t.entity, { userId, role: 'owner' }))).toEqual(refused(404, 'not_found'));
    expect(refusal(await offerTo(t.manager, t.entity, { userId: t.viewer.id, role: 'manager' }))).toEqual(refused(404, 'not_found'));
    expect(writes(db)).toEqual(before);
    const r = await offerTo(t.owner, t.entity, { userId: t.viewer.id, role: 'manager' });
    expect(r.status, r.text).toBe(201);
    expect(Object.keys(r.body)).toEqual(['id']);
    expect((await listed(t.owner, t.entity)).body.map((x: any) => [x.id, x.offerUserId, x.status])).toEqual([[r.body.id, t.viewer.id, 'sent']]);
  });

  it('400 invalid for viewer, a user id that is not a uuid and an extra key; 403 step_up_required with no stamp; nothing written [red if: viewer can be offered, or the stamp is not asked]', async () => {
    const t = await trio();
    const before = writes(db);
    for (const body of [{ userId: t.viewer.id, role: 'viewer' }, { userId: 'x', role: 'manager' }, { userId: t.viewer.id, role: 'manager', email: 'a@qa.test' }]) {
      expect(refusal(await offerTo(t.owner, t.entity, body)), JSON.stringify(body)).toEqual(refused(400, 'invalid'));
    }
    expect(refusal(await offerTo(stale(t.owner), t.entity, { userId: t.viewer.id, role: 'manager' }))).toEqual(refused(403, 'step_up_required'));
    expect(writes(db)).toEqual(before);
    expect((await offerTo(t.owner, t.entity, { userId: t.viewer.id, role: 'manager' })).status).toBe(201);
  });
});

describe('DELETE /api/v1/invitations/{id}', () => {
  it('a manager, another owner and a malformed id are 404; the owner withdraws with no stamp: 204; again: 404 [red if: withdraw asks a stamp or any member may do it]', async () => {
    const t = await trio();
    const other = await trio();
    const s = await sentByApi(t, address());
    const before = writes(db);
    for (const [who, id] of [[t.manager, s.id], [other.owner, s.id], [t.owner, NOWHERE], [t.owner, 'not-a-uuid']] as const) expect(refusal(await withdraw(who, id))).toEqual(refused(404, 'not_found'));
    expect(writes(db)).toEqual(before);
    const r = await withdraw(stale(t.owner), s.id);
    expect([r.status, r.text], r.text).toEqual([204, '']);
    expect(refusal(await withdraw(t.owner, s.id))).toEqual(refused(404, 'not_found'));
    expect((await listed(t.owner, t.entity)).body).toEqual([]);
  });
});

describe('GET /api/v1/me/offers', () => {
  it('SC C6.5: the invitee gets exactly the MyOffer fields; the owner and a stranger get []; no address and no token in the body [red if: a field is added or missing, or another account sees the row]', async () => {
    const t = await trio();
    const u = await invitedUser();
    const s = await sentByApi(t, emailFor(u), 'manager');
    const r = await mine(u);
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body).toHaveLength(1);
    expect(Object.keys(r.body[0]).sort()).toEqual(['currentRole', 'entityId', 'entityName', 'expiresAt', 'id', 'inviterName', 'role', 'waiting']);
    expect(r.body[0]).toMatchObject({ id: s.id, entityId: t.entity, entityName: 'The Trio Trust', inviterName: 'Olive Owner', role: 'manager', currentRole: null, waiting: false });
    expect(r.text).not.toContain('@');
    expect(r.text).not.toContain(s.token);
    for (const who of [t.owner, await invitedUser('Sam Stranger')]) expect((await mine(who)).body).toEqual([]);
  });
});

describe('POST /api/v1/me/offers/lookup', () => {
  it('the invited account: {id}; after Accept: {joinedEntity}; no-store; the token is not echoed [red if: a field is added]', async () => {
    const t = await trio();
    const u = await invitedUser();
    const s = await sentByApi(t, emailFor(u));
    const r = await lookup(u, s.token);
    expect([r.status, r.body], r.text).toEqual([200, { id: s.id }]);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect((await acceptIt(u, s.id)).status).toBe(200);
    expect((await lookup(u, s.token)).body).toEqual({ joinedEntity: t.entity });
  });

  it('SC 7.14, R8.10: wrong account, expired, withdrawn, replaced, declined, cancelled at 1 -> 2, used by another account and unknown all answer one 404 body, byte for byte [red if: one dead case has its own status or text]', async () => {
    must(`UPDATE app.instance_setting SET value = 100 WHERE key = 'invite_mails_per_address_day'`, db); // this case mails one account more than three times
    const t = await trio();
    const u = await invitedUser();
    const dead: [string, () => Promise<string>][] = [
      ['wrong account', async () => (await sentByApi(t, address())).token],
      ['expired', async () => { const s = await sentByApi(t, emailFor(u)); expire(db, s.id); return s.token; }],
      ['withdrawn', async () => { const s = await sentByApi(t, emailFor(u)); expect((await withdraw(t.owner, s.id)).status).toBe(204); return s.token; }],
      ['replaced', async () => { const s = await sentByApi(t, emailFor(u)); await sentByApi(t, emailFor(u)); return s.token; }],
      ['declined', async () => { const s = await sentByApi(t, emailFor(u)); expect((await declineIt(u, s.id)).status).toBe(204); return s.token; }],
      ['used by another account', async () => { const s = await sentByApi(t, emailFor(u)); claimAsSuper(db, s.id, signedIn(db).id); return s.token; }],
      ['cancelled', async () => {
        const other = await trio();
        const s = await sentByApi(other, emailFor(u));
        await raise(db, other.owner.id, other.entity, other.manager.id);
        return s.token;
      }],
      ['unknown', async () => newToken()],
      // POLY-134 B8: the two ways a link holder can edit a live token's last character. One still decodes to 32 bytes (another token, no row);
      // one is not canonical base64url and is refused before any hashing, a branch of its own in the route that must answer the same 404.
      ['a live token with another canonical last character', async () => { const s = await sentByApi(t, address()); return withLastChar(s.token, 4); }],
      ['a live token with a non-canonical last character', async () => { const s = await sentByApi(t, address()); return withLastChar(s.token, 1); }],
    ];
    const seen = new Set<string>();
    for (const [what, make] of dead) {
      const token = await make();
      // each from its own session address, so this test does not meet the per-account limit
      const r = await lookup(sessionWithHandle(db, u.id, { fresh: true }), token);
      expect(refusal(r), what).toEqual(refused(404, 'not_found'));
      seen.add(JSON.stringify([r.status, r.text, [...r.headers]]));
    }
    expect(seen.size, [...seen].join('\n')).toBe(1);
    must(`UPDATE app.instance_setting SET value = 3 WHERE key = 'invite_mails_per_address_day'`, db);
  });

  it('400 invalid for a token that is not 43 base64url characters, and for an extra key [red if: the shape is unchecked]', async () => {
    const u = await invitedUser();
    for (const token of ['', 'short', 'a'.repeat(44), `${'a'.repeat(42)}!`, 7]) expect(refusal(await lookup(u, token)), String(token)).toEqual(refused(400, 'invalid'));
    expect(refusal(await api('POST', '/api/v1/me/offers/lookup', { handle: u.handle, body: { token: newToken(), id: NOWHERE } }))).toEqual(refused(400, 'invalid'));
  });
});

describe('POST /api/v1/me/offers/{id}/accept and /decline', () => {
  it('an enrolled invitee with a stamp: 200 {result: joined, entityId}; an offer: raised [red if: the result or the entity is wrong]', async () => {
    const t = await trio();
    const u = await invitedUser();
    const s = await sentByApi(t, emailFor(u), 'manager');
    const r = await acceptIt(u, s.id);
    expect([r.status, r.body], r.text).toEqual([200, { result: 'joined', entityId: t.entity }]);
    expect(roleIn(t.entity, u.id)).toBe('manager');
    const o = await offerTo(t.owner, t.entity, { userId: t.viewer.id, role: 'manager' });
    arm(db, o.body.id);
    expect((await acceptIt(t.viewer, o.body.id)).body).toEqual({ result: 'raised', entityId: t.entity });
  });

  it('SC 7.4, R8.2: with no stamp, 403 step_up_required and nothing written; with one, 200 [red if: Accept does not ask]', async () => {
    const t = await trio();
    const u = await invitedUser();
    const s = await sentByApi(t, emailFor(u));
    const before = writes(db);
    expect(refusal(await acceptIt(stale(u), s.id))).toEqual(refused(403, 'step_up_required'));
    expect(writes(db)).toEqual(before);
    expect((await acceptIt(u, s.id)).status).toBe(200);
  });

  it('an unenrolled invitee: 200 setup, consent recorded, no membership [red if: an unenrolled account is seated or refused]', async () => {
    const t = await trio();
    const u = signedIn(db, { enrolled: false });
    expect((await api('GET', '/api/v1/entities', { handle: u.handle })).status).toBe(200);
    const s = await sentByApi(t, emailFor(u));
    const r = await acceptIt(stale(u), s.id);
    expect([r.status, r.body], r.text).toEqual([200, { result: 'setup', entityId: t.entity }]);
    expect(roleIn(t.entity, u.id)).toBe('');
    expect((await mine(u)).body.map((x: any) => x.waiting)).toEqual([true]);
  });

  it('SC 7.5, C6.3, R8.7: another account with the right id, a withdrawn id, an unknown and a malformed id answer one 404 body, with nothing written, for Accept and for Decline [red if: the id alone binds, or a stale press says why]', async () => {
    const t = await trio();
    const u = await invitedUser();
    const thief = await invitedUser('Theo Thief');
    await sentByApi(t, emailFor(thief));
    const s = await sentByApi(t, emailFor(u));
    const gone = await sentByApi(t, address());
    expect((await withdraw(t.owner, gone.id)).status).toBe(204);
    const before = writes(db);
    const seen = new Set<string>();
    for (const [who, id] of [[thief, s.id], [t.owner, s.id], [u, gone.id], [u, NOWHERE], [u, 'not-a-uuid']] as const) {
      for (const act of [acceptIt, declineIt]) {
        const r = await act(who, id);
        expect(refusal(r), `${act.name} ${id}`).toEqual(refused(404, 'not_found'));
        seen.add(r.text);
      }
    }
    expect(writes(db)).toEqual(before);
    expect(seen.size).toBe(1);
    expect((await acceptIt(u, s.id)).status).toBe(200);
  });

  it('SC 7.18, C22: Decline asks no stamp: 204, and the row cannot then be accepted [red if: Decline asks a step-up]', async () => {
    const t = await trio();
    const u = await invitedUser();
    const s = await sentByApi(t, emailFor(u));
    const r = await declineIt(stale(u), s.id);
    expect([r.status, r.text], r.text).toEqual([204, '']);
    expect(refusal(await acceptIt(u, s.id))).toEqual(refused(404, 'not_found'));
    expect((await listed(t.owner, t.entity)).body.map((x: any) => x.status)).toEqual(['declined']);
  });

  it('400 invalid for a body that is not {} [red if: the body is not strict]', async () => {
    const t = await trio();
    const u = await invitedUser();
    const s = await sentByApi(t, emailFor(u));
    const before = writes(db);
    for (const act of [acceptIt, declineIt]) expect(refusal(await act(u, s.id, { body: { role: 'owner' } }))).toEqual(refused(400, 'invalid'));
    expect(writes(db)).toEqual(before);
  });
});

describe('PATCH and DELETE members: the offer they withdraw (R3, SC C2.6)', () => {
  const member = (t: Trio, user: string) => `/api/v1/entities/${t.entity}/members/${user}`;
  it('PATCH answers withdrawnOffer: the open offer\'s role, or null; the offer is gone [red if: the role is read after the trigger withdrew it]', async () => {
    const t = await trio();
    expect((await offerTo(t.owner, t.entity, { userId: t.manager.id, role: 'owner' })).status).toBe(201);
    const r = await api('PATCH', member(t, t.manager.id), { handle: t.owner.handle, body: { role: 'viewer' } });
    expect([r.status, r.body.withdrawnOffer, r.body.role], r.text).toEqual([200, 'owner', 'viewer']);
    expect((await listed(t.owner, t.entity)).body).toEqual([]);
    seatAgain(t.entity, t.manager.id);
    const again = await api('PATCH', member(t, t.manager.id), { handle: t.owner.handle, body: { role: 'viewer' } });
    expect([again.status, again.body.withdrawnOffer], again.text).toEqual([200, null]);
  });
  const seatAgain = (entity: string, user: string) => {
    // superuser: poly_app cannot raise; this puts the manager back so a second lowering has something to lower
    must(`UPDATE public.membership SET role = 'manager' WHERE entity_id = '${entity}' AND user_id = '${user}'`, db);
  };

  it('DELETE answers 200 {withdrawnOffer}: the waiting offer\'s role, or null [red if: DELETE stays 204, or misses a consented offer]', async () => {
    const t = await trio();
    expect((await offerTo(t.owner, t.entity, { userId: t.viewer.id, role: 'manager' })).status).toBe(201);
    const r = await api('DELETE', member(t, t.viewer.id), { handle: t.owner.handle });
    expect([r.status, r.body], r.text).toEqual([200, { withdrawnOffer: 'manager' }]);
    const n = await api('DELETE', member(t, t.manager.id), { handle: t.owner.handle });
    expect([n.status, n.body], n.text).toEqual([200, { withdrawnOffer: null }]);
  });
});

describe('GET /api/v1/me/notices and POST /api/v1/me/notices/read (A1)', () => {
  // POLY-303: the fixture's own seats are told to the trio as well; these tests read the inviter's notices.
  const SEAT = ['member_joined', 'member_role_changed', 'member_removed', 'access_ended'];
  const notices = async (who: Person) => {
    const r = await api('GET', '/api/v1/me/notices', { handle: who.handle });
    return Array.isArray(r.body) ? { ...r, status: r.status, headers: r.headers, text: r.text, body: r.body.filter((n: { kind: string }) => !SEAT.includes(n.kind)) } : r;
  };
  const markRead = (who: Person, body: unknown) => api('POST', '/api/v1/me/notices/read', { handle: who.handle, body });
  const readAt = (id: string) => must(`SELECT coalesce(read_at::text, '') FROM public.notification WHERE id = '${id}'`, db).rows[0]![0]!;
  async function withNotice() {
    const t = await trio();
    const u = await invitedUser();
    const s = await sentByApi(t, emailFor(u));
    expect((await declineIt(u, s.id)).status).toBe(204);
    return { ...t, invitee: u };
  }

  it('the inviter gets exactly the Notice fields, unread; a manager and the invitee get [] [red if: a field is added or missing, or another account sees it]', async () => {
    const t = await withNotice();
    const r = await notices(t.owner);
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body).toHaveLength(1);
    expect(Object.keys(r.body[0]).sort()).toEqual(['createdAt', 'entityId', 'entityName', 'fromRole', 'id', 'kind', 'read', 'role', 'since', 'subject']); // fromRole: POLY-305, null on these lines; since: POLY-193, null on these lines
    expect(r.body[0]).toMatchObject({ kind: 'declined', entityId: t.entity, entityName: 'The Trio Trust', subject: emailFor(t.invitee), role: 'viewer', read: false });
    for (const who of [t.manager, t.invitee]) expect((await notices(who)).body).toEqual([]);
  });

  it('read: another user\'s id changes nothing and answers 204; the owner\'s own marks it read [red if: read is not scoped to the recipient]', async () => {
    const t = await withNotice();
    const id = (await notices(t.owner)).body[0].id as string;
    expect((await markRead(t.manager, { ids: [id] })).status).toBe(204);
    expect(readAt(id)).toBe('');
    expect((await markRead(t.owner, { ids: [id] })).status).toBe(204);
    expect(readAt(id)).not.toBe('');
    expect((await notices(t.owner)).body[0].read).toBe(true);
  });

  it('400 invalid for no id, 21 ids, an id that is not a uuid and an extra key; 20 pass [red if: the body is unbounded]', async () => {
    const t = await trio();
    for (const body of [{ ids: [] }, { ids: Array(21).fill(NOWHERE) }, { ids: ['x'] }, { ids: [NOWHERE], all: true }, {}]) {
      expect(refusal(await markRead(t.owner, body)), JSON.stringify(body).slice(0, 80)).toEqual(refused(400, 'invalid'));
    }
    expect((await markRead(t.owner, { ids: Array(20).fill(NOWHERE) })).status).toBe(204);
  });
});

describe('rate limits (R3, C26, O6)', () => {
  // Fixed one-minute windows on the real clock: a burst that could straddle two waits for the next one. The window's reset is the
  // limiter's own unit test (rate-limit.test.ts, which injects its clock).
  const atWindowStart = async () => {
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((r) => setTimeout(r, left + 200));
  };
  const from = (address_: string): Opts => ({ headers: { 'x-forwarded-for': address_ } });
  const TOO_MANY = refused(429, 'too_many');
  const lookups = async (who: Person[], n: number, address_: (i: number) => string): Promise<number[]> => {
    const got: number[] = [];
    for (let i = 0; i < n; i++) got.push((await lookup(who[i % who.length]!, newToken(), from(address_(i)))).status);
    return got;
  };

  type Act = (who: { handle: string }, t: Trio) => Promise<Answer>;
  const acts: [string, Act][] = [
    ['send', (who, t) => send(who, t.entity, { email: 'x@qa.test', role: 'viewer' })],
    ['Accept', (who) => acceptIt(who, NOWHERE)],
    ['Decline', (who) => declineIt(who, NOWHERE)],
    ['lookup', (who) => lookup(who, newToken())],
  ];
  it.each(acts)('%s: ten a minute per account, then 429 too_many before any step-up or target answer, on another session of the account too [red if: this route has no per-account limit]', async (_what, act) => {
    await atWindowStart();
    const t = await trio();
    const sessions = [stale(t.owner), stale(t.owner)];
    const before = writes(db);
    for (let i = 0; i < 10; i++) expect((await act(sessions[i % 2]!, t)).status, `request ${i + 1}`).not.toBe(429);
    expect(refusal(await act(sessions[0]!, t))).toEqual(TOO_MANY);
    expect(refusal(await act(stale(t.owner), t))).toEqual(TOO_MANY);
    expect(writes(db)).toEqual(before);
  });

  it('a bad body is 400 before the limit is asked [red if: the order is not body, then limit]', async () => {
    await atWindowStart();
    const u = await invitedUser();
    for (let i = 0; i < 10; i++) await lookup(u, newToken());
    expect(refusal(await lookup(u, newToken()))).toEqual(TOO_MANY);
    expect(refusal(await lookup(u, 'short'))).toEqual(refused(400, 'invalid'));
  });

  it('thirty a minute per client address across accounts, then 429; another address passes [red if: there is no per-address limit]', async () => {
    await atWindowStart();
    const people = [signedIn(db), signedIn(db), signedIn(db), signedIn(db)];
    expect((await lookups(people, 30, () => '203.0.113.50')).filter((s) => s === 429)).toEqual([]);
    expect(refusal(await lookup(people[2]!, newToken(), from('203.0.113.50')))).toEqual(TOO_MANY);
    expect((await lookup(people[2]!, newToken(), from('203.0.113.51'))).status).toBe(404);
  });

  // Ruling R3 as re-issued (O6, form B): a header that is not exactly one address resolves to nothing, and such requests are counted
  // per account only, never in a shared bucket.
  it('O6: a spoofed leading x-forwarded-for value is never the key: requests naming a victim\'s address first leave the victim\'s bucket empty [red if: the limiter reads the leftmost value itself]', async () => {
    await atWindowStart();
    const people = [signedIn(db), signedIn(db), signedIn(db), signedIn(db)];
    expect((await lookups(people, 31, () => '203.0.113.88, 198.18.0.1')).filter((s) => s === 429)).toEqual([]);
    const victim = signedIn(db);
    expect((await lookup(victim, newToken(), from('203.0.113.88'))).status).toBe(404);
  });

  it('R8.20: requests whose address does not resolve share no address bucket (31 across four accounts pass), and each account still stops at ten [red if: unresolved requests are one shared bucket, or are not counted at all]', async () => {
    await atWindowStart();
    const people = [signedIn(db), signedIn(db), signedIn(db), signedIn(db)];
    expect((await lookups(people, 31, (i) => (i % 2 ? 'garbage' : `198.18.${i}.1, 203.0.113.77`))).filter((s) => s === 429)).toEqual([]);
    const one = signedIn(db);
    expect((await lookups([one], 10, () => 'garbage')).filter((s) => s === 429)).toEqual([]);
    expect(refusal(await lookup(one, newToken(), from('garbage')))).toEqual(TOO_MANY);
  });

  it('O6: addresses in one IPv6 /64 share one bucket; another /64 does not [red if: the address is not passed through the auth service\'s resolver]', async () => {
    await atWindowStart();
    const people = [signedIn(db), signedIn(db), signedIn(db), signedIn(db)];
    const got = await lookups(people, 31, (i) => `2001:db8:aaaa:1::${(i + 1).toString(16)}`);
    expect(got[30]).toBe(429);
    expect((await lookup(people[0]!, newToken(), from('2001:db8:aaaa:2::1'))).status).toBe(404);
  });
});

describe('/invitation: the page load reads no token (SC 7.13, O3, R8.15)', () => {
  /** The real hooks, then the page's own load, with every SQL statement sent by any pg client counted. */
  async function page(token: string | null, handle?: string): Promise<{ data: unknown; headers: Headers; status: number; queries: string[] }> {
    const queries: string[] = [];
    const real = pgmod.Client.prototype.query;
    const spy = vi.spyOn(pgmod.Client.prototype, 'query').mockImplementation(function (this: unknown, ...a: any[]) {
      queries.push(String(a[0]?.text ?? a[0]));
      return (real as any).apply(this, a);
    } as never);
    let data: unknown;
    const url = new URL(`/invitation${token === null ? '' : `?token=${token}`}`, ORIGIN);
    const set: Record<string, string> = {};
    const event: any = {
      url, request: new Request(url, { headers: handle ? { cookie: `${HANDLE_COOKIE}=${handle}` } : {} }), params: {}, route: { id: '/invitation' }, locals: {},
      cookies: { get: (n: string) => (n === HANDLE_COOKIE ? handle : undefined), set: () => {}, delete: () => {} },
      getClientAddress: () => '127.0.0.1', isDataRequest: false, setHeaders: (h: Record<string, string>) => Object.assign(set, h),
      depends: () => {}, parent: async () => ({}), untrack: <T>(fn: () => T) => fn(),
    };
    try {
      const { handle: hook } = await import('../../apps/web/src/hooks.server.ts');
      const res: Response = await (hook as any)({ event, resolve: async () => {
        const mod: any = await import('../../apps/web/src/routes/invitation/+page.server.ts');
        data = await mod.load(event);
        return new Response('<html></html>', { headers: { 'content-type': 'text/html', ...set } });
      } });
      return { data, headers: res.headers, status: res.status, queries };
    } finally { spy.mockRestore(); }
  }

  it('signed out, a live, a dead and a garbled token give the same data and headers, send no SQL at all, and the token is nowhere in them; no-store and no-referrer [red if: the page resolves the token signed out]', async () => {
    const t = await trio();
    const live = await sentByApi(t, address());
    const dead = await sentByApi(t, address());
    expect((await withdraw(t.owner, dead.id)).status).toBe(204);
    const seen = [];
    for (const token of [live.token, dead.token, 'garbled', null]) {
      const r = await page(token);
      expect(r.status).toBe(200);
      expect(r.queries, String(token)).toEqual([]);
      expect([r.headers.get('cache-control'), r.headers.get('referrer-policy')]).toEqual(['no-store', 'no-referrer']);
      if (token) expect(JSON.stringify(r.data)).not.toContain(token);
      seen.push(JSON.stringify([r.data, [...r.headers]]));
    }
    expect(new Set(seen).size, seen.join('\n')).toBe(1);
  });

  it('signed out with a dead handle cookie it renders signed out and clears the cookie [red if: /invitation redirects to sign-in]', async () => {
    const r = await page(newToken(), 'a'.repeat(43));
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie') ?? '').toMatch(new RegExp(`${HANDLE_COOKIE}=;`));
  });

  it('O3: signed in, ?token=<live> answers exactly as ?token=<garbled> and as no token: the load names only the newest open offer [red if: the load looks the token up]', async () => {
    const t = await trio();
    const u = await invitedUser();
    const older = await sentByApi(t, emailFor(u));
    const other = await trio();
    const newest = await sentByApi(other, emailFor(u));
    const got = [];
    for (const token of [older.token, 'garbled', null]) {
      const r = await page(token, u.handle);
      expect(r.status).toBe(200);
      got.push(r.data);
      if (token) expect(JSON.stringify(r.data)).not.toContain(token);
      expect(r.queries.filter((q) => q.includes('my_offer_by_token'))).toEqual([]);
    }
    expect(got[1]).toEqual(got[0]);
    expect(got[2]).toEqual(got[0]);
    expect(JSON.stringify(got[0])).toContain(newest.id);
    expect(JSON.stringify(got[0])).not.toContain(older.id);
  });
});
