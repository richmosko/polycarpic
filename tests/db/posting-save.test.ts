// POLY-191f: PUT /api/v1/entities/{id}/drafts/{rawTransactionId}, the saved draft. Real hooks, real database.
// Answers and texts: ruling §5, addenda 1 (RR1), 5, 7, 8; seceng D16 amended, D34, D45, D46, D48 to D51, tests 25, 26, 30 to 36,
// 41, 48 to 50, 55. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { acct } from './helpers/chart';
import { asUser, count, credit, debit, draftLines, draftOf, entriesOf, handPost, legs, one, providerAccountOf, raw, rowsOf, save, type Line, type Raw, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const body = (lines: Line[] | null, draftVersion = 0, o: { memo?: string | null; createRule?: boolean } = {}) => ({ draftVersion, lines, memo: o.memo ?? null, ...(o.createRule === undefined ? {} : { createRule: o.createRule }) });
const written = (w: World) => ({
  drafts: count(db, `SELECT count(*) FROM public.draft WHERE entity_id = '${w.e}'`),
  lines: count(db, `SELECT count(*) FROM public.draft_line WHERE entity_id = '${w.e}'`),
  rules: count(db, `SELECT count(*) FROM public.rule WHERE entity_id = '${w.e}'`),
  entries: entriesOf(db, w.e),
});
const NOTHING = { drafts: 0, lines: 0, rules: 0, entries: 0 };
const fresh = async (o: Parameters<typeof raw>[1] = {}) => { const w = await world(db); return { w, r: raw(w, o) }; };

describe('a save', () => {
  it('stores the lines and memo under the saver and answers the new version; saving again replaces them, one draft row [red if: lines accumulate, or a second draft appears]', async () => {
    const { w, r } = await fresh();
    const a = await save(w, w.manager, r, body([debit(w.expenses, '80.00', 'pens'), debit(w.suspense, '4.20')], 0, { memo: 'Pens' }));
    expect(a.status, a.text).toBe(200);
    expect(a.headers.get('cache-control')).toBe('no-store');
    expect(a.body).toEqual({ draftVersion: 1 });
    expect(draftOf(db, r.id)).toMatchObject({ version: 1, actorId: w.manager.id, memo: 'Pens' });
    const b = await save(w, w.owner, r, body([debit(w.suspense, '84.20')], 1));
    expect(b.status, b.text).toBe(200);
    expect(b.body).toEqual({ draftVersion: 2 });
    const d = draftOf(db, r.id)!;
    expect([d.actorId, d.memo, draftLines(db, d.id)]).toEqual([w.owner.id, null, [['1', w.suspense, 'debit', '84.2000']]]);
    expect(written(w)).toEqual({ drafts: 1, lines: 1, rules: 0, entries: 0 });
  });
  it('out of balance and a line with no account yet are saved (the Principal, 2026-12-06) [red if: the save runs the post gates]', async () => {
    const { w, r } = await fresh();
    const a = await save(w, w.manager, r, body([debit(null, '10.00'), credit(w.income, '999.99')]));
    expect(a.status, a.text).toBe(200);
    expect(draftLines(db, draftOf(db, r.id)!.id)).toEqual([['1', '', 'debit', '10.0000'], ['2', w.income, 'credit', '999.9900']]);
  });
  it('revert (lines null, and lines []) keeps the row, drops the lines and raises the version (D46, test 26) [red if: revert deletes the row]', async () => {
    const { w, r } = await fresh();
    for (const none of [null, [] as Line[]]) {
      const v = draftOf(db, r.id)?.version ?? 0;
      expect((await save(w, w.manager, r, body([debit(w.suspense, '84.20')], v))).status).toBe(200);
      const saved = draftOf(db, r.id)!;
      const back = await save(w, w.manager, r, body(none, saved.version));
      expect(back.status, back.text).toBe(200);
      const d = draftOf(db, r.id)!;
      expect([d.id, d.version, draftLines(db, d.id)]).toEqual([saved.id, saved.version + 1, []]);
      expect(back.body).toEqual({ draftVersion: d.version });
    }
  });
  it('a save writes no audit event (D16 amended) [red if: it audits]', async () => {
    const { w, r } = await fresh();
    const before = count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`);
    expect((await save(w, w.manager, r, body([debit(w.expenses, '84.20')]))).status).toBe(200);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`)).toBe(before);
  });
});

