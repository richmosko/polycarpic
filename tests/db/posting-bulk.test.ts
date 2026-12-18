// POLY-191f: Post selected (…/drafts/post-selected), inline Post (…/drafts/post with a basis), removing a rule, and the rate limits.
// Answers: ruling §5, addenda 1 (RR2), 5, 7, 8; seceng D35 to D43, D36 re-issued, D37, D42, D52, tests 16 to 25, 27, 37 to 39,
// 42, 56. Titles end [red if: <wrong build>].
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const sunk = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m: any = await orig();
  return { ...m, createLogger: (o: any) => m.createLogger({ ...o, stream: new Writable({ write(c, _e, cb) { sunk.lines.push(String(c)); cb(); } }) }) };
});

import { cloneMigrated } from './helpers/api';
import { must } from './helpers/sql';
import { asUser, cardWith, count, custodialOf, debit, draftLines, draftOf, entriesOf, entry, one, post, postSelected, providerAccountOf, raw, removeRule, rowRef, rowsOf, save, statusOf, world as baseWorld, type Line, type Raw, type User, type World } from './helpers/posting';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';
import { plantCategory } from './helpers/chart';
import { plantRange } from './helpers/feeds';
// POLY-220: raw rows on a mapped provider account are held until a feed covers their dates; these tests post them, so the world's account gets an open range from 2000 (what 0055's backfill gave a linked account).
const world = async (db: string): Promise<World> => { const w = await baseWorld(db); plantRange(db, w, { custodial: w.custodial, kind: 'backfilled', start: '2000-01-01', actor: null }); return w; };


let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const PAYEE = 'Office Supply Co.';
const PATTERN = 'office supply co.';
type Rule = { id: string; version: number; account: string };
/** A rule inserted by hand (only `equals` is created by a route this loop; the others exist for precedence). */
async function ruleOf(w: World, account = w.expenses, o: { kind?: string; pattern?: string; source?: Raw } = {}): Promise<Rule> {
  const source = o.source ?? raw(w);
  const id = await asUser(w.manager, (q) => q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [w.e, o.kind ?? 'equals', o.pattern ?? PATTERN, account, source.id]).then((r) => r[0].id as string));
  return { id, version: 1, account };
}
const byRule = (r: Raw, rule: Rule, draftVersion = 0) => ({ ...rowRef(r, draftVersion), basis: { kind: 'rule', ruleId: rule.id, ruleVersion: rule.version, accountId: rule.account } });
const bySaved = (r: Raw, draftVersion: number, line: Line) => ({ ...rowRef(r, draftVersion), basis: { kind: 'saved', line } });
const results = (a: { status: number; body: any; text: string }): any[] => { expect(a.status, a.text).toBe(200); return a.body.results; };
const statuses = (a: Parameters<typeof results>[0]) => results(a).map((x) => x.status);
const offsets = (rawId: string) => entry(db, draftOf(db, rawId)!.entryId!).lines.slice(1).map((l) => [l[0], l[1]]);
const untouched = (r: Raw) => expect([statusOf(db, r.id), draftOf(db, r.id)]).toEqual(['unposted', null]);
const numbers = (w: World) => rowsOf(db, `SELECT journal_number::text FROM public.journal_entry WHERE entity_id = '${w.e}' ORDER BY journal_number`).map((x) => Number(x[0]));

