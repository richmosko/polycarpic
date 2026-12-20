// POLY-65f row 8, moved by POLY-210 from …/categories to …/accounts (ruling §8): the routes through the real hooks and the real database (ruling §8, §10.8, Addenda 4 and 7; S19-S22, S30, S37, S38).
// Answers and codes come from the ruling: 201 {id,number}, 200 {id}, refusals {code} with invalid 400, not_found 404, duplicate 409,
// bad_parent / bad_tag / bad_name / range_full 422, stale 409. A viewer's write, a non-member, an unknown or malformed entity and a foreign
// account id are one identical 404 (S22, S38). Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { acct } from './helpers/chart';
import { count, one, raw, rowsOf, world, type User, type World } from './helpers/posting';
import { must } from './helpers/pg';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

type As = 'owner' | 'manager' | 'viewer' | 'outsider';
const as = (w: World, who: As): User => w[who];
const path = (w: World, tail: string) => `/api/v1/entities/${w.e}${tail}`;
const get = (w: World, who: As, tail: string) => api('GET', path(w, tail), { handle: as(w, who).handle });
const send = (w: World, who: As, method: 'POST' | 'PATCH' | 'PUT', tail: string, body: unknown) => api(method, path(w, tail), { handle: as(w, who).handle, body });
const NOT_FOUND = refused(404, 'not_found');
const group = (w: World, key: string) => acct(db, w.e, key);
const addCat = (w: World, who: As, o: { parentId?: string; name?: string; taxTag?: string } = {}) =>
  send(w, who, 'POST', '/accounts', { parentId: o.parentId ?? group(w, 'deductible_expense').id, name: o.name ?? 'Charity', taxTag: o.taxTag ?? 'charitable' });
const A = 'ZZ'; // letters-only run id for names: digits in a name break exact text matches elsewhere

describe('POST …/accounts', () => {
  // Mutants: the number not computed by the server; the answer shape; the audit missing; a manager refused.
  it('a manager adds a category: 201 {id, number}, the number is the server\'s, the row is a tagged category with no system_key, and one audit event', async () => {
    const w = await world(db);
    const a = await addCat(w, 'manager');
    expect(a.status, a.text).toBe(201);
    expect(Object.keys(a.body).sort()).toEqual(['id', 'number']);
    expect(a.body.number).toBe(`${Number(group(w, 'deductible_expense').number) + 50}`);
    expect(rowsOf(db, `SELECT name, coalesce(tax_tag, ''), coalesce(system_key, ''), parent_id = '${group(w, 'deductible_expense').id}' FROM public.ledger_account WHERE id = '${a.body.id}'`)).toEqual([['Charity', 'charitable', '', 't']]);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE kind = 'account.created' AND payload->>'account_id' = '${a.body.id}'`)).toBe(1);
  });
  // Mutants (S22): a viewer's write answered 403 (an oracle of the role), a non-member answered differently, the write happening anyway.
  it('a viewer, a non-member, an unknown entity and a malformed id all answer one identical 404 not_found, and nothing is written', async () => {
    const w = await world(db);
    const before = count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`);
    const body = { parentId: group(w, 'deductible_expense').id, name: 'Nope', taxTag: 'charitable' };
    const answers = [
      await send(w, 'viewer', 'POST', '/accounts', body),
      await send(w, 'outsider', 'POST', '/accounts', body),
      await api('POST', `/api/v1/entities/00000000-0000-4000-8000-00000000dead/accounts`, { handle: w.owner.handle, body }),
      await api('POST', `/api/v1/entities/not-a-uuid/accounts`, { handle: w.owner.handle, body }),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(NOT_FOUND);
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
  // Mutants: each ruled refusal answering another code or status; a refusal writing a row.
  it.each([
    ['bad_name: empty', { name: '' }, 422, 'bad_name'],
    ['bad_name: 121 characters', { name: 'n'.repeat(121) }, 422, 'bad_name'],
    ['bad_name: a bidi override', { name: 'a\u202eb' }, 422, 'bad_name'],
    ['bad_tag: a tag of another group', { taxTag: 'interest' }, 422, 'bad_tag'],
    ['bad_tag: an unknown tag', { taxTag: 'made_up' }, 422, 'bad_tag'],
    ['invalid: parentId is not a uuid', { parentId: 'not-a-uuid' }, 400, 'invalid'],
    ['invalid: an unknown key (strict body)', { extra: 1 }, 400, 'invalid'],
  ])('%s -> %i %s, nothing written', async (_l, patch, status, code) => {
    const w = await world(db);
    const before = count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`);
    const a = await send(w, 'manager', 'POST', '/accounts', { parentId: group(w, 'deductible_expense').id, name: 'Okay', taxTag: 'charitable', ...(patch as object) });
    expect(refusal(a)).toEqual(refused(status as number, code as string));
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
  it.each(['suspense', 'st_gain', 'cash_in_transit', 'opening_balance_equity'])('bad_parent: the closed system account %s is not a parent -> 422', async (key) => {
    const w = await world(db);
    const a = await addCat(w, 'manager', { parentId: acct(db, w.e, key).id });
    expect(refusal(a)).toEqual(refused(422, 'bad_parent'));
  });
  it("a parent of another entity answers bad_parent or not_found, never a created row", async () => {
    const w = await world(db);
    const other = await world(db);
    const a = await addCat(w, 'manager', { parentId: group(other, 'deductible_expense').id });
    expect([404, 422]).toContain(a.status);
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}' AND name = 'Charity'`)).toBe(0);
  });
  // Addendum 1(a): duplicate sibling names (case-insensitive) answer 409 duplicate; another parent and entity pass.
  it('a same-name sibling in another case is 409 duplicate; the same name under another parent is 201', async () => {
    const w = await world(db);
    const first = await addCat(w, 'manager', { name: 'Groceries' });
    expect(first.status, first.text).toBe(201);
    expect(refusal(await addCat(w, 'manager', { name: 'GROCERIES' }))).toEqual(refused(409, 'duplicate'));
    const under = await addCat(w, 'manager', { parentId: first.body.id, name: 'Groceries' });
    expect(under.status, under.text).toBe(201);
  });
});

