// POLY-129 Part 1 (ruling process/cairn/reviews/POLY-129/ruling.md §R2, §R3, §R6; seceng-conditions.md S1, S7-S11): the /api/v1
// entity routes on a real database, through the real hooks (helpers/web-api.ts). Every refusal asserts its status AND its code, and
// has a positive case. Titles end [red if: <mutation>].
// The ruling names no code for the 415 and the foreign-Origin 403; UNSUPPORTED and CROSS_ORIGIN below are the build's (hooks.server.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { FOUNDER_MSG, raise, stage } from './helpers/founder';
import { hashHex, sessionWithHandle } from './helpers/handle';
import { RLS, enrolAgain, expectRefusal, operatorReset, rowsAs, tryAs } from './helpers/locked';
import { must } from './helpers/sql';
import { ORIGIN, api, connect, disconnect, refusal, refused, signedIn, type Method, type Opts } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const CREATABLE: [type: string, tax: string][] = [
  ['person', 'individual'],
  ['trust', 'trust_grantor'], ['trust', 'trust_non_grantor'],
  ['business', 'business_pass_through'], ['business', 'business_c_corp'],
  ['household', 'parent_joint_filers'], ['household', 'parent_pass_through'],
  ['holding', 'parent_pass_through'],
];

const create = (handle: string, name: unknown, type = 'trust', taxClassification = 'trust_grantor') =>
  api('POST', '/api/v1/entities', { handle, body: { name, type, taxClassification } });
const list = async (handle: string): Promise<any[]> => {
  const r = await api('GET', '/api/v1/entities', { handle });
  expect(r.status, r.text).toBe(200);
  return r.body as any[];
};
const entityRow = (id: string) => {
  const r = must(`SELECT e.name, t.system_key, e.tax_classification, coalesce(e.self_user_id::text, ''), coalesce(e.founding_owner_user_id::text, '') FROM public.entity e JOIN public.entity_type t ON t.id = e.type_id WHERE e.id = '${id}'`, db).rows[0]!;
  return { name: r[0], type: r[1], tax: r[2], self: r[3], founder: r[4] };
};
const memberships = (id: string) => must(`SELECT user_id, role FROM public.membership WHERE entity_id = '${id}'`, db).rows;
const totals = () => must('SELECT (SELECT count(*) FROM public.entity), (SELECT count(*) FROM public.membership)', db).rows[0];

describe('GET /api/v1/entities', () => {
  it('a first request answers the own Person alone, with every field of EntitySummary, never storable [red if: a field is missing or added, or no-store is dropped]', async () => {
    const u = signedIn(db, { name: 'Alex Kim' });
    const r = await api('GET', '/api/v1/entities', { handle: u.handle });
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('content-type')).toContain('application/json');
    const own = must(`SELECT id FROM public.entity WHERE self_user_id = '${u.id}'`, db).rows[0]![0];
    expect(r.body).toEqual([{ id: own, name: 'Alex Kim', type: 'person', taxClassification: 'individual', role: 'owner', founder: true, ownPerson: true, ownerCount: 1 }]);
  });

  it('the own Person is first, the rest are by name, and another user\'s entity is absent [red if: the order is by name alone, or the list is not scoped to the caller\'s memberships]', async () => {
    const u = signedIn(db, { name: 'Zed' });
    const other = signedIn(db);
    await list(u.handle);
    for (const n of ['Mango', 'Apple']) expect((await create(u.handle, n)).status).toBe(201);
    const theirs = await create(other.handle, 'Other Trust');
    expect(theirs.status, theirs.text).toBe(201);
    const got = await list(u.handle);
    expect(got.map((e) => [e.name, e.ownPerson])).toEqual([['Zed', true], ['Apple', false], ['Mango', false]]);
    expect(got.map((e) => e.id)).not.toContain(theirs.body.id);
  });
});

