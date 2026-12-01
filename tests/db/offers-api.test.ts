// POLY-174 (ruling process/cairn/reviews/POLY-174/ruling.md R3, R8): the offer routes on a real database, through the real hooks
// (helpers/web-api.ts). Every refusal asserts its status AND its code, and has a positive case. Titles end [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { sessionWithHandle } from './helpers/handle';
import { must } from './helpers/sql';
import { api, connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import { address, queuedTo, writes } from './helpers/offers';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

type Person = ReturnType<typeof signedIn>;
const NOWHERE = '00000000-0000-4000-8000-00000000dead';
const invitationsPath = (entity: string) => `/api/v1/entities/${entity}/invitations`;
const send = (who: { handle: string }, entity: string, body: unknown) => api('POST', invitationsPath(entity), { handle: who.handle, body });
const listed = (who: Person, entity: string) => api('GET', invitationsPath(entity), { handle: who.handle });

const create = async (owner: Person, name: string): Promise<string> => {
  const made = await api('POST', '/api/v1/entities', { handle: owner.handle, body: { name, type: 'trust', taxClassification: 'trust_grantor' } });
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