describe('PATCH …/accounts/{accountId}', () => {
  it('a manager renames a category: 200 {id}; the audit event carries the id only; a viewer gets 404', async () => {
    const w = await world(db);
    const made = await addCat(w, 'manager', { name: `Before${A}` });
    const a = await send(w, 'manager', 'PATCH', `/accounts/${made.body.id}`, { name: `After${A}` });
    expect([a.status, a.body], a.text).toEqual([200, { id: made.body.id }]);
    expect(one(db, `SELECT name FROM public.ledger_account WHERE id = '${made.body.id}'`)).toBe(`After${A}`);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE kind = 'account.renamed' AND payload::text NOT LIKE '%After%' AND payload->>'account_id' = '${made.body.id}'`)).toBe(1);
    expect(refusal(await send(w, 'viewer', 'PATCH', `/accounts/${made.body.id}`, { name: 'x' }))).toEqual(NOT_FOUND);
  });
  // Mutant: a system account (or a custodial sub-account) renamed through the category route.
  it.each(['income', 'st_gain', 'suspense', 'cash'])('the system account %s is not renamable: 422 not_editable', async (key) => {
    const w = await world(db);
    expect(refusal(await send(w, 'manager', 'PATCH', `/accounts/${acct(db, w.e, key).id}`, { name: 'Renamed' }))).toEqual(refused(422, 'not_editable'));
    expect(one(db, `SELECT name FROM public.ledger_account WHERE id = '${acct(db, w.e, key).id}'`)).not.toBe('Renamed');
  });
  it('a rename into a sibling clash is 409 duplicate; a foreign or malformed account id is the 404', async () => {
    const w = await world(db);
    const other = await world(db);
    await addCat(w, 'manager', { name: 'One' });
    const two = await addCat(w, 'manager', { name: 'Two' });
    expect(refusal(await send(w, 'manager', 'PATCH', `/accounts/${two.body.id}`, { name: 'ONE' }))).toEqual(refused(409, 'duplicate'));
    const theirs = await addCat(other, 'owner', { name: 'Theirs' });
    expect(refusal(await send(w, 'manager', 'PATCH', `/accounts/${theirs.body.id}`, { name: 'x' }))).toEqual(NOT_FOUND);
    expect(refusal(await send(w, 'manager', 'PATCH', `/accounts/not-a-uuid`, { name: 'x' }))).toEqual(NOT_FOUND);
  });
});

describe('GET …/chart (Addendum 7: ChartTree)', () => {
  // Mutants: not every account a row; roots missing; not in number order (text, C collation); flags true outside the four groups.
  it('one row per account in number order, roots included; a system row has no edit flags (canRename, canRemove, canDeactivate false)', async () => {
    const w = await world(db);
    const a = await get(w, 'manager', '/chart');
    expect(a.status, a.text).toBe(200);
    expect(Object.keys(a.body).sort()).toEqual(['accounts', 'asOf', 'canEdit', 'equity', 'pageCustodialTypes', 'period', 'tags']);
    const accounts: any[] = a.body.accounts;
    const dbRows = rowsOf(db, `SELECT id, number FROM public.ledger_account WHERE entity_id = '${w.e}' ORDER BY number COLLATE "C"`);
    expect(accounts.map((r) => [r.id, r.number])).toEqual(dbRows);
    for (const r of accounts) {
      expect(Object.keys(r).sort(), r.number).toEqual(['add', 'balance', 'canAdjust', 'canDeactivate', 'canEnter', 'canMove', 'canOpen', 'canReactivate', 'canRemove', 'canRename', 'class', 'contra', 'contraLock', 'custodial', 'depth', 'feedRanges', 'group', 'id', 'inactive', 'name', 'natureClass', 'normalSide', 'number', 'opening', 'parentId', 'postable', 'systemKey', 'taxTag', 'total']);
      if (r.id === acct(db, w.e, 'suspense').id || r.parentId === null) expect([r.canRename, r.canRemove, r.canDeactivate], `${r.number} is kept by the books`).toEqual([false, false, false]);
    }
    expect(accounts.filter((r) => r.parentId === null).map((r) => r.number)).toEqual(['1000', '2000', '3000', '4000', '5000']); // POLY-243 K1: five top levels
    expect(a.body.canEdit).toBe(true);
  });
  // Mutant: the custodial marker on a plain account, or missing on a custodial sub-account.
  it('the custodial marker is on every row of a custodial account and on no other row, with exactly its five fields', async () => {
    const w = await world(db);
    const a = await get(w, 'owner', '/chart');
    const marked = a.body.accounts.filter((r: any) => r.custodial !== null);
    expect(marked.map((r: any) => r.id)).toEqual(rowsOf(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND custodial_account_id IS NOT NULL ORDER BY number COLLATE "C"`).map((r) => r[0]));
    expect(marked.length).toBeGreaterThan(0);
    for (const r of marked) expect(Object.keys(r.custodial).sort()).toEqual(['accountType', 'id', 'institution', 'name', 'numberLast4']);
  });
  // S37: a viewer's ChartTree holds nothing it could not already read; the tree is the same minus canEdit.
  it('a viewer gets the same accounts and tags as a manager and canEdit false; no field outside what ledger_account and custodial_account expose', async () => {
    const w = await world(db);
    const m = await get(w, 'manager', '/chart');
    const v = await get(w, 'viewer', '/chart');
    expect(v.status).toBe(200);
    // POLY-210 §8: the hints (add and the four flags) say what this caller's write would do, so a viewer's are off; everything else is the manager's.
    const hint = ({ add, canRename, canDeactivate, canReactivate, canRemove, canEnter, canOpen, canAdjust, feedRanges, canMove, ...rest }: any) => rest; // POLY-212: canMove is a manager's hint too // POLY-216: canAdjust and feedStart are a manager's reads of a linked account
    expect(v.body.accounts.map(hint)).toEqual(m.body.accounts.map(hint));
    expect(v.body.accounts.every((r: any) => r.add === null && !r.canRename && !r.canDeactivate && !r.canReactivate && !r.canRemove && !r.canEnter && !r.canOpen && !r.canAdjust && !r.canMove && Array.isArray(r.feedRanges) && r.feedRanges.length === 0)).toBe(true); // Addendum 5 section 9: an empty array on every row, never null; a viewer's ranges come from the card read
    expect(v.body.tags).toEqual(m.body.tags);
    expect([m.body.canEdit, v.body.canEdit]).toEqual([true, false]);
    expect(JSON.stringify(v.body)).not.toMatch(/number_mask|numberMask|created_by|actor/i);
  });
  // S38: membership is checked before the read. Non-member, unknown, malformed id: one identical 404; a canary from another entity never appears.
  it('a non-member, an unknown and a malformed entity answer one identical 404, with no trace of another entity\'s account', async () => {
    const w = await world(db);
    const other = await world(db);
    await addCat(other, 'owner', { name: 'XCANARYCHART' });
    const answers = [
      await get(w, 'outsider', '/chart'),
      await api('GET', `/api/v1/entities/00000000-0000-4000-8000-00000000dead/chart`, { handle: w.owner.handle }),
      await api('GET', `/api/v1/entities/not-a-uuid/chart`, { handle: w.owner.handle }),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(NOT_FOUND);
    expect(new Set(answers.map((a) => a.text)).size).toBe(1);
    expect((await get(w, 'owner', '/chart')).text).not.toContain('XCANARYCHART');
  });
});