describe('POST /api/v1/entities', () => {
  it.each(CREATABLE)('an enrolled user creates a %s (%s): 201 {id}, owner and founder, no self_user_id, and it is listed [red if: the type or classification is not stored, the creator is not seated owner and founder, or self_user_id is set]', async (type, tax) => {
    const u = signedIn(db);
    await list(u.handle);
    const r = await create(u.handle, `New ${type} ${tax}`, type, tax);
    expect(r.status, r.text).toBe(201);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(r.body)).toEqual(['id']);
    expect(entityRow(r.body.id)).toEqual({ name: `New ${type} ${tax}`, type, tax, self: '', founder: u.id });
    expect(memberships(r.body.id)).toEqual([[u.id, 'owner']]);
    const got = await list(u.handle);
    expect(got.find((e) => e.id === r.body.id)).toEqual({ id: r.body.id, name: `New ${type} ${tax}`, type, taxClassification: tax, role: 'owner', founder: true, ownPerson: false, ownerCount: 1 });
    expect(got.filter((e) => e.ownPerson), 'the sign-up Person stays the only own Person').toHaveLength(1);
    expect(must(`SELECT count(*) FROM public.entity WHERE self_user_id = '${u.id}'`, db).rows[0]![0]).toBe('1');
  });

  it('the name is trimmed, and 80 characters is accepted [red if: the name is stored untrimmed, or the limit is below 80]', async () => {
    const u = signedIn(db);
    const r = await create(u.handle, '  Spaced Name  ');
    expect(r.status, r.text).toBe(201);
    expect(entityRow(r.body.id).name).toBe('Spaced Name');
    const long = await create(u.handle, 'x'.repeat(80));
    expect(long.status, long.text).toBe(201);
    expect(entityRow(long.body.id).name).toBe('x'.repeat(80));
  });

  const bad: [string, unknown][] = [
    ['no name', { type: 'trust', taxClassification: 'trust_grantor' }],
    ['an empty name', { name: '', type: 'trust', taxClassification: 'trust_grantor' }],
    ['a name of spaces', { name: '   ', type: 'trust', taxClassification: 'trust_grantor' }],
    ['a name of 81 characters', { name: 'x'.repeat(81), type: 'trust', taxClassification: 'trust_grantor' }],
    ['a name with a line break', { name: 'a\nb', type: 'trust', taxClassification: 'trust_grantor' }],
    ['a name with a NUL', { name: 'a\u0000b', type: 'trust', taxClassification: 'trust_grantor' }],
    ['a name that is a number', { name: 5, type: 'trust', taxClassification: 'trust_grantor' }],
    ['an unknown type', { name: 'T', type: 'club', taxClassification: 'trust_grantor' }],
    ['no tax classification', { name: 'T', type: 'trust' }],
    ['a classification of another type', { name: 'T', type: 'trust', taxClassification: 'individual' }],
    ['a household classification on a holding', { name: 'T', type: 'holding', taxClassification: 'parent_joint_filers' }],
    ['a business classification on a person', { name: 'T', type: 'person', taxClassification: 'business_c_corp' }],
    ['an extra key', { name: 'T', type: 'trust', taxClassification: 'trust_grantor', id: '00000000-0000-4000-8000-000000000001' }],
    ['self_user_id', { name: 'T', type: 'person', taxClassification: 'individual', self_user_id: '00000000-0000-4000-8000-000000000001' }],
    ['selfUserId (S11)', { name: 'T', type: 'person', taxClassification: 'individual', selfUserId: '00000000-0000-4000-8000-000000000001' }],
    ['an array', [{ name: 'T', type: 'trust', taxClassification: 'trust_grantor' }]],
    ['null', null],
  ];
  it.each(bad)('400 invalid and nothing written: %s [red if: the schema is not strict or the check is missing]', async (_what, body) => {
    const u = signedIn(db);
    await list(u.handle);
    const before = totals();
    expect(refusal(await api('POST', '/api/v1/entities', { handle: u.handle, body }))).toEqual(refused(400, 'invalid'));
    expect(totals()).toEqual(before);
    expect((await create(u.handle, 'Positive case')).status).toBe(201);
  });

  // seceng security-review L1: a stored name is shown to other members, so it may carry no bidirectional control.
  const BIDI_CONTROLS = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069].map((n) => [n.toString(16).toUpperCase(), String.fromCodePoint(n)]);
  it.each(BIDI_CONTROLS)('L1: a name containing U+%s answers 400 invalid and writes nothing [red if: the name schema refuses only the control characters of [[:cntrl:]]]', async (_hex, mark) => {
    const u = signedIn(db);
    await list(u.handle);
    const before = totals();
    for (const name of [`Family ${mark}tsurT`, `${mark}Family`, `Family${mark}`]) expect(refusal(await create(u.handle, name)), JSON.stringify(name)).toEqual(refused(400, 'invalid'));
    expect(totals()).toEqual(before);
  });

  it('L1 positive: plain non-ASCII names are created and stored as typed [red if: the bidi refusal also refuses ordinary letters, right-to-left script included]', async () => {
    const u = signedIn(db);
    await list(u.handle);
    for (const name of ['Família Müller', 'משפחה', '東京 Trust']) {
      const r = await create(u.handle, name);
      expect(r.status, `${name}: ${r.text}`).toBe(201);
      expect(entityRow(r.body.id).name).toBe(name);
    }
  });

  it('malformed JSON answers 400 invalid, not a 500 [red if: the parse error is not caught]', async () => {
    const u = signedIn(db);
    await list(u.handle);
    const before = totals();
    expect(refusal(await api('POST', '/api/v1/entities', { handle: u.handle, raw: '{"name":' }))).toEqual(refused(400, 'invalid'));
    expect(totals()).toEqual(before);
  });

  it('409 name_taken: the caller\'s own entity, whatever the case and outer spaces, their own Person included; a different name is created [red if: the check compares exactly, or skips the own Person]', async () => {
    const u = signedIn(db, { name: 'Alex Own' });
    await list(u.handle);
    expect((await create(u.handle, 'Family Trust')).status).toBe(201);
    const before = totals();
    for (const name of ['Family Trust', 'family trust', '  FAMILY TRUST ', 'alex own']) {
      expect(refusal(await create(u.handle, name, 'business', 'business_c_corp')), name).toEqual(refused(409, 'name_taken'));
    }
    expect(totals()).toEqual(before);
    expect((await create(u.handle, 'Family Trust 2')).status).toBe(201);
  });

  it('409 name_taken for a name the caller holds only as a viewer [red if: the check reads only entities the caller owns]', async () => {
    const owner = signedIn(db);
    const viewer = signedIn(db);
    await list(viewer.handle);
    const made = await create(owner.handle, 'Seen By Viewer');
    expect(made.status, made.text).toBe(201);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${made.body.id}', '${viewer.id}', 'viewer')`, db);
    expect(refusal(await create(viewer.handle, 'seen by viewer'))).toEqual(refused(409, 'name_taken'));
  });

  it('S9: a name another user\'s entity has creates normally [red if: the check reads entities the caller is not a member of]', async () => {
    const a = signedIn(db);
    const b = signedIn(db);
    expect((await create(a.handle, 'Shared Words')).status).toBe(201);
    const r = await create(b.handle, 'Shared Words');
    expect(r.status, r.text).toBe(201);
    expect(memberships(r.body.id)).toEqual([[b.id, 'owner']]);
  });

  it.each(CREATABLE)('403 second_step_required with nothing written for an unenrolled creator of a %s (%s) (S10); the same user, enrolled, creates it [red if: the database refusal is not mapped, or a type is exempt]', async (type, tax) => {
    const u = signedIn(db, { enrolled: false });
    await list(u.handle);
    const before = totals();
    expect(refusal(await create(u.handle, 'Needs MFA', type, tax))).toEqual(refused(403, 'second_step_required'));
    expect(totals()).toEqual(before);
    must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${u.id}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${u.id}'; COMMIT;`, db);
    const r = await create(u.handle, 'Needs MFA', type, tax);
    expect(r.status, r.text).toBe(201);
    expect(entityRow(r.body.id).self).toBe('');
    expect(memberships(r.body.id)).toEqual([[u.id, 'owner']]);
  });

  it('S11 pin: a second entity carrying the caller\'s self_user_id is refused by the unique constraint [red if: entity_self_user_id_unique is dropped]', async () => {
    const u = signedIn(db);
    await list(u.handle);
    const got = await stage(db, { role: 'poly_app', user: u.id }, (q) =>
      q(`INSERT INTO public.entity (type_id, name, tax_classification, self_user_id) SELECT id, 'Second self', 'individual', $1 FROM public.entity_type WHERE system_key = 'person'`, [u.id]));
    expect({ at: got.at, code: got.refusal?.code, constraint: got.refusal?.constraint }).toEqual({ at: 'statement', code: '23505', constraint: 'entity_self_user_id_unique' });
  });
});

