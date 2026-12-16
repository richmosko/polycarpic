// POLY-225 what search finds and returns (ruling.md §1, §4, §5 @ c5a0a87f5; security.md SC7). Expected rows, order, caps and shapes are
// the ruling's; seeded values are this file's. Each describe makes its own worlds (fixture identities: "Reads <tag>" users of fedWorld),
// so totals count only what that describe seeded. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { asUser, handPost, legs, one, raw, type World } from './helpers/posting';
import { correctRoute, pair } from './helpers/manual';
import { cleanBankText } from '../../packages/import/src/index.ts';
import {
  CAP, EMPTY_TOTALS, adjusted, category, custodialWith, entityName, found, handEntry, ownPerson, postedBank, searchRoute, seat, waiting, type SearchAnswer,
} from './helpers/search';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(async () => { await disconnect(); });

const ACCOUNT_KEYS = ['accountId', 'custodial', 'entityId', 'inactive', 'name', 'number', 'path'];
const POSTED_KEYS = ['amount', 'bankAccount', 'categories', 'currency', 'entityId', 'entryId', 'id', 'journalNumber', 'kind', 'label', 'memoMatch', 'postedDate', 'signedAmount']; // signedAmount: §6 clarification @ dfe8da894
const UNPOSTED_KEYS = ['amount', 'bankAccount', 'bankCategory', 'currency', 'entityId', 'payee', 'postedDate', 'rawTransactionId'];
const labels = (a: SearchAnswer) => a.posted.map((r) => r.label);

describe('the match: simple configuration, word prefix, AND across words, no stemming, no stop words (§1)', () => {
  let w: World;
  beforeAll(async () => {
    w = await fedWorld(db);
    for (const p of ['Costco', 'Comcast', 'Coffee Roasters', 'The Market', 'Roasting House']) await postedBank(w, p);
  });
  it('"co" finds Costco, Comcast and Coffee Roasters  [red if: a whole-word or substring match]', async () => {
    expect(labels(await found(w.manager, { q: 'co' })).sort()).toEqual(['Coffee Roasters', 'Comcast', 'Costco']);
  });
  it('"cost" finds Costco alone; "ost" finds nothing (a prefix of a word, never a substring)  [red if: ILIKE %x%]', async () => {
    expect(labels(await found(w.manager, { q: 'cost' }))).toEqual(['Costco']);
    expect((await found(w.manager, { q: 'ost' })).totals.posted).toBe(0);
  });
  it('"roasters coffee" finds Coffee Roasters (AND, any order); "coffee house" finds nothing  [red if: OR across words]', async () => {
    expect(labels(await found(w.manager, { q: 'roasters coffee' }))).toEqual(['Coffee Roasters']);
    expect((await found(w.manager, { q: 'coffee house' })).totals.posted).toBe(0);
  });
  it('"roasts" finds nothing (no stemming: Roasting and Roasters do not share a stem)  [red if: the english configuration]', async () => {
    expect((await found(w.manager, { q: 'roasts' })).totals.posted).toBe(0);
  });
  it('"the" finds The Market (no stop words); "THE market" too (case folded)  [red if: english drops "the" and answers everything or nothing]', async () => {
    expect(labels(await found(w.manager, { q: 'the' }))).toEqual(['The Market']);
    expect(labels(await found(w.manager, { q: 'THE market' }))).toEqual(['The Market']);
  });
  it('punctuation splits words: "coffee-roasters" finds Coffee Roasters', async () => {
    expect(labels(await found(w.manager, { q: 'coffee-roasters' }))).toEqual(['Coffee Roasters']);
  });
});