describe('GET and PUT …/provider-categories', () => {
  const put = (w: World, who: As, o: { providerCategory?: string; accountId?: string | null; mapVersion?: number; provider?: string; extra?: object } = {}) =>
    send(w, who, 'PUT', '/provider-categories', { provider: o.provider ?? 'fake', providerCategory: o.providerCategory ?? 'FOOD_AND_DRINK_GROCERIES', accountId: o.accountId === undefined ? undefined : o.accountId, ...(o.mapVersion === undefined ? {} : { mapVersion: o.mapVersion }), ...(o.extra ?? {}) });
  const cat = async (w: World, name = 'Mapped Target') => (await addCat(w, 'manager', { parentId: group(w, 'living_expense').id, name, taxTag: 'not_deductible' })).body.id as string;
  // S30 + Addendum 3 point 6: every distinct pair across ALL raw rows, with the unposted count, the map and its account; a viewer sees the same.
  it('lists every distinct (provider, category) with its waiting count and its map; a viewer sees the same minus canEdit', async () => {
    const w = await world(db);
    raw(w, { providerCategory: 'TRAVEL_FLIGHTS' }); raw(w, { providerCategory: 'TRAVEL_FLIGHTS' }); raw(w, { providerCategory: 'FOOD_AND_DRINK_GROCERIES' });
    raw(w, { providerCategory: null }); // no category sent: not a pair
    const account = await cat(w);
    const m = await put(w, 'manager', { accountId: account });
    expect([m.status, Object.keys(m.body).sort()], m.text).toEqual([200, ['mapId', 'mapVersion']]);
    const g = await get(w, 'manager', '/provider-categories');
    expect(g.status, g.text).toBe(200);
    expect(Object.keys(g.body).sort()).toEqual(['canEdit', 'items']);
    expect(g.body.items.map((i: any) => [i.provider, i.providerCategory, i.waiting, i.map !== null])).toEqual([['fake', 'FOOD_AND_DRINK_GROCERIES', 1, true], ['fake', 'TRAVEL_FLIGHTS', 2, false]]);
    const mapped = g.body.items[0].map;
    expect(Object.keys(mapped).sort()).toEqual(['account', 'mapId', 'mapVersion']);
    expect(Object.keys(mapped.account).sort()).toEqual(['id', 'inactive', 'number', 'path', 'taxTag']);
    expect([mapped.account.id, mapped.account.taxTag, mapped.mapVersion]).toEqual([account, 'not_deductible', 1]);
    const v = await get(w, 'viewer', '/provider-categories');
    expect(v.body.items).toEqual(g.body.items);
    expect([g.body.canEdit, v.body.canEdit]).toEqual([true, false]);
  });
  // Addendum 3 point 6: a mapped pair with nothing unposted returns waiting 0; a posted row is counted in the list but not as waiting.
  it('a mapped pair with no unposted row has waiting 0', async () => {
    const w = await world(db);
    await put(w, 'manager', { accountId: await cat(w), providerCategory: 'GONE' });
    const g = await get(w, 'manager', '/provider-categories');
    expect(g.body.items.map((i: any) => [i.providerCategory, i.waiting])).toEqual([['GONE', 0]]);
  });
  // S30: another entity's canary row never appears in this entity's list (the SQL filters entity_id and RLS is the second line).
  it('another entity\'s bank category never appears', async () => {
    const w = await world(db);
    const other = await world(db);
    raw(other, { providerCategory: 'XCANARY_OTHER_ENTITY' });
    raw(w, { providerCategory: 'MINE' });
    const g = await get(w, 'owner', '/provider-categories');
    expect(g.text).not.toContain('XCANARY');
    expect(g.body.items.map((i: any) => i.providerCategory)).toEqual(['MINE']);
  });
  it('a non-member, an unknown entity and a viewer\'s write are the one identical 404; nothing is written', async () => {
    const w = await world(db);
    const account = await cat(w);
    const answers = [
      await get(w, 'outsider', '/provider-categories'),
      await put(w, 'outsider', { accountId: account }),
      await put(w, 'viewer', { accountId: account }),
      await api('PUT', `/api/v1/entities/00000000-0000-4000-8000-00000000dead/provider-categories`, { handle: w.owner.handle, body: { provider: 'fake', providerCategory: 'X', accountId: account } }),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(NOT_FOUND);
    expect(count(db, `SELECT count(*) FROM public.provider_category_map WHERE entity_id = '${w.e}'`)).toBe(0);
  });
  // Mutants: a map to an unpostable account stored; a wrong version accepted; the clear answered with a body; a strict-body miss.
  it('map, remap with the right version, stale 409 on the old version, clear 200 {}', async () => {
    const w = await world(db);
    const a1 = await cat(w, 'One'), a2 = await cat(w, 'Two');
    const first = await put(w, 'manager', { accountId: a1 });
    expect([first.status, first.body.mapVersion], first.text).toEqual([200, 1]);
    const remap = await put(w, 'manager', { accountId: a2, mapVersion: 1 });
    expect([remap.status, remap.body], remap.text).toEqual([200, { mapId: first.body.mapId, mapVersion: 2 }]);
    expect(refusal(await put(w, 'manager', { accountId: a1, mapVersion: 1 }))).toEqual(refused(409, 'stale'));
    expect(one(db, `SELECT account_id FROM public.provider_category_map WHERE id = '${first.body.mapId}'`)).toBe(a2);
    const cleared = await put(w, 'manager', { accountId: null, mapVersion: 2 });
    expect([cleared.status, cleared.body], cleared.text).toEqual([200, {}]);
    expect(count(db, `SELECT count(*) FROM public.provider_category_map WHERE entity_id = '${w.e}'`)).toBe(0);
  });
  // Addendum 7 (e), architect build review fault 1: "a first map with no mapVersion when a map row now exists" is 409 stale. Mutant: the version is checked only when supplied.
  it('a PUT without mapVersion on an existing map is 409 stale for a remap and for a clear; the map and its version are untouched and no audit event is written', async () => {
    const w = await world(db);
    const a1 = await cat(w, 'Keep'), a2 = await cat(w, 'Other');
    const first = await put(w, 'manager', { accountId: a1, providerCategory: 'NOVERSION_PAIR' });
    expect(first.status, first.text).toBe(200);
    const auditBefore = count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`);
    const seqBefore = one(db, `SELECT seq FROM app.entity_write_seq WHERE entity_id = '${w.e}'`);
    for (const accountId of [a2, null]) {
      const r = await put(w, 'manager', { accountId, providerCategory: 'NOVERSION_PAIR' });
      expect(refusal(r), `${accountId === null ? 'clear' : 'remap'}: ${r.text}`).toEqual(refused(409, 'stale'));
    }
    expect(rowsOf(db, `SELECT account_id, version FROM public.provider_category_map WHERE id = '${first.body.mapId}'`)).toEqual([[a1, '1']]);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`)).toBe(auditBefore);
    expect(one(db, `SELECT seq FROM app.entity_write_seq WHERE entity_id = '${w.e}'`), 'a refused write moves no write sequence').toBe(seqBefore);
    // control: the same remap WITH the current version succeeds
    expect((await put(w, 'manager', { accountId: a2, providerCategory: 'NOVERSION_PAIR', mapVersion: 1 })).status).toBe(200);
  });
  // Fault 2: two first maps of one bank category at once. The unique key lets one win; the loser answers 409 stale, never a 500, and there is one row and one audit event per pair.
  // Real concurrency: both requests go out together on separate pool connections; many pairs make a collision certain, and the assertion holds for every interleaving.
  // Mutant: the 23505 is not caught (a 500), or the version is not required (both answer 200).
  it('two concurrent first maps of the same bank category: exactly one 200 and one 409 stale per pair, one row and one audit event each, no 500', async () => {
    const w = await world(db);
    const a1 = await cat(w, 'Racer One'), a2 = await cat(w, 'Racer Two');
    const pairs = Array.from({ length: 12 }, (_, i) => `RACE_PAIR_${i}`);
    const auditBefore = count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`);
    const results = await Promise.all(pairs.flatMap((pc) => [put(w, 'manager', { accountId: a1, providerCategory: pc }), put(w, 'owner', { accountId: a2, providerCategory: pc })]));
    pairs.forEach((pc, i) => {
      const two = [results[2 * i]!, results[2 * i + 1]!];
      expect(two.map((r) => r.status).sort(), `${pc}: ${two.map((r) => r.text).join(' | ')}`).toEqual([200, 409]);
      expect(refusal(two.find((r) => r.status === 409)!), pc).toEqual(refused(409, 'stale'));
    });
    expect(count(db, `SELECT count(*) FROM public.provider_category_map WHERE entity_id = '${w.e}' AND provider_category LIKE 'RACE_PAIR_%'`)).toBe(pairs.length);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`) - auditBefore, 'one audit event per pair, none for a refused write').toBe(pairs.length);
  });
  // Addendum 9: an own account that takes no postings is 422 bad_account, with no map row and no audit event; a foreign or unknown account is the 404.
  it.each([['a group (living_expense)', 'living_expense'], ['a group (deductible_expense)', 'deductible_expense'], ['7990 legacy_expenses', 'legacy_expenses'], ['an asset root', 'assets'], ['an asset account that is not a category (cash)', 'cash'], ['st_gain', 'st_gain']])('mapping to %s is 422 bad_account and writes nothing', async (_l, key) => {
    const w = await world(db);
    if (key === 'legacy_expenses') must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, system_key) VALUES ('${w.e}', '7990', 'Uncategorized expenses', 'expense', 'debit', 'USD', '${acct(db, w.e, 'living_expense').id}', 'legacy_expenses')` /* under 7000, as the migration leaves it (B1) */, db);
    const auditBefore = count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`);
    const a = await put(w, 'manager', { accountId: acct(db, w.e, key).id });
    expect(refusal(a)).toEqual(refused(422, 'bad_account'));
    expect(count(db, `SELECT count(*) FROM public.provider_category_map WHERE entity_id = '${w.e}'`)).toBe(0);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`)).toBe(auditBefore);
  });
  it('the passing case: a postable category maps (200), so bad_account is not a blanket refusal', async () => {
    const w = await world(db);
    expect((await put(w, 'manager', { accountId: await cat(w) })).status).toBe(200);
  });
  it('an unknown key in the body is 400 invalid (strict); a foreign or unknown account is 404 not_found and writes nothing', async () => {
    const w = await world(db);
    const other = await world(db);
    expect(refusal(await put(w, 'manager', { accountId: await cat(w), extra: { surprise: 1 } }))).toEqual(refused(400, 'invalid'));
    expect(refusal(await put(w, 'manager', { accountId: group(other, 'living_expense').id }))).toEqual(NOT_FOUND);
    expect(refusal(await put(w, 'manager', { accountId: '00000000-0000-4000-8000-00000000beef' }))).toEqual(NOT_FOUND);
    expect(count(db, `SELECT count(*) FROM public.provider_category_map WHERE entity_id = '${w.e}'`)).toBe(0);
  });
  // S21 end to end: the route's mapping leaves no bank text in the audit log.
  it('map, remap and clear through the route leave no category text in audit_event', async () => {
    const w = await world(db);
    const a1 = await cat(w, 'One'), a2 = await cat(w, 'Two');
    const first = await put(w, 'manager', { accountId: a1, providerCategory: 'CANARY_CLINIC_5521' });
    await put(w, 'manager', { accountId: a2, providerCategory: 'CANARY_CLINIC_5521', mapVersion: first.body.mapVersion });
    await put(w, 'manager', { accountId: null, providerCategory: 'CANARY_CLINIC_5521', mapVersion: 2 });
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}' AND kind LIKE 'provider_category.%'`)).toBe(3);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}' AND payload::text LIKE '%CANARY%'`)).toBe(0);
  });
});