describe('who may, and what a miss says (D45)', () => {
  it('a viewer is 403 forbidden and writes nothing [red if: the route has no role answer]', async () => {
    const { w, r } = await fresh();
    expect(refusal(await save(w, w.viewer, r, body([debit(w.expenses, '84.20')])))).toEqual(refused(403, 'forbidden'));
    expect(written(w)).toEqual(NOTHING);
    expect((await save(w, w.manager, r, body([debit(w.expenses, '84.20')]))).status).toBe(200);
  });
  it('a non-member, an unknown id, another entity\'s row and a malformed id are one 404 not_found [red if: any of them differs]', async () => {
    const { w, r } = await fresh();
    const other = await fresh();
    const put = (handle: string, e: string, id: string) => api('PUT', `/api/v1/entities/${e}/drafts/${id}`, { handle, body: body([debit(w.expenses, '1.00')]) });
    for (const [label, a] of [
      ['non-member', await put(w.outsider.handle, w.e, r.id)],
      ['unknown id', await put(w.manager.handle, w.e, '00000000-0000-4000-8000-00000000dead')],
      ["another entity's row", await put(w.manager.handle, w.e, other.r.id)],
      ['malformed id', await put(w.manager.handle, w.e, 'not-a-uuid')],
      ['malformed entity', await put(w.manager.handle, 'nope', r.id)],
    ] as const) expect(refusal(a), label).toEqual(refused(404, 'not_found'));
    expect(written(w)).toEqual(NOTHING);
    expect(draftOf(db, other.r.id)).toBeNull();
  });
  it('a version that is not the stored one is 409 stale, both ways, and the stored lines stand (D34, test 18) [red if: the version is ignored]', async () => {
    const { w, r } = await fresh();
    expect(refusal(await save(w, w.manager, r, body([debit(w.expenses, '84.20')], 1))), 'a version for a draft that does not exist').toEqual(refused(409, 'stale'));
    expect(written(w)).toEqual(NOTHING);
    expect((await save(w, w.manager, r, body([debit(w.suspense, '84.20')]))).status).toBe(200);
    expect(refusal(await save(w, w.owner, r, body([debit(w.expenses, '84.20')], 0))), 'the page was read before the other save').toEqual(refused(409, 'stale'));
    expect(draftLines(db, draftOf(db, r.id)!.id)).toEqual([['1', w.suspense, 'debit', '84.2000']]);
  });
  it('a posted transaction is 409 already_posted (test 30) [red if: the save reaches the frozen row and answers 500]', async () => {
    const { w, r } = await fresh();
    await handPost(w, w.manager, [r], legs(w, r));
    const v = draftOf(db, r.id)!.version;
    expect(refusal(await save(w, w.manager, r, body([debit(w.suspense, '84.20')], v)))).toEqual(refused(409, 'already_posted'));
    expect(refusal(await save(w, w.manager, r, body(null, v)))).toEqual(refused(409, 'already_posted'));
  });
});