// ============================================================================ members, lower, remove
type Person = ReturnType<typeof signedIn>;
const NOWHERE = '00000000-0000-4000-8000-00000000dead';
const membersPath = (entity: string) => `/api/v1/entities/${entity}/members`;
const memberPath = (entity: string, user: string) => `${membersPath(entity)}/${user}`;
const getMembers = (who: Person, entity: string) => api('GET', membersPath(entity), { handle: who.handle });
const patch = (who: Person, entity: string, user: string, body: unknown) => api('PATCH', memberPath(entity, user), { handle: who.handle, body });
const remove = (who: Person, entity: string, user: string) => api('DELETE', memberPath(entity, user), { handle: who.handle });
const roleIn = (entity: string, user: string): string => must(`SELECT role FROM public.membership WHERE entity_id = '${entity}' AND user_id = '${user}'`, db).rows[0]?.[0] ?? '';
const roster = (entity: string) => must(`SELECT user_id, role FROM public.membership WHERE entity_id = '${entity}' ORDER BY user_id`, db).rows;
const seatRow = (entity: string, user: string, role: 'viewer' | 'manager') => must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${user}', '${role}')`, db);
const ownPersonOf = async (who: Person): Promise<string> => (await list(who.handle)).find((e) => e.ownPerson).id;
const enrolNow = (id: string) => must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${id}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${id}'; COMMIT;`, db);

/** An entity created through the API by an enrolled owner, with a manager and a viewer seated (superuser: Part 1 has no invite). */
async function trio() {
  const owner = signedIn(db, { name: 'Olive Owner' });
  const manager = signedIn(db, { name: 'Max Manager' });
  const viewer = signedIn(db, { name: 'Vera Viewer' });
  for (const u of [owner, manager, viewer]) await list(u.handle);
  const made = await create(owner.handle, 'The Trio Trust');
  expect(made.status, made.text).toBe(201);
  const entity = made.body.id as string;
  seatRow(entity, manager.id, 'manager');
  seatRow(entity, viewer.id, 'viewer');
  return { owner, manager, viewer, entity };
}
const m = (u: Person, role: string, o: { founder?: boolean; me?: boolean } = {}) => ({ userId: u.id, name: u.name, role, founder: o.founder ?? false, me: o.me ?? false });

describe('GET /api/v1/entities/{id}/members', () => {
  it('an owner and a manager get every seated member with name, role, founder and me, never an address; no-store [red if: a field is added or missing, me or founder is wrong, or the order changes]', async () => {
    const t = await trio();
    for (const who of [t.owner, t.manager]) {
      const r = await getMembers(who, t.entity);
      expect(r.status, r.text).toBe(200);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.body).toEqual([
        m(t.owner, 'owner', { founder: true, me: who === t.owner }),
        m(t.manager, 'manager', { me: who === t.manager }),
        m(t.viewer, 'viewer'),
      ]);
      expect(r.text).not.toContain('@');
    }
  });

  it('POLY-198: a viewer gets every seated member, name, role and founder mark, and no address [red if: a viewer is filtered to their own row, or a row gains a field]', async () => {
    const t = await trio();
    const r = await getMembers(t.viewer, t.entity);
    expect(r.status, r.text).toBe(200);
    expect(r.body).toEqual([{ ...m(t.owner, 'owner', { founder: true }), userId: null }, { ...m(t.manager, 'manager'), userId: null }, m(t.viewer, 'viewer', { me: true })]);
    expect(r.text).not.toContain('@');
    for (const other of [t.owner, t.manager]) expect(r.text, 'no id of another member reaches a viewer').not.toContain(other.id);
  });

  it('S5 through the API: a name with a bidi control and a line break comes back without them [red if: the route reads the name some other way than the definer]', async () => {
    const t = await trio();
    must(`UPDATE public."user" SET name = E'Ve\\u202Era\\nViewer' WHERE id = '${t.viewer.id}'`, db);
    const r = await getMembers(t.owner, t.entity);
    expect(r.status, r.text).toBe(200);
    expect(r.body.find((x: any) => x.userId === t.viewer.id).name).toBe('VeraViewer');
  });

  it('404 not_found alike for a non-member, a nonexistent entity and a malformed id (S8); a member gets 200 [red if: the answers differ, or a malformed id is a 400 or 500]', async () => {
    const t = await trio();
    const outsider = signedIn(db);
    await list(outsider.handle);
    const asked = [t.entity, NOWHERE, 'not-a-uuid', `${t.entity}x`, "'%20OR%201=1--"];
    const got = [];
    for (const id of asked) got.push(await getMembers(outsider, id));
    for (const [i, r] of got.entries()) expect(refusal(r), asked[i]).toEqual(refused(404, 'not_found'));
    expect(new Set(got.map((r) => r.text)).size, 'byte for byte alike').toBe(1);
    expect((await getMembers(t.viewer, t.entity)).status).toBe(200);
  });

  it('POLY-185 D29: a caller of two entities gets each one\'s members and nothing of the other, in the same order; an upper-case id answers like the lower-case one [red if: the query is not scoped to the entity asked for, the order changes, or the id is not lower-cased]', async () => {
    const t = await trio();
    const second = await create(t.owner.handle, 'The Second Trust');
    expect(second.status, second.text).toBe(201);
    const other = second.body.id as string;
    const guest = signedIn(db, { name: 'Gus Guest' });
    await list(guest.handle);
    seatRow(other, guest.id, 'manager');
    seatRow(other, t.viewer.id, 'viewer'); // a member of both: only the asked-for entity's row may come back
    const first = await getMembers(t.owner, t.entity);
    const next = await getMembers(t.owner, other);
    expect(first.body.map((x: any) => x.userId)).toEqual([t.owner.id, t.manager.id, t.viewer.id]);
    expect(next.body).toEqual([m(t.owner, 'owner', { founder: true, me: true }), m(guest, 'manager'), m(t.viewer, 'viewer')]);
    expect(first.text).not.toContain(guest.id);
    const asViewer = await getMembers(t.viewer, other);
    expect(asViewer.body, 'a viewer of both sees the asked-for entity\'s members, and no row of the first').toEqual([{ ...m(t.owner, 'owner', { founder: true }), userId: null }, { ...m(guest, 'manager'), userId: null }, m(t.viewer, 'viewer', { me: true })]);
    for (const other of [t.owner, t.manager, guest]) expect(asViewer.text, 'no id of another member reaches a viewer').not.toContain(other.id);
    const upper = await getMembers(t.owner, t.entity.toUpperCase());
    expect(upper.status, upper.text).toBe(200);
    expect(upper.text).toBe(first.text);
    expect(refusal(await getMembers(guest, t.entity)), 'a member of one is not a member of the other').toEqual(refused(404, 'not_found'));
  });

  it('404 for a purged entity, which has also left the list [red if: a purged entity still answers]', async () => {
    const t = await trio();
    expect((await getMembers(t.owner, t.entity)).status).toBe(200);
    must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${t.entity}'; COMMIT;`, db);
    expect(refusal(await getMembers(t.owner, t.entity))).toEqual(refused(404, 'not_found'));
    expect((await list(t.owner.handle)).map((e) => e.id)).not.toContain(t.entity);
  });

  it('the list answers each member their own role and the founder flag [red if: role is the highest on the entity, not the caller\'s, or founder means owner]', async () => {
    const t = await trio();
    for (const [who, role] of [[t.owner, 'owner'], [t.manager, 'manager'], [t.viewer, 'viewer']] as const) {
      expect((await list(who.handle)).find((e) => e.id === t.entity), role).toEqual({ id: t.entity, name: 'The Trio Trust', type: 'trust', taxClassification: 'trust_grantor', role, founder: role === 'owner', ownPerson: false, ownerCount: 1 });
    }
  });
});