describe('Post selected posts one entry per row, each as it was shown', () => {
  it('rule rows and a one-line saved row post; the answer is one result per row in order, with the journal numbers (D35, D40) [red if: the rows are grouped, or a key is added]', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const a = raw(w), b = raw(w, { amount: '-10.00' }), c = raw(w, { amount: '25.00', payee: 'Stripe Payout' });
    const line: Line = { accountId: w.income, side: 'credit', amount: '25.00', memo: 'payout' };
    expect((await save(w, w.manager, c, { draftVersion: 0, lines: [line], memo: 'October payout' })).status).toBe(200);
    const v = draftOf(db, c.id)!.version;
    const done = await postSelected(w, w.manager, [byRule(a, rule), byRule(b, rule), bySaved(c, v, line)]);
    expect(results(done)).toEqual([a, b, c].map((r) => ({ rawTransactionId: r.id, status: 'posted', journalNumber: entry(db, draftOf(db, r.id)!.entryId!).number })));
    expect(Object.keys(done.body)).toEqual(['results']);
    expect(entriesOf(db, w.e)).toBe(3);
    expect(offsets(a.id)).toEqual([[w.expenses, '84.2000']]);
    expect(offsets(b.id)).toEqual([[w.expenses, '10.0000']]);
    expect(offsets(c.id)).toEqual([[w.income, '-25.0000']]);
    expect(entry(db, draftOf(db, c.id)!.entryId!).description).toBe('October payout');
    expect(draftLines(db, draftOf(db, c.id)!.id)).toEqual([]);
  });
  it('a saved row keeps its account when the rule is edited after the save (D36, test 27)', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const r = raw(w);
    const line: Line = { accountId: w.suspense, side: 'debit', amount: '84.20', memo: null };
    await save(w, w.manager, r, { draftVersion: 0, lines: [line], memo: null });
    must(`UPDATE public.rule SET offset_account_id = '${w.income}' WHERE id = '${rule.id}'`, db);
    expect(statuses(await postSelected(w, w.manager, [bySaved(r, draftOf(db, r.id)!.version, line)]))).toEqual(['posted']);
    expect(offsets(r.id)).toEqual([[w.suspense, '84.2000']]);
  });
});

describe('a row that is not what was shown is `changed` and nothing of it is written (D37)', () => {
  it('the rule edited, deleted, outranked, or never matching; the request\'s account, amount or date off (tests 16, 17) [red if: only the rule id is compared, or the client is believed]', async () => {
    const cases: [string, (w: World) => Promise<{ r: Raw; row: object }>][] = [
      ['edited', async (w) => { const rule = await ruleOf(w); const r = raw(w); must(`UPDATE public.rule SET offset_account_id = '${w.suspense}' WHERE id = '${rule.id}'`, db); return { r, row: byRule(r, rule) }; }],
      ['deleted', async (w) => { const rule = await ruleOf(w); const r = raw(w); must(`DELETE FROM public.rule WHERE id = '${rule.id}'`, db); return { r, row: byRule(r, rule) }; }],
      ['outranked by an equals rule', async (w) => { const rule = await ruleOf(w, w.expenses, { kind: 'contains', pattern: 'supply' }); const r = raw(w); await ruleOf(w, w.suspense); return { r, row: byRule(r, rule) }; }],
      ['outranked by a longer pattern', async (w) => { const rule = await ruleOf(w, w.expenses, { kind: 'starts_with', pattern: 'office' }); const r = raw(w); await ruleOf(w, w.suspense, { kind: 'starts_with', pattern: 'office supply' }); return { r, row: byRule(r, rule) }; }],
      ['a rule that does not match the payee', async (w) => { const rule = await ruleOf(w, w.expenses, { pattern: 'someone else' }); const r = raw(w); return { r, row: byRule(r, rule) }; }],
      ["the request's account", async (w) => { const rule = await ruleOf(w); const r = raw(w); return { r, row: byRule(r, { ...rule, account: w.suspense }) }; }],
      ["the request's amount", async (w) => { const rule = await ruleOf(w); const r = raw(w); return { r, row: { ...byRule(r, rule), amount: '-84.21' } }; }],
      ["the request's date", async (w) => { const rule = await ruleOf(w); const r = raw(w); return { r, row: { ...byRule(r, rule), postedDate: '2026-01-13' } }; }],
    ];
    for (const [label, make] of cases) {
      const w = await world(db);
      const { r, row } = await make(w);
      expect(statuses(await postSelected(w, w.manager, [row])), label).toEqual(['changed']);
      untouched(r);
      expect(entriesOf(db, w.e), label).toBe(0);
    }
  });
  it("another manager's saved draft is not overwritten by a rule row (test 18) [red if: the draft version is ignored]", async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const r = raw(w);
    await save(w, w.owner, r, { draftVersion: 0, lines: [debit(w.suspense, '84.20')], memo: null });
    expect(statuses(await postSelected(w, w.manager, [byRule(r, rule)]))).toEqual(['changed']);
    expect([entriesOf(db, w.e), draftLines(db, draftOf(db, r.id)!.id)]).toEqual([0, [['1', w.suspense, 'debit', '84.2000']]]);
  });
  it('a saved basis must equal the stored line: account, side, amount, memo (tests 25, D36) [red if: the request line is posted]', async () => {
    const w = await world(db);
    const r = raw(w);
    const line: Line = { accountId: w.expenses, side: 'debit', amount: '84.20', memo: 'pens' };
    await save(w, w.manager, r, { draftVersion: 0, lines: [line], memo: null });
    const v = draftOf(db, r.id)!.version;
    for (const [label, off] of [['account', { accountId: w.suspense }], ['side', { side: 'credit' }], ['amount', { amount: '84.21' }], ['memo', { memo: 'paper' }], ['no memo', { memo: null }]] as const) {
      expect(statuses(await postSelected(w, w.manager, [bySaved(r, v, { ...line, ...off })])), label).toEqual(['changed']);
    }
    // the owner from here: six a minute per account (D42)
    expect(statuses(await postSelected(w, w.owner, [bySaved(r, v + 1, line)])), 'version').toEqual(['changed']);
    expect(entriesOf(db, w.e)).toBe(0);
    expect(statuses(await postSelected(w, w.owner, [bySaved(r, v, line)]))).toEqual(['posted']);
  });
});

