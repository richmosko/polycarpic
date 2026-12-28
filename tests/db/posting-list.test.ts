// POLY-191f: what the Transactions page load returns (`data.review`), on a real database as the signed-in member.
// Fields and formats: ruling §4, §6, §6a, addenda 1 (RR1, RR6), 3, 4 (P1), 7, 8; seceng D21, D26, D31, D34, D37, D54, D57,
// tests 1, 9, 10, 47. Titles end [red if: <wrong build>].
import { acct } from './helpers/chart';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/sql';
import { asUser, cardWith, count, credit, custodialOf, debit, draftOf, entry, handPost, legs, one, post, postSelected, providerAccountOf, raw, rowRef, save, type Raw, type User, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { api, connect, disconnect, signedIn } from './helpers/web-api';
import { plantCategory } from './helpers/chart';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const ROW_KEYS = ['adjustmentMatch', 'amount', 'bank', 'bankCategory', 'beforeOpening', 'blocked', 'currency', 'draftVersion', 'held', 'lockedAccount', 'memo', 'payee', 'postedDate', 'proposal', 'rawTransactionId', 'ready', 'rule', 'source'];
// POLY-219 ruling §5: + entryId, corrected, trail, bankLines, correctable
const POSTED_KEYS = ['amount', 'bankLine', 'bankLines', 'correctable', 'corrected', 'currency', 'description', 'entryId', 'journalNumber', 'kind', 'lines', 'payee', 'postedAt', 'postedBy', 'postedDate', 'rawTransactionId', 'source', 'trail', 'ungroupable']; // POLY-222 §4 and Addendum 1 A1.1: ungroupable, bankLine
const PAGE_KEYS = ['accountParents', 'accounts', 'canPost', 'counts', 'entryAccounts', 'forReview', 'lastImportAt', 'posted']; // entryAccounts: ruling §2.3; accountParents: POLY-262 K11

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const keys = (o: object) => Object.keys(o).sort();

type As = 'owner' | 'manager' | 'viewer' | 'outsider';
async function load(w: World, as: As, o: { posted?: string; entity?: string | null; member?: boolean } = {}): Promise<any> {
  const { load: fn } = (await import('../../apps/web/src/routes/transactions/+page.server.ts')) as any;
  const entity = o.entity === undefined ? w.e : o.entity;
  const user: User = w[as];
  const role = as === 'outsider' ? 'viewer' : as;
  const data = await fn({
    locals: { handle: user.handle },
    parent: async () => ({ current: entity ?? undefined, switcher: entity && (o.member ?? as !== 'outsider') ? [{ id: entity, name: 'E', type: 'trust', role }] : [] }),
    url: new URL(`https://app.qa.test/transactions${o.posted === undefined ? '' : `?posted=${encodeURIComponent(o.posted)}`}`),
    cookies: { get: () => undefined }, params: {}, depends: () => {}, setHeaders: () => {},
  });
  return data.review === null ? null : await data.review; // it may be streamed (design state #loading)
}
describe('a card without exactly one liability account (addendum 12, seceng condition 4 b, c, d)', () => {
  // POLY-221 C7 (backend-221 @ efd2f6e8d): the no-range hold applies only where G5 would pass. A card with no liability account and no range at all
  // loads G5's card_account_missing, not the hold. The range the fixture plants is removed (superuser, replica) so the card has none.
  it('C7: 0 liability accounts and no range: loads card_account_missing with held null, never the no-range hold  [red if: the hold takes over a row G5 refuses]', async () => {
    const w = await world(db);
    // cardWith(w, 0) without its backfilled range (ranges are append-only): a bare card, its provider account and one bank row
    const custodial = one(db, `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${w.e}', 'bare card no range', 'Card Co', 'credit_card') RETURNING id`);
    const card = { custodial, r: raw(w, { amount: '-12.00', providerAccount: providerAccountOf(db, w.e, w.connection, custodial, `card-nr-${custodial}`) }) };
    expect(count(db, `SELECT count(*) FROM public.custodial_feed_range WHERE custodial_account_id = '${card.custodial}'`), 'the fixture: no range').toBe(0);
    const row = rowOf(await load(w, 'manager'), card.r);
    expect([row.blocked, row.held ?? null]).toEqual(['card_account_missing', null]);
  });
  for (const liabilities of [2, 0] as const) {
    it(`${liabilities} liability accounts: loads card_account_missing, no locked leg, and the dialog post answers 422 G5 with nothing written [red if: the web lookup returns one of them]`, async () => {
      const { lockedLegAccounts } = await import('../../packages/ledger/src/index.ts');
      const w = await world(db);
      const card = await cardWith(w, liabilities);
      const row = rowOf(await load(w, 'manager'), card.r);
      expect([row.blocked, row.ready, row.lockedAccount]).toEqual(['card_account_missing', false, null]); // POLY-65 Addendum 4 (A): a card, not an unlinked row
      expect(await asUser(w.manager, async (_q, tx) => (await lockedLegAccounts(tx, w.e, [card.custodial])).get(card.custodial) ?? null)).toBeNull();
      const a = await post(w, w.manager, { rows: [rowRef(card.r)], lines: [debit(w.expenses, '12.00')] });
      expect([a.status, a.body], a.text).toEqual([422, { code: 'gate_failed', gate: 'G5' }]);
      expect([draftOf(db, card.r.id), count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`), one(db, `SELECT status FROM public.raw_transaction WHERE id = '${card.r.id}'`)]).toEqual([null, 0, 'unposted']);
      // Addendum 4 (A): saving a draft on the blocked row still succeeds (the blocked card offers it)
      const saved = await save(w, w.manager, card.r, { draftVersion: 0, lines: [debit(w.expenses, '12.00')], memo: null });
      expect(saved.status, saved.text).toBe(200);
    });
  }
  it('exactly one: loads with that account as the locked leg and posts [red if: every card is held back]', async () => {
    const w = await world(db);
    const card = await cardWith(w, 1);
    const row = rowOf(await load(w, 'manager'), card.r);
    expect([row.blocked, row.lockedAccount?.accountId]).toEqual([null, card.accounts[0]]);
    const a = await post(w, w.manager, { rows: [rowRef(card.r)], lines: [debit(w.expenses, '12.00')] });
    expect(a.status, a.text).toBe(200);
  });
});

// Addendum 13: within one bank date the order comes from stored content, never from the random row ids. The ids are chosen here so that
// an order by id gives the wrong answer every time.
describe('row order within one bank date (addendum 13)', () => {
  const idStarting = (digit: string) => `${digit}${randomUUID().slice(1)}`;

  it('For review: the earlier import batch first, then payee, whichever way the rows went in [red if: ids or insertion order decide]', async () => {
    for (const payees of [['Zeta', 'Alpha'], ['Alpha', 'Zeta']]) {
      const w = await world(db);
      const later = one(db, `INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, started_at, finished_at)
        VALUES ('${w.e}', '${w.connection}', 'done', DATE '2026-01-01', DATE '2026-01-31', now() + interval '1 hour', now() + interval '1 hour') RETURNING id`);
      raw({ ...w, batch: later }, { payee: 'Aardvark', id: idStarting('1') });
      for (const payee of payees) raw(w, { payee, id: idStarting(payee === 'Zeta' ? '2' : '9') });
      expect((await load(w, 'manager')).forReview.map((r: any) => r.payee), payees.join(' then ')).toEqual(['Alpha', 'Zeta', 'Aardvark']);
    }
  });


  it('Posted: newest journal number first within a date, compared as a number, with one entry\'s rows together [red if: numbers compare as text, content outranks the number, or ids order a group]', async () => {
    const w = await world(db);
    let posted = 0;
    const postOn = async (date: string, ...rows: [payee: string, amount: string, id?: string][]) => {
      const raws = rows.map(([payee, amount, id]) => raw(w, { date, payee, amount, ...(id ? { id: idStarting(id) } : {}) }));
      const lines = [...raws.map((r) => ({ account: w.cash, amount: r.amount })), { account: w.expenses, amount: raws.reduce((sum, r) => sum - Number(r.amount), 0).toFixed(2) }];
      await handPost(w, w.manager, raws, lines);
      posted += 1;
    };
    const fillTo = async (n: number) => { while (posted < n) await postOn('2025-01-01', ['filler', '-1.00']); };
    // the group's ids put Mocha first, so an order by id is wrong every time
    const group = (): [string, string, string][] => [['Mocha', '-3.00', '1'], ['Latte', '-4.00', '9']];
    await fillTo(8);
    await postOn('2026-01-12', ...group()); // JE 9
    await postOn('2026-01-12', ['Kale', '-9.00']); // JE 10
    await postOn('2026-01-11', ['Apple', '-1.00']);
    await postOn('2026-01-11', ['Zucchini', '-2.00']);
    await fillTo(98);
    await postOn('2026-01-13', ...group()); // JE 99
    await postOn('2026-01-13', ['Kale', '-9.00']); // JE 100
    const rows = (await load(w, 'manager')).posted.filter((r: any) => r.payee !== 'filler').map((r: any) => [r.postedDate, r.journalNumber, r.payee]);
    expect(rows).toEqual([
      ['2026-01-13', '100', 'Kale'], ['2026-01-13', '99', 'Latte'], ['2026-01-13', '99', 'Mocha'],
      ['2026-01-12', '10', 'Kale'], ['2026-01-12', '9', 'Latte'], ['2026-01-12', '9', 'Mocha'],
      ['2026-01-11', '12', 'Zucchini'], ['2026-01-11', '11', 'Apple'],
    ]);
  }, 240_000);
});

// seceng build review F1: the bank's reference is shown cleaned, like its other text, and stored as it arrived (D31).
describe('bank.reference is cleaned on the way out', () => {
  it('bidi and control characters go and the rest is NFC, for viewer and manager; NULL stays null; the stored value is untouched [red if: provider_txn_id is passed through]', async () => {
    const w = await world(db);
    const dirty = 'REF\u202E12\u20663\u0007\u0085\u200F\u061C-e\u0301';
    const mixed = 'x\u202E'.repeat(100);
    const plain = 'y'.repeat(200);
    const rows = [raw(w, { txnId: dirty, payee: 'Office Supply Co.' }), raw(w, { txnId: mixed }), raw(w, { txnId: plain }), raw(w, { txnId: null }),
      raw(w, { txnId: '\u202E\u0007' })]; // nothing left after cleaning: null, not an empty string
    for (const as of ['manager', 'viewer'] as const) {
      const review = await load(w, as);
      expect(rows.map((r) => rowOf(review, r).bank.reference), as).toEqual(['REF123-\u00E9', 'x'.repeat(100), plain, null, null]);
      const first = rowOf(review, rows[0]!);
      expect([first.payee, first.bank.description], as).toEqual(['Office Supply Co.', 'Office Supply Co.']);
    }
    const stored = one(db, `SELECT encode(convert_to(provider_txn_id, 'UTF8'), 'hex') FROM public.raw_transaction WHERE id = '${rows[0]!.id}'`);
    expect(stored).toBe(Buffer.from(dirty, 'utf8').toString('hex'));
  });
});

const rowOf = (review: any, r: Raw) => review.forReview.find((x: any) => x.rawTransactionId === r.id);
const postedOf = (review: any, r: Raw) => review.posted.find((x: any) => x.rawTransactionId === r.id);
async function ruleOf(w: World, pattern: string, account: string, o: { kind?: string; source?: Raw } = {}): Promise<string> {
  const source = o.source ?? raw(w, { payee: pattern, date: '2025-01-01' });
  return asUser(w.manager, (q) => q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [w.e, o.kind ?? 'equals', pattern, account, source.id]).then((x) => x[0].id as string));
}

describe('For review', () => {
  it('a row with no rule: every field, in the ruled formats [red if: a field is missing, added or renamed, or money is not two-decimal text]', async () => {
    const w = await world(db);
    const r = raw(w, { amount: '-84.20', payee: 'Office Supply Co.', txnId: 'REF-1', memo: 'CANARY-RAW-MEMO' });
    const review = await load(w, 'manager');
    expect(keys(review)).toEqual(PAGE_KEYS);
    expect([review.canPost, review.counts, review.posted]).toEqual([true, { forReview: 1, posted: 0 }, []]);
    const row = rowOf(review, r);
    expect(keys(row)).toEqual(ROW_KEYS);
    expect(row).toMatchObject({ rawTransactionId: r.id, postedDate: '2026-01-12', payee: 'Office Supply Co.', amount: '-84.20', currency: 'USD', draftVersion: 0, memo: null, rule: null, proposal: { kind: 'none' }, ready: false });
    expect(keys(row.source)).toEqual(['accountName', 'accountType', 'custodialAccountId', 'institution', 'provider']);
    expect(row.source).toMatchObject({ custodialAccountId: w.custodial, institution: 'Bank Y', provider: 'fake', accountType: 'checking' });
    expect(row.blocked).toBeNull();
    expect(row.lockedAccount).toEqual({ accountId: w.cash, path: 'Assets › Cash and cash equivalents › Bank Y checking' });
    expect(row.bank).toEqual({ description: 'Office Supply Co.', reference: 'REF-1', importedAt: row.bank.importedAt });
    expect(row.bank.importedAt).toMatch(ISO);
    expect(Date.parse(row.bank.importedAt)).toBe(Math.floor(Number(one(db, `SELECT extract(epoch FROM started_at) * 1000 FROM public.import_batch WHERE id = '${w.batch}'`))));
    expect(JSON.stringify(review)).not.toContain('CANARY-RAW-MEMO');
  });
  it('postable accounts reach a manager and not a viewer; Suspense and the two categories the world made, as paths with number and tax tag (RR1) [red if: Cash in Transit, opening equity, a gain account, a root or a bank account is offered]', async () => {
    const w = await world(db);
    const seen = (await load(w, 'manager')).accounts;
    expect([...seen].sort((a: any, b: any) => a.number.localeCompare(b.number))).toEqual([
      { id: w.suspense, parentId: acct(db, w.e, 'assets').id, number: acct(db, w.e, 'suspense').number, path: `${acct(db, w.e, 'assets').name} › Suspense`, class: 'asset', taxTag: null, contra: false, normalSide: 'debit', groupNumber: acct(db, w.e, 'assets').number, groupName: acct(db, w.e, 'assets').name, depth: 1 }, // POLY-215 §3: + contra, normalSide; POLY-209 §5: + group and depth
      { id: w.income, parentId: acct(db, w.e, 'income').id, number: one(db, `SELECT number FROM public.ledger_account WHERE id = '${w.income}'`), path: `${acct(db, w.e, 'income').name} › Wages`, class: 'income', taxTag: 'ordinary_income', contra: false, normalSide: 'credit', groupNumber: acct(db, w.e, 'income').number, groupName: acct(db, w.e, 'income').name, depth: 1 },
      { id: w.expenses, parentId: acct(db, w.e, 'living_expense').id, number: one(db, `SELECT number FROM public.ledger_account WHERE id = '${w.expenses}'`), path: `${acct(db, w.e, 'living_expense').name} › Groceries`, class: 'expense', taxTag: 'not_deductible', contra: false, normalSide: 'debit', groupNumber: acct(db, w.e, 'living_expense').number, groupName: acct(db, w.e, 'living_expense').name, depth: 1 },
    ]);
    const viewer = await load(w, 'viewer');
    expect([viewer.accounts, viewer.accountParents, viewer.canPost]).toEqual([[], [], false]); // POLY-262 K11
  });
  it('newest bank date first; the newest finished import is the last import time', async () => {
    const w = await world(db);
    const old = raw(w, { date: '2026-01-02' }), recent = raw(w, { date: '2026-01-20' }), mid = raw(w, { date: '2026-01-11' });
    must(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at, failure_code) VALUES
      ('${w.e}', '${w.connection}', 'done', '2026-01-01', '2026-01-31', '2031-02-03T04:05:06.789Z', NULL), ('${w.e}', '${w.connection}', 'failed', '2026-01-01', '2026-01-31', '2032-01-01T00:00:00Z', 'internal')`, db);
    const review = await load(w, 'viewer');
    expect(review.forReview.map((x: any) => x.rawTransactionId)).toEqual([recent.id, mid.id, old.id]);
    expect(review.lastImportAt).toBe('2031-02-03T04:05:06.789Z');
  });
  it('an empty entity: nothing, zero counts; no current entity: null', async () => {
    const w = await world(db);
    const review = await load(w, 'owner');
    expect([review.forReview, review.posted, review.counts]).toEqual([[], [], { forReview: 0, posted: 0 }]);
    expect(await load(w, 'owner', { entity: null })).toBeNull();
  });
  it('at most 500 rows load, the newest, and the count says how many wait (D39, test 47) [red if: the list is unbounded or the count is the page]', async () => {
    const w = await world(db);
    must(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
      SELECT '${w.e}', '${w.connection}', '${w.batch}', '${w.providerAccount}', DATE '2024-01-01' + i, -1, 'USD', 'n' || i, sha256(convert_to('${w.e}' || i, 'UTF8')) FROM generate_series(1, 501) i`, db);
    const review = await load(w, 'manager');
    expect([review.forReview.length, review.counts.forReview]).toEqual([500, 501]);
    expect([review.forReview[0].payee, review.forReview[499].payee]).toEqual(['n501', 'n2']);
  });
  it('bank text is cleaned for display (D31, test 12) [red if: a hidden character reaches the page]', async () => {
    const w = await world(db);
    const r = raw(w, { payee: 'a\u0007b\u061cc\u200ed\u200fe\u202af\u202eg\u2066h\u2069i' });
    const row = rowOf(await load(w, 'viewer'), r);
    expect([row.payee, row.bank.description]).toEqual(['abcdefghi', 'abcdefghi']);
  });
});

describe('what a row proposes', () => {
  it('a matching rule pre-fills for viewer and manager alike, named by its source payee', async () => {
    const w = await world(db);
    const source = raw(w, { payee: 'Blue Bottle Coffee', date: '2025-12-01' });
    const ruleId = await ruleOf(w, 'blue bottle coffee', w.expenses, { source });
    const r = raw(w, { payee: 'BLUE Bottle   Coffee' });
    for (const as of ['manager', 'viewer'] as const) {
      const row = rowOf(await load(w, as), r);
      expect(row.rule, as).toEqual({ ruleId, ruleVersion: 1, pattern: 'blue bottle coffee', accountId: w.expenses, path: `${acct(db, w.e, 'living_expense').name} › Groceries`, displayName: 'Blue Bottle Coffee' });
      expect(row.proposal, as).toEqual({ kind: 'rule', ruleId, ruleVersion: 1, accountId: w.expenses, number: one(db, `SELECT number FROM public.ledger_account WHERE id = '${w.expenses}'`), taxTag: 'not_deductible', path: `${acct(db, w.e, 'living_expense').name} › Groceries` });
    }
    expect(rowOf(await load(w, 'manager'), r).ready).toBe(true);
  });
  // POLY-65 criterion 6 (ruling §7): the suggestion order is rule, then the bank's category, then none, and the row names the source.
  // Mutants: the order swapped (the bank beats the rule); the bank source dropped (a mapped row proposes nothing); an unmapped row proposing something.
  it('the order is rule, then bank category, then none: the rule wins and names itself; a mapped bank category alone proposes its account with the bank category as source; neither proposes nothing', async () => {
    const w = await world(db);
    const target = plantCategory(db, w.e, 'living_expense', 'Bank Target', 'not_deductible');
    const bank = 'ORDER_TEST_CATEGORY';
    const map = await api('PUT', `/api/v1/entities/${w.e}/provider-categories`, { handle: w.manager.handle, body: { provider: 'fake', providerCategory: bank, accountId: target } });
    expect(map.status, map.text).toBe(200);
    const source = raw(w, { payee: 'Order Rule Payee', date: '2025-12-01' });
    const ruleId = await ruleOf(w, 'order rule payee', w.expenses, { source });
    const both = raw(w, { payee: 'Order Rule Payee', providerCategory: bank });
    const bankOnly = raw(w, { payee: 'Somebody Else', providerCategory: bank });
    const neither = raw(w, { payee: 'Nobody Known' });
    const unmapped = raw(w, { payee: 'Nobody Known Either', providerCategory: 'NOT_MAPPED_ANYWHERE' });
    for (const as of ['manager', 'viewer'] as const) {
      const review = await load(w, as);
      expect(rowOf(review, both).proposal, `${as}: rule first`).toMatchObject({ kind: 'rule', ruleId, accountId: w.expenses });
      expect(rowOf(review, both).bankCategory, `${as}: the bank's category is still shown`).toEqual({ text: bank, mapped: true });
      expect(rowOf(review, bankOnly).proposal, `${as}: bank category second`).toMatchObject({ kind: 'provider_category', mapId: map.body.mapId, mapVersion: map.body.mapVersion, accountId: target });
      expect(rowOf(review, bankOnly).rule, as).toBeNull();
      expect(rowOf(review, neither).proposal, `${as}: none`).toEqual({ kind: 'none', quiet: null });
      expect(rowOf(review, unmapped).proposal, `${as}: an unmapped bank category proposes nothing`).toEqual({ kind: 'none', quiet: null });
      expect(rowOf(review, unmapped).bankCategory, as).toEqual({ text: 'NOT_MAPPED_ANYWHERE', mapped: false });
    }
    expect(rowOf(await load(w, 'manager'), bankOnly).ready, 'a mapped row is ready to post').toBe(true);
  });
  it('equals beats starts_with beats contains, then the longer pattern (D37) [red if: insertion order decides]', async () => {
    const w = await world(db);
    const r = raw(w, { payee: 'Office Supply Co.' });
    const proposed = async () => rowOf(await load(w, 'manager'), r).proposal;
    await ruleOf(w, 'supply', w.income, { kind: 'contains' });
    expect((await proposed()).accountId).toBe(w.income);
    await ruleOf(w, 'office', w.suspense, { kind: 'starts_with' });
    expect((await proposed()).accountId).toBe(w.suspense);
    await ruleOf(w, 'office supply', w.expenses, { kind: 'starts_with' });
    expect((await proposed()).accountId, 'the longer pattern').toBe(w.expenses);
    await ruleOf(w, 'office supply co.', w.income);
    expect((await proposed()).accountId).toBe(w.income);
  });
  it('rule text is matched as text, never as a pattern language (D26, test 10) [red if: a RegExp or LIKE is built from it]', async () => {
    const w = await world(db);
    await ruleOf(w, 'a+.*(b|c)[', w.expenses, { kind: 'contains' });
    await ruleOf(w, '.*', w.income, { kind: 'contains' });
    await ruleOf(w, '%_%', w.suspense, { kind: 'contains' });
    const literal = raw(w, { payee: 'x A+.*(B|C)[ y' }), plain = raw(w, { payee: 'aaab' }), dots = raw(w, { payee: 'end .* here' }), percent = raw(w, { payee: 'sale 5%_% off' });
    const review = await load(w, 'manager');
    expect(rowOf(review, literal).proposal.accountId, 'the longer literal pattern').toBe(w.expenses);
    expect(rowOf(review, plain).proposal).toEqual({ kind: 'none', quiet: null });
    expect(rowOf(review, dots).proposal.accountId).toBe(w.income);
    expect(rowOf(review, percent).proposal.accountId).toBe(w.suspense);
  });
  it('a rule whose account is not postable suggests nothing (RR1)', async () => {
    const w = await world(db);
    const fifteen = acct(db, w.e, 'cash_in_transit').id;
    const r = raw(w);
    await ruleOf(w, 'office supply co.', fifteen);
    expect(rowOf(await load(w, 'manager'), r).proposal).toEqual({ kind: 'none', quiet: null });
  });
  it('a saved draft shows its lines over the rule and still names the rule; a revert goes back to the rule (D44, D46)', async () => {
    const w = await world(db);
    const ruleId = await ruleOf(w, 'office supply co.', w.expenses);
    const r = raw(w);
    expect((await save(w, w.manager, r, { draftVersion: 0, lines: [debit(w.suspense, '84.20', 'hold')], memo: 'Pens' })).status).toBe(200);
    let row = rowOf(await load(w, 'viewer'), r);
    expect(row.proposal).toEqual({ kind: 'saved', draftVersion: 1, lines: [{ accountId: w.suspense, number: acct(db, w.e, 'suspense').number, taxTag: null, path: 'Assets › Suspense', side: 'debit', amount: '84.20', memo: 'hold' }] });
    expect([row.draftVersion, row.memo, row.rule.ruleId, rowOf(await load(w, 'manager'), r).ready]).toEqual([1, 'Pens', ruleId, true]);
    expect((await save(w, w.manager, r, { draftVersion: 1, lines: null, memo: null })).status).toBe(200);
    row = rowOf(await load(w, 'manager'), r);
    expect([row.proposal.kind, row.proposal.ruleId, row.draftVersion, row.memo]).toEqual(['rule', ruleId, 2, null]);
  });
  it('a split, an unfinished line, $0.00 and an unlinked bank account are not ready; unlinked has no locked account', async () => {
    const w = await world(db);
    await ruleOf(w, 'office supply co.', w.expenses);
    const short = raw(w), bare = raw(w), zero = raw(w, { amount: '0.00' });
    const unmapped = raw(w, { providerAccount: providerAccountOf(db, w.e, w.connection, null, 'unmapped-1') });
    await save(w, w.manager, short, { draftVersion: 0, lines: [debit(w.expenses, '80.00')], memo: null });
    await save(w, w.manager, bare, { draftVersion: 0, lines: [debit(null, '84.20')], memo: null });
    const review = await load(w, 'manager');
    expect([short, bare, zero, unmapped].map((r) => rowOf(review, r).ready)).toEqual([false, false, false, false]);
    expect(rowOf(review, unmapped).lockedAccount).toBeNull();
    expect(rowOf(review, bare).proposal.lines).toEqual([{ accountId: null, number: null, taxTag: null, path: null, side: 'debit', amount: '84.20', memo: null }]);
  });
});

describe('why a row cannot post (addendum 10)', () => {
  it('an unlinked bank account, a crypto wallet and a tax authority account load blocked with their type, for viewer and manager; none is ready [red if: the screen has to derive it]', async () => {
    const w = await world(db);
    await ruleOf(w, 'office supply co.', w.expenses);
    const wallet = await custodialOf(db, w.e, w.owner.handle, 'crypto_wallet', 'Chain');
    const tax = await custodialOf(db, w.e, w.owner.handle, 'tax_authority', 'IRS');
    const on = (custodial: string | null, ref: string) => raw(w, { providerAccount: providerAccountOf(db, w.e, w.connection, custodial, ref) });
    const unmapped = on(null, 'u-1'), crypto = on(wallet.custodial, 'c-1'), authority = on(tax.custodial, 't-1'), fine = raw(w);
    for (const as of ['manager', 'viewer'] as const) {
      const review = await load(w, as);
      expect([unmapped, crypto, authority, fine].map((r) => [rowOf(review, r).blocked, rowOf(review, r).source.accountType]), as).toEqual([
        ['unmapped_account', null], ['unsupported_account', 'crypto_wallet'], ['unsupported_account', 'tax_authority'], [null, 'checking'],
      ]);
      expect([unmapped, crypto, authority].map((r) => [rowOf(review, r).ready, rowOf(review, r).lockedAccount]), as).toEqual([[false, null], [false, null], [false, null]]);
    }
  });
});

describe('nothing is written by reading (D34, D54)', () => {
  it('loading the page, as viewer and as manager, issues no write on draft, draft_line, rule or raw_transaction [red if: drafts are made on read]', async () => {
    const w = await world(db);
    const posted = raw(w);
    await handPost(w, w.manager, [posted], legs(w, posted));
    await ruleOf(w, 'office supply co.', w.expenses);
    const r = raw(w);
    must(`CREATE SCHEMA qa191w; CREATE TABLE qa191w.seen (t text); CREATE FUNCTION qa191w.note() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $f$ BEGIN INSERT INTO qa191w.seen VALUES (TG_TABLE_NAME); RETURN NULL; END $f$;`, db);
    for (const t of ['draft', 'draft_line', 'rule', 'raw_transaction']) must(`CREATE TRIGGER qa_note AFTER INSERT OR UPDATE OR DELETE ON public.${t} FOR EACH STATEMENT EXECUTE FUNCTION qa191w.note()`, db);
    try {
      await load(w, 'viewer');
      await load(w, 'manager');
      await load(w, 'manager', { posted: posted.id });
      expect(count(db, `SELECT count(*) FROM qa191w.seen`)).toBe(0);
      expect(draftOf(db, r.id)).toBeNull();
      expect((await save(w, w.manager, r, { draftVersion: 0, lines: [debit(w.expenses, '84.20')], memo: null })).status).toBe(200);
      expect(count(db, `SELECT count(*) FROM qa191w.seen`), 'the detector sees a write').toBeGreaterThan(0);
    } finally {
      must(`DROP SCHEMA qa191w CASCADE`, db);
    }
  });
});

describe('the Posted tab (D54, addendum 7)', () => {
  it('one row per bank transaction, with the manager\'s lines; a group shares one Journal ID', async () => {
    const w = await world(db);
    const a = raw(w, { amount: '-1200.00', payee: 'Acme Consulting' });
    const b = raw(w, { amount: '-5.00', date: '2026-01-10' }), c = raw(w, { amount: '-6.00', date: '2026-01-10' });
    expect((await post(w, w.manager, { rows: [rowRef(a)], lines: [debit(w.expenses, '800.00'), debit(w.suspense, '400.00', 'equipment')], memo: 'Check 1041' })).status).toBe(200);
    expect((await post(w, w.manager, { rows: [rowRef(b), rowRef(c)], lines: [debit(w.expenses, '11.00')] })).status).toBe(200);
    const review = await load(w, 'manager');
    expect([review.forReview, review.counts]).toEqual([[], { forReview: 0, posted: 3 }]);
    const row = postedOf(review, a);
    expect(keys(row)).toEqual(POSTED_KEYS);
    const j = entry(db, draftOf(db, a.id)!.entryId!);
    expect(row).toMatchObject({ rawTransactionId: a.id, postedDate: '2026-01-12', payee: 'Acme Consulting', amount: '-1200.00', currency: 'USD', journalNumber: j.number, description: 'Check 1041', postedBy: { kind: 'member', name: w.manager.name } });
    expect(row.lines).toEqual([
      { accountId: w.expenses, number: one(db, `SELECT number FROM public.ledger_account WHERE id = '${w.expenses}'`), taxTag: 'not_deductible', path: `${acct(db, w.e, 'living_expense').name} › Groceries`, side: 'debit', amount: '800.00', memo: null },
      { accountId: w.suspense, number: acct(db, w.e, 'suspense').number, taxTag: null, path: 'Assets › Suspense', side: 'debit', amount: '400.00', memo: 'equipment' },
    ]);
    expect(row.postedAt).toMatch(ISO);
    expect(postedOf(review, b).journalNumber).toBe(postedOf(review, c).journalNumber);
    expect(postedOf(review, b).lines.map((l: any) => [l.side, l.amount])).toEqual([['debit', '11.00']]);
    expect(review.posted.map((x: any) => x.postedDate)).toEqual(['2026-01-12', '2026-01-10', '2026-01-10']);
  });
  it('POLY-198: a viewer reads the poster\'s name as a manager does, and no actor id anywhere in the answer; a departed poster reads as former to both, with no name left [red if: the viewer still gets a nameless poster, or an id rides with the name]', async () => {
    const w = await world(db);
    const r = raw(w);
    expect((await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(w.expenses, '84.20')] })).status).toBe(200);
    expect(postedOf(await load(w, 'owner'), r).postedBy).toEqual({ kind: 'member', name: w.manager.name });
    const viewer = await load(w, 'viewer');
    expect(postedOf(viewer, r).postedBy).toEqual({ kind: 'member', name: w.manager.name });
    const wire = JSON.stringify(viewer);
    expect(wire).not.toContain(w.manager.id);
    expect(wire).not.toMatch(/actor_?id/i);
    must(`DELETE FROM public.membership WHERE entity_id = '${w.e}' AND user_id = '${w.manager.id}'`, db);
    const after = await load(w, 'owner');
    expect(postedOf(after, r).postedBy).toEqual({ kind: 'former' });
    expect(JSON.stringify(after)).not.toContain(w.manager.name);
    const viewerAfter = await load(w, 'viewer');
    expect(postedOf(viewerAfter, r).postedBy).toEqual({ kind: 'former' });
    expect(JSON.stringify(viewerAfter)).not.toContain(w.manager.name);
  });
});

