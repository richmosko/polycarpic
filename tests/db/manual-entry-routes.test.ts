// POLY-211f §4, §8 and SC6 to SC9, SC12: the two routes through the real hooks and the real database. Status, code and body come from the
// ruling (§4 and Addendum 1), never from the build. Each group names its mutant. Page texts of §4 are the frontend's tests, not these.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { acct } from './helpers/chart';
import { count, handPost, legs, raw, world, type World } from './helpers/posting';
import { must } from './helpers/pg';
import { clearLog, logLines, rawLog, webErrors, logStream } from './helpers/web-log';
import { connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import { lockOnly } from './helpers/locked';
import {
  CORRECTED_201, LONGEST_TEXT, OPENING_TEXT, POSTED_201, Rb, asUser, rawEntry, rawLine, R, REVERSAL_TEXT, correctRoute, handAccounts, journalNumbers, line, opened, one, pair, postEntryRoute, posted, rowsOf, utcToday,
  type HandAccounts,
} from './helpers/manual';

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});

let db: string;
let w: World;
let h: HandAccounts;
/** The `entry` budget is 60 a minute per account: a pool of managers spreads this file's calls (item 9); the rate-limit row has its own user. */
let pool: World['manager'][] = [];
let turn = 0;
const nextManager = () => pool[turn++ % pool.length]!;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  h = await handAccounts(w);
  pool = Array.from({ length: 12 }, () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    return u;
  });
});
afterAll(() => disconnect());

const body = (lines = pair(w.expenses, w.income), o: Record<string, unknown> = {}) => ({ kind: 'entry', postingDate: '2026-01-15', description: 'Boat repair', lines, ...o });
const entries = () => count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`);
const post = (b: unknown, who?: World['manager']) => postEntryRoute(w, who ?? nextManager(), b);
const n = (k: number) => Array.from({ length: k }, (_, i) => line(i % 2 === 0 ? w.expenses : w.income, i % 2 === 0 ? 'debit' : 'credit', '1.00'));

describe('POST …/journal-entries kind entry: the thin slice', () => {
  // Mutants: a viewer answered 201 or 404 (the role is the role's own 403); the write happening anyway.
  it('a viewer is 403 forbidden and nothing is written', async () => {
    const before = entries();
    const a = await post(body(), w.viewer);
    expect(refusal(a)).toEqual(refused(403, 'forbidden'));
    expect(entries()).toBe(before);
  });
  // Mutants: the marker missing; the sign convention reversed; the actor not the caller's; the number not returned as text.
  it('a manager posts a balanced two-line entry: 201 {entryId, journalNumber}, marker manual, debit positive, credit negative, actor the caller', async () => {
    const a = await post(body(), w.manager);
    expect(a.status, a.text).toBe(201);
    expect(a.body).toEqual(POSTED_201);
    expect(typeof a.body.journalNumber).toBe('string');
    expect(rowsOf(db, `SELECT source_ref, description, posting_date::text, actor_kind, actor_id FROM public.journal_entry WHERE id = '${a.body.entryId}'`))
      .toEqual([['manual', 'Boat repair', '2026-01-15', 'user', w.manager.id]]);
    expect(rowsOf(db, `SELECT line_no, account_id, native_amount::text, base_amount::text, currency, coalesce(fx_rate::text, '') FROM public.journal_line WHERE entry_id = '${a.body.entryId}' ORDER BY line_no`))
      .toEqual([['1', w.expenses, '10.0000', '10.0000', 'USD', ''], ['2', w.income, '-10.0000', '-10.0000', 'USD', '']]);
  });
});

describe('who may post, and the one 404 (SC6)', () => {
  // Mutants: 403 for a non-member (an oracle of membership); a locked seat answering differently; bodies that differ by a byte.
  it('a non-member, an unknown entity, a malformed id and a locked seat answer one identical 404 {code:"not_found"} on both routes', async () => {
    const orig = await posted(w, pair(w.expenses, w.income));
    const locked = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${locked.id}', 'manager')`, db);
    lockOnly(db, locked.id);
    expect(one(db, `SELECT app.seat_locked('${w.e}', '${locked.id}')::text`), 'the fixture really locks the seat').toBe('true');
    // seceng §7: and the entity is invisible to that user under row-level security, before any request
    expect(await asUser(locked, async (q) => Number((await q(`SELECT count(*) AS n FROM public.entity WHERE id = $1`, [w.e]))[0].n)), 'the locked member sees no entity').toBe(0);
    const unknown = '00000000-0000-4000-8000-00000000dead';
    const answers = [
      await postEntryRoute(w, w.outsider, body()),
      await (await import('./helpers/web-api')).api('POST', `/api/v1/entities/${unknown}/journal-entries`, { handle: w.owner.handle, body: body() }),
      await (await import('./helpers/web-api')).api('POST', `/api/v1/entities/not-a-uuid/journal-entries`, { handle: w.owner.handle, body: body() }),
      await correctRoute(w, w.outsider, orig.entryId, body()),
      await correctRoute(w, w.manager, unknown, body()),
      await correctRoute(w, w.manager, 'not-a-uuid', body()),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(refused(404, 'not_found'));
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    // the locked-seat case is the matrix's; it must answer the same bytes
    const l = await postEntryRoute(w, locked, body());
    expect(l.text).toBe(answers[0]!.text);
  });
  it('an entryId of another entity answers the same 404 on correct', async () => {
    const other = await world(db);
    const foreign = await posted(other, pair(other.expenses, other.income));
    const a = await correctRoute(w, w.manager, foreign.entryId, body());
    expect(refusal(a)).toEqual(refused(404, 'not_found'));
  });
  it('a viewer on correct is 403 forbidden', async () => {
    const orig = await posted(w, pair(w.expenses, w.income));
    expect(refusal(await correctRoute(w, w.viewer, orig.entryId, body()))).toEqual(refused(403, 'forbidden'));
  });
  it('signed out is not a member either: no write', async () => {
    const before = entries();
    const a = await postEntryRoute(w, null, body());
    expect([401, 403, 404]).toContain(a.status);
    expect(entries()).toBe(before);
  });
});