describe('PATCH /api/v1/entities/{id}/members/{userId}: lowering only', () => {
  it('an owner lowers a manager to viewer: 200 with the member, applied, no-store [red if: the lowering is not applied, or the body is not the Member]', async () => {
    const t = await trio();
    const r = await patch(t.owner, t.entity, t.manager.id, { role: 'viewer' });
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    // POLY-174 R3: PATCH adds withdrawnOffer.
    expect(r.body).toEqual({ ...m(t.manager, 'viewer'), withdrawnOffer: null });
    expect(roleIn(t.entity, t.manager.id)).toBe('viewer');
  });

  it('S1: a raise of a viewer to manager, and the same role for a manager and a viewer, answer 404 not_found with every row unchanged; a lowering then applies [red if: the WHERE of lowerMember accepts a rank that does not fall]', async () => {
    const t = await trio();
    const before = roster(t.entity);
    for (const [user, role, what] of [[t.viewer.id, 'manager', 'raise a viewer'], [t.manager.id, 'manager', 'the same role, manager'], [t.viewer.id, 'viewer', 'the same role, viewer']] as const) {
      expect(refusal(await patch(t.owner, t.entity, user, { role })), what).toEqual(refused(404, 'not_found'));
      expect(roster(t.entity), what).toEqual(before);
    }
    expect((await patch(t.owner, t.entity, t.manager.id, { role: 'viewer' })).status).toBe(200);
    expect(roleIn(t.entity, t.manager.id)).toBe('viewer');
  });

  const badPatch: [string, unknown][] = [
    ['role owner (S1)', { role: 'owner' }], ['an unknown role', { role: 'admin' }], ['no role', {}], ['an extra key', { role: 'viewer', userId: NOWHERE }],
    ['a role that is a number', { role: 1 }], ['null', null], ['an array', [{ role: 'viewer' }]],
  ];
  it.each(badPatch)('400 invalid and nothing changed: %s [red if: the schema admits owner or is not strict]', async (_what, body) => {
    const t = await trio();
    const before = roster(t.entity);
    for (const user of [t.viewer.id, t.manager.id]) expect(refusal(await patch(t.owner, t.entity, user, body))).toEqual(refused(400, 'invalid'));
    expect(roster(t.entity)).toEqual(before);
    expect((await patch(t.owner, t.entity, t.manager.id, { role: 'viewer' })).status).toBe(200);
  });

  it('S1: your own row answers 404 and does not change, even with a co-owner to keep the entity owned [red if: the WHERE lacks user_id <> the caller]', async () => {
    const t = await trio();
    await raise(db, t.owner.id, t.entity, t.manager.id);
    for (const who of [t.owner, t.manager]) {
      expect(refusal(await patch(who, t.entity, who.id, { role: 'viewer' }))).toEqual(refused(404, 'not_found'));
      expect(roleIn(t.entity, who.id)).toBe('owner');
    }
  });

  it('a manager or a viewer changes nobody: 404 not_found, whoever the target; the owner then lowers [red if: a write by a non-owner is applied or answers anything else]', async () => {
    const t = await trio();
    const second = signedIn(db, { name: 'Mo Second' });
    await list(second.handle);
    seatRow(t.entity, second.id, 'manager');
    const before = roster(t.entity);
    for (const who of [t.manager, t.viewer]) {
      for (const user of [t.owner.id, second.id, t.manager.id, t.viewer.id]) {
        expect(refusal(await patch(who, t.entity, user, { role: 'viewer' }))).toEqual(refused(404, 'not_found'));
      }
    }
    expect(roster(t.entity)).toEqual(before);
    expect((await patch(t.owner, t.entity, second.id, { role: 'viewer' })).status).toBe(200);
  });

  it('404 alike for a non-member caller, a nonexistent entity or member, a member of another entity and malformed ids (S8); nothing changes [red if: the entity and the member are not both in the WHERE, or a malformed id is a 400 or 500]', async () => {
    const t = await trio();
    const other = await trio();
    const before = [roster(t.entity), roster(other.entity)];
    const asked: [Person, string, string][] = [
      [other.owner, t.entity, t.manager.id], [t.owner, NOWHERE, t.manager.id], [t.owner, t.entity, NOWHERE], [t.owner, t.entity, other.manager.id],
      [t.owner, other.entity, other.manager.id], [t.owner, 'nope', t.manager.id], [t.owner, t.entity, 'nope'],
    ];
    const got = [];
    for (const [who, entity, user] of asked) got.push(await patch(who, entity, user, { role: 'viewer' }));
    for (const [i, r] of got.entries()) expect(refusal(r), `case ${i}`).toEqual(refused(404, 'not_found'));
    expect(new Set(got.map((r) => r.text)).size).toBe(1);
    expect([roster(t.entity), roster(other.entity)]).toEqual(before);
    expect((await patch(t.owner, t.entity, t.manager.id, { role: 'viewer' })).status).toBe(200);
  });
});

