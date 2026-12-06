// POLY-64c area (e): the link and map routes, on a real database through the real hooks (helpers/web-api.ts), as tests/db/custodial-api.test.ts does.
//   POST  /api/v1/entities/{id}/connections                      (arch-ruling.md 6; K21-K23, RC1, RC10 for the recipient key)
//   PATCH /api/v1/entities/{id}/provider-accounts/{pa}           (the mapping; manager and up; no step-up; limit 'map')
// Every refusal asserts status AND exact body; each has a positive case. Titles end [red if: <wrong build>].
// This file holds the PATCH half and what does not depend on the recipient key. The POST half waits for RC10's texts (see the end).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/sql';
import { seedAccount, seedConnection } from './helpers/import';
import { hashHex, sessionWithHandle } from './helpers/handle';
import { api, connect, disconnect, refused, refusal, signedIn } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const one = (sql: string) => must(sql, db).rows[0]![0]!;
const count = (sql: string) => Number(one(sql));
const patchPath = (e: string, pa: string) => `/api/v1/entities/${e}/provider-accounts/${pa}`;
const patch = (handle: string, e: string, pa: string, body: unknown) => api('PATCH', patchPath(e, pa), { handle, body });

/** An owner with a Trust and a manager and a viewer seated on it, an outsider, a fake connection linked by the manager with one account, and two custodial accounts. */
async function world() {
  const owner = signedIn(db);
  const manager = signedIn(db);
  const viewer = signedIn(db);
  const outsider = signedIn(db);
  const made = await api('POST', '/api/v1/entities', { handle: owner.handle, body: { name: `Trust ${owner.id.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor' } });
  expect(made.status, made.text).toBe(201);
  const e: string = made.body.id;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${manager.id}', 'manager'), ('${e}', '${viewer.id}', 'viewer')`, db);
  const connection = seedConnection(db, e, manager.id);
  const pa = seedAccount(db, e, connection, 'fake-1', 'Fake Checking');
  const cust = (name: string) => one(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${e}', '${name}', 'Bank Y', 'checking') RETURNING id`);
  return { e, owner, manager, viewer, outsider, connection, pa, ca1: cust('Main'), ca2: cust('Second') };
}
type W = Awaited<ReturnType<typeof world>>;
const row = (pa: string) => must(`SELECT custodial_account_id, tracked FROM public.provider_account WHERE id = '${pa}'`, db).rows[0]!;
const mapped = (e: string) => count(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${e}' AND kind = 'provider_account.mapped'`);

describe('PATCH: the mapping', () => {
  it.each([['owner'], ['manager']] as const)('a %s maps an account: 200, the account in the ruled shape, the row updated, one audit_event [red if: the shape, the write or the audit differ]', async (who) => {
    const w = await world();
    const r = await patch(w[who].handle, w.e, w.pa, { custodialAccountId: w.ca1 });
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body).toEqual({ id: w.pa, name: 'Fake Checking', numberMask: null, tracked: true, custodialAccountId: w.ca1 });
    expect(row(w.pa)).toEqual([w.ca1, 't']);
    expect(mapped(w.e)).toBe(1);
  });
  // K22, ruling 6: mapping needs no step-up. The fixture session carries a fresh stamp, so this case uses a session that has passed none.
  it('mapping needs no step-up: a session that has passed none maps, 200 [red if: the route asks for step-up]', async () => {
    const w = await world();
    const bare = sessionWithHandle(db, w.manager.id);
    expect(one(`SELECT coalesce(s.recent_auth_at::text, '') FROM public.session s JOIN app.session_handle h ON h.session_id = s.id WHERE h.handle_hash = decode('${hashHex(bare.handle)}', 'hex')`), 'the fixture session carries no stamp').toBe('');
    const r = await patch(bare.handle, w.e, w.pa, { custodialAccountId: w.ca1 });
    expect(r.status, r.text).toBe(200);
  });
  it('null unmaps; the audit_event records from and to; tracked changes with it [red if: null is refused or the audit payload differs]', async () => {
    const w = await world();
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1 })).status).toBe(200);
    const r = await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: null, tracked: false });
    expect(r.status, r.text).toBe(200);
    expect(r.body).toEqual({ id: w.pa, name: 'Fake Checking', numberMask: null, tracked: false, custodialAccountId: null });
    expect(row(w.pa)).toEqual([null, 'f']);
    const payloads = must(`SELECT payload::text FROM public.audit_event WHERE entity_id = '${w.e}' AND kind = 'provider_account.mapped' ORDER BY created_at`, db).rows.map((x) => JSON.parse(x[0]!));
    expect(payloads).toEqual([{ provider_account_id: w.pa, from: null, to: w.ca1 }, { provider_account_id: w.pa, from: w.ca1, to: null }]);
  });
  // Ruling: the audit event is written by an AFTER UPDATE trigger when custodial_account_id changes. A tracked-only change is not a mapping.
  it('a change of tracked alone writes no provider_account.mapped event, and re-sending the same mapping writes none [red if: the trigger fires on any UPDATE]', async () => {
    const w = await world();
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: null, tracked: false })).status).toBe(200);
    expect(mapped(w.e)).toBe(0);
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1 })).status).toBe(200);
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1 })).status).toBe(200);
    expect(mapped(w.e)).toBe(1);
  });
  it('the audit event carries no grant, hash or sealed column (K11, K24)', async () => {
    const w = await world();
    await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1 });
    const text = one(`SELECT payload::text FROM public.audit_event WHERE entity_id = '${w.e}' AND kind = 'provider_account.mapped'`);
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['from', 'provider_account_id', 'to']);
  });

  // The body is strict: { custodialAccountId: uuid | null, tracked?: boolean }. 400 {"code":"invalid"}, no write, beside a valid positive.
  const BAD: [string, unknown][] = [
    ['an extra key', { custodialAccountId: null, name: 'renamed' }],
    ['an extra key that names the connection', { custodialAccountId: null, connectionId: '00000000-0000-4000-8000-000000000001' }],
    ['custodialAccountId missing', { tracked: false }],
    ['custodialAccountId not a uuid', { custodialAccountId: 'abc' }],
    ['custodialAccountId a number', { custodialAccountId: 1 }],
    ['tracked not a boolean', { custodialAccountId: null, tracked: 'false' }],
    ['an empty object', {}],
    ['an array', []],
    ['null', null],
  ];
  it.each(BAD)('%s is 400 {"code":"invalid"} with the row unchanged [red if: the body is lax]', async (_name, body) => {
    const w = await world();
    const before = JSON.stringify([row(w.pa), mapped(w.e)]);
    const r = await patch(w.manager.handle, w.e, w.pa, body);
    expect(refusal(r)).toEqual(refused(400, 'invalid'));
    expect(r.text).toBe('{"code":"invalid"}');
    expect(JSON.stringify([row(w.pa), mapped(w.e)])).toBe(before);
  });

  // Ten a minute per account, then 429 too_many with no write (K23); the 10th is the positive.
  it("ten maps in a minute pass and the eleventh is 429 too_many with the row unchanged [red if: the 'map' action has no limit or a different one]", async () => {
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((r) => setTimeout(r, left + 200));
    const w = await world();
    for (let i = 0; i < 10; i++) {
      const r = await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: null, tracked: i % 2 === 0 });
      expect(r.status, `request ${i + 1}: ${r.text}`).toBe(200);
    }
    expect(row(w.pa)).toEqual([null, 'f']);
    const eleventh = await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: null, tracked: true });
    expect(refusal(eleventh)).toEqual(refused(429, 'too_many'));
    expect(row(w.pa), 'the eleventh wrote nothing').toEqual([null, 'f']);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// OPEN, waiting on texts and not guessed (a gap goes to the lead; tests take texts from the rulings only):
//   - viewer / non-member / unknown entity / unknown or foreign provider_account / non-uuid ids on PATCH and POST: the exact-texts table says
//     the link route's viewer is "403, existing forbidden shape", but no route in the tree answers 403 forbidden (the custodial and members
//     routes answer 404 not_found). The status and body for each of these are needed from the ruling.
//   - PATCH to another entity's custodial account (the composite FK, 23503): the status and code the route answers.
//   - POST link: needs RC10 (the recipient key's variable, format, and the fail-closed status and text) before any case can run, including
//     the 201 body, RC1 (linked_by_user_id is the caller; naming it is 42501), the audit event, the grant row, step-up, the 11th request,
//     and the sealed columns never reaching the body.