describe('bounds and shape', () => {
  // Mutants: the line bounds off by one either way; a 1-line or 51-line entry written.
  it.each([[1, 400, 'invalid'], [51, 400, 'invalid'], [0, 400, 'invalid']])('%i lines is %i %s', async (k, status, code) => {
    const before = entries();
    const a = await post(body(k === 1 ? [line(w.expenses, 'debit', '1.00')] : n(k)));
    expect(refusal(a)).toEqual(refused(status, code));
    expect(entries()).toBe(before);
  });
  it('2 and 50 lines are 201', async () => {
    expect((await post(body(n(2)))).status).toBe(201);
    expect((await post(body(n(50)))).status).toBe(201);
  });
  // Mutants: the balance check on the wrong sign; money as floats.
  it('debits and credits that differ: 422 unbalanced, nothing written, and the next post takes the next number (SC12)', async () => {
    const before = journalNumbers(db, w.e);
    const a = await post(body([line(w.expenses, 'debit', '10.00'), line(w.income, 'credit', '9.99')]));
    expect(refusal(a)).toEqual(refused(422, 'unbalanced'));
    expect(journalNumbers(db, w.e)).toEqual(before);
    const ok = await posted(w, pair(w.expenses, w.income));
    expect(Number(ok.journalNumber)).toBe(Number(before.at(-1) ?? '0') + 1);
  });
  it.each([
    ['today+2 (UTC)', 2, 422, 'future_date'],
    ['today+1 (UTC)', 1, 201, ''],
    ['today', 0, 201, ''],
  ])('a date of %s answers %i %s', async (_n, plus, status, code) => {
    const a = await post(body(pair(w.expenses, w.income), { postingDate: utcToday(db, plus as number) }));
    expect(a.status, a.text).toBe(status);
    if (code) expect(refusal(a)).toEqual(refused(status as number, code as string));
  });
  it.each([
    ['not a calendar date', () => ({ postingDate: '2026-02-30' })],
    ['a description of 501 characters', () => ({ description: 'x'.repeat(LONGEST_TEXT + 1) })],
    ['whitespace only', () => ({ description: '   ' })],
    ['an empty description', () => ({ description: '' })],
    ['a control character', () => ({ description: 'a\u0007b' })],
    ['a bidi override', () => ({ description: 'a\u202eb' })],
    ['500 x U+0958 (grows under NFC) (SC9)', () => ({ description: '\u0958'.repeat(LONGEST_TEXT) })],
    ['an empty memo (the page sends null, never "")', () => ({ lines: [line(w.expenses, 'debit', '1.00', ''), line(w.income, 'credit', '1.00')] })],
    ['a memo of 501', () => ({ lines: [line(w.expenses, 'debit', '1.00', 'm'.repeat(501)), line(w.income, 'credit', '1.00')] })],
    ['an amount of 0.00', () => ({ lines: pair(w.expenses, w.income, '0.00') })],
    ['an amount of three decimals', () => ({ lines: pair(w.expenses, w.income, '1.005') })],
    ['a negative amount', () => ({ lines: pair(w.expenses, w.income, '-1.00') })],
    ['an unknown key (the marker is not the request\'s)', () => ({ sourceRef: 'manual' })],
    ['a line with no side', () => ({ lines: [{ accountId: w.expenses, amount: '1.00', memo: null }, line(w.income, 'credit', '1.00')] })],
  ])('%s is 400 invalid, and nothing is written', async (_n, patch) => {
    const before = entries();
    const a = await post(body(pair(w.expenses, w.income), (patch as () => Record<string, unknown>)()));
    expect(refusal(a)).toEqual(refused(400, 'invalid'));
    expect(entries()).toBe(before);
  });
  it('a description of exactly 500 characters is 201', async () => {
    expect((await post(body(pair(w.expenses, w.income), { description: 'd'.repeat(LONGEST_TEXT) }))).status).toBe(201);
  });
  it('129 KiB is 413 too_large (SC9)', async () => {
    const a = await post(body(pair(w.expenses, w.income), { description: 'p'.repeat(129 * 1024) }));
    expect(refusal(a)).toEqual(refused(413, 'too_large'));
  });
});