describe('a saved split, an unfinished line and a failed gate need review (decision 14, test 56)', () => {
  it('two lines, out of balance, no account: needs_review with the gate where one failed, nothing written [red if: a split posts unseen]', async () => {
    const w = await world(db);
    const saved = async (lines: Line[]) => { const r = raw(w); await save(w, w.manager, r, { draftVersion: 0, lines, memo: null }); return { r, v: draftOf(db, r.id)!.version, first: lines[0]! }; };
    const split = await saved([debit(w.expenses, '80.00'), debit(w.suspense, '4.20')]);
    const short = await saved([debit(w.expenses, '80.00')]);
    const bare = await saved([debit(null, '84.20')]);
    const zero = raw(w, { amount: '0.00' });
    const rule = await ruleOf(w);
    const got = results(await postSelected(w, w.manager, [bySaved(split.r, split.v, split.first), bySaved(short.r, short.v, short.first), bySaved(bare.r, bare.v, bare.first), byRule(zero, rule)]));
    expect(got.map((x) => x.status)).toEqual(['needs_review', 'needs_review', 'needs_review', 'needs_review']);
    expect([got[1].gate, got[2].gate, got[3].gate]).toEqual(['G1', 'G2', 'G5']);
    for (const x of got) expect(Object.keys(x).filter((k) => !['rawTransactionId', 'status', 'gate', 'code'].includes(k))).toEqual([]);
    expect(entriesOf(db, w.e)).toBe(0);
    expect(count(db, `SELECT count(*) FROM public.draft_line WHERE entity_id = '${w.e}'`), 'the saved lines stand').toBe(4);
  });
});

describe('a card with no liability account in Post selected needs review as card_account_missing (POLY-65 Addendum 4 (A))', () => {
  it('0 and 2 liability accounts: the code is card_account_missing, not unmapped_account; nothing is written [red if: the card reuses the unlinked code]', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const none = await cardWith(w, 0), two = await cardWith(w, 2);
    const got = results(await postSelected(w, w.manager, [byRule(none.r, rule), byRule(two.r, rule)]));
    expect(got).toEqual([
      { rawTransactionId: none.r.id, status: 'needs_review', gate: 'G5', code: 'card_account_missing' },
      { rawTransactionId: two.r.id, status: 'needs_review', gate: 'G5', code: 'card_account_missing' },
    ]);
    untouched(none.r);
    untouched(two.r);
  });
});

describe('a blocked row in Post selected needs review, with its code (addendum 10)', () => {
  it('unlinked and unsupported accounts [red if: the code is missing, or the row posts]', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const wallet = await custodialOf(db, w.e, w.owner.handle, 'crypto_wallet', 'Chain');
    const on = (custodial: string | null, ref: string) => raw(w, { providerAccount: providerAccountOf(db, w.e, w.connection, custodial, ref) });
    const unmapped = on(null, 'u-1'), crypto = on(wallet.custodial, 'c-1');
    const got = results(await postSelected(w, w.manager, [byRule(unmapped, rule), byRule(crypto, rule)]));
    expect(got).toEqual([
      { rawTransactionId: unmapped.id, status: 'needs_review', gate: 'G5', code: 'unmapped_account' },
      { rawTransactionId: crypto.id, status: 'needs_review', gate: 'G5', code: 'unsupported_account' },
    ]);
    untouched(unmapped);
    untouched(crypto);
  });
});