describe('the raw bank record is read by no screen (D21, test 1)', () => {
  it('a canary that is only in the payload is absent for viewer and for manager, before and after posting, and from the route answers [red if: any load or route selects the payload]', async () => {
    const w = await world(db);
    const canary = 'CANARY-PAYLOAD-7731';
    const r = raw(w, { payload: { source: 'qa', category: canary, note: canary } });
    const other = raw(w, { payload: { x: canary } });
    for (const as of ['viewer', 'manager'] as const) expect(JSON.stringify(await load(w, as)), as).not.toContain(canary);
    const saved = await save(w, w.manager, r, { draftVersion: 0, lines: [debit(w.expenses, '84.20')], memo: null });
    const done = await post(w, w.manager, { rows: [rowRef(r, 1)], lines: [debit(w.expenses, '84.20')] });
    const bulk = await postSelected(w, w.manager, [{ ...rowRef(other), basis: { kind: 'rule', ruleId: r.id, ruleVersion: 1, accountId: w.expenses } }]);
    for (const a of [saved, done, bulk]) expect(a.text).not.toContain(canary);
    expect(done.status, done.text).toBe(200);
    for (const as of ['viewer', 'manager'] as const) expect(JSON.stringify(await load(w, as, { posted: r.id })), as).not.toContain(canary);
    expect(count(db, `SELECT count(*) FROM public.raw_transaction_payload WHERE entity_id = '${w.e}' AND payload::text LIKE '%${canary}%'`), 'the canary is there to leak').toBe(2);
  });
});