describe('account checks (step 5): the first failing line wins, and nothing is used (SC8, SC12)', () => {
  const cases = (): [string, string, string][] => [
    ['a locked custodial account on a covered day (POLY-220)', h.custodialCash, 'in_feed_range'], ['3100', h.obe, 'not_postable'], ['Cash in Transit', h.cashInTransit, 'not_postable'],
    ['4100', h.gains, 'not_postable'], ['a root', h.root, 'not_postable'], ['an account under 1300', h.lots, 'not_postable'],
    ['an inactive account', h.inactive, 'inactive_account'], ['a locked card liability on a covered day (POLY-220)', h.cardLiability, 'in_feed_range'],
    ['a nature parent (1100)', h.natureParent, 'not_postable'], ['7990', h.legacy7990, 'not_postable'],
    ['an account under 1200', h.fixedIncomeChild, 'not_postable'],
  ];
  // Mutants: the line number missing or 0-based; extra keys in the body (account id, number, name); inactive answered as not_postable.
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('case %i: on line 2 it is 422 {code, line: 2} and nothing else, nothing written', async (i) => {
    const [name, account, code] = cases()[i]!;
    const before = journalNumbers(db, w.e);
    const a = await post(body([line(w.expenses, 'debit', '1.00'), line(account, 'credit', '1.00')]));
    expect([name, { status: a.status, body: a.body }]).toEqual([name, code === 'inactive_account' ? Rb.inactive(2) : code === 'in_feed_range' ? { status: 409, body: { code: 'in_feed_range', feedStart: '2000-01-01' } } : Rb.notPostable(2)]);
    expect(journalNumbers(db, w.e)).toEqual(before);
  });
  it('an inactive account before a not-postable one: line order wins, and inactive is checked first for the same line', async () => {
    const a = await post(body([line(h.inactive, 'debit', '1.00'), line(h.obe, 'credit', '1.00')]));
    expect(a.body).toEqual(Rb.inactive(1).body);
    const b = await post(body([line(w.expenses, 'debit', '2.00'), line(h.obe, 'credit', '1.00'), line(h.inactive, 'credit', '1.00')]));
    expect(b.body).toEqual(Rb.notPostable(2).body);
  });
  it('an account of another entity and an unknown id are not_postable at their line, byte for byte alike (SC8)', async () => {
    const other = await world(db);
    const a = await post(body([line(w.expenses, 'debit', '1.00'), line(other.expenses, 'credit', '1.00')]));
    const b = await post(body([line(w.expenses, 'debit', '1.00'), line('00000000-0000-4000-8000-00000000beef', 'credit', '1.00')]));
    expect(a.body).toEqual(Rb.notPostable(2).body);
    expect(a.text).toBe(b.text);
  });
  it('every account kind the hand predicate admits posts: income, expense, asset, liability, equity, Suspense', async () => {
    const susp = acct(db, w.e, 'suspense').id;
    for (const a of [h.asset, h.liability, h.equity, susp, w.income, w.expenses]) expect((await post(body(pair(a, a === w.income ? w.expenses : w.income)))).status, a).toBe(201);
  });
  it('after a step-5 refusal the next post takes the next number with no gap (SC12)', async () => {
    const before = journalNumbers(db, w.e).length;
    await post(body([line(w.expenses, 'debit', '1.00'), line(h.obe, 'credit', '1.00')]));
    const ok = await posted(w, pair(w.expenses, w.income));
    const nums = journalNumbers(db, w.e).map(Number);
    expect(nums.length).toBe(before + 1);
    expect(Number(ok.journalNumber)).toBe(nums.at(-1));
    expect(nums.at(-1)! - nums.at(-2)!).toBe(1);
  });
});

