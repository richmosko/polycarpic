// POLY-216f, ruling §4 and §5, R3 to R5, R10, R14, R15 and §10.1, §10.2, §10.9, §10.10; SC9 and SC11. The adjustment kind of POST …/journal-entries, its correct
// route, and GET …/custodial-accounts/{ca}/duplicates, through the real hooks and the real database. Status, code and body come from the ruling, never from the
// build. Each group names its mutant. Held (not here): the adjust-form page texts (frontend tests), and anything on D12 (step-up: none, so no step-up row).
// Red before the build: `kind: 'adjustment'` is an unknown kind (400) and the duplicates route does not exist (404).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { count, custodialOf, handPost, providerAccountOf, raw, type World } from './helpers/posting';
import { mappedWorld as world } from './helpers/feeds';
import { must } from './helpers/pg';
import { clearLog, logLines, rawLog, webErrors, logStream } from './helpers/web-log';
import { lockOnly } from './helpers/locked';
import { api, connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import {
  CORRECTED_201, LONGEST_TEXT, POSTED_201, Rb, asUser, correctRoute, handAccounts, one, pair, postEntryRoute, posted, rowsOf, utcToday, type HandAccounts,
} from './helpers/manual';
import { R216, feedRowOn, linked, reconAccount, type AdjustmentBody, type DuplicateCandidate } from './helpers/adjust';
import { postAdjustment } from '../../packages/ledger/src/index.ts';

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});

let db: string;
let w: World;
let h: HandAccounts;
let r3200: string;
/** The `entry` budget is 60 a minute per account: a pool of managers spreads this file's calls. */
let pool: World['manager'][] = [];
let turn = 0;
const nextManager = () => pool[turn++ % pool.length]!;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  // F2 (POLY-216 ruling R9): an adjustment needs a feed start on or before its date, so the linked accounts get one early bank row (qa-fixture-changes.md).
  raw(w, { date: '2020-01-01' });
  h = await handAccounts(w);
  r3200 = reconAccount(db, w.e) ?? '';
  pool = Array.from({ length: 12 }, () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    return u;
  });
}, 120_000);
afterAll(() => disconnect());

