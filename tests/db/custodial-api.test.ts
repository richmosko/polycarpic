// POLY-108e: POST and GET /api/v1/entities/{id}/custodial-accounts and the Custodial Accounts page load, on a real database through the real hooks
// (helpers/web-api.ts). arch-ruling.md 4, 5, 9.1 items 11, 13, 16; security-conditions.md S2, S6 rows 9 and 10, S7 items 2, 5, 17.
// Every refusal asserts status AND exact body; each has a positive case. Titles end [red if: <wrong build>]. Red today: no route, no page load.
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// the service's JSON log lines, collected (pino writes to the descriptor, not process.stdout.write)
const sunk = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m: any = await orig();
  return { ...m, createLogger: (o: any) => m.createLogger({ ...o, stream: new Writable({ write(c, _e, cb) { sunk.lines.push(String(c)); cb(); } }) }) };
});

import { cloneMigrated } from './helpers/api';
import { sessionWithHandle } from './helpers/handle';
import { enrolAgain, operatorReset } from './helpers/locked';
import { must } from './helpers/sql';
import { ORIGIN, api, connect, disconnect, refused, refusal, signedIn } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const CANARY = '12345678901234';
const base = (e: string) => `/api/v1/entities/${e}/custodial-accounts`;
const good = (o: object = {}) => ({ name: 'Main', institution: 'Bank Y', accountType: 'checking', numberLast4: '1234', ...o });
const count = (sql: string) => Number(must(sql, db).rows[0]![0]);
const custodials = (e: string) => count(`SELECT count(*) FROM public.custodial_account WHERE entity_id = '${e}'`);
const post = (handle: string, e: string, body: unknown) => api('POST', base(e), { handle, body });
const get = (handle: string, e: string) => api('GET', base(e), { handle });
/** An owner with a Trust, plus a manager and a viewer seated on it, and an outsider. */
async function world() {
  const owner = signedIn(db);
  const manager = signedIn(db);
  const viewer = signedIn(db);
  const outsider = signedIn(db);
  // POLY-209: bare keeps this fixture's chart as before 0060
  const made = await api('POST', '/api/v1/entities', { handle: owner.handle, body: { name: `Trust ${owner.id.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
  expect(made.status, made.text).toBe(201);
  const e: string = made.body.id;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${manager.id}', 'manager'), ('${e}', '${viewer.id}', 'viewer')`, db);
  return { e, owner, manager, viewer, outsider };
}
const uuidless = (s: string) => s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '');

describe('POST: create', () => {
  it.each([['owner'], ['manager']] as const)('a %s creates: 201 {id} (only), the row, the sub-account, the mask upper-cased [red if: the status, the body keys or the stored mask differ]', async (who) => {
    const w = await world();
    const r = await post(w[who].handle, w.e, good({ numberLast4: 'ab12' }));
    expect(r.status, r.text).toBe(201);
    expect(Object.keys(r.body)).toEqual(['id']);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(must(`SELECT entity_id, name, institution, account_type, number_mask FROM public.custodial_account WHERE id = '${r.body.id}'`, db).rows).toEqual([[w.e, 'Main', 'Bank Y', 'checking', 'AB12']]);
    expect(count(`SELECT count(*) FROM public.ledger_account WHERE custodial_account_id = '${r.body.id}'`)).toBe(1);
  });
  it('the mask is optional (positive) and stored null [red if: it is required]', async () => {
    const w = await world();
    const r = await post(w.owner.handle, w.e, { name: 'N', institution: 'I', accountType: 'savings' });
    expect(r.status, r.text).toBe(201);
    expect(must(`SELECT number_mask IS NULL FROM public.custodial_account WHERE id = '${r.body.id}'`, db).rows[0]![0]).toBe('t');
  });
  // S7 item 2: a server-side truncating build answers 201 with 1234 stored. It must be 400 with no row, and the number must not reach the logs.
  it('the canary as numberLast4 is 400 {"code":"invalid"}, leaves no row, and appears in no log line [red if: it is truncated, stored or logged]', async () => {
    const w = await world();
    sunk.lines.length = 0;
    expect((await post(w.owner.handle, w.e, good({ numberLast4: 'AB12' }))).status).toBe(201);
    expect(sunk.lines.length, 'the log capture works (a create logs a line): without this the not-contain checks below prove nothing').toBeGreaterThan(0);
    sunk.lines.length = 0;
    const before = custodials(w.e);
    const r = await post(w.owner.handle, w.e, good({ numberLast4: CANARY }));
    expect(refusal(r)).toEqual(refused(400, 'invalid'));
    expect(r.text).toBe('{"code":"invalid"}');
    expect(custodials(w.e)).toBe(before);
    const logged = uuidless(sunk.lines.join('\n'));
    expect(logged).not.toContain(CANARY);
    expect(logged).not.toContain('1234');
  });
  it.each([
    ['an extra accountNumber field (strict body)', good({ accountNumber: CANARY })],
    ['a 3-character mask', good({ numberLast4: '123' })], ['a 5-character mask', good({ numberLast4: '12345' })], ['a mask with a symbol', good({ numberLast4: '12-4' })],
    ['an unknown account type', good({ accountType: 'loan' })], ['a missing name', { institution: 'I', accountType: 'checking' }],
    ['a missing institution', { name: 'N', accountType: 'checking' }], ['an empty name', good({ name: '' })], ['an 81-character name', good({ name: 'x'.repeat(81) })],
    ['a control character in the name', good({ name: 'a\u0007b' })], ['a bidi character in the institution', good({ institution: 'a\u202Eb' })],
    ['a numeric mask', good({ numberLast4: 1234 })], ['a body that is an array', [good()]], ['an id in the body', good({ id: '00000000-0000-4000-8000-000000000001' })],
  ])('%s is 400 {"code":"invalid"} and creates nothing [red if: the schema is not strict or a bound is missing]', async (_l, body) => {
    const w = await world();
    const r = await post(w.owner.handle, w.e, body);
    expect(refusal(r)).toEqual(refused(400, 'invalid'));
    expect(custodials(w.e)).toBe(0);
  });
  it('digits in the name and the institution are allowed (P1 A, positive) [red if: a digit-run rule exists]', async () => {
    const w = await world();
    const r = await post(w.owner.handle, w.e, good({ name: 'Checking 12345678', institution: 'Bank 99' }));
    expect(r.status, r.text).toBe(201);
  });
  it('the bounds are inclusive: an 80-character name and institution (positive)', async () => {
    const w = await world();
    expect((await post(w.owner.handle, w.e, good({ name: 'n'.repeat(80), institution: 'i'.repeat(80) }))).status).toBe(201);
  });
});

describe('POST: who may create (S6 row 10, 9.1 item 16)', () => {
  it('a viewer of the same entity is 404 {"code":"not_found"}, never a 500, and the count is unchanged [red if: the 42501 reaches withHandle or the sub-accounts run first]', async () => {
    const w = await world();
    const a0 = count(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`);
    const r = await post(w.viewer.handle, w.e, good());
    expect(refusal(r)).toEqual(refused(404, 'not_found'));
    expect(custodials(w.e)).toBe(0);
    expect(count(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`)).toBe(a0);
  });
  it('a non-member is 404 {"code":"not_found"}, and so is an unknown entity [red if: the answers differ, which would tell a non-member the entity exists]', async () => {
    const w = await world();
    expect(refusal(await post(w.outsider.handle, w.e, good()))).toEqual(refused(404, 'not_found'));
    expect(refusal(await post(w.owner.handle, '00000000-0000-4000-8000-000000000001', good()))).toEqual(refused(404, 'not_found'));
    expect(custodials(w.e)).toBe(0);
  });
  it('an id that is not a uuid is 404 {"code":"not_found"} [red if: it is a 500 or a 400]', async () => {
    const w = await world();
    expect(refusal(await post(w.owner.handle, 'not-a-uuid', good()))).toEqual(refused(404, 'not_found'));
  });
  it('a manager of A who is a viewer of B posts to B: 404 and B is unchanged; the same manager posts to A (positive) [red if: the role is read from another entity]', async () => {
    const w = await world();
    // POLY-209: bare keeps this fixture's chart as before 0060
    const other = await api('POST', '/api/v1/entities', { handle: w.owner.handle, body: { name: `B ${w.e.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
    const B: string = other.body.id;
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${B}', '${w.manager.id}', 'viewer')`, db);
    expect(refusal(await post(w.manager.handle, B, good()))).toEqual(refused(404, 'not_found'));
    expect(custodials(B)).toBe(0);
    expect((await post(w.manager.handle, w.e, good())).status).toBe(201);
  });
  it('no session is 401 {"code":"unauthenticated"} [red if: the route answers an anonymous caller otherwise]', async () => {
    const w = await world();
    const r = await api('POST', base(w.e), { body: good() });
    expect(refusal(r)).toEqual(refused(401, 'unauthenticated'));
    expect(custodials(w.e)).toBe(0);
  });
});

describe('GET: the list', () => {
  const KEYS = ['accountType', 'book', 'cash', 'id', 'institution', 'market', 'name', 'numberLast4', 'unrealized'];
  it('a viewer reads the items with exactly the DTO keys, the mask and no longer number [red if: another number field, createdAt or a row column is returned]', async () => {
    const w = await world();
    await post(w.owner.handle, w.e, good({ name: 'Checking', numberLast4: '1234' }));
    await post(w.owner.handle, w.e, good({ name: 'Card', institution: 'Bank Z', accountType: 'credit_card', numberLast4: '2208' }));
    const r = await get(w.viewer.handle, w.e);
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body).toHaveLength(2);
    for (const i of r.body) expect(Object.keys(i).sort()).toEqual(KEYS);
    const chk = r.body.find((i: any) => i.name === 'Checking');
    expect(chk).toMatchObject({ institution: 'Bank Y', accountType: 'checking', numberLast4: '1234', book: '0.0000', cash: '0.0000', market: '0.0000', unrealized: '0.0000' });
    const card = r.body.find((i: any) => i.name === 'Card');
    expect(card).toMatchObject({ accountType: 'credit_card', book: '0.0000', cash: null, unrealized: null });
    expect(r.text).not.toContain(CANARY);
  });
  it('the owner and manager read the same keys (the matrix has nothing to vary) [red if: a role-dependent field]', async () => {
    const w = await world();
    await post(w.owner.handle, w.e, good());
    const [o, m, v] = await Promise.all([get(w.owner.handle, w.e), get(w.manager.handle, w.e), get(w.viewer.handle, w.e)]);
    expect(o.body).toEqual(v.body);
    expect(m.body).toEqual(v.body);
  });
  it('a non-member gets 200 [], the same as an empty entity [red if: 404 or 403 tells a non-member the entity exists or has accounts]', async () => {
    const w = await world();
    await post(w.owner.handle, w.e, good());
    const out = await get(w.outsider.handle, w.e);
    expect([out.status, out.body]).toEqual([200, []]);
    // POLY-209: bare keeps this fixture's chart as before 0060
    const empty = await get(w.owner.handle, (await api('POST', '/api/v1/entities', { handle: w.owner.handle, body: { name: `E ${w.e.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } })).body.id);
    expect([empty.status, empty.body]).toEqual([200, []]);
  });
  it('tax authorities are not in the list [red if: the list is the raw table]', async () => {
    const w = await world();
    await post(w.owner.handle, w.e, good({ accountType: 'tax_authority', institution: 'IRS', name: 'IRS' }));
    expect((await get(w.owner.handle, w.e)).body).toEqual([]);
  });
  it('no session is 401 {"code":"unauthenticated"}', async () => {
    const w = await world();
    expect(refusal(await api('GET', base(w.e)))).toEqual(refused(401, 'unauthenticated'));
  });
});

describe('the gate covers the new routes (security-review.md, the two new routes)', () => {
  // Mutants: a route that joins the public sets, or one that skips the gate's Origin check.
  it.each([['a foreign Origin', 'https://evil.example'], ['no Origin header', null], ['Origin null', 'null'], ['a look-alike suffix', `${ORIGIN}.evil.example`]] as const)(
    'POST with %s is 403 {"code":"cross_origin"} and leaves no row [red if: the Origin check does not cover this path]', async (_w, origin) => {
      const w = await world();
      const r = await api('POST', base(w.e), { handle: w.owner.handle, body: good(), headers: { origin } });
      expect(refusal(r)).toEqual(refused(403, 'cross_origin'));
      expect(custodials(w.e)).toBe(0);
    });
  // POLY-166 R8: the gate holds a pending operator reset only; a manager with no MFA method is let in and locked.
  it('a session whose second step is required (an operator reset) is 403 {"code":"second_step_required"} on POST and GET, no row; an enrolled manager is let through [red if: the gate skips the path]', async () => {
    const w = await world();
    const held = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${held.id}', 'manager')`, db);
    await operatorReset(db, must(`SELECT email FROM public."user" WHERE id = '${held.id}'`, db).rows[0]![0]!);
    const handle = sessionWithHandle(db, held.id, { fresh: true }).handle;
    expect(refusal(await post(handle, w.e, good()))).toEqual(refused(403, 'second_step_required'));
    expect(refusal(await get(handle, w.e))).toEqual(refused(403, 'second_step_required'));
    expect(custodials(w.e)).toBe(0);
    expect((await post(w.manager.handle, w.e, good())).status).toBe(201);
  });
  it('a manager with no MFA method gets 404 not_found on POST, no row, and the empty list a stranger gets on GET; enrolled, the same user gets 201 [red if: the lock does not reach this route]', async () => {
    const w = await world();
    const locked = signedIn(db, { enrolled: false });
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${locked.id}', 'manager')`, db);
    expect(refusal(await post(locked.handle, w.e, good()))).toEqual(refused(404, 'not_found'));
    expect(custodials(w.e)).toBe(0);
    expect((await post(w.owner.handle, w.e, good())).status).toBe(201); // a row to hide
    const seen = async (handle: string) => { const r = await get(handle, w.e); return [r.status, r.body]; };
    expect(await seen(locked.handle), 'as a user who never held the entity').toEqual(await seen(w.outsider.handle));
    expect(await seen(locked.handle)).toEqual([200, []]);
    enrolAgain(db, locked.id);
    expect((await get(locked.handle, w.e)).body).toHaveLength(1);
    expect((await post(locked.handle, w.e, good({ name: 'qa second' }))).status).toBe(201);
  });
  it('GET with an id that is not a uuid is 404 {"code":"not_found"} [red if: a 500, or a 400]', async () => {
    const w = await world();
    expect(refusal(await get(w.owner.handle, 'not-a-uuid'))).toEqual(refused(404, 'not_found'));
  });
});

describe('logging (S2.5)', () => {
  it('a create logs custodial.created with outcome ok and the entity id only; a refusal logs no custodial event [red if: a body field, the mask or a refusal is logged]', async () => {
    const w = await world();
    sunk.lines.length = 0;
    const ok = await post(w.owner.handle, w.e, good({ name: 'Secretive', numberLast4: '9876' }));
    expect(ok.status).toBe(201);
    const made = sunk.lines.map((l) => JSON.parse(l)).filter((l) => l.event === 'custodial.created');
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ outcome: 'ok', entity_id: w.e });
    const text = uuidless(sunk.lines.join('\n'));
    for (const secret of ['Secretive', '9876', 'Bank Y']) expect(text).not.toContain(secret);
    sunk.lines.length = 0;
    await post(w.viewer.handle, w.e, good({ name: 'Secretive', numberLast4: '9876' }));
    expect(sunk.lines.map((l) => JSON.parse(l)).filter((l) => String(l.event).startsWith('custodial.'))).toEqual([]);
    expect(uuidless(sunk.lines.join('\n'))).not.toContain('9876');
  });
});

describe('the page load (arch-ruling.md 5, item 13)', () => {
  type Ev = { handle: string; entity: string; role: string; cookie?: string };
  const load = async (e: Ev): Promise<any> => {
    const { load: fn } = (await import('../../apps/web/src/routes/custodial-accounts/+page.server.ts')) as any;
    return fn({
      locals: { handle: e.handle },
      parent: async () => ({ current: e.entity, switcher: [{ id: e.entity, name: 'E', type: 'trust', role: e.role }] }),
      cookies: { get: (n: string) => (n === 'custodial:group' ? e.cookie : undefined) },
      url: new URL('http://x/custodial-accounts'),
    });
  };
  // POLY-192: `entity` ({id, name} only, for the New account dialog) joins the keys; no role, type or other switcher field rides with it.
  it('returns exactly entity, entityId, canManage, linked, entryAccounts, groupBy, pricesAvailable, totals, byInstitution, byType [red if: a key is added or missing]', async () => {
    const w = await world();
    const d = await load({ handle: w.owner.handle, entity: w.e, role: 'owner' });
    expect(Object.keys(d).sort()).toEqual(['byInstitution', 'byType', 'canManage', 'entity', 'entityId', 'entryAccounts', 'groupBy', 'linked', 'pricesAvailable', 'secondStep', 'totals']); // POLY-216: linked (the cards' adjust reads) and entryAccounts (the Other side)
    expect(d.entity).toEqual({ id: w.e, name: 'E' });
    expect(d).toMatchObject({ entityId: w.e, groupBy: 'institution', pricesAvailable: false, byInstitution: [], byType: [] });
    expect(d.totals.count).toBe(0);
  });
  it.each([['owner', true], ['manager', true], ['viewer', false]] as const)('canManage for a %s is %s [red if: the role is not read from the switcher]', async (role, want) => {
    const w = await world();
    const d = await load({ handle: w[role].handle, entity: w.e, role });
    expect(d.canManage).toBe(want);
  });
  // Item 13: a cookie value x gives institution; type gives type.
  it.each([['type', 'type'], ['institution', 'institution'], ['x', 'institution'], [undefined, 'institution'], ['', 'institution'], ['TYPE', 'institution']])('cookie %j gives groupBy %s', async (cookie, want) => {
    const w = await world();
    const d = await load({ handle: w.owner.handle, entity: w.e, role: 'owner', cookie });
    expect(d.groupBy).toBe(want);
  });
  it('items are the strict DTO (no createdAt, no row columns), both groupings carry them, and a tax-only entity reads as empty [red if: createdAt leaks, or tax authorities count]', async () => {
    const w = await world();
    await post(w.owner.handle, w.e, good({ accountType: 'tax_authority', institution: 'IRS', name: 'IRS' }));
    expect((await load({ handle: w.viewer.handle, entity: w.e, role: 'viewer' })).totals.count).toBe(0);
    await post(w.owner.handle, w.e, good());
    const d = await load({ handle: w.viewer.handle, entity: w.e, role: 'viewer' });
    expect(d.totals).toMatchObject({ count: 1, book: '0.0000', cash: '0.0000', market: '0.0000', unrealized: '0.0000', owed: null });
    for (const g of [...d.byInstitution, ...d.byType]) for (const a of g.accounts) expect(Object.keys(a).sort()).toEqual(['accountType', 'book', 'cash', 'id', 'institution', 'market', 'name', 'numberLast4', 'unrealized']);
    expect(d.byInstitution[0].label).toBe('Bank Y');
    expect(d.byType[0]).toMatchObject({ key: 'checking', label: 'Checking', count: 1 });
  });
  it('a non-member of the current entity gets the empty state and no rows [red if: the load bypasses RLS]', async () => {
    const w = await world();
    await post(w.owner.handle, w.e, good());
    const d = await load({ handle: w.outsider.handle, entity: w.e, role: 'viewer' });
    expect(d.totals.count).toBe(0);
    expect(d.byInstitution).toEqual([]);
  });
});