describe('DELETE /api/v1/entities/{id}/members/{userId}', () => {
  it.each(['manager', 'viewer'] as const)('an owner removes a %s: 200 {withdrawnOffer: null}, no-store, the seat gone, their own Person kept, and the entity gone from their list [red if: the delete is not applied, or it reaches another entity]', async (role) => {
    const t = await trio();
    const target = t[role];
    const own = await ownPersonOf(target);
    const r = await remove(t.owner, t.entity, target.id);
    // POLY-174 R3: DELETE answers 200 {withdrawnOffer} (was 204 with no body).
    expect(r.status, r.text).toBe(200);
    expect(r.body).toEqual({ withdrawnOffer: null });
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(roleIn(t.entity, target.id)).toBe('');
    expect(roleIn(own, target.id)).toBe('owner');
    expect((await list(target.handle)).map((e) => e.id)).toEqual([own]);
    expect(refusal(await getMembers(target, t.entity))).toEqual(refused(404, 'not_found'));
    expect(refusal(await remove(t.owner, t.entity, target.id)), 'a second remove').toEqual(refused(404, 'not_found'));
  });

  it('your own row answers 404 and stays, with a co-owner and without [red if: the WHERE lacks user_id <> the caller]', async () => {
    const t = await trio();
    expect(refusal(await remove(t.owner, t.entity, t.owner.id))).toEqual(refused(404, 'not_found'));
    await raise(db, t.owner.id, t.entity, t.manager.id);
    expect(refusal(await remove(t.manager, t.entity, t.manager.id))).toEqual(refused(404, 'not_found'));
    expect([roleIn(t.entity, t.owner.id), roleIn(t.entity, t.manager.id)]).toEqual(['owner', 'owner']);
    expect((await remove(t.owner, t.entity, t.viewer.id)).status).toBe(200);
  });

  it('a manager or a viewer removes nobody, themself included: 404; the owner then removes [red if: a delete by a non-owner is applied]', async () => {
    const t = await trio();
    const before = roster(t.entity);
    for (const who of [t.manager, t.viewer]) {
      for (const user of [t.owner.id, t.manager.id, t.viewer.id]) expect(refusal(await remove(who, t.entity, user))).toEqual(refused(404, 'not_found'));
    }
    expect(roster(t.entity)).toEqual(before);
    expect((await remove(t.owner, t.entity, t.viewer.id)).status).toBe(200);
  });

  it('404 for a non-member caller, a nonexistent entity or member, a member of another entity and malformed ids; nothing changes [red if: the entity is not in the WHERE, or a malformed id is a 400 or 500]', async () => {
    const t = await trio();
    const other = await trio();
    const before = [roster(t.entity), roster(other.entity)];
    const asked: [Person, string, string][] = [
      [other.owner, t.entity, t.manager.id], [t.owner, NOWHERE, t.manager.id], [t.owner, t.entity, NOWHERE], [t.owner, t.entity, other.manager.id],
      [t.owner, other.entity, other.manager.id], [t.owner, 'nope', t.manager.id], [t.owner, t.entity, 'nope'],
    ];
    for (const [i, [who, entity, user]] of asked.entries()) expect(refusal(await remove(who, entity, user)), `case ${i}`).toEqual(refused(404, 'not_found'));
    expect([roster(t.entity), roster(other.entity)]).toEqual(before);
  });
});

describe('a two-owner entity (criterion 4)', () => {
  async function shared() {
    const t = await trio();
    await raise(db, t.owner.id, t.entity, t.manager.id); // the sole owner's 1 -> 2 raise, through poly_app
    const keeper = signedIn(db, { name: 'Kim Manager' });
    await list(keeper.handle);
    seatRow(t.entity, keeper.id, 'manager');
    return { founder: t.owner, co: t.manager, viewer: t.viewer, keeper, entity: t.entity };
  }

  it('the list says ownerCount 2 [red if: ownerCount is not app.owner_count]', async () => {
    const t = await shared();
    expect((await list(t.founder.handle)).find((e) => e.id === t.entity).ownerCount).toBe(2);
  });

  it('409 multi_owner for lowering or removing the other owner, in both directions, with nothing changed [red if: the refusal of the gate is a 500 or a 404]', async () => {
    const t = await shared();
    const before = roster(t.entity);
    for (const [who, other] of [[t.founder, t.co], [t.co, t.founder]] as const) {
      for (const role of ['manager', 'viewer'] as const) expect(refusal(await patch(who, t.entity, other.id, { role }))).toEqual(refused(409, 'multi_owner'));
      expect(refusal(await remove(who, t.entity, other.id))).toEqual(refused(409, 'multi_owner'));
    }
    expect(roster(t.entity)).toEqual(before);
  });

  it('viewer and manager rows stay available: either owner lowers a manager and removes a viewer [red if: every change on a multi-owner entity is refused]', async () => {
    const t = await shared();
    const low = await patch(t.co, t.entity, t.keeper.id, { role: 'viewer' });
    expect(low.status, low.text).toBe(200);
    expect(roleIn(t.entity, t.keeper.id)).toBe('viewer');
    const gone = await remove(t.founder, t.entity, t.viewer.id);
    expect(gone.status, gone.text).toBe(200);
    expect(roleIn(t.entity, t.viewer.id)).toBe('');
  });

  // The app cannot make this state: the founder always holds owner, so with one owner the founder is the caller. It is built as
  // superuser (founding_owner_user_id moved to a viewer) to reach the trigger's refusal and prove its mapping.
  it(`409 founder when the database answers "${FOUNDER_MSG}", with nothing changed [red if: the 23514 is not mapped, or mapped by SQLSTATE alone]`, async () => {
    const t = await trio();
    must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.entity SET founding_owner_user_id = '${t.viewer.id}' WHERE id = '${t.entity}'; COMMIT;`, db);
    const before = roster(t.entity);
    expect(refusal(await remove(t.owner, t.entity, t.viewer.id))).toEqual(refused(409, 'founder'));
    expect(roster(t.entity)).toEqual(before);
    // the positive case: with the founder back where the app keeps it, the same removal applies
    must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.entity SET founding_owner_user_id = '${t.owner.id}' WHERE id = '${t.entity}'; COMMIT;`, db);
    expect((await remove(t.owner, t.entity, t.viewer.id)).status).toBe(200);
  });
});