describe('what a save refuses before writing (400, tests 31, 48, 49, 50, 55)', () => {
  const MEMO_POINTS = ['\u0007', '\u0085', '\u061c', '\u200f', '\u202e', '\u2066'];
  it('amounts, sides, counts, memos and unknown keys are 400 invalid and write nothing [red if: a bound is missing or the schema is not strict]', async () => {
    const { w, r } = await fresh();
    const line = (o: object) => ({ accountId: w.expenses, side: 'debit', amount: '1.00', memo: null, ...o });
    const cases: [string, unknown][] = [
      ...['-1', '0', '0.00', '0.001', '1e3', 'NaN', '100000000000000', '1,00', '+1', ' 1'].map((amount) => [`amount ${JSON.stringify(amount)}`, body([line({ amount }) as Line])] as [string, unknown]),
      ['a numeric amount', body([line({ amount: 1 }) as unknown as Line])],
      ['side both', body([line({ side: 'both' }) as unknown as Line])],
      ['51 lines', body(Array.from({ length: 51 }, () => debit(w.expenses, '1.00')))],
      ['a memo of 501', body([debit(w.expenses, '1.00')], 0, { memo: 'x'.repeat(501) })],
      ['a line memo of 501', body([debit(w.expenses, '1.00', 'x'.repeat(501))])],
      ...MEMO_POINTS.map((p) => [`memo U+${p.codePointAt(0)!.toString(16)}`, body([debit(w.expenses, '1.00')], 0, { memo: `a${p}b` })] as [string, unknown]),
      ...MEMO_POINTS.map((p) => [`line memo U+${p.codePointAt(0)!.toString(16)}`, body([debit(w.expenses, '1.00', `a${p}b`)])] as [string, unknown]),
      ['an unknown key', { ...body([debit(w.expenses, '1.00')]), pattern: 'x' }],
      ['an unknown line key', body([line({ currency: 'USD' }) as unknown as Line])],
      ['no draftVersion', { lines: null, memo: null }],
      ['a snake_case body', { draft_version: 0, lines: null, memo: null }],
    ];
    for (const [label, b] of cases) expect(refusal(await api('PUT', `/api/v1/entities/${w.e}/drafts/${r.id}`, { handle: w.manager.handle, body: b })), label).toEqual(refused(400, 'invalid'));
    expect(written(w)).toEqual(NOTHING);
    const ok = await save(w, w.manager, r, body(Array.from({ length: 50 }, (_, i) => debit(w.expenses, i === 0 ? '0.01' : '99999999999999.99', 'x'.repeat(500))), 0, { memo: `Café ${'x'.repeat(495)}` }));
    expect(ok.status, ok.text).toBe(200);
    expect(written(w).lines).toBe(50);
  });
});

describe('only postable accounts (RR1, test 32)', () => {
  it('15, 31, 41, a root, a custodial cash account, another entity\'s account and an unknown id are one 422 invalid_account; nothing is written [red if: only the foreign key guards]', async () => {
    const { w, r } = await fresh();
    const other = await fresh();
    for (const [label, account] of [
      ...['cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain', 'assets', 'cash', 'liabilities', 'equity', 'income', 'deductible_expense'].map((k) => [`account ${k}`, acct(db, w.e, k).id]),
      ['the custodial cash account', w.cash], ["another entity's account", other.w.expenses], ['an unknown id', '00000000-0000-4000-8000-00000000dead'],
    ] as [string, string][]) {
      expect(refusal(await save(w, w.manager, r, body([debit(w.expenses, '1.00'), debit(account, '1.00')]))), label).toEqual(refused(422, 'invalid_account'));
    }
    expect(written(w)).toEqual(NOTHING);
    expect((await save(w, w.manager, r, body([debit(w.expenses, '1.00'), credit(w.income, '1.00'), debit(w.suspense, '1.00')]))).status).toBe(200);
  });
});

