// POLY-129 Part 1 (ruling process/cairn/reviews/POLY-129/ruling.md §R2, §R3, §R6; seceng-conditions.md S1, S7-S11): the /api/v1
// entity routes on a real database, through the real hooks (helpers/web-api.ts). Every refusal asserts its status AND its code, and
// has a positive case. Titles end [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { stage } from './helpers/founder';
import { must } from './helpers/sql';
import { api, connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';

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
