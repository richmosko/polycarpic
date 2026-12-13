// POLY-210g §10.8, §8, K7: the three account routes through the real hooks and the real database. POST …/accounts, PATCH …/accounts/{id}
// (exactly one of { name } or { inactive }), DELETE …/accounts/{id}. Answers and codes are the ruling's §8; a viewer's write, a non-member, an unknown or
// malformed entity and a foreign account id are one identical 404 (K7). The categories routes are gone. Each case names its mutant.
// Red today: the routes do not exist (the web-api route table points at accounts/+server.ts, which is not built).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { acct } from './helpers/chart';
import { count, handPost, legs, one, raw, rowsOf, type User, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { must } from './helpers/pg';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

type As = 'owner' | 'manager' | 'viewer' | 'outsider';
const as = (w: World, who: As): User => w[who];
const path = (w: World, tail: string) => `/api/v1/entities/${w.e}${tail}`;
const send = (w: World, who: As, method: 'POST' | 'PATCH' | 'DELETE', tail: string, body?: unknown) => api(method, path(w, tail), { handle: as(w, who).handle, body });
const NOT_FOUND = refused(404, 'not_found');
const key = (w: World, k: string) => acct(db, w.e, k).id;
const add = (w: World, who: As, parentKeyOrId: string, name: string, taxTag?: string) =>
  send(w, who, 'POST', '/accounts', { parentId: /^[0-9a-f-]{36}$/.test(parentKeyOrId) ? parentKeyOrId : key(w, parentKeyOrId), name, ...(taxTag ? { taxTag } : {}) });
const made = async (w: World, parent: string, name: string, tag?: string): Promise<string> => { const a = await add(w, 'manager', parent, name, tag); expect(a.status, a.text).toBe(201); return a.body.id as string; };
const A = 'ZZ';
/** An imported entry with a posted line on `account` (the bank leg on the custodial account, the other side on `account`). */
const use = (w: World, account: string) => { const r = raw(w); return handPost(w, w.manager, [r], legs(w, r, account)); };

describe('POST …/accounts', () => {
  // Mutants: the number or class taken from the client; the answer shape; the audit missing; a manager refused; a viewer admitted.
  it('a manager adds a boat under Assets: 201 {id, number}, 1000-NNN, an asset with no tag and no system_key, one account.created event', async () => {
    const w = await world(db);
    const a = await add(w, 'manager', 'assets', 'Boat');
    expect(a.status, a.text).toBe(201);
    expect(Object.keys(a.body).sort()).toEqual(['id', 'number']);
    expect(a.body.number).toMatch(/^1000-\d{3}$/);
    expect(rowsOf(db, `SELECT class, normal_side, coalesce(tax_tag, ''), coalesce(system_key, '') FROM public.ledger_account WHERE id = '${a.body.id}'`)).toEqual([['asset', 'debit', '', '']]);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE kind = 'account.created' AND payload->>'account_id' = '${a.body.id}'`)).toBe(1);
  });
  it('the owner adds under Liabilities and Equity; a category under a group still takes its tag', async () => {
    const w = await world(db);
    for (const [p, n, tag] of [['liabilities', 'Loan', undefined], ['equity', 'Draw', undefined], ['deductible_expense', 'Charity', 'charitable']] as const) {
      const a = await add(w, 'owner', p, n, tag);
      expect(a.status, a.text).toBe(201);
    }
  });
  // Mutants (K7): a viewer's write answered 403; a non-member answered differently; the write happening anyway.
  it('a viewer, a non-member, an unknown entity and a malformed id all answer one identical 404 not_found, and nothing is written', async () => {
    const w = await world(db);
    const before = count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`);
    const body = { parentId: key(w, 'assets'), name: 'Nope' };
    const answers = [
      await send(w, 'viewer', 'POST', '/accounts', body),
      await send(w, 'outsider', 'POST', '/accounts', body),
      await api('POST', '/api/v1/entities/00000000-0000-4000-8000-00000000dead/accounts', { handle: w.owner.handle, body }),
      await api('POST', '/api/v1/entities/not-a-uuid/accounts', { handle: w.owner.handle, body }),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(NOT_FOUND);
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
  it.each([
    ['bad_name: empty', { name: '' }, 422, 'bad_name'],
    ['bad_name: a bidi override', { name: 'a\u202eb' }, 422, 'bad_name'],
    ['bad_tag: a tag outside the groups (Q4)', { taxTag: 'charitable' }, 422, 'bad_tag'],
    ['invalid: parentId is not a uuid', { parentId: 'not-a-uuid' }, 400, 'invalid'],
    ['invalid: an unknown key (strict body)', { extra: 1 }, 400, 'invalid'],
  ])('%s -> %i %s, nothing written', async (_l, patch, status, code) => {
    const w = await world(db);
    const before = count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`);
    const a = await send(w, 'manager', 'POST', '/accounts', { parentId: key(w, 'assets'), name: 'Okay', ...(patch as object) });
    expect(refusal(a)).toEqual(refused(status as number, code as string));
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
  it('bad_tag: a missing tag under a group is 422', async () => {
    const w = await world(db);
    expect(refusal(await add(w, 'manager', 'deductible_expense', 'Untagged'))).toEqual(refused(422, 'bad_tag'));
  });
  it.each(['suspense', 'st_gain', 'cash_in_transit', 'opening_balance_equity'])('bad_parent: the closed system account %s -> 422', async (k) => {
    const w = await world(db);
    expect(refusal(await add(w, 'manager', k, 'X'))).toEqual(refused(422, 'bad_parent'));
  });
  it('bad_parent: a custodial sub-account and an inactive account; a hand-added liability under Credit cards is 201', async () => {
    const w = await world(db);
    const { custodialOf } = await import('./helpers/posting');
    const chk = await custodialOf(db, w.e, w.manager.handle, 'checking');
    expect(refusal(await add(w, 'manager', chk.account!, 'X'))).toEqual(refused(422, 'bad_parent'));
    const boat = await made(w, 'assets', 'Boat');
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${boat}'`, db);
    expect(refusal(await add(w, 'manager', boat, 'X'))).toEqual(refused(422, 'bad_parent'));
    const card = await add(w, 'manager', 'credit_cards', 'Store card by hand');
    expect(card.status, card.text).toBe(201);
    expect(card.body.number).toMatch(/^2100-\d{3}$/);
  });
  it('duplicate: the same name under one parent in another case is 409; under another parent 201', async () => {
    const w = await world(db);
    const boat = await made(w, 'assets', 'Boat');
    expect(refusal(await add(w, 'manager', 'assets', 'BOAT'))).toEqual(refused(409, 'duplicate'));
    expect((await add(w, 'manager', boat, 'Boat')).status).toBe(201);
  });
});

describe('PATCH …/accounts/{accountId}: exactly one of { name } or { inactive }', () => {
  it('rename: 200 {id}, the audit event carries the id only; a viewer gets 404', async () => {
    const w = await world(db);
    const id = await made(w, 'assets', `Before${A}`);
    const a = await send(w, 'manager', 'PATCH', `/accounts/${id}`, { name: `After${A}` });
    expect([a.status, a.body], a.text).toEqual([200, { id }]);
    expect(one(db, `SELECT name FROM public.ledger_account WHERE id = '${id}'`)).toBe(`After${A}`);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE kind = 'account.renamed' AND payload::text NOT LIKE '%After%' AND payload->>'account_id' = '${id}'`)).toBe(1);
    expect(refusal(await send(w, 'viewer', 'PATCH', `/accounts/${id}`, { name: 'x' }))).toEqual(NOT_FOUND);
  });
  it('a hand-added loan is renamable, active or inactive; a system account and a custodial sub-account are 422 not_editable', async () => {
    const w = await world(db);
    const { custodialOf } = await import('./helpers/posting');
    const loan = await made(w, 'liabilities', 'Loan');
    expect((await send(w, 'manager', 'PATCH', `/accounts/${loan}`, { inactive: true })).status).toBe(200);
    expect((await send(w, 'manager', 'PATCH', `/accounts/${loan}`, { name: 'Loan renamed' })).status).toBe(200);
    const chk = await custodialOf(db, w.e, w.manager.handle, 'checking');
    for (const id of [key(w, 'suspense'), key(w, 'cash'), chk.account!]) expect(refusal(await send(w, 'manager', 'PATCH', `/accounts/${id}`, { name: 'Renamed' }))).toEqual(refused(422, 'not_editable'));
  });
  it.each([['both keys', { name: 'x', inactive: true }], ['neither key', {}], ['an unknown key', { name: 'x', extra: 1 }], ['inactive that is not a boolean', { inactive: 'yes' }]])('%s is 400 invalid', async (_l, body) => {
    const w = await world(db);
    const id = await made(w, 'assets', 'Boat');
    expect(refusal(await send(w, 'manager', 'PATCH', `/accounts/${id}`, body))).toEqual(refused(400, 'invalid'));
  });
  it('inactive: true then false: 200 {id}, one account.inactivated and one account.reactivated event, none with a name', async () => {
    const w = await world(db);
    const id = await made(w, 'assets', 'Boat');
    expect((await send(w, 'manager', 'PATCH', `/accounts/${id}`, { inactive: true })).body).toEqual({ id });
    expect(one(db, `SELECT inactive_at IS NOT NULL FROM public.ledger_account WHERE id = '${id}'`)).toBe('t');
    expect((await send(w, 'manager', 'PATCH', `/accounts/${id}`, { inactive: false })).body).toEqual({ id });
    expect(one(db, `SELECT inactive_at IS NULL FROM public.ledger_account WHERE id = '${id}'`)).toBe('t');
    for (const kind of ['account.inactivated', 'account.reactivated']) expect(count(db, `SELECT count(*) FROM public.audit_event WHERE kind = '${kind}' AND payload->>'account_id' = '${id}' AND payload::text NOT LIKE '%Boat%'`), kind).toBe(1);
  });
  it('inactive refusals: has_children and has_balance, each 422 and nothing changed; the passing twin goes inactive', async () => {
    const w = await world(db);
    const loan = await made(w, 'liabilities', 'Loan');
    await made(w, loan, 'Payable');
    expect(refusal(await send(w, 'manager', 'PATCH', `/accounts/${loan}`, { inactive: true }))).toEqual(refused(422, 'has_children'));
    expect(one(db, `SELECT inactive_at IS NULL FROM public.ledger_account WHERE id = '${loan}'`)).toBe('t');
    const boat = await made(w, 'assets', 'Boat');
    await use(w, boat);
    expect(refusal(await send(w, 'manager', 'PATCH', `/accounts/${boat}`, { inactive: true }))).toEqual(refused(422, 'has_balance'));
    const free = await made(w, 'assets', 'Boat two');
    expect((await send(w, 'manager', 'PATCH', `/accounts/${free}`, { inactive: true })).status).toBe(200);
  });
  it('a viewer, a non-member, a foreign account id and a malformed id are the one 404, for rename and for inactive', async () => {
    const w = await world(db);
    const other = await world(db);
    const id = await made(w, 'assets', 'Boat');
    const theirs = await made(other, 'assets', 'Theirs');
    const answers = [
      await send(w, 'viewer', 'PATCH', `/accounts/${id}`, { inactive: true }), await send(w, 'outsider', 'PATCH', `/accounts/${id}`, { name: 'x' }),
      await send(w, 'manager', 'PATCH', `/accounts/${theirs}`, { name: 'x' }), await send(w, 'manager', 'PATCH', `/accounts/${theirs}`, { inactive: true }),
      await send(w, 'manager', 'PATCH', '/accounts/not-a-uuid', { name: 'x' }),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(NOT_FOUND);
    expect(new Set(answers.map((a) => a.text)).size).toBe(1);
    expect(one(db, `SELECT inactive_at IS NULL FROM public.ledger_account WHERE id = '${id}'`)).toBe('t');
  });
});

describe('DELETE …/accounts/{accountId}', () => {
  it('an unused hand-added account is removed: 204, the row is gone, one account.removed event with ids and no name', async () => {
    const w = await world(db);
    const id = await made(w, 'assets', 'Boat');
    const a = await send(w, 'manager', 'DELETE', `/accounts/${id}`);
    expect(a.status, a.text).toBe(204);
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE id = '${id}'`)).toBe(0);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE kind = 'account.removed' AND payload->>'account_id' = '${id}' AND payload::text NOT LIKE '%Boat%'`)).toBe(1);
  });
  it('an unused category is removed too', async () => {
    const w = await world(db);
    const id = await made(w, 'deductible_expense', 'Charity', 'charitable');
    expect((await send(w, 'manager', 'DELETE', `/accounts/${id}`)).status).toBe(204);
  });
  it('has_children is 409; in_use is 409 for a line; system and custodial are 422 not_editable', async () => {
    const w = await world(db);
    const { custodialOf } = await import('./helpers/posting');
    const loan = await made(w, 'liabilities', 'Loan');
    await made(w, loan, 'Payable');
    expect(refusal(await send(w, 'manager', 'DELETE', `/accounts/${loan}`))).toEqual(refused(409, 'has_children'));
    const cat = await made(w, 'deductible_expense', 'Used', 'charitable');
    await use(w, cat);
    expect(refusal(await send(w, 'manager', 'DELETE', `/accounts/${cat}`))).toEqual(refused(409, 'in_use'));
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE id = '${cat}'`)).toBe(1);
    const chk = await custodialOf(db, w.e, w.manager.handle, 'checking');
    for (const id of [key(w, 'suspense'), chk.account!]) expect(refusal(await send(w, 'manager', 'DELETE', `/accounts/${id}`))).toEqual(refused(422, 'not_editable'));
  });
  it('a viewer, a non-member, a foreign id and a malformed id are the one 404; nothing is removed', async () => {
    const w = await world(db);
    const other = await world(db);
    const id = await made(w, 'assets', 'Boat');
    const theirs = await made(other, 'assets', 'Theirs');
    const answers = [await send(w, 'viewer', 'DELETE', `/accounts/${id}`), await send(w, 'outsider', 'DELETE', `/accounts/${id}`), await send(w, 'manager', 'DELETE', `/accounts/${theirs}`), await send(w, 'manager', 'DELETE', '/accounts/not-a-uuid')];
    for (const a of answers) expect(refusal(a)).toEqual(NOT_FOUND);
    expect(new Set(answers.map((a) => a.text)).size).toBe(1);
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE id IN ('${id}', '${theirs}')`)).toBe(2);
  });
});

describe('the categories routes are gone (ruling §8) and the rate bucket is renamed', () => {
  const routes = join(import.meta.dirname, '../../apps/web/src/routes/api/v1/entities/[id]');
  it('no categories directory under the entity routes; the accounts routes exist', () => {
    expect(existsSync(join(routes, 'categories'))).toBe(false);
    expect(existsSync(join(routes, 'accounts', '+server.ts'))).toBe(true);
    expect(existsSync(join(routes, 'accounts', '[accountId]', '+server.ts'))).toBe(true);
  });
  // Mutants: the old 'category' bucket kept; the limit left at 10; account and category sharing a counter.
  it('the account bucket allows 60 per account per minute and refuses the 61st; the category bucket no longer exists', async () => {
    const m: any = await import('../../apps/web/src/lib/server/rate-limit.ts');
    const rl = m.createRateLimiter(() => 0);
    const got = Array.from({ length: 61 }, () => rl.take('account', 'user-a', null));
    expect(got.slice(0, 60).every(Boolean)).toBe(true);
    expect(got[60]).toBe(false);
    expect(rl.take('account', 'user-b', null)).toBe(true);
    const src = (await import('node:fs')).readFileSync(join(import.meta.dirname, '../../apps/web/src/lib/server/rate-limit.ts'), 'utf8');
    expect(src).not.toMatch(/'category'/);
  });
});

describe('a manager of both entities cannot reach one entity\'s account through the other\'s path (the path entity filter, not RLS)', () => {
  // Mutants: the route or the definer filters by account id alone; a parent of another entity accepted. RLS cannot help here: the caller may see both.
  it('PATCH, DELETE and a POST under a foreign parent answer the one 404 or bad_parent, and nothing changes', async () => {
    const w = await world(db);
    const other = await world(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${other.e}', '${w.manager.id}', 'manager')`, db);
    const theirs = await made(other, 'assets', 'Theirs');
    const answers = [await send(w, 'manager', 'PATCH', `/accounts/${theirs}`, { name: 'x' }), await send(w, 'manager', 'PATCH', `/accounts/${theirs}`, { inactive: true }), await send(w, 'manager', 'DELETE', `/accounts/${theirs}`)];
    for (const a of answers) expect(refusal(a)).toEqual(NOT_FOUND);
    const child = await add(w, 'manager', theirs, 'Sneaky');
    expect(refusal(child)).toEqual(NOT_FOUND); // an unseen parent, exactly: not a created row, not a database error
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE id = '${theirs}' AND name = 'Theirs' AND inactive_at IS NULL`)).toBe(1);
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}' AND name = 'Sneaky'`)).toBe(0);
  });
});