// ============================================================================ the posture (R3, seceng S7)
const BAD_ORIGINS: [string, string | null][] = [
  ['a foreign Origin', 'https://evil.example'], ['no Origin header', null], ['Origin null', 'null'],
  ['a look-alike suffix', `${ORIGIN}.evil.example`], ['a subdomain', 'https://x.app.qa.test'], ['another scheme', 'http://app.qa.test'], ['another port', `${ORIGIN}:8443`],
];
const CROSS_ORIGIN = 'cross_origin';
const UNSUPPORTED = 'unsupported_media_type';
const CREATE_JSON = '{"name":"Forged","type":"trust","taxClassification":"trust_grantor"}';
const FORM = 'name=Forged&type=trust&taxClassification=trust_grantor&role=viewer';
const BAD_TYPES: [string, string | null, string][] = [
  ['a urlencoded form', 'application/x-www-form-urlencoded', FORM],
  ['a multipart form', 'multipart/form-data; boundary=x', '--x\r\nContent-Disposition: form-data; name="role"\r\n\r\nviewer\r\n--x--\r\n'],
  ['text/plain carrying JSON', 'text/plain', CREATE_JSON],
  ['text/plain naming JSON in a parameter', 'text/plain; x=application/json', CREATE_JSON],
  ['application/jsonp', 'application/jsonp', CREATE_JSON],
  ['no content type', null, CREATE_JSON],
];

/** The three changing requests against one trio, and what proves each wrote nothing. */
async function changing() {
  const t = await trio();
  const calls: [Method, string, Opts][] = [
    ['POST', '/api/v1/entities', { body: { name: 'Forged', type: 'trust', taxClassification: 'trust_grantor' } }],
    ['PATCH', memberPath(t.entity, t.manager.id), { body: { role: 'viewer' } }],
    ['DELETE', memberPath(t.entity, t.viewer.id), {}],
  ];
  return { ...t, calls, state: () => JSON.stringify([totals(), roster(t.entity)]) };
}

