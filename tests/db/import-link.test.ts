// POLY-64c area (e): the link and map routes, on a real database through the real hooks (helpers/web-api.ts), as tests/db/custodial-api.test.ts does.
//   POST  /api/v1/entities/{id}/connections                      (arch-ruling.md 6; K21-K23, RC1, RC10 for the recipient key)
//   PATCH /api/v1/entities/{id}/provider-accounts/{pa}           (the mapping; manager and up; POLY-220: step-up only where the map opens or ends a feed range; limit 'map'; body {custodialAccountId, feedStart?})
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
  // POLY-209: bare keeps this fixture's chart as before 0060
  const made = await api('POST', '/api/v1/entities', { handle: owner.handle, body: { name: `Trust ${owner.id.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
  expect(made.status, made.text).toBe(201);
  const e: string = made.body.id;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${manager.id}', 'manager'), ('${e}', '${viewer.id}', 'viewer')`, db);
  const connection = seedConnection(db, e, manager.id);
  const pa = seedAccount(db, e, connection, 'fake-1', 'Fake Checking');
  const cust = (name: string) => one(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${e}', '${name}', 'Bank Y', 'checking') RETURNING id`);
  return { e, owner, manager, viewer, outsider, connection, pa, ca1: cust('Main'), ca2: cust('Second') };
}
type W = Awaited<ReturnType<typeof world>>;
const row = (pa: string) => must(`SELECT coalesce(custodial_account_id::text, 'NULL'), tracked FROM public.provider_account WHERE id = '${pa}'`, db).rows[0]!;
const mapped = (e: string) => count(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${e}' AND kind = 'provider_account.mapped'`);

describe('PATCH: the mapping', () => {
  it.each([['owner'], ['manager']] as const)('a %s maps an account: 200, the account in the ruled shape, the row updated, one audit_event [red if: the shape, the write or the audit differ]', async (who) => {
    const w = await world();
    const r = await patch(w[who].handle, w.e, w.pa, { custodialAccountId: w.ca1, feedStart: '2026-01-05' });
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body).toEqual({ id: w.pa, name: 'Fake Checking', numberMask: null, tracked: true, custodialAccountId: w.ca1 });
    expect(row(w.pa)).toEqual([w.ca1, 't']);
    expect(mapped(w.e)).toBe(1);
  });
  // POLY-220 (P2, ruling §1): a map that OPENS a range needs a fresh step-up, enforced in the definer; a map that changes no range needs none (K22 now reads: only where a range moves).
  it('a session that has passed no step-up: a map that opens a range is 403 step_up_required with nothing written; an unmap of an unmapped account (no range moves) is 200', async () => {
    const w = await world();
    const bare = sessionWithHandle(db, w.manager.id);
    expect(one(`SELECT coalesce(s.recent_auth_at::text, '') FROM public.session s JOIN app.session_handle h ON h.session_id = s.id WHERE h.handle_hash = decode('${hashHex(bare.handle)}', 'hex')`), 'the fixture session carries no stamp').toBe('');
    const r = await patch(bare.handle, w.e, w.pa, { custodialAccountId: w.ca1, feedStart: '2026-01-05' });
    expect(refusal(r)).toEqual(refused(403, 'step_up_required'));
    expect(row(w.pa)[0]).toBe('NULL');
    expect((await patch(bare.handle, w.e, w.pa, { custodialAccountId: null })).status).toBe(200);
  });
  it('null unmaps; the audit_event records from and to; the definer sets tracked false [red if: null is refused or the audit payload differs]', async () => {
    const w = await world();
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1, feedStart: '2026-01-05' })).status).toBe(200);
    const r = await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: null });
    expect(r.status, r.text).toBe(200);
    expect(r.body).toEqual({ id: w.pa, name: 'Fake Checking', numberMask: null, tracked: false, custodialAccountId: null });
    expect(row(w.pa)).toEqual(['NULL', 'f']);
    const payloads = must(`SELECT payload::text FROM public.audit_event WHERE entity_id = '${w.e}' AND kind = 'provider_account.mapped' ORDER BY created_at`, db).rows.map((x) => JSON.parse(x[0]!));
    expect(payloads).toEqual([{ provider_account_id: w.pa, from: null, to: w.ca1 }, { provider_account_id: w.pa, from: w.ca1, to: null }]);
  });
  // The audit event is written when custodial_account_id changes. POLY-220: tracked leaves the body, so a no-op call (unmapping an unmapped account) writes none; re-sending a mapping writes none either.
  it('unmapping an unmapped account writes no provider_account.mapped event, and re-sending the same mapping writes none [red if: the trigger fires on any UPDATE]', async () => {
    const w = await world();
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: null })).status).toBe(200);
    expect(mapped(w.e)).toBe(0);
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1, feedStart: '2026-01-05' })).status).toBe(200);
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1 })).status).toBe(200);
    expect(mapped(w.e)).toBe(1);
  });
  it('the audit event carries no grant, hash or sealed column (K11, K24)', async () => {
    const w = await world();
    await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1, feedStart: '2026-01-05' });
    const text = one(`SELECT payload::text FROM public.audit_event WHERE entity_id = '${w.e}' AND kind = 'provider_account.mapped'`);
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['from', 'provider_account_id', 'to']);
  });

  // The body is strict: { custodialAccountId: uuid | null, feedStart?: date } (tracked is gone, POLY-220). 400 {"code":"invalid"}, no write, beside a valid positive.
  const BAD: [string, unknown][] = [
    ['an extra key', { custodialAccountId: null, name: 'renamed' }],
    ['an extra key that names the connection', { custodialAccountId: null, connectionId: '00000000-0000-4000-8000-000000000001' }],
    ['custodialAccountId missing', { feedStart: '2026-01-05' }],
    ['the removed tracked key', { custodialAccountId: null, tracked: false }],
    ['feedStart not a date', { custodialAccountId: '00000000-0000-4000-8000-0000000000fd', feedStart: 'soon' }],
    ['custodialAccountId not a uuid', { custodialAccountId: 'abc' }],
    ['custodialAccountId a number', { custodialAccountId: 1 }],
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

  // POLY-253 (Principal @ 71fb7d0a9): sixty a minute per account, then 429 too_many with no write (K23); the 60th is the positive. The limiter's window is fixed
  // (rate-limit.ts), so a run that crosses a minute boundary is detected and run once more from the start of a fresh window: a crossing, never a retry for colour.
  it("sixty maps in a minute pass and the sixty-first is 429 too_many with the row unchanged [red if: the 'map' action keeps 10, or has no limit]", async () => {
    const w = await world();
    const minute = () => Math.floor(Date.now() / 60_000);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt === 1) await new Promise((r) => setTimeout(r, 60_000 - (Date.now() % 60_000) + 200));
      const began = minute();
      for (let i = 0; i < 60; i++) {
        const r = await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: null });
        expect(r.status, `request ${i + 1}: ${r.text}`).toBe(200);
      }
      expect(row(w.pa)[0]).toBe('NULL');
      const last = await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: null });
      if (minute() !== began) continue;
      expect(refusal(last)).toEqual(refused(429, 'too_many'));
      expect(row(w.pa)[0], 'the sixty-first wrote nothing').toBe('NULL');
      return;
    }
    throw new Error('two runs crossed a minute boundary: 61 requests took over a minute');
  }, 180_000);
});