describe('Accounts (§1 table, §5 row): name, custodial name and institution, number, last four; inactive included and flagged', () => {
  let w: World;
  let fees: string;
  let old: string;
  let chk: { custodial: string; account: string };
  beforeAll(async () => {
    w = await fedWorld(db);
    fees = await category(w, 'living_expense', 'Wombat fees');
    old = await category(w, 'living_expense', 'Wombat archive');
    await asUser(w.manager, (q) => q(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = $1`, [old]));
    chk = await custodialWith(w, 'Daily spend', 'Wombat Bank', 'checking', '4821');
  });
  it('every row has exactly the ruled keys  [red if: a field is added or missing]', async () => {
    const a = await found(w.manager, { q: 'wombat' });
    for (const r of a.accounts) expect(Object.keys(r).sort()).toEqual(ACCOUNT_KEYS);
  });
  it('a word of the name finds the category; custodial null; the inactive one flagged  [red if: inactive accounts are dropped]', async () => {
    const a = await found(w.manager, { q: 'wombat', group: 'accounts' });
    const byId = new Map(a.accounts.map((r) => [r.accountId, r]));
    expect(byId.get(fees)).toMatchObject({ entityId: w.e, name: 'Wombat fees', inactive: false, custodial: null });
    expect(byId.get(old)).toMatchObject({ name: 'Wombat archive', inactive: true });
  });
  it('the custodial sub-account is found by its institution and by its custodial name, with {accountType, last4, institution}  [red if: only the ledger name is matched]', async () => {
    for (const q of ['wombat bank', 'daily spend']) {
      const a = await found(w.manager, { q, group: 'accounts' });
      const r = a.accounts.find((x) => x.accountId === chk.account);
      expect(r, q).toBeDefined();
      expect(r!.custodial).toEqual({ accountType: 'checking', last4: '4821', institution: 'Wombat Bank' });
    }
  });
  it('a prefix of the last four finds it ("48", "4821"); a non-prefix ("21") does not  [red if: number_mask is not searched or substring-matched]', async () => {
    expect((await found(w.manager, { q: '48', group: 'accounts' })).accounts.map((r) => r.accountId)).toContain(chk.account);
    expect((await found(w.manager, { q: '4821', group: 'accounts' })).accounts.map((r) => r.accountId)).toContain(chk.account);
    expect((await found(w.manager, { q: '21', group: 'accounts' })).accounts.map((r) => r.accountId)).not.toContain(chk.account);
  });
  it('a prefix of the account number finds it  [red if: number is not searched]', async () => {
    const number = one(db, `SELECT number FROM public.ledger_account WHERE id = '${fees}'`);
    const a = await found(w.manager, { q: number, group: 'accounts' });
    expect(a.accounts.map((r) => r.accountId)).toContain(fees);
    expect(a.accounts.find((r) => r.accountId === fees)!.number).toBe(number);
  });
  it('order: number, then entity name, then id  [red if: by name or relevance]', async () => {
    const a = await found(w.manager, { q: 'wombat', group: 'accounts' });
    const nums = a.accounts.map((r) => r.number);
    expect(nums).toEqual([...nums].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
  });
});

describe('Posted entries (§1 table): a posted bank row by payee, its entry\'s description or a line memo; a live hand entry by description or memo', () => {
  let w: World;
  let byPayee: Awaited<ReturnType<typeof postedBank>>;
  let byDesc: Awaited<ReturnType<typeof postedBank>>;
  let byMemo: Awaited<ReturnType<typeof postedBank>>;
  let hand: { entryId: string; journalNumber: string };
  let handMemo: { entryId: string; journalNumber: string };
  beforeAll(async () => {
    w = await fedWorld(db);
    byPayee = await postedBank(w, 'Platypus Deli', { date: '2026-09-01', memo: 'lunch' });
    byDesc = await postedBank(w, 'Generic Store', { date: '2026-09-02', memo: 'platypus supplies' });
    byMemo = await postedBank(w, 'Other Store', { date: '2026-09-03', memo: 'misc', lineMemo: 'platypus feed' });
    hand = await handEntry(w, 'Platypus accrual', { date: '2026-09-04' });
    handMemo = await handEntry(w, 'Quarter close', { date: '2026-09-04', memo: 'platypus true-up' });
  });
  it('all five, newest first (date, then journal number as an integer), each row with exactly the ruled keys  [red if: a source of the match is missing]', async () => {
    const a = await found(w.manager, { q: 'platypus' });
    for (const r of a.posted) expect(Object.keys(r).sort()).toEqual(POSTED_KEYS);
    expect(a.posted.map((r) => r.entryId)).toEqual([handMemo.entryId, hand.entryId, byMemo.entryId, byDesc.entryId, byPayee.entryId].sort((x, y) => {
      const n = (id: string) => Number(one(db, `SELECT journal_number FROM public.journal_entry WHERE id = '${id}'`));
      const d = (id: string) => one(db, `SELECT posting_date::text FROM public.journal_entry WHERE id = '${id}'`);
      return d(y).localeCompare(d(x)) || n(y) - n(x);
    }));
    expect(a.totals.posted).toBe(5);
  });
  it('a bank row is kind bank with the raw id; a hand entry is kind hand with the entry id; journalNumber and postedDate as stored', async () => {
    const a = await found(w.manager, { q: 'platypus' });
    const bank = a.posted.find((r) => r.entryId === byPayee.entryId)!;
    expect(bank).toMatchObject({ kind: 'bank', id: byPayee.raw.id, journalNumber: byPayee.journalNumber, postedDate: '2026-09-01', amount: '-12.00', currency: 'USD', entityId: w.e });
    const h = a.posted.find((r) => r.entryId === hand.entryId)!;
    expect(h).toMatchObject({ kind: 'hand', id: hand.entryId, journalNumber: hand.journalNumber, postedDate: '2026-09-04' });
  });
  it('a row matched only by a line memo carries that memo in memoMatch; one matched by payee alone has none', async () => {
    const a = await found(w.manager, { q: 'platypus' });
    expect(a.posted.find((r) => r.entryId === byMemo.entryId)!.memoMatch).toBe('platypus feed');
    expect(a.posted.find((r) => r.entryId === byPayee.entryId)!.memoMatch).toBeNull();
  });
  it('a corrected hand entry: the replacement is found, the original and its reversal are not (LIVE)  [red if: reversals or replaced entries are listed]', async () => {
    const orig = await handEntry(w, 'Echidna rent', { date: '2026-08-01' });
    const c = await correctRoute(w, w.manager, orig.entryId, { kind: 'entry', postingDate: '2026-08-02', description: 'Echidna rent fixed', lines: pair(w.expenses, w.suspense, '11.00') });
    expect(c.status, c.text).toBe(201);
    const a = await found(w.manager, { q: 'echidna' });
    expect(a.posted.map((r) => r.entryId)).toEqual([c.body.replacement.entryId]);
  });
  it('amount and signedAmount (§6 clarification @ dfe8da894; Posted\'s manualView): a bank row signed, signedAmount null; a plain hand entry its debit total, signedAmount null  [red if: a hand entry signed without a linked leg]', async () => {
    const a = await found(w.manager, { q: 'platypus' });
    expect(a.posted.find((r) => r.entryId === byPayee.entryId)).toMatchObject({ amount: '-12.00', signedAmount: null });
    expect(a.posted.find((r) => r.entryId === hand.entryId)).toMatchObject({ amount: '10.00', signedAmount: null });
  });
  it('an adjustment has one linked leg: amount the debit total, signedAmount the leg signed debit-positive, both ways  [red if: unsigned, or signed the wrong way]', async () => {
    const up = await adjusted(w, 'Platypus figure up', { direction: 'increase', amount: '25.00', date: '2026-07-10' });
    const down = await adjusted(w, 'Platypus figure down', { direction: 'decrease', amount: '7.50', date: '2026-07-11' });
    const a = await found(w.manager, { q: 'platypus figure', group: 'posted' });
    expect(a.posted.find((r) => r.entryId === up.entryId)).toMatchObject({ kind: 'hand', amount: '25.00', signedAmount: '25.00' });
    expect(a.posted.find((r) => r.entryId === down.entryId)).toMatchObject({ kind: 'hand', amount: '7.50', signedAmount: '-7.50' });
    const j = (await found(w.manager, { q: `je-${down.journalNumber}` })).journalEntry;
    expect(j).toHaveLength(1);
    expect(j[0]).toMatchObject({ entryId: down.entryId, signedAmount: '-7.50', live: true });
  });
  it('a bank row\'s own bank memo is not searched (only payee, description, line memo)  [red if: raw_transaction.memo is read]', async () => {
    const r = raw(w, { payee: 'Plain Payee', memo: 'Numbat secret', date: '2026-07-01' });
    await handPost(w, w.manager, [r], legs(w, r));
    expect((await found(w.manager, { q: 'numbat' })).totals).toEqual(EMPTY_TOTALS);
  });
});

describe('Not posted yet (§1 table): payee only, the bank memo neither searched nor returned', () => {
  let w: World;
  beforeAll(async () => { w = await fedWorld(db); });
  it('a waiting row is found by its payee, with exactly the ruled keys and its bank category  [red if: unposted rows are left out]', async () => {
    const r = waiting(w, 'Kookaburra Cafe', { providerCategory: 'Food and Drink', date: '2026-09-12', amount: '-3.00' });
    const a = await found(w.manager, { q: 'kookaburra' });
    expect(a.unposted).toHaveLength(1);
    expect(Object.keys(a.unposted[0]!).sort()).toEqual(UNPOSTED_KEYS);
    expect(a.unposted[0]).toMatchObject({ entityId: w.e, rawTransactionId: r.id, postedDate: '2026-09-12', payee: 'Kookaburra Cafe', amount: '-3.00', currency: 'USD' });
    expect(a.totals.unposted).toBe(1);
  });
  it('the bank memo: a word only there finds nothing, and the memo text is in no answer  [red if: memo searched or returned]', async () => {
    waiting(w, 'Wallaby Fuel', { memo: 'Dingo canary text' });
    expect((await found(w.manager, { q: 'dingo' })).totals).toEqual(EMPTY_TOTALS);
    const r = await searchRoute(w.manager, { q: 'wallaby' });
    expect(r.body.totals.unposted).toBe(1);
    expect(r.text).not.toContain('Dingo');
  });
  it('the payee passes the bank-text cleaner (as For review shows it)  [red if: the raw payee is returned]', async () => {
    const messy = 'Quoll\u0007 Market\u202E\u200F'; // controls and bidi marks: what cleanBankText drops (packages/import/src/text.ts CONTROLS)
    waiting(w, messy);
    const a = await found(w.manager, { q: 'quoll' });
    expect(a.unposted[0]!.payee).toBe(cleanBankText(messy, 500)); // payeeOf (packages/posting/src/list.ts): BANK_TEXT_MAX 500
    expect(a.unposted[0]!.payee).not.toBe(messy);
  });
  it('newest first by date  [red if: oldest first]', async () => {
    for (const d of ['2026-01-02', '2026-03-04', '2026-02-03']) waiting(w, 'Bilby Shop', { date: d });
    expect((await found(w.manager, { q: 'bilby' })).unposted.map((r) => r.postedDate)).toEqual(['2026-03-04', '2026-02-03', '2026-01-02']);
  });
});

describe('caps and totals (§4): 5 / 8 / 5 without group, 50 with it, each with its exact total', () => {
  let w: World;
  beforeAll(async () => {
    w = await fedWorld(db);
    for (let i = 0; i < 7; i++) await category(w, 'living_expense', `Kiwi ${String.fromCharCode(97 + i)}`);
    for (let i = 0; i < 55; i++) { const r = raw(w, { payee: 'Kiwi Mart', date: `2026-0${1 + (i % 8)}-${String(1 + (i % 27)).padStart(2, '0')}` }); await handPost(w, w.manager, [r], legs(w, r)); }
    for (let i = 0; i < 7; i++) waiting(w, 'Kiwi Waiting', { date: `2026-09-${String(1 + i).padStart(2, '0')}` });
  }, 180_000);
  it('without group: accounts 5 of 7, posted 8 of 55, not posted 5 of 7  [red if: a cap or a total is wrong]', async () => {
    const a = await found(w.manager, { q: 'kiwi' });
    expect([a.accounts.length, a.posted.length, a.unposted.length]).toEqual([CAP.accounts, CAP.posted, CAP.unposted]);
    expect(a.totals).toEqual({ accounts: 7, posted: 55, unposted: 7 });
    expect(a.journalEntry).toEqual([]);
  });
  it('with group posted: 50 of 55, the other groups [] and 0  [red if: group ignored or capped at 8]', async () => {
    const a = await found(w.manager, { q: 'kiwi', group: 'posted' });
    expect(a.posted).toHaveLength(CAP.group);
    expect(a.totals).toEqual({ accounts: 0, posted: 55, unposted: 0 });
    expect([a.accounts, a.unposted, a.journalEntry]).toEqual([[], [], []]);
  });
  it('with group accounts and unposted: all 7 each', async () => {
    expect((await found(w.manager, { q: 'kiwi', group: 'accounts' })).accounts).toHaveLength(7);
    expect((await found(w.manager, { q: 'kiwi', group: 'unposted' })).unposted).toHaveLength(7);
  });
  it('the first 8 without group are the newest 8 of the 50 with it  [red if: the short list is ordered differently]', async () => {
    const short = (await found(w.manager, { q: 'kiwi' })).posted.map((r) => r.entryId);
    const long = (await found(w.manager, { q: 'kiwi', group: 'posted' })).posted.map((r) => r.entryId);
    expect(short).toEqual(long.slice(0, 8));
  });
});

describe('Journal ID (§1; §6 clarification @ b26fe5721: an array, at most one per searched entity, by entity name then id)', () => {
  let w: World;
  let live: Awaited<ReturnType<typeof postedBank>>;
  beforeAll(async () => { w = await fedWorld(db); live = await postedBank(w, 'Journal Probe'); });
  it.each([['je-{n}'], ['JE-{n}'], ['je{n}'], ['JE-000000{n}'], ['  je-{n}  ']])('%s finds the entry alone, live, the groups empty  [red if: the form is not a Journal ID]', async (form) => {
    const a = await found(w.manager, { q: form.replace('{n}', live.journalNumber) });
    expect(a.journalEntry).toHaveLength(1);
    expect(a.journalEntry[0]).toMatchObject({ entryId: live.entryId, journalNumber: live.journalNumber, kind: 'bank', id: live.raw.id, live: true });
    expect([a.accounts, a.posted, a.unposted, a.totals]).toEqual([[], [], [], EMPTY_TOTALS]);
  });
  it('a number that does not exist: journalEntry [], the groups empty', async () => {
    const a = await found(w.manager, { q: 'je-987654321' });
    expect(a.journalEntry).toEqual([]);
    expect(a.totals).toEqual(EMPTY_TOTALS);
  });
  it('a 19-digit number is not a Journal ID (searched as a word, no error)  [red if: a 5xx on bigint overflow]', async () => {
    const r = await searchRoute(w.manager, { q: `je-${'9'.repeat(19)}` });
    expect(r.status, r.text).toBe(200);
    expect(r.body.journalEntry).toEqual([]);
  });
  it('a reversal and a replaced entry answer with live false; the replacement live true  [red if: live is wrong]', async () => {
    const orig = await handEntry(w, 'To correct', { date: '2026-08-01' });
    const c = await correctRoute(w, w.manager, orig.entryId, { kind: 'entry', postingDate: '2026-08-02', description: 'Corrected', lines: pair(w.expenses, w.suspense, '11.00') });
    expect(c.status, c.text).toBe(201);
    const one1 = async (n: string) => { const j = (await found(w.manager, { q: `je-${n}` })).journalEntry; expect(j).toHaveLength(1); return j[0]; };
    expect(await one1(orig.journalNumber)).toMatchObject({ entryId: orig.entryId, live: false });
    expect(await one1(c.body.reversal.journalNumber)).toMatchObject({ entryId: c.body.reversal.entryId, live: false });
    expect(await one1(c.body.replacement.journalNumber)).toMatchObject({ entryId: c.body.replacement.entryId, live: true });
  });
  it('the same number in two searched entities: one row each, ordered by entity name then id  [red if: one row chosen, or another order]', async () => {
    const X = await fedWorld(db);
    const Y = await fedWorld(db);
    seat(Y, X.manager, 'viewer');
    // the first posted entry of each fresh entity carries the same journal number
    const x = await postedBank(X, 'Twin X');
    const y = await postedBank(Y, 'Twin Y');
    expect(x.journalNumber, 'fixture: the same number in both').toBe(y.journalNumber);
    const j = (await found(X.manager, { q: `je-${x.journalNumber}` })).journalEntry;
    const want = [{ e: X.e, name: entityName(X), entry: x.entryId }, { e: Y.e, name: entityName(Y), entry: y.entryId }]
      .sort((p, q) => (p.name < q.name ? -1 : p.name > q.name ? 1 : p.e < q.e ? -1 : 1));
    expect(j.map((r) => [r.entityId, r.entryId])).toEqual(want.map((r) => [r.e, r.entry]));
  });
});

describe('SC7: a viewer\'s body is byte-equal to a manager\'s; no payload; last four from number_mask only', () => {
  let w: World;
  beforeAll(async () => {
    w = await fedWorld(db);
    await category(w, 'living_expense', 'Possum fees');
    await custodialWith(w, 'Possum checking', 'Possum Bank', 'checking', '7710');
    const r = raw(w, { payee: 'Possum Grocer', payload: { canary: 'PayloadCanaryPossum', account_number: '000123457710' } });
    await handPost(w, w.manager, [r], legs(w, r));
    await handEntry(w, 'Possum hand', { memo: 'possum memo' });
    raw(w, { payee: 'Possum Waiting', payload: { canary: 'PayloadCanaryPossum' } });
  });
  // Each caller's own Person (hooks.server.ts provisions it) is in its entities and holds none of these words; the rest is byte-equal.
  const shared = (text: string) => { const b = JSON.parse(text); b.entities = b.entities.filter((e: { id: string }) => e.id === w.e); return JSON.stringify(b); };
  it.each([[{ q: 'possum' }], [{ q: 'possum', group: 'posted' as const }], [{ q: 'possum', group: 'accounts' as const }], [{ q: 'possum', group: 'unposted' as const }]])(
    '%o: viewer text === manager text === owner text, apart from each caller\'s own Person in entities  [red if: any role-dependent field]', async (input) => {
      const m = await searchRoute(w.manager, input);
      const v = await searchRoute(w.viewer, input);
      const o = await searchRoute(w.owner, input);
      expect(m.status, m.text).toBe(200);
      for (const [r, u] of [[m, w.manager], [v, w.viewer], [o, w.owner]] as const) {
        expect(r.body.entities.map((e: { id: string }) => e.id).sort(), 'entities: the world and the own Person').toEqual([w.e, ownPerson(db, u)].sort());
      }
      expect(shared(v.text)).toBe(shared(m.text));
      expect(shared(o.text)).toBe(shared(m.text));
    });
  it('no payload text and no full account number in any answer; the viewer sees last4 7710  [red if: the payload is read]', async () => {
    const v = await searchRoute(w.viewer, { q: 'possum' });
    expect(v.text).not.toContain('PayloadCanary');
    expect(v.text).not.toContain('000123457710');
    expect((v.body as SearchAnswer).accounts.find((r) => r.custodial)?.custodial?.last4).toBe('7710');
  });
  it('the actor of a posting is in no answer (no member name)  [red if: an actor field]', async () => {
    const m = await searchRoute(w.manager, { q: 'possum' });
    const t = shared(m.text); // the manager's own Person is named after the manager; that is the entity's name, not an actor
    for (const u of [w.owner, w.manager, w.viewer]) { expect(t).not.toContain(u.name); expect(t).not.toContain(u.id); }
  });
});

describe('several entities: each row names its entity, and entities lists them (§5)', () => {
  it('a manager of X and a viewer of Y finds both; each row\'s entityId is in entities with the entity\'s name', async () => {
    const X = await fedWorld(db);
    const Y = await fedWorld(db);
    seat(Y, X.manager, 'viewer');
    await postedBank(X, 'Galah Shop');
    await postedBank(Y, 'Galah Shop');
    const a = await found(X.manager, { q: 'galah' });
    const me = ownPerson(db, X.manager);
    expect(a.entities.map((e) => e.id).sort()).toEqual([X.e, Y.e, me].sort());
    expect(Object.fromEntries(a.entities.map((e) => [e.id, e.name]))).toEqual({ [X.e]: entityName(X), [Y.e]: entityName(Y), [me]: one(db, `SELECT name FROM public.entity WHERE id = '${me}'`) });
    expect(a.posted.map((r) => r.entityId).sort()).toEqual([X.e, Y.e].sort());
    for (const e of a.entities) expect(Object.keys(e).sort()).toEqual(['id', 'name']);
  });
});