describe('Set opening balance (kind opening)', () => {
  const acctOf = (number: string, name: string, cls: string, side: string) => one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
    SELECT entity_id, '${number}', '${name}', '${cls}', '${side}', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = '${cls === 'asset' ? 'assets' : 'liabilities'}' RETURNING id`);
  const opening = (accountId: string, amount = '250.00', date = '2026-01-01') => ({ kind: 'opening', accountId, postingDate: date, amount });
  it('an asset: the account is debited and 3100 credited; a liability: 3100 debited and the account credited; the description and marker are the ruling\'s', async () => {
    const a = acctOf('1501', 'Truck', 'asset', 'debit');
    const l = acctOf('2501', 'Truck loan', 'liability', 'credit');
    const obe = acct(db, w.e, 'opening_balance_equity').id;
    const ra = await post(opening(a));
    expect(ra.status, ra.text).toBe(201);
    expect(rowsOf(db, `SELECT source_ref, description FROM public.journal_entry WHERE id = '${ra.body.entryId}'`)).toEqual([['opening', OPENING_TEXT('Truck')]]);
    expect(rowsOf(db, `SELECT line_no, account_id, native_amount::text FROM public.journal_line WHERE entry_id = '${ra.body.entryId}' ORDER BY line_no`)).toEqual([['1', a, '250.0000'], ['2', obe, '-250.0000']]);
    const rl = await post(opening(l, '9000.00'));
    expect(rl.status, rl.text).toBe(201);
    expect(rowsOf(db, `SELECT line_no, account_id, native_amount::text FROM public.journal_line WHERE entry_id = '${rl.body.entryId}' ORDER BY line_no`)).toEqual([['1', obe, '9000.0000'], ['2', l, '-9000.0000']]);
  });
  // POLY-216 (ruling §3.7, R7): a locked custodial account (w.cash) is now a legal opening target; its answers (no_imports, before_feed) are in linked-opening.test.ts.
  it.each(['income', 'obe', 'root', 'lots', 'equity'] as const)('an opening on %s account is 422 not_postable', async (k) => {
    const id = { income: w.income, obe: h.obe, root: h.root, lots: h.lots, equity: h.equity }[k];
    const a = await post(opening(id));
    expect(a.status).toBe(422);
    expect(a.body.code).toBe('not_postable');
  });
  it('an inactive account is 422 inactive_account', async () => {
    expect((await post(opening(h.inactive))).body.code).toBe('inactive_account');
  });
  it('a second opening on one account is 409 {code:"opening_exists", journalNumber: the first\'s}', async () => {
    const a = acctOf('1502', 'Skiff', 'asset', 'debit');
    const first = await post(opening(a));
    const second = await post(opening(a, '1.00'));
    expect({ status: second.status, body: second.body }).toEqual(Rb.openingExists(first.body.journalNumber));
  });
  it('two concurrent openings on one account: one 201 and one 409 opening_exists', async () => {
    const a = acctOf('1503', 'Dinghy', 'asset', 'debit');
    const both = await Promise.all([post(opening(a, '5.00')), post(opening(a, '6.00'))]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(both.find((r) => r.status === 409)!.body.code).toBe('opening_exists');
    expect(count(db, `SELECT count(*) FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id WHERE e.source_ref = 'opening' AND l.account_id = '${a}'`)).toBe(1);
  });
  it('an opening body carries no description or lines (strict), and a future date is 422 future_date', async () => {
    const a = acctOf('1504', 'Cart', 'asset', 'debit');
    expect((await post({ ...opening(a), description: 'x' })).status).toBe(400);
    expect((await post(opening(a, '1.00', utcToday(db, 2)))).body).toEqual({ code: 'future_date' });
  });
  it('after Correct opening balance the account still has exactly one live opening (and 409 for another)', async () => {
    const a = acctOf('1505', 'Wagon', 'asset', 'debit');
    const first = await opened(w, a, '10.00');
    const c = await correctRoute(w, w.manager, first.entryId, { kind: 'opening', postingDate: '2026-01-02', amount: '12.00' });
    expect(c.status, c.text).toBe(201);
    const live = count(db, `SELECT count(*) FROM public.journal_entry e JOIN public.journal_line l ON l.entry_id = e.id WHERE e.source_ref = 'opening' AND l.account_id = '${a}'
      AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.reverses_entry_id = e.id)`);
    expect(live).toBe(1);
    const again = await post(opening(a, '3.00'));
    expect(again.status).toBe(409);
    expect(again.body).toEqual(Rb.openingExists(c.body.replacement.journalNumber).body);
  });
});

describe('POST …/journal-entries/{entryId}/correct', () => {
  it('reverses and replaces: numbers n+1 and n+2, the reversal text, the replacement keeps the marker, one actor stamp each', async () => {
    const orig = await posted(w, pair(w.expenses, w.income, '10.00'), { description: 'first try' });
    const c = await correctRoute(w, w.manager, orig.entryId, body(pair(w.expenses, w.income, '12.00'), { description: 'second try', postingDate: '2026-02-01' }));
    expect(c.status, c.text).toBe(201);
    expect(c.body).toEqual(CORRECTED_201);
    expect(Number(c.body.reversal.journalNumber)).toBe(Number(orig.journalNumber) + 1);
    expect(Number(c.body.replacement.journalNumber)).toBe(Number(orig.journalNumber) + 2);
    expect(rowsOf(db, `SELECT description, posting_date::text, coalesce(source_ref, ''), reverses_entry_id = '${orig.entryId}' FROM public.journal_entry WHERE id = '${c.body.reversal.entryId}'`))
      .toEqual([[REVERSAL_TEXT(orig.journalNumber), '2026-01-15', '', 't']]);
    expect(rowsOf(db, `SELECT description, posting_date::text, source_ref, replaces_entry_id = '${orig.entryId}' FROM public.journal_entry WHERE id = '${c.body.replacement.entryId}'`))
      .toEqual([['second try', '2026-02-01', 'manual', 't']]);
  });
  it('a second correct is 409 already_corrected with by and at (the corrector\'s name, an ISO time)', async () => {
    const orig = await posted(w, pair(w.expenses, w.income));
    await correctRoute(w, w.owner, orig.entryId, body());
    const again = await correctRoute(w, w.manager, orig.entryId, body());
    expect({ status: again.status, body: again.body }).toEqual(Rb.alreadyCorrected({ kind: 'member', name: w.owner.name }, expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)));
  });
  it('two concurrent corrects: one 201 and one 409 already_corrected (the 23505 path), one reversal written', async () => {
    const orig = await posted(w, pair(w.expenses, w.income));
    const both = await Promise.all([correctRoute(w, w.manager, orig.entryId, body()), correctRoute(w, w.owner, orig.entryId, body())]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(both.find((r) => r.status === 409)!.body.code).toBe('already_corrected');
    expect(count(db, `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id = '${orig.entryId}'`)).toBe(1);
  });
  it('a replacement on an account made inactive since is 422 inactive_account at its line, and neither the reversal nor the replacement is written', async () => {
    const acc = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT entity_id, '1510', 'Shed', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets' RETURNING id`);
    const orig = await posted(w, pair(w.expenses, w.income));
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${acc}'`, db); // no entries yet: a zero balance, so 0052's L3 admits it
    const before = journalNumbers(db, w.e);
    const c = await correctRoute(w, nextManager(), orig.entryId, body(pair(acc, w.income)));
    expect(c.body).toEqual(Rb.inactive(1).body);
    expect(journalNumbers(db, w.e), 'both post or neither').toEqual(before);
  });
  it('a body that fails the shape is 400 invalid and leaves the original uncorrected', async () => {
    const orig = await posted(w, pair(w.expenses, w.income));
    const c = await correctRoute(w, w.manager, orig.entryId, body([line(w.expenses, 'debit', '1.00')]));
    expect(refusal(c)).toEqual(refused(400, 'invalid'));
    expect(count(db, `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id = '${orig.entryId}'`)).toBe(0);
  });
});