describe('one transaction per row (D38, D41)', () => {
  it('three rows, the middle one already posted: two post, one already_posted naming the poster, no gap in the numbers (tests 19, 23) [red if: the batch is one transaction]', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const a = raw(w), b = raw(w), c = raw(w);
    expect((await post(w, w.owner, { rows: [rowRef(b)], lines: [debit(w.expenses, '84.20')] })).status).toBe(200);
    const theirs = entry(db, draftOf(db, b.id)!.entryId!).number;
    const got = results(await postSelected(w, w.manager, [byRule(a, rule), byRule(b, rule), byRule(c, rule)]));
    expect(got.map((x) => x.status)).toEqual(['posted', 'already_posted', 'posted']);
    expect(got[1]).toEqual({ rawTransactionId: b.id, status: 'already_posted', journalNumber: theirs, postedBy: { kind: 'member', name: w.owner.name } });
    expect(numbers(w)).toEqual([1, 2, 3]);
  });
  it('the same request twice posts each row once (test 22)', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const rows = [byRule(raw(w), rule), byRule(raw(w), rule)];
    expect(statuses(await postSelected(w, w.manager, rows))).toEqual(['posted', 'posted']);
    expect(statuses(await postSelected(w, w.manager, rows))).toEqual(['already_posted', 'already_posted']);
    expect(entriesOf(db, w.e)).toBe(2);
  });
  it('a database error maps to `failed` for that row, logged, with no database text; the other rows post [red if: the batch dies, or the message leaks]', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const a = raw(w), bad = raw(w, { amount: '-13.13' }), c = raw(w);
    must(`CREATE SCHEMA qa191b; CREATE FUNCTION qa191b.boom() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.native_amount IN (-13.13, 13.13) THEN RAISE EXCEPTION 'qa secret database text' USING ERRCODE = 'XX001'; END IF; RETURN NEW; END $f$;
      GRANT USAGE ON SCHEMA qa191b TO poly_app; GRANT EXECUTE ON FUNCTION qa191b.boom() TO poly_app;
      CREATE TRIGGER qa_boom BEFORE INSERT ON public.journal_line FOR EACH ROW EXECUTE FUNCTION qa191b.boom()`, db);
    try {
      sunk.lines.length = 0;
      const done = await postSelected(w, w.manager, [byRule(a, rule), byRule(bad, rule), byRule(c, rule)]);
      expect(statuses(done)).toEqual(['posted', 'failed', 'posted']);
      expect(done.text).not.toContain('qa secret');
      expect(sunk.lines.join('\n'), 'the fault fired and was logged').toContain('XX001');
      expect(sunk.lines.join('\n')).not.toContain('qa secret');
      untouched(bad);
    } finally {
      must(`DROP SCHEMA qa191b CASCADE`, db);
    }
  });
  it('a caller demoted after the first row posts nothing more (test 21) [red if: the role is checked once for the batch]', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const rows = [raw(w), raw(w), raw(w)];
    // the hook between rows: the first committed entry demotes the caller
    must(`CREATE SCHEMA qa191c; CREATE FUNCTION qa191c.demote() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $f$ BEGIN UPDATE public.membership SET role = 'viewer' WHERE entity_id = '${w.e}' AND user_id = '${w.manager.id}'; RETURN NULL; END $f$;
      CREATE CONSTRAINT TRIGGER qa_demote AFTER INSERT ON public.journal_entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.entity_id = '${w.e}') EXECUTE FUNCTION qa191c.demote()`, db);
    try {
      const got = results(await postSelected(w, w.manager, rows.map((r) => byRule(r, rule))));
      expect(one(db, `SELECT role FROM public.membership WHERE entity_id = '${w.e}' AND user_id = '${w.manager.id}'`), 'the fault fired').toBe('viewer');
      expect(got[0].status).toBe('posted');
      expect(['needs_review', 'not_attempted']).toContain(got[1].status);
      if (got[1].status === 'needs_review') expect(got[1].gate).toBe('G6');
      expect(got[2].status).toBe('not_attempted');
      expect(entriesOf(db, w.e)).toBe(1);
    } finally {
      must(`DROP SCHEMA qa191c CASCADE`, db);
    }
  });
});