describe('creating a rule with a save (D48 to D51)', () => {
  const rules = (w: World) => rowsOf(db, `SELECT match_kind, pattern, offset_account_id, source_raw_transaction_id, created_by FROM public.rule WHERE entity_id = '${w.e}'`);
  it('derives an equals rule from the row\'s own payee and the one line\'s account (tests 33, 41) [red if: the pattern is not normalised, or comes from the request]', async () => {
    const { w, r } = await fresh({ payee: '  Blue   Bottle\u202e Coffee\u0007 ' });
    const a = await save(w, w.manager, r, body([debit(w.expenses, '84.20')], 0, { createRule: true }));
    expect(a.status, a.text).toBe(200);
    expect(rules(w)).toEqual([['equals', 'blue bottle coffee', w.expenses, r.id, w.manager.id]]);
  });
  it('a long payee is cut to 100 characters', async () => {
    const { w, r } = await fresh({ payee: `Long ${'Z'.repeat(150)}` });
    expect((await save(w, w.manager, r, body([debit(w.expenses, '84.20')], 0, { createRule: true }))).status).toBe(200);
    expect(rules(w)[0]![1]).toBe(`long ${'z'.repeat(95)}`);
  });
  it('a payee with nothing to match is 422 rule_not_possible and the save is not made (test 41) [red if: the save commits without its rule]', async () => {
    const { w, r } = await fresh({ payee: '\u202e\u2066 \u0007' });
    expect(refusal(await save(w, w.manager, r, body([debit(w.expenses, '84.20')], 0, { createRule: true })))).toEqual(refused(422, 'rule_not_possible'));
    expect(written(w)).toEqual(NOTHING);
    expect((await save(w, w.manager, r, body([debit(w.expenses, '84.20')]))).status, 'without the tick it saves').toBe(200);
  });
  it('needs exactly one line with an account: two lines, no line, a revert are 400 (D48, test 42)', async () => {
    const { w, r } = await fresh();
    for (const [label, lines] of [['two lines', [debit(w.expenses, '80.00'), debit(w.suspense, '4.20')]], ['revert', null], ['no lines', []], ['a line with no account', [debit(null, '84.20')]]] as [string, Line[] | null][]) {
      expect(refusal(await save(w, w.manager, r, body(lines, 0, { createRule: true }))), label).toEqual(refused(400, 'invalid'));
    }
    expect(written(w)).toEqual(NOTHING);
  });
  it('a refused save creates no rule (test 34), and a second rule for the payee is 409 rule_exists with nothing written (test 36)', async () => {
    const { w, r } = await fresh();
    expect(refusal(await save(w, w.manager, r, body([debit(w.expenses, '84.20')], 7, { createRule: true })))).toEqual(refused(409, 'stale'));
    expect(written(w)).toEqual(NOTHING);
    const twin = raw(w);
    const [a, b] = await Promise.all([save(w, w.manager, r, body([debit(w.expenses, '84.20')], 0, { createRule: true })), save(w, w.owner, twin, body([debit(w.suspense, '84.20')], 0, { createRule: true }))]);
    const [won, lost] = a.status === 200 ? [a, b] : [b, a];
    expect(won.status, won.text).toBe(200);
    expect(refusal(lost)).toEqual(refused(409, 'rule_exists'));
    expect(written(w)).toEqual({ drafts: 1, lines: 1, rules: 1, entries: 0 });
  });
  it('the 201st rule is 422 rule_limit_reached and the save is not made (test 35)', async () => {
    const { w, r } = await fresh();
    await asUser(w.manager, async (q) => { for (let i = 0; i < 200; i++) await q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'equals', $2, $3, $4)`, [w.e, `cap ${i}`, w.expenses, r.id]); });
    expect(refusal(await save(w, w.manager, r, body([debit(w.expenses, '84.20')], 0, { createRule: true })))).toEqual(refused(422, 'rule_limit_reached'));
    expect(written(w)).toEqual({ drafts: 0, lines: 0, rules: 200, entries: 0 });
    expect(one(db, `SELECT count(*) FROM public.rule WHERE entity_id = '${w.e}'`)).toBe('200');
  });
});

describe('rows of another status', () => {
  it('a save for an unmapped bank account is accepted: only posting needs the link', async () => {
    const w = await world(db);
    const pa = providerAccountOf(db, w.e, w.connection, null, 'unmapped-9');
    const r: Raw = raw(w, { providerAccount: pa });
    expect((await save(w, w.manager, r, body([debit(w.expenses, '84.20')]))).status).toBe(200);
  });
});
