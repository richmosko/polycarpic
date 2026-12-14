// POLY-210g §10.5 and ruling §3 (suggestion order when a rule's account is not postable). The order is decided in two places, the list (list.ts) and the
// Post's recompute (write.ts); both are asserted here. A rule whose account is inactive is not a candidate at all, so it is dropped BEFORE ranking:
//   1. the best-ranked matching rule whose account is postable; 2. the bank's category, mapped to a postable account; 3. none.
// Each case names its mutant. Red today: ledger_account has no inactive_at (the planted inactive account cannot be planted).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/pg';
import { plantCategory } from './helpers/chart';
import { asUser, count, entriesOf, postSelected, raw, rowRef, statusOf, type Raw, type User, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { api, connect, disconnect } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

async function load(w: World, as: 'manager' | 'viewer' = 'manager'): Promise<any> {
  const { load: fn } = (await import('../../apps/web/src/routes/transactions/+page.server.ts')) as any;
  const user: User = w[as];
  const data = await fn({
    locals: { handle: user.handle },
    parent: async () => ({ current: w.e, switcher: [{ id: w.e, name: 'E', type: 'trust', role: as }] }),
    url: new URL('https://app.qa.test/transactions'), cookies: { get: () => undefined }, params: {}, depends: () => {}, setHeaders: () => {},
  });
  return data.review === null ? null : await data.review;
}
const rowOf = (review: any, r: Raw) => review.forReview.find((x: any) => x.rawTransactionId === r.id);
async function ruleOf(w: World, pattern: string, account: string, kind: 'equals' | 'contains'): Promise<string> {
  const source = raw(w, { payee: pattern, date: '2025-01-01' });
  return asUser(w.manager, (q) => q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [w.e, kind, pattern, account, source.id]).then((x) => x[0].id as string));
}
const BANK = 'SUGGEST_ORDER_CATEGORY';
async function setup(tag = '') {
  const w = await world(db);
  const gone = plantCategory(db, w.e, 'living_expense', `Soon inactive${tag}`, 'not_deductible');
  const bankTarget = plantCategory(db, w.e, 'living_expense', 'Bank Target', 'not_deductible');
  const weak = plantCategory(db, w.e, 'living_expense', 'Weaker Rule Target', 'not_deductible');
  const map = await api('PUT', `/api/v1/entities/${w.e}/provider-categories`, { handle: w.manager.handle, body: { provider: 'fake', providerCategory: BANK, accountId: bankTarget } });
  expect(map.status, map.text).toBe(200);
  return { w, gone, bankTarget, weak, map: map.body as { mapId: string; mapVersion: number } };
}
const inactivate = (id: string) => must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${id}'`, db);
const byRule = (r: Raw, ruleId: string, accountId: string) => ({ ...rowRef(r), basis: { kind: 'rule', ruleId, ruleVersion: 1, accountId } });
const byBank = (r: Raw, m: { mapId: string; mapVersion: number }, accountId: string) => ({ ...rowRef(r), basis: { kind: 'provider_category', mapId: m.mapId, mapVersion: m.mapVersion, accountId } });
const results = (a: { status: number; body: any; text: string }): string[] => { expect(a.status, a.text).toBe(200); return a.body.results.map((x: any) => x.status); };
const numName = (id: string) => { const r = must(`SELECT number, name FROM public.ledger_account WHERE id = '${id}'`, db).rows[0]!; return { number: r[0]!, name: r[1]! }; };
const untouched = (w: World, r: Raw) => expect([statusOf(db, r.id), entriesOf(db, w.e)]).toEqual(['unposted', 0]);