const adj = (o: Partial<AdjustmentBody> = {}): AdjustmentBody => ({
  kind: 'adjustment', custodialAccountId: w.custodial, direction: 'increase', amount: '25.00', postingDate: '2026-01-15', reason: 'Bank figure was 25.00 higher', offsetAccountId: null, ...o,
});
const post = (b: unknown, who?: World['manager']) => postEntryRoute(w, who ?? nextManager(), b);
const entries = () => count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`);
const linesOf = (entryId: string) =>
  rowsOf(db, `SELECT line_no, account_id, native_amount::text, base_amount::text FROM public.journal_line WHERE entry_id = '${entryId}' ORDER BY line_no`);

describe('POST …/journal-entries kind adjustment: the thin slice (R1, R3 to R5)', () => {
  // Mutants: the marker 'manual'; the reason not stored as the description; the actor not the caller; the number not returned as text.
  it('a manager adjusts a checking account up: 201 {entryId, journalNumber}, marker adjustment, reason as description, actor the caller', async () => {
    const a = await post(adj(), w.manager);
    expect(a.status, a.text).toBe(201);
    expect(a.body).toEqual(POSTED_201);
    expect(typeof a.body.journalNumber).toBe('string');
    expect(rowsOf(db, `SELECT source_ref, description, posting_date::text, actor_kind, actor_id FROM public.journal_entry WHERE id = '${a.body.entryId}'`))
      .toEqual([['adjustment', 'Bank figure was 25.00 higher', '2026-01-15', 'user', w.manager.id]]);
  });
  // §10.2: the sign follows normal_side, not class. Mutants: increase always debits; the offset on the same side as the account's line.
  it('checking (debit normal): increase debits the locked account and credits 3200; decrease credits it and debits 3200', async () => {
    const up = await post(adj({ direction: 'increase', amount: '25.00' }));
    expect(linesOf(up.body.entryId)).toEqual([['1', w.cash, '25.0000', '25.0000'], ['2', r3200, '-25.0000', '-25.0000']]);
    const down = await post(adj({ direction: 'decrease', amount: '7.50' }));
    expect(linesOf(down.body.entryId)).toEqual([['1', w.cash, '-7.5000', '-7.5000'], ['2', r3200, '7.5000', '7.5000']]);
  });
  // §10.2: a card, whose locked account is a liability (credit normal). "Decrease what you owe" = debit the liability.
  it('a card (credit normal): decrease debits the liability account, increase credits it', async () => {
    const card = await custodialOf(db, w.e, w.owner.handle, 'credit_card', 'Card Adj');
    expect(card.account, 'the card has one liability account').not.toBeNull();
    feedRowOn(w, providerAccountOf(db, w.e, w.connection, card.custodial, `card-adj-${card.custodial.slice(0, 8)}`), '2020-01-01'); // F2: a feed start before the entries
    const down = await post(adj({ custodialAccountId: card.custodial, direction: 'decrease', amount: '40.00' }));
    expect(down.status, down.text).toBe(201);
    expect(linesOf(down.body.entryId)).toEqual([['1', card.account, '40.0000', '40.0000'], ['2', r3200, '-40.0000', '-40.0000']]);
    const up = await post(adj({ custodialAccountId: card.custodial, direction: 'increase', amount: '3.00' }));
    expect(linesOf(up.body.entryId)).toEqual([['1', card.account, '-3.0000', '-3.0000'], ['2', r3200, '3.0000', '3.0000']]);
  });
  // D2: the offset is any hand-predicate account. Mutant: the offset ignored (always 3200).
  it('D2: an offsetAccountId on the hand predicate is line 2; null is 3200', async () => {
    const withOffset = await post(adj({ offsetAccountId: w.expenses, amount: '12.00' }));
    expect(withOffset.status, withOffset.text).toBe(201);
    expect(linesOf(withOffset.body.entryId)).toEqual([['1', w.cash, '12.0000', '12.0000'], ['2', w.expenses, '-12.0000', '-12.0000']]);
    const none = await post(adj({ offsetAccountId: null, amount: '12.00' }));
    expect(linesOf(none.body.entryId)[1]![1]).toBe(r3200);
  });
  // §10.1: 3200 is found by system_key, not by number. Mutant: a writer that looks the account up by number '3200'.
  it('the 3200 account is resolved by system_key: renumbered, it still takes the offset', async () => {
    const w3 = await world(db);
    raw(w3, { date: '2020-01-01' }); // F2
    const acct = reconAccount(db, w3.e)!;
    // POLY-212 (ruling §5): 30_shape refuses any UPDATE OF number but poly_journal's, and a system row never moves, so the renumber is a fixture with the guard off in its own transaction.
    must(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape; UPDATE public.ledger_account SET number = '3299' WHERE id = '${acct}'; ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape; COMMIT;`, db);
    const a = await postEntryRoute(w3, w3.manager, adj({ custodialAccountId: w3.custodial }));
    expect(a.status, a.text).toBe(201);
    expect(linesOf(a.body.entryId)[1]![1]).toBe(acct);
  });
  it('the amount is the whole of both lines: 0.01 and a large amount post exactly', async () => {
    for (const amount of ['0.01', '1234567890.12']) {
      const a = await post(adj({ amount }));
      expect(a.status, `${amount}: ${a.text}`).toBe(201);
      const [l1, l2] = linesOf(a.body.entryId);
      expect(Number(l1![2]) + Number(l2![2])).toBe(0);
      expect(Number(l1![2])).toBe(Number(amount));
    }
  });
});