describe('refused whole, before any row (D39, D48, tests 20, 42)', () => {
  it('101 rows, a duplicate, a bad row, createRule or a hand-picked basis are 400; a foreign or unknown row is 404; nothing posts [red if: rows are validated one by one]', async () => {
    const w = await world(db);
    const other = await world(db);
    const rule = await ruleOf(w);
    const r = raw(w);
    const good = byRule(r, rule);
    const send = (body: unknown) => api('POST', `/api/v1/entities/${w.e}/drafts/post-selected`, { handle: w.manager.handle, body });
    for (const [label, body] of [
      ['101 rows', { rows: [good, ...Array.from({ length: 100 }, (_, i) => ({ ...good, rawTransactionId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` }))] }],
      ['no rows', { rows: [] }], ['a duplicate', { rows: [good, good] }], ['no basis', { rows: [rowRef(r)] }],
      ['a chosen basis', { rows: [{ ...rowRef(r), basis: { kind: 'chosen' } }] }],
      ['a saved basis with two lines', { rows: [{ ...rowRef(r, 1), basis: { kind: 'saved', lines: [debit(w.expenses, '1.00'), debit(w.expenses, '2.00')] } }] }],
      ['createRule', { rows: [good], createRule: true }], ['createRule on a row', { rows: [{ ...good, createRule: true }] }],
      ['a good row then a bad one', { rows: [good, { ...good, rawTransactionId: 'nope' }] }],
    ] as const) expect(refusal(await send(body)), label).toEqual(refused(400, 'invalid'));
    expect(refusal(await send({ rows: [good, byRule(raw(other), rule)] })), "another entity's row").toEqual(refused(404, 'not_found'));
    expect(refusal(await postSelected(w, w.viewer, [good]))).toEqual(refused(403, 'forbidden'));
    expect(refusal(await postSelected(w, w.outsider, [good]))).toEqual(refused(404, 'not_found'));
    untouched(r);
    expect(entriesOf(db, w.e)).toBe(0);
  });
  it('logs one posting.bulk line with the entity and the number asked, and no bank text (D40)', async () => {
    const w = await world(db);
    const rule = await ruleOf(w, w.expenses, { pattern: 'canarypayee' });
    const r = raw(w, { payee: 'CANARYPAYEE', amount: '-731.94' });
    sunk.lines.length = 0;
    expect(statuses(await postSelected(w, w.manager, [byRule(r, rule)]))).toEqual(['posted']);
    const bulk = sunk.lines.map((l) => JSON.parse(l)).filter((l) => l.event === 'posting.bulk');
    expect(bulk.length, sunk.lines.join('')).toBe(1);
    expect(bulk[0]).toMatchObject({ entity_id: w.e, requested: 1, count_posted: 1, count_changed: 0, count_already_posted: 0, count_needs_review: 0, count_not_attempted: 0, count_failed: 0 });
    expect(Object.keys(bulk[0]).filter((k) => !['ts', 'level', 'service', 'event', 'commit', 'req_id'].includes(k)).sort()).toEqual(['count_already_posted', 'count_changed', 'count_failed', 'count_needs_review', 'count_not_attempted', 'count_posted', 'entity_id', 'requested']);
    for (const s of ['CANARYPAYEE', 'canarypayee', '731.94', w.expenses]) expect(sunk.lines.join('\n')).not.toContain(s);
  });
});

describe('inline Post: drafts/post with the row\'s basis (addendum 8)', () => {
  const inline = (w: World, as: User, row: object, line: Line) => post(w, as, { rows: [row], lines: [line] });
  const refusedWith = (a: { status: number; body: any; text: string }, code: string) => expect([a.status, a.body?.code], a.text).toEqual([409, code]);
  it('a rule row posts; after the rule is removed it is `changed` and nothing is written (test 37) [red if: the basis is ignored]', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const a = raw(w), b = raw(w);
    const ok = await inline(w, w.manager, byRule(a, rule), debit(w.expenses, '84.20'));
    expect(ok.status, ok.text).toBe(200);
    expect((await removeRule(w, w.owner, rule.id, rule.version)).status).toBe(200);
    refusedWith(await inline(w, w.manager, byRule(b, rule), debit(w.expenses, '84.20')), 'changed');
    untouched(b);
  });
  it('a saved split, or a saved line out of balance, is refused needs_review; a one-line saved row posts (test 56) [red if: inline posts lines unseen]', async () => {
    const w = await world(db);
    const split = raw(w), short = raw(w), one_ = raw(w);
    const lines = [debit(w.expenses, '80.00'), debit(w.suspense, '4.20')];
    await save(w, w.manager, split, { draftVersion: 0, lines, memo: null });
    await save(w, w.manager, short, { draftVersion: 0, lines: [lines[0]!], memo: null });
    const line = debit(w.expenses, '84.20');
    await save(w, w.manager, one_, { draftVersion: 0, lines: [line], memo: null });
    const v = (r: Raw) => draftOf(db, r.id)!.version;
    refusedWith(await inline(w, w.owner, bySaved(split, v(split), lines[0]!), lines[0]!), 'needs_review');
    refusedWith(await inline(w, w.owner, bySaved(short, v(short), lines[0]!), lines[0]!), 'needs_review');
    expect(entriesOf(db, w.e)).toBe(0);
    const done = await inline(w, w.owner, bySaved(one_, v(one_), line), line);
    expect(done.status, done.text).toBe(200);
    expect(done.body).toEqual({ status: 'posted', journalNumber: entry(db, draftOf(db, one_.id)!.entryId!).number });
  });
  it('a basis with more than one row is 400', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const a = raw(w), b = raw(w);
    expect(refusal(await post(w, w.manager, { rows: [byRule(a, rule), byRule(b, rule)], lines: [debit(w.expenses, '168.40')] }))).toEqual(refused(400, 'invalid'));
    expect(refusal(await post(w, w.manager, { rows: [byRule(a, rule), rowRef(b)], lines: [debit(w.expenses, '168.40')] }))).toEqual(refused(400, 'invalid'));
    expect(entriesOf(db, w.e)).toBe(0);
  });
});

describe('removing a rule (D52)', () => {
  it('removes it at its version; a saved draft keeps its account and a posted entry is untouched (test 38)', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const done = raw(w), kept = raw(w);
    expect((await postSelected(w, w.manager, [byRule(done, rule)])).status).toBe(200);
    await save(w, w.manager, kept, { draftVersion: 0, lines: [debit(w.expenses, '84.20')], memo: null });
    const before = entry(db, draftOf(db, done.id)!.entryId!);
    const a = await removeRule(w, w.manager, rule.id, 1);
    expect([a.status, a.text, a.headers.get('content-type')], 'addendum 11: 200 with exactly {}').toEqual([200, '{}', 'application/json']);
    expect(count(db, `SELECT count(*) FROM public.rule WHERE entity_id = '${w.e}'`)).toBe(0);
    expect(draftLines(db, draftOf(db, kept.id)!.id)).toEqual([['1', w.expenses, 'debit', '84.2000']]);
    expect(entry(db, before.id)).toEqual(before);
  });
  it('403 for a viewer; one 404 for a non-member, an unknown, foreign or malformed id; 409 stale; 400 without a whole-number version (test 39)', async () => {
    const w = await world(db);
    const other = await world(db);
    const rule = await ruleOf(w);
    const theirs = await ruleOf(other);
    const del = (handle: string, path: string) => api('DELETE', `/api/v1/entities/${w.e}/rules/${path}`, { handle });
    expect(refusal(await removeRule(w, w.viewer, rule.id, 1))).toEqual(refused(403, 'forbidden'));
    expect(refusal(await removeRule(w, w.outsider, rule.id, 1))).toEqual(refused(404, 'not_found'));
    for (const path of ['00000000-0000-4000-8000-00000000dead?version=1', `${theirs.id}?version=1`, 'nope?version=1']) expect(refusal(await del(w.manager.handle, path)), path).toEqual(refused(404, 'not_found'));
    expect(refusal(await removeRule(w, w.manager, rule.id, 2))).toEqual(refused(409, 'stale'));
    for (const path of [rule.id, `${rule.id}?version=one`, `${rule.id}?version=1.5`]) expect(refusal(await del(w.manager.handle, path)), path).toEqual(refused(400, 'invalid'));
    expect(count(db, `SELECT count(*) FROM public.rule WHERE id IN ('${rule.id}', '${theirs.id}')`)).toBe(2);
  });
});

describe('each write route, each role (addendum 12, seceng condition 3)', () => {
  type Case = { w: World; r: Raw; rule: Rule };
  const ROUTES: [string, (c: Case, as: User) => ReturnType<typeof post>][] = [
    ['drafts/post', (c, as) => post(c.w, as, { rows: [rowRef(c.r)], lines: [debit(c.w.expenses, '84.20')] })],
    ['drafts/post-selected', (c, as) => postSelected(c.w, as, [byRule(c.r, c.rule)])],
    ['PUT drafts/{id}', (c, as) => save(c.w, as, c.r, { draftVersion: 0, lines: [debit(c.w.suspense, '84.20')], memo: null })],
    ['DELETE rules/{id}', (c, as) => removeRule(c.w, as, c.rule.id, c.rule.version)],
  ];
  const state = (w: World) => one(db, `SELECT concat_ws('/', (SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'), (SELECT count(*) FROM public.draft WHERE entity_id = '${w.e}'),
    (SELECT count(*) FROM public.draft_line WHERE entity_id = '${w.e}'), (SELECT count(*) FROM public.rule WHERE entity_id = '${w.e}'), (SELECT count(*) FROM public.raw_transaction WHERE entity_id = '${w.e}' AND status = 'posted'))`);
  for (const [route, send] of ROUTES) {
    it(`${route}: viewer 403 and non-member 404 with nothing written; manager and owner 200 [red if: the route's role answer differs]`, async () => {
      const w = await world(db);
      const rule = await ruleOf(w);
      const c: Case = { w, r: raw(w), rule };
      const before = state(w);
      expect(refusal(await send(c, w.viewer))).toEqual(refused(403, 'forbidden'));
      expect(refusal(await send(c, w.outsider))).toEqual(refused(404, 'not_found'));
      expect(state(w)).toBe(before);
      const asManager = await send(c, w.manager);
      expect(asManager.status, asManager.text).toBe(200);
      expect(state(w)).not.toBe(before);
      const again = await world(db);
      const asOwner = await send({ w: again, rule: await ruleOf(again), r: raw(again) }, again.owner);
      expect(asOwner.status, asOwner.text).toBe(200);
    });
  }
});

describe('rate limits (D42, D45, D52; addendum 8 per-address table; RR2)', () => {
  const MISSING = '00000000-0000-4000-8000-00000000dead';
  const calls = (w: World) => {
    const row = { rawTransactionId: MISSING, draftVersion: 0, amount: '-1.00', postedDate: '2026-01-12' };
    return {
      post: (handle: string, headers?: Record<string, string>) => api('POST', `/api/v1/entities/${w.e}/drafts/post`, { handle, headers, body: { rows: [row], lines: [debit(w.expenses, '1.00')] } }),
      post_selected: (handle: string, headers?: Record<string, string>) => api('POST', `/api/v1/entities/${w.e}/drafts/post-selected`, { handle, headers, body: { rows: [{ ...row, basis: { kind: 'rule', ruleId: MISSING, ruleVersion: 1, accountId: w.expenses } }] } }),
      save: (handle: string, headers?: Record<string, string>) => api('PUT', `/api/v1/entities/${w.e}/drafts/${MISSING}`, { handle, headers, body: { draftVersion: 0, lines: null, memo: null } }),
      rule_remove: (handle: string, headers?: Record<string, string>) => api('DELETE', `/api/v1/entities/${w.e}/rules/${MISSING}?version=1`, { handle, headers }),
    };
  };
  const times = async (n: number, f: () => Promise<{ status: number }>) => { const seen = new Set<number>(); for (let i = 0; i < n; i++) seen.add((await f()).status); return [...seen]; };
  // The limiter's windows are whole minutes: start each count just after one begins.
  const aligned = async () => { const left = 60_000 - (Date.now() % 60_000); if (left < 15_000) await new Promise((r) => setTimeout(r, left + 100)); };
  for (const [action, limit] of [['post', 60], ['post_selected', 6], ['save', 120], ['rule_remove', 30]] as const) {
    it(`${action}: ${limit} a minute per account, then 429 too_many (test 24)`, async () => {
      const w = await world(db);
      const call = calls(w)[action];
      await aligned();
      expect(await times(limit, () => call(w.manager.handle))).toEqual([404]);
      expect(refusal(await call(w.manager.handle))).toEqual(refused(429, 'too_many'));
    });
  }
  it('post: the 181st from one address, spread across two accounts, is 429 (addendum 8) [red if: no per-address limit]', async () => {
    const w = await world(db);
    const call = calls(w).post;
    const from = { 'x-forwarded-for': '203.0.113.191' };
    await aligned();
    // the manager's refused calls count against the address too, so 150 + 30 reaches 180 with the owner at 30 of 60
    await times(150, () => call(w.manager.handle, from));
    expect(await times(30, () => call(w.owner.handle, from))).toEqual([404]);
    expect(refusal(await call(w.owner.handle, from))).toEqual(refused(429, 'too_many'));
    expect((await call(w.owner.handle)).status, 'the same account from another address is under its own limit').toBe(404);
  });
  // POLY-253 (Principal @ 71fb7d0a9): the map limit is 60 a minute per account. A run that crosses a minute boundary is detected and run once more from the start of a
  // fresh window (as import-link.test.ts does): a crossing, never a retry for colour.
  it('the provider-account map keeps its own limit: the 61st in a minute is 429 (RR2; 60 since POLY-253)', async () => {
    const w = await world(db);
    const call = () => api('PATCH', `/api/v1/entities/${w.e}/provider-accounts/${MISSING}`, { handle: w.manager.handle, body: { custodialAccountId: w.custodial, feedStart: '2026-01-05' } });
    const minute = () => Math.floor(Date.now() / 60_000);
    for (let attempt = 0; attempt < 2; attempt++) {
      await (attempt === 0 ? aligned() : new Promise((r) => setTimeout(r, 60_000 - (Date.now() % 60_000) + 100)));
      const began = minute();
      expect(await times(60, call)).toEqual([404]);
      const last = await call();
      if (minute() !== began) continue;
      expect(refusal(last)).toEqual(refused(429, 'too_many'));
      return;
    }
    throw new Error('two runs crossed a minute boundary: 61 requests took over a minute');
  }, 180_000);
  // POLY-65 F4: the bank-category PUT has its own bucket (60 a minute per account), apart from the shared `map` bucket that gave a 429 to a race of 24 saves.
  // Mutants: the PUT counts against `map` (the map after 61 saves is then the 62nd and 429), the limit is absent, or the 61st still writes.
  it('the bank-category PUT: 60 saves in a minute pass, the 61st by the same account is 429 too_many and writes nothing; the provider-account map keeps its own bucket', async () => {
    const w = await world(db);
    const target = plantCategory(db, w.e, 'living_expense', 'Rate Target', 'not_deductible');
    const save = (i: number) => api('PUT', `/api/v1/entities/${w.e}/provider-categories`, { handle: w.manager.handle, body: { provider: 'fake', providerCategory: `RATE_PAIR_${i}`, accountId: target } });
    await aligned();
    const first = [];
    for (let i = 0; i < 60; i++) first.push((await save(i)).status);
    expect([...new Set(first)], 'the 60th passes').toEqual([200]);
    const audit = count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`);
    expect(refusal(await save(60))).toEqual(refused(429, 'too_many'));
    expect(count(db, `SELECT count(*) FROM public.provider_category_map WHERE entity_id = '${w.e}' AND provider_category LIKE 'RATE_PAIR_%'`), 'the 61st wrote nothing').toBe(60);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`)).toBe(audit);
    const map = () => api('PATCH', `/api/v1/entities/${w.e}/provider-accounts/${MISSING}`, { handle: w.manager.handle, body: { custodialAccountId: w.custodial, feedStart: '2026-01-05' } });
    expect((await map()).status, 'the shared map bucket is untouched by 61 bank-category saves').toBe(404);
  });
  it('the category routes: 60 calls in a minute pass the limit, the 61st by the same account is 429 too_many', async () => {
    const w = await world(db);
    const add = () => api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: MISSING, name: 'Rate', taxTag: 'not_deductible' } });
    await aligned();
    expect(await times(60, add), 'refused calls count too').toEqual([404]);
    expect(refusal(await add())).toEqual(refused(429, 'too_many'));
  });
  it('a post-selected over the limit posts nothing', async () => {
    const w = await world(db);
    const rule = await ruleOf(w);
    const r = raw(w);
    await aligned();
    await times(6, () => calls(w).post_selected(w.manager.handle));
    expect(refusal(await postSelected(w, w.manager, [byRule(r, rule)]))).toEqual(refused(429, 'too_many'));
    untouched(r);
  });
});