describe('a rule on an inactive account falls through to the bank category', () => {
  // The passing twin: before the account goes inactive, the rule wins over the bank category.
  it('control: while its account is active the rule is the proposal and the bank category is second', async () => {
    const { w, gone } = await setup();
    const ruleId = await ruleOf(w, 'order rule payee', gone, 'equals');
    const r = raw(w, { payee: 'Order Rule Payee', providerCategory: BANK });
    expect(rowOf(await load(w), r).proposal).toMatchObject({ kind: 'rule', ruleId, accountId: gone });
  });
  // Mutants: the rule kept as the proposal (a post on an inactive account); no fall-through (the bank mapping ignored); the skip leaving a note on the row.
  it('the list proposes the bank category, as a viewer sees it too; the rule reference is empty', async () => {
    const { w, gone, bankTarget, map } = await setup();
    await ruleOf(w, 'order rule payee', gone, 'equals');
    const r = raw(w, { payee: 'Order Rule Payee', providerCategory: BANK });
    inactivate(gone);
    for (const as of ['manager', 'viewer'] as const) {
      const row = rowOf(await load(w, as), r);
      expect(row.proposal, as).toMatchObject({ kind: 'provider_category', mapId: map.mapId, mapVersion: map.mapVersion, accountId: bankTarget });
      expect(row.rule, as).toBeNull();
      expect(row.bankCategory, as).toEqual({ text: BANK, mapped: true });
    }
  });
  it('the Post\'s recompute agrees: posting on the bank basis succeeds on the bank category\'s account; posting on the stale rule basis is refused `changed` and writes nothing', async () => {
    const { w, gone, bankTarget, map } = await setup();
    const ruleId = await ruleOf(w, 'order rule payee', gone, 'equals');
    const stale = raw(w, { payee: 'Order Rule Payee', providerCategory: BANK });
    const fresh = raw(w, { payee: 'Order Rule Payee', providerCategory: BANK });
    inactivate(gone);
    expect(results(await postSelected(w, w.manager, [byRule(stale, ruleId, gone)]))).toEqual(['changed']);
    untouched(w, stale);
    expect(results(await postSelected(w, w.manager, [byBank(fresh, map, bankTarget)]))).toEqual(['posted']);
    expect(count(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${w.e}' AND account_id = '${bankTarget}'`)).toBe(1);
    expect(count(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${w.e}' AND account_id = '${gone}'`)).toBe(0);
  });
});

describe('a weaker matching rule on an active account wins before the bank category', () => {
  // Mutant: the skipped rule blocks every other rule, or the bank category outranks the remaining rules.
  it('equals-rule on an inactive account, contains-rule on an active one, bank category mapped: the list proposes the contains-rule; the Post on that basis succeeds', async () => {
    const { w, gone, weak } = await setup();
    await ruleOf(w, 'order rule payee', gone, 'equals');
    const weakRule = await ruleOf(w, 'rule payee', weak, 'contains');
    const r = raw(w, { payee: 'Order Rule Payee', providerCategory: BANK });
    inactivate(gone);
    const row = rowOf(await load(w), r);
    expect(row.proposal).toMatchObject({ kind: 'rule', ruleId: weakRule, accountId: weak });
    expect(results(await postSelected(w, w.manager, [byRule(r, weakRule, weak)]))).toEqual(['posted']);
    expect(count(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${w.e}' AND account_id = '${weak}'`)).toBe(1);
  });
});

describe('the quiet text applies only when every step yields nothing', () => {
  // Mutant: the proposal is something else than none (a stale rule, an unpostable account) when the rule's account is inactive and nothing is mapped.
  it('rule on an inactive account and no bank mapping: the proposal is none; the Post on the stale rule basis is `changed`', async () => {
    const { w, gone } = await setup();
    const ruleId = await ruleOf(w, 'lonely payee', gone, 'equals');
    const r = raw(w, { payee: 'Lonely Payee', providerCategory: 'NOT_MAPPED_ANYWHERE' });
    inactivate(gone);
    const row = rowOf(await load(w), r);
    expect(row.proposal).toEqual({ kind: 'none', quiet: { source: 'rule', ...numName(gone) } });
    expect(row.rule).toBeNull();
    expect(results(await postSelected(w, w.manager, [byRule(r, ruleId, gone)]))).toEqual(['changed']);
    untouched(w, r);
  });
  it('a bank category mapped to an inactive account counts as not mapped: proposal none, bankCategory.mapped false', async () => {
    const { w, bankTarget } = await setup();
    const r = raw(w, { payee: 'Nobody Known', providerCategory: BANK });
    inactivate(bankTarget);
    const row = rowOf(await load(w), r);
    expect(row.proposal).toEqual({ kind: 'none', quiet: { source: 'provider_category', ...numName(bankTarget) } });
    expect(row.bankCategory).toEqual({ text: BANK, mapped: false });
  });
});

describe('the two decision places read one predicate (rules.ts and list.ts)', () => {
  // Mutant: suggest() ranks before filtering on `postable`, so an inactive top-ranked rule hides a lower-ranked active one (the Post disagrees with the list).
  it('suggest() drops a rule on a non-postable account before ranking, and suggestAccount falls through to the mapping', async () => {
    const m: any = await import('../../packages/posting/src/rules.ts');
    const top = { id: 'a', version: 1, matchKind: 'equals', pattern: 'acme', accountId: 'inactive', createdAt: '2026-01-01T00:00:00.000Z' };
    const low = { id: 'b', version: 1, matchKind: 'contains', pattern: 'ac', accountId: 'live', createdAt: '2026-01-01T00:00:00.000Z' };
    expect(m.suggest([top, low], 'Acme', new Set(['live']))?.id).toBe('b');
    expect(m.suggest([top, low], 'Acme', new Set(['live', 'inactive']))?.id).toBe('a');
    expect(m.suggest([top], 'Acme', new Set(['live']))).toBeNull();
    const maps = [{ mapId: 'm', mapVersion: 1, provider: 'fake', providerCategory: 'C', accountId: 'live' }];
    expect(m.suggestAccount([top], maps, { payee: 'Acme', provider: 'fake', providerCategory: 'C' }, new Set(['live']))).toMatchObject({ source: 'provider_category', accountId: 'live' });
    expect(m.suggestAccount([top, low], maps, { payee: 'Acme', provider: 'fake', providerCategory: 'C' }, new Set(['live']))).toMatchObject({ source: 'rule', ruleId: 'b' });
  });
});

describe('quiet reasons (ruling §8, §10.9): why a suggestion went quiet', () => {
  // Mutants: quiet absent; the source read from the wrong place; the account's path used instead of its own name; a rule that is not the best-ranked one named.
  it('nothing quiet: a row with no rule and no mapping has none with quiet null', async () => {
    const { w } = await setup();
    const r = raw(w, { payee: 'Nobody Known', providerCategory: 'NOT_MAPPED_ANYWHERE' });
    expect(rowOf(await load(w), r).proposal).toEqual({ kind: 'none', quiet: null });
  });
  it('no rule, the bank mapping hits an inactive account: quiet.source provider_category with that account\'s number and name', async () => {
    const { w, bankTarget } = await setup();
    const r = raw(w, { payee: 'Nobody Known', providerCategory: BANK });
    inactivate(bankTarget);
    expect(rowOf(await load(w), r).proposal).toEqual({ kind: 'none', quiet: { source: 'provider_category', ...numName(bankTarget) } });
  });
  it('both apply (the rule and the mapping are on inactive accounts): the rule is the reason', async () => {
    const { w, gone, bankTarget } = await setup();
    await ruleOf(w, 'order rule payee', gone, 'equals');
    const r = raw(w, { payee: 'Order Rule Payee', providerCategory: BANK });
    inactivate(gone); inactivate(bankTarget);
    expect(rowOf(await load(w), r).proposal).toEqual({ kind: 'none', quiet: { source: 'rule', ...numName(gone) } });
  });
  it('the best-ranked inactive rule is the one named (equals beats contains)', async () => {
    const { w, gone, weak } = await setup();
    await ruleOf(w, 'order rule payee', gone, 'equals');
    await ruleOf(w, 'rule payee', weak, 'contains');
    const r = raw(w, { payee: 'Order Rule Payee' });
    inactivate(gone); inactivate(weak);
    expect(rowOf(await load(w), r).proposal).toEqual({ kind: 'none', quiet: { source: 'rule', ...numName(gone) } });
  });
  it('a weaker active rule gives that rule\'s proposal and no quiet', async () => {
    const { w, gone, weak } = await setup();
    await ruleOf(w, 'order rule payee', gone, 'equals');
    const weakRule = await ruleOf(w, 'rule payee', weak, 'contains');
    const r = raw(w, { payee: 'Order Rule Payee' });
    inactivate(gone);
    const p = rowOf(await load(w), r).proposal;
    expect(p).toMatchObject({ kind: 'rule', ruleId: weakRule, accountId: weak });
    expect(p.quiet).toBeUndefined();
  });
  // The reader is a manager of BOTH entities, so RLS alone cannot hide the other one: only the entity filter in inactiveAccounts and in the rule read can.
  it('another entity\'s inactive account, name and rule never appear for a reader who manages both; quiet stays null', async () => {
    const { w } = await setup(' (mine)');
    const other = await setup(' (theirs)');
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${other.w.e}', '${w.manager.id}', 'manager')`, db);
    const theirRule = await ruleOf(other.w, 'shared payee', other.gone, 'equals');
    inactivate(other.gone);
    const r = raw(w, { payee: 'Shared Payee', providerCategory: 'NOT_MAPPED_ANYWHERE' });
    const list = await load(w);
    expect(rowOf(list, r).proposal).toEqual({ kind: 'none', quiet: null });
    const text = JSON.stringify(list);
    for (const leak of [other.gone, theirRule, 'Soon inactive (theirs)']) expect(text).not.toContain(leak);
  });
  it('twin: the reader\'s own inactive rule account is named in quiet with its number', async () => {
    const { w, gone } = await setup(' (mine)');
    await ruleOf(w, 'shared payee', gone, 'equals');
    inactivate(gone);
    const r = raw(w, { payee: 'Shared Payee', providerCategory: 'NOT_MAPPED_ANYWHERE' });
    expect(rowOf(await load(w), r).proposal).toEqual({ kind: 'none', quiet: { source: 'rule', ...numName(gone) } });
  });
});

describe('Bank categories: a row mapped to an inactive account says so', () => {
  const get = (w: World) => api('GET', `/api/v1/entities/${w.e}/provider-categories`, { handle: w.manager.handle });
  it('account.inactive is false while the mapped account is active and true once it is inactive; another entity\'s list never carries it', async () => {
    const { w, bankTarget } = await setup();
    raw(w, { providerCategory: BANK });
    const before = (await get(w)).body.items.find((i: any) => i.providerCategory === BANK);
    expect(before.map.account.inactive).toBe(false);
    inactivate(bankTarget);
    const after = (await get(w)).body.items.find((i: any) => i.providerCategory === BANK);
    expect([after.map.account.inactive, after.map.account.id]).toEqual([true, bankTarget]);
    const other = await world(db);
    expect((await get(other)).text).not.toContain(bankTarget);
  });
});