describe('who may adjust, and the one 404 (R14)', () => {
  // Mutants: 403 for a non-member (an oracle of membership); a write before the role check.
  it('a viewer is 403 forbidden and nothing is written', async () => {
    const before = entries();
    expect(refusal(await post(adj(), w.viewer))).toEqual(refused(403, 'forbidden'));
    expect(entries()).toBe(before);
  });
  it('an owner may adjust (owner or manager)', async () => {
    expect((await post(adj(), w.owner)).status).toBe(201);
  });
  it('a non-member, an unknown entity and a malformed entity id answer one identical 404 {code:"not_found"}; correct does the same', async () => {
    const orig = await post(adj());
    const { custodialAccountId: _c, ...fields } = adj(); // the correct body is strict: the original's account is the account (ruling §5)
    const unknown = '00000000-0000-4000-8000-00000000dead';
    const answers = [
      await postEntryRoute(w, w.outsider, adj()),
      await api('POST', `/api/v1/entities/${unknown}/journal-entries`, { handle: w.owner.handle, body: adj() }),
      await api('POST', `/api/v1/entities/not-a-uuid/journal-entries`, { handle: w.owner.handle, body: adj() }),
      await correctRoute(w, w.outsider, orig.body.entryId, fields),
      await correctRoute(w, w.manager, unknown, fields),
      await correctRoute(w, w.manager, 'not-a-uuid', fields),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(refused(404, 'not_found'));
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
  });
  it('a viewer on correct is 403 forbidden', async () => {
    const orig = await post(adj());
    const { custodialAccountId: _c, ...fields } = adj();
    expect(refusal(await correctRoute(w, w.viewer, orig.body.entryId, fields))).toEqual(refused(403, 'forbidden'));
  });
});

describe('not_adjustable and the offset (R3, §5)', () => {
  // Mutants: the unexpected-error text instead of the code; a crypto custodial (no locked account) answering 201 or 404.
  it.each([['crypto_wallet', 'has a wallet account that is not locked'], ['tax_authority', 'has no ledger account at all']] as const)('a %s custodial %s: 422 not_adjustable and nothing is written', async (type) => {
    const c = await custodialOf(db, w.e, w.owner.handle, type, `Odd ${type}`);
    const before = entries();
    const a = await post(adj({ custodialAccountId: c.custodial }));
    expect({ status: a.status, body: a.body }).toEqual(R216.notAdjustable);
    expect(entries()).toBe(before);
  });
  it('an unknown custodial id and another entity\'s custodial id answer the same bytes', async () => {
    const other = await world(db);
    const a = await post(adj({ custodialAccountId: other.custodial }));
    const b = await post(adj({ custodialAccountId: '00000000-0000-4000-8000-00000000beef' }));
    expect({ status: a.status, body: a.body }).toEqual(R216.notAdjustable);
    expect(a.text).toBe(b.text);
  });
  // Mutants: the offset check missing (3100 posted to); the foreign account distinguishable from an unknown one (oracle).
  it.each([
    ['3100 Opening Balance Equity', () => h.obe],
    ['Cash in Transit', () => h.cashInTransit],
    ['a root', () => h.root],
    ['a locked account of another custodial', () => h.cardLiability],
  ])('an offset on %s is 422 not_postable at line 2', async (_n, id) => {
    const before = entries();
    const a = await post(adj({ offsetAccountId: id() }));
    expect({ status: a.status, body: a.body }).toEqual(Rb.notPostable(2));
    expect(entries()).toBe(before);
  });
  it('an offset of another entity and an unknown offset are not_postable at line 2, byte for byte alike', async () => {
    const other = await world(db);
    const a = await post(adj({ offsetAccountId: other.expenses }));
    const b = await post(adj({ offsetAccountId: '00000000-0000-4000-8000-00000000beef' }));
    expect({ status: a.status, body: a.body }).toEqual(Rb.notPostable(2));
    expect(a.text).toBe(b.text);
  });
  it('an inactive offset is 422 inactive_account at line 2', async () => {
    const a = await post(adj({ offsetAccountId: h.inactive }));
    expect({ status: a.status, body: a.body }).toEqual(Rb.inactive(2));
  });
  // The locked account of the same custodial as its own offset is not a hand account: refused at line 2.
  it('the custodial\'s own locked account as the offset is 422 not_postable at line 2', async () => {
    expect(((await post(adj({ offsetAccountId: w.cash }))).body)).toEqual(Rb.notPostable(2).body);
  });
});

describe('bounds and shape of the adjustment body (R5, §10.10, SC9)', () => {
  // Mutants: each bound off by one; the route answering 422 or 500 for what the schema should refuse.
  it.each([
    ['an empty reason', { reason: '' }],
    ['a whitespace-only reason', { reason: '   ' }],
    ['a reason of 501 characters', { reason: 'x'.repeat(LONGEST_TEXT + 1) }],
    ['a control character in the reason', { reason: 'a\u0007b' }],
    ['a bidirectional override in the reason', { reason: 'a\u202eb' }],
    ['500 x U+0958 (grows under NFC) (SC9)', { reason: 'क़'.repeat(LONGEST_TEXT) }],
    ['an amount of 0.00', { amount: '0.00' }],
    ['an amount of three decimals', { amount: '1.005' }],
    ['a negative amount', { amount: '-1.00' }],
    ['a direction outside the two', { direction: 'sideways' as unknown as 'increase' }],
    ['not a calendar date', { postingDate: '2026-02-30' }],
    ['a custodial id that is not a uuid', { custodialAccountId: 'nope' }],
    ['an offset that is not a uuid', { offsetAccountId: 'nope' as unknown as string }],
  ] as const)('%s is 400 invalid and nothing is written', async (_n, over) => {
    const before = entries();
    expect(refusal(await post({ ...adj(), ...over }))).toEqual(refused(400, 'invalid'));
    expect(entries()).toBe(before);
  });
  it('an unknown key is 400 invalid (strict): lines, description or a marker cannot be sent', async () => {
    for (const extra of [{ lines: pair(w.expenses, w.income) }, { description: 'x' }, { sourceRef: 'manual' }]) {
      expect(refusal(await post({ ...adj(), ...extra }))).toEqual(refused(400, 'invalid'));
    }
  });
  it('a reason of exactly 500 characters is 201; one with an accent in NFD is stored in NFC', async () => {
    expect((await post(adj({ reason: 'd'.repeat(LONGEST_TEXT) }))).status).toBe(201);
    const a = await post(adj({ reason: 'Café fee' }));
    expect(a.status, a.text).toBe(201);
    expect(rowsOf(db, `SELECT description FROM public.journal_entry WHERE id = '${a.body.entryId}'`)).toEqual([['Café fee']]);
  });
  it('the date: today + 1 UTC posts, today + 2 is 422 future_date', async () => {
    expect((await post(adj({ postingDate: utcToday(db, 1) }))).status).toBe(201);
    expect(refusal(await post(adj({ postingDate: utcToday(db, 2) })))).toEqual(refused(422, 'future_date'));
  });
  // §10.10: the package is the guard too. Called directly: each bad reason is bad_text and nothing is sent to the database.
  it('postAdjustment called directly refuses "", whitespace, 501 code points and a control character as bad_text and writes nothing', async () => {
    const before = entries();
    for (const reason of ['', '   ', 'x'.repeat(LONGEST_TEXT + 1), 'a\u0007b']) {
      const err = await asUser(w.manager, (_q, tx) =>
        postAdjustment(tx, w.e, { custodialAccountId: w.custodial, direction: 'increase', amount: '1.00', postingDate: '2026-01-15', reason, offsetAccountId: null }),
      ).then(() => null, (e: any) => e);
      expect(err?.code, JSON.stringify(reason)).toBe('bad_text');
    }
    expect(entries()).toBe(before);
  });
});

describe('POST …/correct kind adjustment (R15, D9)', () => {
  const fields = (o: Record<string, unknown> = {}) => ({ kind: 'adjustment', direction: 'increase', amount: '30.00', postingDate: '2026-01-16', reason: 'Corrected figure', offsetAccountId: null, ...o });
  // Mutants: only the reversal written; the replacement marked manual; the custodial account taken from the body.
  it('writes the reversal (no marker) and the replacement (adjustment) on the same locked account with the new reason: 201 {reversal, replacement}', async () => {
    const orig = await post(adj());
    const a = await correctRoute(w, w.manager, orig.body.entryId, fields());
    expect(a.status, a.text).toBe(201);
    expect(a.body).toEqual(CORRECTED_201);
    expect(rowsOf(db, `SELECT source_ref IS NULL, reverses_entry_id = '${orig.body.entryId}' FROM public.journal_entry WHERE id = '${a.body.reversal.entryId}'`)).toEqual([['t', 't']]);
    expect(rowsOf(db, `SELECT source_ref, description, replaces_entry_id = '${orig.body.entryId}' FROM public.journal_entry WHERE id = '${a.body.replacement.entryId}'`))
      .toEqual([['adjustment', 'Corrected figure', 't']]);
    expect(linesOf(a.body.replacement.entryId)).toEqual([['1', w.cash, '30.0000', '30.0000'], ['2', r3200, '-30.0000', '-30.0000']]);
  });
  it('a body that names a custodialAccountId is 400 invalid (the original\'s account is the account)', async () => {
    const orig = await post(adj());
    expect(refusal(await correctRoute(w, w.manager, orig.body.entryId, fields({ custodialAccountId: w.custodial })))).toEqual(refused(400, 'invalid'));
  });
  // Mutants: a manual entry corrected as an adjustment, or an adjustment corrected as a plain entry.
  it('the kind must match the original: a manual entry with an adjustment body, and an adjustment with an entry body, are 422 not_correctable', async () => {
    const manual = await posted(w, pair(w.expenses, w.income));
    expect(refusal(await correctRoute(w, w.manager, manual.entryId, fields()))).toEqual(refused(422, 'not_correctable'));
    const orig = await post(adj());
    const entryBody = { kind: 'entry', postingDate: '2026-01-16', description: 'x', lines: pair(w.expenses, w.income) };
    expect(refusal(await correctRoute(w, w.manager, orig.body.entryId, entryBody))).toEqual(refused(422, 'not_correctable'));
  });
  it('a second correction of the same adjustment is 409 already_corrected', async () => {
    const orig = await post(adj());
    expect((await correctRoute(w, w.manager, orig.body.entryId, fields())).status).toBe(201);
    const again = await correctRoute(w, w.manager, orig.body.entryId, fields());
    expect([again.status, again.body.code]).toEqual([409, 'already_corrected']);
  });
  it('a refused replacement leaves neither entry (both or neither)', async () => {
    const orig = await post(adj());
    const before = entries();
    const a = await correctRoute(w, w.manager, orig.body.entryId, fields({ offsetAccountId: h.obe }));
    expect({ status: a.status, body: a.body }).toEqual(Rb.notPostable(2));
    expect(entries()).toBe(before);
  });
});

describe('GET …/custodial-accounts/{ca}/duplicates (R10, §10.9)', () => {
  const dup = async (ca: string, q: { date: string; direction: string; amount: string }, who: World['manager'] | null = w.manager, entity = w.e) =>
    api('GET', `/api/v1/entities/${entity}/custodial-accounts/${ca}/duplicates?date=${q.date}&direction=${q.direction}&amount=${q.amount}`, { handle: who?.handle });
  const found = (a: { body: { candidates?: DuplicateCandidate[] } }) => a.body.candidates ?? [];
  let c: { custodial: string; account: string; providerAccount: string };
  beforeAll(async () => {
    c = await linked(w, 'dup');
    feedRowOn(w, c.providerAccount, '2026-02-10', '25.00'); // an inflow of 25.00 on the 10th: the twin of "increase 25.00" on the 10th
  });
  // Mutants: the twin not found; the fields the page shows missing or mistyped; a posted flag where unposted is true.
  it('the twin is found: {rawTransactionId, date, payee, amount, status review, entryId null, journalNumber null}', async () => {
    const a = await dup(c.custodial, { date: '2026-02-10', direction: 'increase', amount: '25.00' });
    expect(a.status, a.text).toBe(200);
    expect(found(a)).toEqual([{ rawTransactionId: expect.any(String), date: '2026-02-10', payee: expect.any(String), amount: '25.00', status: 'review', entryId: null, journalNumber: null }]);
  });
  // §10.9. Mutants: direction ignored; the window ±2; the account not part of the key; the amount compared loosely.
  it('amount equal but direction opposite: none; ±1 day: found; ±2 days: none; another amount: none', async () => {
    expect(found(await dup(c.custodial, { date: '2026-02-10', direction: 'decrease', amount: '25.00' }))).toEqual([]);
    expect(found(await dup(c.custodial, { date: '2026-02-11', direction: 'increase', amount: '25.00' })).length).toBe(1);
    expect(found(await dup(c.custodial, { date: '2026-02-09', direction: 'increase', amount: '25.00' })).length).toBe(1);
    expect(found(await dup(c.custodial, { date: '2026-02-12', direction: 'increase', amount: '25.00' }))).toEqual([]);
    expect(found(await dup(c.custodial, { date: '2026-02-08', direction: 'increase', amount: '25.00' }))).toEqual([]);
    expect(found(await dup(c.custodial, { date: '2026-02-10', direction: 'increase', amount: '25.01' }))).toEqual([]);
  });
  it('a row on another custodial account is not a candidate for this one', async () => {
    const other = await linked(w, 'dup-other');
    expect(found(await dup(other.custodial, { date: '2026-02-10', direction: 'increase', amount: '25.00' }))).toEqual([]);
  });
  // A posted row discloses only what the caller already reads on Posted: status posted with its entry.
  it('a row already posted is a candidate with status posted and its entry and journal number', async () => {
    const d = await linked(w, 'dup-posted');
    const r = feedRowOn(w, d.providerAccount, '2026-03-03', '-9.00');
    const made = await handPost(w, w.manager, [r], [{ account: d.account, amount: '-9.00' }, { account: w.expenses, amount: '9.00' }]);
    const a = await dup(d.custodial, { date: '2026-03-03', direction: 'decrease', amount: '9.00' });
    expect(found(a)).toEqual([{ rawTransactionId: r.id, date: '2026-03-03', payee: expect.any(String), amount: '-9.00', status: 'posted', entryId: made.entry, journalNumber: expect.any(String) }]);
  });
  // Mutants: unordered; no limit; a tie broken the wrong way.
  it('at most 3, nearest date first, For review before posted on a tie', async () => {
    const d = await linked(w, 'dup-many');
    for (const day of ['2026-04-10', '2026-04-11', '2026-04-09', '2026-04-10']) feedRowOn(w, d.providerAccount, day, '5.00');
    const a = found(await dup(d.custodial, { date: '2026-04-10', direction: 'increase', amount: '5.00' }));
    expect(a.length).toBe(3);
    expect(a.map((x) => x.date)).toEqual(['2026-04-10', '2026-04-10', expect.stringMatching(/^2026-04-(09|11)$/)]);
  });
  it('a viewer is 403, a non-member and an unknown custodial or entity answer one identical 404, signed out is not a member', async () => {
    const q = { date: '2026-02-10', direction: 'increase', amount: '25.00' };
    expect(refusal(await dup(c.custodial, q, w.viewer))).toEqual(refused(403, 'forbidden'));
    const answers = [
      await dup(c.custodial, q, w.outsider),
      await dup('00000000-0000-4000-8000-00000000beef', q),
      await dup(c.custodial, q, w.manager, '00000000-0000-4000-8000-00000000dead'),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(refused(404, 'not_found'));
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    expect([401, 403, 404]).toContain((await dup(c.custodial, q, null)).status);
  });
  it('a bad date, direction or amount in the query is 400 invalid', async () => {
    for (const q of [{ date: '2026-02-30', direction: 'increase', amount: '25.00' }, { date: '2026-02-10', direction: 'sideways', amount: '25.00' }, { date: '2026-02-10', direction: 'increase', amount: '-1.00' }, { date: '2026-02-10', direction: 'increase', amount: '1.005' }]) {
      expect(refusal(await dup(c.custodial, q)), JSON.stringify(q)).toEqual(refused(400, 'invalid'));
    }
  });
  // R10 is advisory and read-only: the call writes nothing and moves no write sequence.
  it('the read writes nothing: no entry, no audit event', async () => {
    const before = [entries(), one(db, `SELECT count(*) FROM public.audit_event`)];
    await dup(c.custodial, { date: '2026-02-10', direction: 'increase', amount: '25.00' });
    expect([entries(), one(db, `SELECT count(*) FROM public.audit_event`)]).toEqual(before);
  });
});

describe('the permission matrix names the new surface (SC11, D12: no step-up)', () => {
  const matrix = () => JSON.parse(readFileSync(new URL('../../packages/tenancy/permission-matrix.json', import.meta.url), 'utf8')) as { rows: { id: string; action: string; cells: Record<string, string>; note?: string }[] };
  // Mutant: the duplicates read added with a viewer allow (the page offers it to managers only).
  it('a row for the duplicates read: viewer deny, manager and owner allow', () => {
    const rows = matrix().rows.filter((r) => /duplicate/i.test(r.action));
    expect(rows.length, 'one row names the duplicates read').toBe(1);
    expect(rows[0]!.cells).toEqual({ viewer: 'deny', manager: 'allow', owner: 'allow' });
  });
  it('the hand-entry row says it covers the adjustment, and upload-csv-ofx is manager deny', () => {
    const rows = matrix().rows;
    const post = rows.find((r) => r.id === 'post-split-group-correct')!;
    expect(`${post.action} ${post.note ?? ''}`).toMatch(/adjust/i);
    expect(rows.find((r) => r.id === 'upload-csv-ofx')!.cells.manager).toBe('deny');
  });
  // D12 (decided, POLY-216.md @ 452be78c): no step-up on the adjustment or its correction. Mutant: the row's note or the routes ask for one.
  it('D12: the hand-entry row names no step-up, and an adjustment and its correction post from a plain session (never 403 step_up_required)', async () => {
    const post = matrix().rows.find((r) => r.id === 'post-split-group-correct')!;
    expect(`${post.action} ${post.note ?? ''}`).not.toMatch(/step-up/i);
    expect(post.cells).toEqual({ viewer: 'deny', manager: 'allow', owner: 'allow' });
    const a = await postEntryRoute(w, w.manager, adj());
    expect([a.status, a.body?.code], a.text).toEqual([201, undefined]);
    const c = await correctRoute(w, w.manager, a.body.entryId, { kind: 'adjustment', direction: 'increase', amount: '31.00', postingDate: '2026-01-16', reason: 'No step-up asked', offsetAccountId: null });
    expect([c.status, c.body?.code], c.text).toEqual([201, undefined]);
  });
});


// seceng build review §4.2 (SC11, the adjustment kind): the handler is shared with the other kinds, so these hold today; they are here so a change that
// breaks the adjustment alone goes red. SC9's cap, the log's key set, and SC6's mid-request refusal.
describe('SC11 for kind adjustment: the size cap, the log keys, a seat or role lost mid-request', () => {
  const std = new Set(['event', 'level', 'time', 'ts', 'msg', 'service', 'name', 'pid', 'hostname', 'v']);
  const keys = (l: Record<string, unknown>) => Object.keys(l).filter((k) => !std.has(k)).sort();
  // Mutant: the cap lives in one kind's branch, so an adjustment body is read whole.
  it('a 129 KiB adjustment body is 413 too_large and writes nothing', async () => {
    const before = entries();
    const a = await post(adj({ reason: 'p'.repeat(129 * 1024) }));
    expect(refusal(a)).toEqual(refused(413, 'too_large'));
    expect(entries()).toBe(before);
  });
  // Mutant: the log line carries the amount, the reason, or an account id.
  it('a 201 logs journal.manual_posted with exactly entity_id, entry_kind "adjustment" and line_count 2; no amount, reason or account', async () => {
    clearLog();
    const a = await post(adj({ amount: '37.18', reason: 'secretive reason text' }));
    expect(a.status, a.text).toBe(201);
    const p = logLines().find((l) => l.event === 'journal.manual_posted')!;
    expect(keys(p)).toEqual(['entity_id', 'entry_kind', 'line_count']);
    expect(p).toMatchObject({ entity_id: w.e, entry_kind: 'adjustment', line_count: 2 });
    const raw = rawLog();
    for (const x of ['37.18', 'secretive', w.custodial, w.cash, r3200]) expect(raw, x).not.toContain(x);
    expect(webErrors()).toEqual([]);
  });
  async function mid(u: World['manager'], mutate: () => void): Promise<{ error: unknown; ledger: any } | null> {
    const ledger = (await import('../../packages/ledger/src/index.ts')) as any;
    try {
      await asUser(u, async (_q, tx) => {
        const wrap = (base: any): any => new Proxy(base, {
          get(t, k) {
            if (k === 'execute') {
              return async (...a: unknown[]) => {
                if (JSON.stringify((a[0] as { queryChunks?: unknown }).queryChunks ?? '').includes('INSERT INTO public.journal_entry')) mutate();
                return t.execute(...(a as [never]));
              };
            }
            if (k === 'transaction') return (fn: (inner: unknown) => unknown, ...rest: unknown[]) => t.transaction((inner: unknown) => fn(wrap(inner)), ...rest);
            const v = t[k];
            return typeof v === 'function' ? v.bind(t) : v;
          },
        });
        return ledger.postAdjustment(wrap(tx), w.e, { custodialAccountId: w.custodial, direction: 'increase', amount: '3.00', postingDate: '2026-01-15', reason: 'mid-request', offsetAccountId: null });
      });
    } catch (e) {
      return { error: e, ledger };
    }
    return null;
  }
  const seat = (role = 'manager') => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', '${role}')`, db);
    return u;
  };
  it('the seat locked mid-request: postAdjustment answers LedgerRefused (the route\'s 404), nothing is written', async () => {
    const u = seat();
    const before = entries();
    const r = await mid(u, () => lockOnly(db, u.id));
    expect(r, 'the writer must refuse').not.toBeNull();
    expect(r!.error).toBeInstanceOf(r!.ledger.LedgerRefused);
    expect(entries()).toBe(before);
  });
  it('the role lowered to viewer mid-request: postAdjustment answers LedgerForbidden (the route\'s 403), nothing is written', async () => {
    const u = seat();
    const before = entries();
    const r = await mid(u, () => { must(`UPDATE public.membership SET role = 'viewer' WHERE entity_id = '${w.e}' AND user_id = '${u.id}'`, db); });
    expect(r, 'the writer must refuse').not.toBeNull();
    expect(r!.error).toBeInstanceOf(r!.ledger.LedgerForbidden);
    expect(entries()).toBe(before);
  });
  it('control: with no change in between, the same wrapped adjustment posts', async () => {
    expect(await mid(seat(), () => {})).toBeNull();
  });
});

// seceng build review §4.1(a) (SC10): the duplicates read puts nothing it was asked about into the log.
const STD_KEYS = new Set(['event', 'level', 'time', 'ts', 'msg', 'service', 'name', 'pid', 'hostname', 'v']);
describe('SC10: the duplicates read logs nothing of the query', () => {
  it('a 200 leaves neither the amount nor the date in any log line', async () => {
    const d = await linked(w, 'sc10');
    feedRowOn(w, d.providerAccount, '2026-04-17', '1234.56');
    clearLog();
    const a = await api('GET', `/api/v1/entities/${w.e}/custodial-accounts/${d.custodial}/duplicates?date=2026-04-17&direction=increase&amount=1234.56`, { handle: w.manager.handle });
    expect(a.status, a.text).toBe(200);
    const raw = rawLog();
    for (const x of ['1234.56', '2026-04-17', 'direction=increase']) expect(raw, x).not.toContain(x);
    // The logger's allowlist drops a key it does not declare and counts it in `dropped`: an attempt to log the query shows there even though the value never prints.
    expect(logLines().filter((l) => 'dropped' in l), 'no line of this request dropped a field').toEqual([]);
    // seceng build review §9: the exact key set. A value smuggled under a declared key (count, ms, ...) passes the allowlist, so every line of a 200 read may carry
    // the standard keys and nothing else.
    expect(logLines().flatMap((l) => Object.keys(l).filter((k) => !STD_KEYS.has(k))), 'no key beyond the standard ones on any line of the read').toEqual([]);
    expect(webErrors()).toEqual([]);
  });
});