// RC12: a viewer, a non-member, an unknown entity or account and a non-uuid id are all 404 {code:'not_found'}, decided by the database's refusal;
// mapping to another entity's custodial account is the same 404 (the composite FK, 23503). Each refusal leaves the row unchanged and sits beside a positive.
describe('PATCH: refusals are 404 not_found (RC12)', () => {
  const NF = refused(404, 'not_found');
  it('a viewer, a non-member and an unknown entity are 404 with the row unchanged; the manager then maps (positive) [red if: a viewer writes, or the status or body differ]', async () => {
    const w = await world();
    const before = JSON.stringify([row(w.pa), mapped(w.e)]);
    for (const [who, handle] of [['viewer', w.viewer.handle], ['non-member', w.outsider.handle]] as const) {
      const r = await patch(handle, w.e, w.pa, { custodialAccountId: w.ca1, feedStart: '2026-01-05' });
      expect(refusal(r), who).toEqual(NF);
      expect(r.text).toBe('{"code":"not_found"}');
    }
    expect(refusal(await patch(w.manager.handle, '00000000-0000-4000-8000-0000000000ff', w.pa, { custodialAccountId: w.ca1, feedStart: '2026-01-05' })), 'unknown entity').toEqual(NF);
    expect(JSON.stringify([row(w.pa), mapped(w.e)])).toBe(before);
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1, feedStart: '2026-01-05' })).status).toBe(200);
  });
  it('an unknown account, a non-uuid account and a non-uuid entity are 404 [red if: a bad id is 400 or 500]', async () => {
    const w = await world();
    expect(refusal(await patch(w.manager.handle, w.e, '00000000-0000-4000-8000-0000000000fe', { custodialAccountId: null })), 'unknown account').toEqual(NF);
    expect(refusal(await patch(w.manager.handle, w.e, 'not-a-uuid', { custodialAccountId: null })), 'non-uuid account').toEqual(NF);
    expect(refusal(await patch(w.manager.handle, 'not-a-uuid', w.pa, { custodialAccountId: null })), 'non-uuid entity').toEqual(NF);
  });
  // The account exists, but under another entity of the same caller: the entity in the path is not the account's.
  it("an account of another entity, named through this entity's path, is 404 and unchanged [red if: the update matches on the account id alone]", async () => {
    const w = await world();
    // POLY-209: bare keeps this fixture's chart as before 0060
    const e2 = (await api('POST', '/api/v1/entities', { handle: w.owner.handle, body: { name: `Other ${w.owner.id.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } })).body.id as string;
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e2}', '${w.manager.id}', 'manager')`, db);
    const c2 = seedConnection(db, e2, w.manager.id);
    const pa2 = seedAccount(db, e2, c2, 'fake-1');
    const before = JSON.stringify(row(pa2));
    expect(refusal(await patch(w.manager.handle, w.e, pa2, { custodialAccountId: null }))).toEqual(NF);
    expect(JSON.stringify(row(pa2))).toBe(before);
    expect((await patch(w.manager.handle, e2, pa2, { custodialAccountId: null })).status, 'the right path works').toBe(200);
  });
  // The composite FK (entity_id, custodial_account_id): wrong build, a key on the account id alone.
  it("mapping to another entity's custodial account is 404 not_found with the row unchanged, beside a same-entity 200 [red if: the FK is on custodial_account_id alone]", async () => {
    const w = await world();
    // POLY-209: bare keeps this fixture's chart as before 0060
    const e2 = (await api('POST', '/api/v1/entities', { handle: w.owner.handle, body: { name: `Other ${w.owner.id.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } })).body.id as string;
    const foreign = one(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${e2}', 'Foreign', 'Bank Y', 'checking') RETURNING id`);
    const before = JSON.stringify([row(w.pa), mapped(w.e)]);
    expect(refusal(await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: foreign, feedStart: '2026-01-05' }))).toEqual(NF);
    expect(JSON.stringify([row(w.pa), mapped(w.e)])).toBe(before);
    expect((await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: w.ca1, feedStart: '2026-01-05' })).status).toBe(200);
  });
  it('an unknown custodial account id (a uuid that names nothing) is 404 as well, and a non-uuid one is 400 invalid', async () => {
    const w = await world();
    expect(refusal(await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: '00000000-0000-4000-8000-0000000000fd' }))).toEqual(NF);
    expect(refusal(await patch(w.manager.handle, w.e, w.pa, { custodialAccountId: 'abc' }))).toEqual(refused(400, 'invalid'));
  });
});
