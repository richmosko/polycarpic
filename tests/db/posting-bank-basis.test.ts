// POLY-65f S27 and S28: Post selected on a bank-suggested row (basis `provider_category`). At Post the server runs the suggestion again on the row
// as stored; any difference answers `changed` and writes nothing. Real hooks, real database. Each refusal asserts the answer and that no
// journal_entry, journal_line or draft change was written; an unchanged row posts to the mapped account. Titles end [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { acct } from './helpers/chart';
import { asUser, count, debit, draftOf, entriesOf, one, postSelected, raw, rowRef, save, statusOf, type Raw, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { must } from './helpers/pg';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const BANK = 'FOOD_AND_DRINK_GROCERIES';
type Map = { mapId: string; mapVersion: number; account: string };
const put = (w: World, accountId: string | null, mapVersion?: number) => api('PUT', `/api/v1/entities/${w.e}/provider-categories`, { handle: w.manager.handle, body: { provider: 'fake', providerCategory: BANK, accountId, ...(mapVersion === undefined ? {} : { mapVersion }) } });
async function category(w: World, name: string): Promise<string> {
  const a = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: acct(db, w.e, 'living_expense').id, name, taxTag: 'not_deductible' } });
  expect(a.status, a.text).toBe(201);
  return a.body.id as string;
}
/** A world, a mapped bank category and an unposted row carrying it. */
async function mapped(): Promise<{ w: World; r: Raw; m: Map }> {
  const w = await world(db);
  const account = await category(w, 'Bank Target');
  const a = await put(w, account);
  expect(a.status, a.text).toBe(200);
  return { w, r: raw(w, { providerCategory: BANK }), m: { mapId: a.body.mapId, mapVersion: a.body.mapVersion, account } };
}
const byBank = (r: Raw, m: Map, o: Partial<Map> = {}, draftVersion = 0) => ({ ...rowRef(r, draftVersion), basis: { kind: 'provider_category', mapId: o.mapId ?? m.mapId, mapVersion: o.mapVersion ?? m.mapVersion, accountId: o.account ?? m.account } });
const results = (a: { status: number; body: any; text: string }): any[] => { expect(a.status, a.text).toBe(200); return a.body.results; };
const statuses = (a: Parameters<typeof results>[0]) => results(a).map((x) => x.status);
/** Nothing of the row was written: no entry, line or draft, and the row is still unposted. */
const untouched = (w: World, r: Raw) => expect([statusOf(db, r.id), draftOf(db, r.id), entriesOf(db, w.e), count(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${w.e}'`)]).toEqual(['unposted', null, 0, 0]);
const postedTo = (w: World): string[] => must(`SELECT account_id FROM public.journal_line WHERE entity_id = '${w.e}' ORDER BY line_no`, db).rows.map((x) => x[0]!);

describe('S27: an unchanged bank-suggested row posts on its mapped account', () => {
  it('posts, and the entry is the one the row showed (the mapped account against the bank line)  [red if: the basis kind is refused, or another account is used]', async () => {
    const { w, r, m } = await mapped();
    expect(statuses(await postSelected(w, w.manager, [byBank(r, m)]))).toEqual(['posted']);
    expect(statusOf(db, r.id)).toBe('posted');
    expect(postedTo(w)).toContain(m.account);
    expect(entriesOf(db, w.e)).toBe(1);
  });
});

describe('S27: between page load and Post, each of these answers `changed` and writes nothing', () => {
  const cases: [string, (w: World, r: Raw, m: Map) => Promise<void>][] = [
    ['a remap to another account', async (w, _r, m) => { expect((await put(w, await category(w, 'Other Target'), m.mapVersion)).status).toBe(200); }],
    ['the mapping cleared', async (w, _r, m) => { expect((await put(w, null, m.mapVersion)).status).toBe(200); }],
    ['a rule that now matches the payee', async (w, r) => { await asUser(w.manager, (q) => q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'equals', $2, $3, $4)`, [w.e, 'office supply co.', w.expenses, r.id])); }],
    ['the mapped account made unpostable', async (w, _r, m) => { must(`UPDATE public.ledger_account SET tax_tag = NULL WHERE id = '${m.account}'`, db); }],
  ];
  it.each(cases)('%s  [red if: the basis is believed, or only the version is compared]', async (_label, change) => {
    const { w, r, m } = await mapped();
    await change(w, r, m);
    expect(statuses(await postSelected(w, w.manager, [byBank(r, m)]))).toEqual(['changed']);
    untouched(w, r);
  });
  it('the passing twin: with no change the same request posts (so each case above is the change, not the request)', async () => {
    const { w, r, m } = await mapped();
    expect(statuses(await postSelected(w, w.manager, [byBank(r, m)]))).toEqual(['posted']);
  });
});

describe('S27: a forged basis is the same `changed` as a stale one', () => {
  // Mutants: the map id not matched to the entity, so another entity's id answers differently; a forged version believed.
  it("another entity's map id, a forged version and a forged account all answer `changed`, identically  [red if: any of them posts, or answers differently from a stale version]", async () => {
    const { w, r, m } = await mapped();
    const foreign = await mapped();
    const forged = [byBank(r, m, { mapId: foreign.m.mapId }), byBank(r, m, { mapVersion: m.mapVersion + 5 }), byBank(r, m, { account: foreign.m.account })];
    const answers = [];
    for (const row of forged) answers.push(await postSelected(w, w.manager, [row]));
    for (const a of answers) expect(results(a)).toEqual([{ rawTransactionId: r.id, status: 'changed' }]);
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    untouched(w, r);
  });
  it('a saved draft line wins: a row with saved lines answers `changed` to the bank basis and keeps its draft  [red if: the bank basis overwrites saved lines]', async () => {
    const { w, r, m } = await mapped();
    const saved = await save(w, w.manager, r, { draftVersion: 0, lines: [debit(w.suspense, '84.20')], memo: null });
    expect(saved.status, saved.text).toBe(200);
    expect(statuses(await postSelected(w, w.manager, [byBank(r, m, {}, 1)]))).toEqual(['changed']);
    expect([statusOf(db, r.id), entriesOf(db, w.e), one(db, `SELECT count(*) FROM public.draft_line WHERE entity_id = '${w.e}'`)]).toEqual(['unposted', 0, '1']);
  });
});

describe('S28: Post selected with one stale bank-suggested row among valid ones', () => {
  it('answers `changed` for that row only and posts the others, in order, as a rule row does  [red if: the batch stops, or all fail]', async () => {
    const { w, r, m } = await mapped();
    const second = raw(w, { providerCategory: BANK, payee: 'Farm Stand', amount: '-12.00' });
    const third = raw(w, { providerCategory: BANK, payee: 'Corner Grocer', amount: '-5.00' });
    const got = results(await postSelected(w, w.manager, [byBank(r, m), byBank(second, m, { mapVersion: m.mapVersion + 1 }), byBank(third, m)]));
    expect(got.map((x) => [x.rawTransactionId, x.status])).toEqual([[r.id, 'posted'], [second.id, 'changed'], [third.id, 'posted']]);
    expect([statusOf(db, second.id), draftOf(db, second.id)]).toEqual(['unposted', null]);
    expect(entriesOf(db, w.e)).toBe(2);
  });
});

describe('S27: who may post', () => {
  it("a viewer's Post is 403 forbidden (D25) and a non-member's is 404 not_found; neither writes  [red if: a viewer posts, or a non-member learns the entity exists]", async () => {
    const { w, r, m } = await mapped();
    const viewer = await postSelected(w, w.viewer, [byBank(r, m)]);
    const outsider = await postSelected(w, w.outsider, [byBank(r, m)]);
    expect(refusal(viewer)).toEqual(refused(403, 'forbidden'));
    expect(refusal(outsider)).toEqual(refused(404, 'not_found'));
    untouched(w, r);
  });
});