describe('not_correctable (the original is not a hand entry, is a reversal, or the kind differs)', () => {
  it.each(['imported (no hand marker)', 'reversal', 'kind mismatch'])('%s', async (what) => {
    const orig = await posted(w, pair(w.expenses, w.income));
    let target = orig.entryId;
    let b: unknown = body();
    if (what.startsWith('imported')) {
      // POLY-216: an imported entry is one posted from a bank row (marker 'import', linked to its draft); an unmarked entry cannot exist
      const r = raw(w, { date: '2026-01-05', amount: '-5.00' });
      target = (await handPost(w, w.manager, [r], legs(w, r))).entry;
    }
    if (what === 'reversal') {
      const c = await correctRoute(w, w.manager, orig.entryId, body());
      target = c.body.reversal.entryId;
    }
    if (what === 'kind mismatch') b = { kind: 'opening', postingDate: '2026-01-02', amount: '1.00' };
    const a = await correctRoute(w, w.manager, target, b);
    expect(refusal(a)).toEqual(refused(422, 'not_correctable'));
  });
});

describe('rate limit and the log (SC9)', () => {
  it('the 61st request of a minute by one account is 429 too_many, on either route', async () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    // a two-line body that passes the schema and that the ledger refuses without writing (422 unbalanced): each request counts, none writes
    const unbalanced = body([line(w.expenses, 'debit', '1.00'), line(w.income, 'credit', '2.00')]);
    const answers: number[] = [];
    // the windows are fixed epoch minutes: Date is held 1 s into the next minute, so every request shares one window (PR #247: G10 crossed a minute)
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime((Math.floor(Date.now() / 60_000) + 1) * 60_000 + 1_000);
      for (let i = 0; i < 61; i++) answers.push((await postEntryRoute(w, u, unbalanced)).status);
      expect(answers.slice(0, 60).every((x) => x === 422), 'the first 60 are 422 unbalanced').toBe(true);
      expect(answers[60]).toBe(429);
      expect(refusal(await correctRoute(w, u, '00000000-0000-4000-8000-00000000dead', body()))).toEqual(refused(429, 'too_many'));
    } finally { vi.useRealTimers(); }
  });
  it('a 201 logs journal.manual_posted with entity_id, kind, line_count and nothing else of the entry; a correction logs journal.manual_corrected with entity_id and kind', async () => {
    clearLog();
    const orig = await posted(w, pair(w.expenses, w.income, '77.31'), { description: 'secretive description' });
    await correctRoute(w, w.manager, orig.entryId, body(pair(w.expenses, w.income, '78.31'), { description: 'another secret' }));
    const lines = logLines();
    const p = lines.find((l) => l.event === 'journal.manual_posted')!;
    const c = lines.find((l) => l.event === 'journal.manual_corrected')!;
    const std = new Set(['event', 'level', 'time', 'ts', 'msg', 'service', 'name', 'pid', 'hostname', 'v']);
    const keys = (l: Record<string, unknown>) => Object.keys(l).filter((k) => !std.has(k)).sort();
    expect(keys(p)).toEqual(['entity_id', 'entry_kind', 'line_count']);
    expect(p).toMatchObject({ entity_id: w.e, entry_kind: 'entry', line_count: 2 });
    expect(keys(c)).toEqual(['entity_id', 'entry_kind']);
    const raw = rawLog();
    for (const s of ['77.31', '78.31', 'secretive', 'another secret', w.expenses, w.income, w.manager.name]) expect(raw, s).not.toContain(s);
    expect(webErrors()).toEqual([]);
  });
});