describe('S7: a changing request needs this origin', () => {
  it.each(BAD_ORIGINS)('403 cross_origin on POST, PATCH and DELETE with %s, nothing written [red if: the Origin check is missing, passes an absent header, or matches by prefix]', async (_what, origin) => {
    const t = await changing();
    const before = t.state();
    for (const [method, path, o] of t.calls) {
      expect(refusal(await api(method, path, { ...o, handle: t.owner.handle, headers: { origin } })), method).toEqual(refused(403, CROSS_ORIGIN));
    }
    expect(t.state()).toBe(before);
  });

  it('the forged form post (C-06, POLY-134): a form from another site is refused 403 and writes nothing [red if: a cross-origin form reaches the create]', async () => {
    const t = await changing();
    const before = t.state();
    const forged = await api('POST', '/api/v1/entities', { handle: t.owner.handle, raw: FORM, headers: { origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' } });
    expect(refusal(forged)).toEqual(refused(403, CROSS_ORIGIN));
    expect(t.state()).toBe(before);
  });

  it('the same three requests from this origin, as JSON, are applied: the positive case [red if: the check refuses this origin]', async () => {
    const t = await changing();
    const got = [];
    for (const [method, path, o] of t.calls) got.push((await api(method, path, { ...o, handle: t.owner.handle })).status);
    expect(got).toEqual([201, 200, 200]);
  });

  it('a GET needs no Origin [red if: reads are refused without one]', async () => {
    const t = await trio();
    for (const path of ['/api/v1/entities', membersPath(t.entity)]) expect((await api('GET', path, { handle: t.owner.handle, headers: { origin: null } })).status, path).toBe(200);
  });
});

describe('S7: a changing request with a body is JSON', () => {
  it.each(BAD_TYPES)('415 unsupported_media_type for %s, from this origin, on POST, PATCH and DELETE; nothing written [red if: the content type is not checked, or matched by substring]', async (_what, contentType, raw) => {
    const t = await changing();
    const before = t.state();
    for (const [method, path] of t.calls) {
      const r = await api(method, path, { handle: t.owner.handle, raw, headers: { 'content-type': contentType } });
      expect(refusal(r), method).toEqual(refused(415, UNSUPPORTED));
    }
    expect(t.state()).toBe(before);
  });

  it('application/json with a charset parameter is JSON: the positive case [red if: the header must match exactly]', async () => {
    const u = signedIn(db);
    const r = await api('POST', '/api/v1/entities', { handle: u.handle, body: { name: 'Charset', type: 'trust', taxClassification: 'trust_grantor' }, headers: { 'content-type': 'application/json; charset=utf-8' } });
    expect(r.status, r.text).toBe(201);
  });
});

describe('S14: a DELETE that carries a body is held to the same rules', () => {
  it('a same-origin DELETE with a text/plain body answers 415 and removes nothing; with no body and a fresh step-up it answers 200 [red if: DELETE skips the type check when it carries a body]', async () => {
    const t = await trio();
    const before = roster(t.entity);
    const typed = await api('DELETE', memberPath(t.entity, t.viewer.id), { handle: t.owner.handle, raw: 'remove', headers: { 'content-type': 'text/plain' } });
    expect(refusal(typed)).toEqual(refused(415, UNSUPPORTED));
    expect(roster(t.entity)).toEqual(before);
    const bare = await api('DELETE', memberPath(t.entity, t.viewer.id), { handle: t.owner.handle });
    expect(bare.status, bare.text).toBe(200);
    expect(roleIn(t.entity, t.viewer.id)).toBe('');
  });
});

const ALL_ROUTES: [Method, string, unknown?][] = [
  ['GET', '/api/v1/entities'], ['POST', '/api/v1/entities', { name: 'No', type: 'trust', taxClassification: 'trust_grantor' }],
  ['GET', membersPath(NOWHERE)], ['PATCH', memberPath(NOWHERE, NOWHERE), { role: 'viewer' }], ['DELETE', memberPath(NOWHERE, NOWHERE)],
  ['GET', '/api/v1/not-a-route'],
];

describe('401 and 403 are JSON on /api/v1, never a redirect', () => {
  const ask = (method: Method, path: string, body: unknown, handle: string | undefined) => api(method, path, { ...(handle ? { handle } : {}), ...(body === undefined ? {} : { body }) });

  it('signed out: 401 unauthenticated on every route, a future one included, with no Location [red if: an API path is redirected to sign-in]', async () => {
    const before = totals();
    for (const [method, path, body] of ALL_ROUTES) {
      const r = await ask(method, path, body, undefined);
      expect([refusal(r), r.headers.get('location')], `${method} ${path}`).toEqual([refused(401, 'unauthenticated'), null]);
    }
    expect(totals()).toEqual(before);
  });

  it('a dead handle: 401 unauthenticated, and the dead cookie is cleared [red if: NoLiveSession still answers a 303, or keeps the cookie]', async () => {
    const u = signedIn(db);
    await list(u.handle);
    must(`DELETE FROM public.session WHERE user_id = '${u.id}'`, db);
    for (const [method, path, body] of ALL_ROUTES) {
      const r = await ask(method, path, body, u.handle);
      expect(refusal(r), `${method} ${path}`).toEqual(refused(401, 'unauthenticated'));
      expect(r.headers.getSetCookie().join('\n'), `${method} ${path}`).toMatch(/__Host-poly_handle=;.*Max-Age=0/);
    }
  });

  // POLY-166 R8: the sign-in gate holds a pending operator reset only.
  it('while the sign-in gate holds (a manager whose MFA an operator reset): 403 second_step_required on every route, nothing changed; the reset done and enrolled, the same user gets 200 [red if: the gate redirects an API path, or lets it through]', async () => {
    const t = await trio();
    const held = signedIn(db);
    seatRow(t.entity, held.id, 'manager');
    await operatorReset(db, must(`SELECT email FROM public."user" WHERE id = '${held.id}'`, db).rows[0]![0]!);
    const handle = sessionWithHandle(db, held.id, { fresh: true }).handle;
    const before = roster(t.entity);
    for (const [method, path, body] of ALL_ROUTES) {
      const r = await ask(method, path, body, handle);
      expect([refusal(r), r.headers.get('location')], `${method} ${path}`).toEqual([refused(403, 'second_step_required'), null]);
    }
    expect(roster(t.entity)).toEqual(before);
    expect(must(`SELECT count(*) FROM public.entity WHERE name = 'No'`, db).rows[0]![0]).toBe('0');
    must(`DELETE FROM app.reset_code WHERE user_id = '${held.id}'`, db);
    enrolAgain(db, held.id);
    expect((await api('GET', '/api/v1/entities', { handle: sessionWithHandle(db, held.id).handle })).status).toBe(200);
  });

  it('a manager with no MFA method is let in and locked out of the shared entity by the database: not listed, its members 404 not_found, no row read and no row written as poly_app; enrolled, the same user has all four [red if: the gate still holds them, or the lock is only in the web]', async () => {
    const t = await trio();
    const locked = signedIn(db, { enrolled: false });
    seatRow(t.entity, locked.id, 'manager');
    const insert = `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ($1, 'qa locked', 'Bank Q', 'checking')`;
    const seats = () => rowsAs(db, locked.id, 'SELECT user_id FROM public.membership WHERE entity_id = $1', [t.entity]);
    const listed = await api('GET', '/api/v1/entities', { handle: locked.handle });
    expect(listed.status, listed.text).toBe(200);
    expect((await list(locked.handle)).map((e) => e.id)).not.toContain(t.entity);
    expect(refusal(await getMembers(locked, t.entity))).toEqual(refused(404, 'not_found'));
    expect(await seats()).toEqual([]);
    await expectRefusal(tryAs(db, locked.id, insert, [t.entity]), RLS('custodial_account'));
    enrolNow(locked.id);
    expect((await list(locked.handle)).map((e) => e.id)).toContain(t.entity);
    expect((await getMembers(locked, t.entity)).status).toBe(200);
    expect((await seats()).length).toBe(4);
    expect(await tryAs(db, locked.id, insert, [t.entity])).toEqual({ at: 'none', refusal: null });
  });

  it('health stays public: signed out it is not refused [red if: the /api/v1 rule has no exception for health]', async () => {
    const r = await api('GET', '/api/v1/health');
    expect([401, 403, 303]).not.toContain(r.status);
  });

  it('a page still redirects: /entities signed out answers 303 to sign-in [red if: pages are answered as the API is]', async () => {
    const r = await api('GET', '/entities');
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe(`/sign-in?next=${encodeURIComponent('/entities')}`);
  });
});

// ============================================================================ S13: lower and remove need a fresh step-up (SECURITY §4.2)
const STEP_UP_CODE = 'step_up_required';
/** The session behind a handle gets this recent_auth_at (a superuser fixture; replica mode, as the e2e seed does). */
const stamp = (handle: string, at: string) =>
  must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET recent_auth_at = ${at} WHERE id = (SELECT session_id FROM app.session_handle WHERE handle_hash = decode('${hashHex(handle)}', 'hex')); COMMIT;`, db);
const stampOf = (handle: string): string =>
  must(`SELECT coalesce(s.recent_auth_at::text, '') FROM public.session s JOIN app.session_handle h ON h.session_id = s.id WHERE h.handle_hash = decode('${hashHex(handle)}', 'hex')`, db).rows[0]![0]!;
/** The same user on another session, which has passed no step-up. */
function unstamped(who: Person): Person {
  const handle = sessionWithHandle(db, who.id).handle;
  expect(stampOf(handle), 'the fixture session carries no stamp').toBe('');
  return { ...who, handle };
}
const audits = (entity: string) => Number(must(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${entity}'`, db).rows[0]![0]);
const trace = (entity: string) => JSON.stringify([roster(entity), audits(entity)]);
type Call = [name: string, send: () => ReturnType<typeof api>];
/** The lower and the remove of one trio, each on its own target. */
const both = (t: Awaited<ReturnType<typeof trio>>, who: Person): Call[] => [
  ['PATCH', () => patch(who, t.entity, t.manager.id, { role: 'viewer' })],
  ['DELETE', () => remove(who, t.entity, t.viewer.id)],
];
async function expectStepUp(entity: string, calls: Call[]) {
  const before = trace(entity);
  for (const [name, send] of calls) expect(refusal(await send()), name).toEqual(refused(403, STEP_UP_CODE));
  expect(trace(entity), 'no row changed and no audit_event written').toBe(before);
}
async function expectApplied(t: Awaited<ReturnType<typeof trio>>, who: Person) {
  const [lower, gone] = both(t, who);
  const n = audits(t.entity);
  const a = await lower![1]();
  expect(a.status, a.text).toBe(200);
  expect(audits(t.entity), 'one audit_event for the lower').toBe(n + 1);
  const b = await gone![1]();
  expect(b.status, b.text).toBe(200);
  expect(audits(t.entity), 'one audit_event for the remove').toBe(n + 2);
  expect([roleIn(t.entity, t.manager.id), roleIn(t.entity, t.viewer.id)]).toEqual(['viewer', '']);
}

describe('S13: PATCH and DELETE pass a fresh step-up', () => {
  it('with no stamp both answer 403 step_up_required, the rows unchanged and no audit_event; the same session, stamped, lowers (200) and removes (200), one audit_event each [red if: either route skips app.recent_auth_ok()]', async () => {
    const t = await trio();
    const owner = unstamped(t.owner);
    await expectStepUp(t.entity, both(t, owner));
    stamp(owner.handle, 'now()');
    await expectApplied(t, owner);
  });

  it('a stamp 301 seconds old is refused; one 299 seconds old passes [red if: the window is longer than 5 minutes, or any stamp at all counts]', async () => {
    const t = await trio();
    const owner = unstamped(t.owner);
    stamp(owner.handle, `now() - interval '301 seconds'`);
    await expectStepUp(t.entity, both(t, owner));
    // stamped again right before each request: the margin to the 300 s edge is one second
    for (const [name, send] of both(t, owner)) {
      stamp(owner.handle, `now() - interval '299 seconds'`);
      const r = await send();
      expect(r.status, `${name}: ${r.text}`).toBe(200);
    }
    expect([roleIn(t.entity, t.manager.id), roleIn(t.entity, t.viewer.id)]).toEqual(['viewer', '']);
  });

  it('a fresh stamp on another session of the same user does not count on this one [red if: the check reads any session of the user]', async () => {
    const t = await trio();
    expect(stampOf(t.owner.handle), 'the other session is fresh').not.toBe('');
    await expectStepUp(t.entity, both(t, unstamped(t.owner)));
    await expectApplied(t, t.owner);
  });

  it('a stamp in the future is refused [red if: the check is only a lower bound on the stamp]', async () => {
    const t = await trio();
    const owner = unstamped(t.owner);
    stamp(owner.handle, `now() + interval '1 minute'`);
    await expectStepUp(t.entity, both(t, owner));
    stamp(owner.handle, 'now()');
    await expectApplied(t, owner);
  });

  it('order: with no stamp, a change the database would refuse as multi_owner answers 403 step_up_required, not 409; stamped, 409 [red if: the write or a read of the target runs before the check]', async () => {
    const t = await trio();
    await raise(db, t.owner.id, t.entity, t.manager.id);
    const owner = unstamped(t.owner);
    const calls: Call[] = [
      ['PATCH', () => patch(owner, t.entity, t.manager.id, { role: 'viewer' })],
      ['DELETE', () => remove(owner, t.entity, t.manager.id)],
    ];
    await expectStepUp(t.entity, calls);
    stamp(owner.handle, 'now()');
    for (const [name, send] of calls) expect(refusal(await send()), name).toEqual(refused(409, 'multi_owner'));
  });

  it('order: with no stamp, a change the database would refuse as founder answers 403 step_up_required, not 409; stamped, 409 [red if: the founder rule is reached before the check]', async () => {
    const t = await trio();
    must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.entity SET founding_owner_user_id = '${t.viewer.id}' WHERE id = '${t.entity}'; COMMIT;`, db);
    const owner = unstamped(t.owner);
    await expectStepUp(t.entity, [['DELETE', () => remove(owner, t.entity, t.viewer.id)]]);
    stamp(owner.handle, 'now()');
    expect(refusal(await remove(owner, t.entity, t.viewer.id))).toEqual(refused(409, 'founder'));
  });

  it('order: with no stamp, a non-member, a nonexistent entity or member, your own row, a raise and a manager answer 403 step_up_required, not 404; stamped, 404 [red if: the target is read before the check]', async () => {
    const t = await trio();
    const other = await trio();
    const cases: [string, Person, (who: Person) => ReturnType<typeof api>][] = [
      ['a non-member removes', other.owner, (w) => remove(w, t.entity, t.viewer.id)],
      ['a non-member lowers', other.owner, (w) => patch(w, t.entity, t.manager.id, { role: 'viewer' })],
      ['a nonexistent entity', t.owner, (w) => remove(w, NOWHERE, t.viewer.id)],
      ['a nonexistent member', t.owner, (w) => remove(w, t.entity, NOWHERE)],
      ['your own row', t.owner, (w) => remove(w, t.entity, t.owner.id)],
      ['a raise', t.owner, (w) => patch(w, t.entity, t.viewer.id, { role: 'manager' })],
      ['a manager', t.manager, (w) => remove(w, t.entity, t.viewer.id)],
    ];
    const before = trace(t.entity);
    for (const [name, who, send] of cases) {
      const bare = unstamped(who);
      expect(refusal(await send(bare)), name).toEqual(refused(403, STEP_UP_CODE));
      stamp(bare.handle, 'now()');
      expect(refusal(await send(bare)), `${name}, stamped`).toEqual(refused(404, 'not_found'));
    }
    expect(trace(t.entity)).toBe(before);
  });

  it('order: the body is judged first: an invalid PATCH with no stamp answers 400 invalid [red if: the step-up check runs before body validation]', async () => {
    const t = await trio();
    expect(refusal(await patch(unstamped(t.owner), t.entity, t.manager.id, { role: 'owner' }))).toEqual(refused(400, 'invalid'));
  });

  it('creating and reading need no step-up (the matrix check of S13) [red if: the check is put on a read or on create]', async () => {
    const t = await trio();
    const owner = unstamped(t.owner);
    expect((await getMembers(owner, t.entity)).status).toBe(200);
    expect((await api('GET', '/api/v1/entities', { handle: owner.handle })).status).toBe(200);
    const r = await create(owner.handle, 'No Step Up Needed');
    expect(r.status, r.text).toBe(201);
  });
});