describe('the `posted` parameter (P1)', () => {
  let w: World;
  let other: World;
  let oldest: Raw;
  let waiting: Raw;
  let theirs: Raw;
  let mine: Raw; // posted in a second entity the manager also manages
  beforeAll(async () => {
    w = await world(db);
    oldest = raw(w, { date: '2020-01-01', payee: 'Oldest' });
    expect((await post(w, w.manager, { rows: [rowRef(oldest)], lines: [debit(w.expenses, '84.20')] })).status).toBe(200);
    const rs: Raw[] = Array.from({ length: 100 }, (_, i) => raw(w, { payee: `later ${i}`, amount: '-1.00' }));
    for (const r of rs) await handPost(w, w.manager, [r], legs(w, r));
    waiting = raw(w);
    other = await world(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${other.e}', '${w.manager.id}', 'manager')`, db);
    mine = raw(other, { payee: 'SECOND-ENTITY' });
    await handPost(other, w.manager, [mine], legs(other, mine));
    theirs = raw(other);
    await handPost(other, other.manager, [theirs], legs(other, theirs));
    must(`DELETE FROM public.membership WHERE entity_id = '${other.e}' AND user_id = '${w.owner.id}'`, db);
  }, 240_000);

  it('the latest 100 load, the count says 101, and the older row asked for by id comes back with name, time and Journal ID', async () => {
    const plain = await load(w, 'manager');
    expect([plain.posted.length, plain.counts.posted, postedOf(plain, oldest)]).toEqual([100, 101, undefined]);
    const asked = await load(w, 'manager', { posted: oldest.id });
    expect(asked.posted.length).toBe(101);
    expect(postedOf(asked, oldest)).toMatchObject({ payee: 'Oldest', postedBy: { kind: 'member', name: w.manager.name }, journalNumber: '1' });
    expect(postedOf(asked, oldest).postedAt).toMatch(ISO);
  });
  it('POLY-198: a viewer gets that row with the poster\'s name [red if: the viewer gets a nameless poster]', async () => {
    expect(postedOf(await load(w, 'viewer', { posted: oldest.id }), oldest).postedBy).toEqual({ kind: 'member', name: w.manager.name });
  });
  it('every miss answers exactly as without the parameter: malformed, unknown, another entity\'s (member there or not), unposted [red if: RLS alone filters, or a miss is an error]', async () => {
    const plain = await load(w, 'manager');
    for (const [label, id] of [['malformed', "x' OR 1=1 --"], ['empty', ''], ['unknown', '00000000-0000-4000-8000-00000000dead'], ['second entity the manager is in', mine.id], ['an entity the manager is not in', theirs.id], ['unposted', waiting.id]] as const) {
      const got = await load(w, 'manager', { posted: id });
      expect(got, label).toEqual(plain);
    }
    expect(JSON.stringify(await load(w, 'manager', { posted: mine.id }))).not.toContain('SECOND-ENTITY');
  });
});

// seceng's ruled entry "The non-member's page load": nothing of that entity, anywhere. The real layout load picks the entity, as in the
// product; the page load takes it from there. The HTML and __data.json forms of (c) are the browser suite's.
describe('a foreign entity named in the URL and the hint cookie', () => {
  let x: World;
  let a: World;
  let secrets: string[];
  let xPosted: Raw;

  /** The layout load then the page load, as `u`, at /transactions?entity=<X>. A thrown error would be a non-200. */
  async function visit(u: User, posted?: string): Promise<{ layout: any; review: any; wire: string }> {
    const { load: layoutLoad } = (await import('../../apps/web/src/routes/+layout.server.ts')) as any;
    const { load: pageLoad } = (await import('../../apps/web/src/routes/transactions/+page.server.ts')) as any;
    const { ENTITY_HINT } = await import('../../apps/web/src/lib/shell/shell-data.ts');
    const event = {
      locals: { handle: u.handle, session: { user: { id: u.id, name: u.name, image: null }, expiresAt: new Date(Date.now() + 3_600_000) } },
      url: new URL(`https://app.qa.test/transactions?entity=${x.e}${posted ? `&posted=${posted}` : ''}`),
      cookies: { get: (name: string) => (name === ENTITY_HINT ? x.e : undefined) }, params: {}, depends: () => {}, setHeaders: () => {},
    };
    const layout = await layoutLoad(event);
    const data = await pageLoad({ ...event, parent: async () => layout });
    const review = data.review === null ? null : await data.review;
    return { layout, review, wire: JSON.stringify({ ...layout, ...data, review }) };
  }

  beforeAll(async () => {
    x = await world(db);
    a = await world(db);
    // POLY-65 P1: only a tagged category takes postings, so the planted account carries its parent's tag
    const account = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
      SELECT entity_id, number || '-901', 'XCANARY-ACCOUNT', class, normal_side, currency, id, tax_tag FROM public.ledger_account WHERE id = '${x.expenses}' RETURNING id`);
    const drafted = raw(x, { payee: 'XCANARY-DRAFTED' });
    const saved = await save(x, x.manager, drafted, { draftVersion: 0, lines: [debit(account, '84.20')], memo: null });
    expect(saved.status, saved.text).toBe(200);
    const rule = await ruleOf(x, 'xcanary-ruled', account);
    const ruled = raw(x, { payee: 'XCANARY-RULED' });
    xPosted = raw(x, { payee: 'XCANARY-POSTED' });
    await handPost(x, x.manager, [xPosted], legs(x, xPosted));
    secrets = [x.e, drafted.id, ruled.id, xPosted.id, 'XCANARY-DRAFTED', 'XCANARY-RULED', 'XCANARY-POSTED', account, 'XCANARY-ACCOUNT', rule, 'xcanary-ruled'];
    raw(a, { payee: 'A-OWN' });
  });

  it("the positive case: X's own manager is sent every one of the strings the cases below look for", async () => {
    const mine = await visit(x.manager, xPosted.id);
    expect(secrets.filter((s) => !mine.wire.includes(s))).toEqual([]);
  });

  it('(a, c, d) a user with no memberships: review is exactly null, with and without posted [red if: the page reads the entity the URL names]', async () => {
    const nobody = signedIn(db, { name: 'Nina Nobody' });
    for (const posted of [undefined, xPosted.id]) {
      const got = await visit(nobody, posted);
      expect(got.review).toBeNull();
      expect(secrets.filter((s) => got.wire.includes(s))).toEqual([]);
    }
  });

  it('(b, c, d) a member of A only lands on A with A\'s rows and counts and nothing of X [red if: the URL or the hint outranks membership]', async () => {
    for (const posted of [undefined, xPosted.id]) {
      const got = await visit(a.manager, posted);
      expect(got.layout.current).toBe(a.e);
      expect(got.review.counts).toEqual({ forReview: 1, posted: 0 });
      expect([got.review.forReview.map((r: any) => r.payee), got.review.posted]).toEqual([['A-OWN'], []]);
      const own = new Set(must(`SELECT id FROM public.ledger_account WHERE entity_id = '${a.e}'`, db).rows.map((r) => r[0]));
      expect(got.review.accounts.length).toBeGreaterThan(0);
      expect(got.review.accounts.filter((acc: any) => !own.has(acc.id ?? acc.accountId))).toEqual([]);
      expect(secrets.filter((s) => got.wire.includes(s))).toEqual([]);
    }
  });
});

describe('accountPaths (addendum 9)', () => {
  it('gives the paths of the ids asked for in this entity; an unknown or another entity\'s id is simply absent, and an outsider gets none [red if: it reads past RLS or the entity, or throws]', async () => {
    const { accountPaths } = await import('../../packages/ledger/src/index.ts');
    const w = await world(db);
    const other = await world(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${other.e}', '${w.manager.id}', 'manager')`, db);
    const ids = [w.cash, w.suspense, other.expenses, '00000000-0000-4000-8000-00000000dead'];
    const read = (u: User) => asUser(u, async (_q, tx) => [...(await accountPaths(tx, w.e, ids))].sort());
    expect(await read(w.manager)).toEqual([[w.cash, 'Assets › Cash and cash equivalents › Bank Y checking'], [w.suspense, 'Assets › Suspense']].sort());
    expect(await read(w.outsider)).toEqual([]);
    expect(await asUser(w.manager, async (_q, tx) => (await accountPaths(tx, w.e, [])).size)).toBe(0);
  });
});

describe('a card and a savings account name their own locked account', () => {
  it('the card\'s liability account', async () => {
    const w = await world(db);
    const card = await custodialOf(db, w.e, w.owner.handle, 'credit_card', 'Card Co');
    const r = raw(w, { providerAccount: providerAccountOf(db, w.e, w.connection, card.custodial, 'card-1'), amount: '25.00' });
    const row = rowOf(await load(w, 'manager'), r);
    expect(row.lockedAccount).toEqual({ accountId: card.account, path: 'Liabilities › Credit cards › Card Co credit card' });
    await save(w, w.manager, r, { draftVersion: 0, lines: [credit(w.income, '25.00')], memo: null });
    expect(rowOf(await load(w, 'manager'), r).proposal.lines[0]).toMatchObject({ side: 'credit', amount: '25.00', path: `${acct(db, w.e, 'income').name} › Wages` });
  });
});