// SC6 mid-request (seceng §7, ruled): a wrapper around the tx the writer already takes lets the writer's reads through, then changes the seat or the
// role from a separate superuser connection just before the entry insert is forwarded. The stamp's 42501 row-policy refusal must come back as the
// same error the route turns into its 404 (a seat locked: LedgerRefused) or its 403 (a role below manager: LedgerForbidden); never a 500 and never a row.
describe('a seat or role lost between the checks and the insert (SC6)', () => {
  const written = (): number => count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`);
  async function mid(u: World['manager'], mutate: () => void): Promise<unknown> {
    const ledger = (await import('../../packages/ledger/src/index.ts')) as any;
    try {
      await asUser(u, async (_q, tx) => {
        // `transaction` is wrapped too (seceng §7): steps 3 to 6 run in tx.transaction(...), and the callback's tx goes through the same proxy.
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
        const wrapped = wrap(tx);
        return ledger.postManualEntry(wrapped, w.e, { postingDate: '2026-01-15', description: 'mid-request', lines: pair(w.expenses, w.income) });
      });
    } catch (e) {
      return { error: e, ledger };
    }
    return null;
  }
  it('the seat locked mid-request: the writer answers LedgerRefused (the route\'s 404), nothing is written', async () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    const before = written();
    const r = (await mid(u, () => lockOnly(db, u.id))) as { error: unknown; ledger: any } | null;
    expect(r, 'the writer must refuse').not.toBeNull();
    expect(r!.error).toBeInstanceOf(r!.ledger.LedgerRefused);
    expect(written()).toBe(before);
  });
  it('the role lowered to viewer mid-request: the writer answers LedgerForbidden (the route\'s 403), nothing is written', async () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    const before = written();
    const r = (await mid(u, () => { must(`UPDATE public.membership SET role = 'viewer' WHERE entity_id = '${w.e}' AND user_id = '${u.id}'`, db); })) as { error: unknown; ledger: any } | null;
    expect(r, 'the writer must refuse').not.toBeNull();
    expect(r!.error).toBeInstanceOf(r!.ledger.LedgerForbidden);
    expect(written()).toBe(before);
  });
  it('control: with no change in between, the same wrapped call posts (the wrapper alone refuses nothing)', async () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    expect(await mid(u, () => {})).toBeNull();
  });
});
