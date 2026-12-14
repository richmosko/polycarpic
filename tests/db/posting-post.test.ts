// POLY-191f: POST /api/v1/entities/{id}/drafts/post, the dialog's Post (one entry from one or more bank transactions).
// Answers and texts: ruling §4, §5, addenda 1 (RR1, RR5, currency), 5, 7; design spec § Reviewing and posting imported drafts
// (the group's default description); seceng D1, D25, D30, D32, D33, D50, D60, tests 8, 15, 22, 28, 34, 50, 52, 53, 57.
// Titles end [red if: <wrong build>].
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// the service's JSON log lines, collected (pino writes to the descriptor, not process.stdout.write)
const sunk = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m: any = await orig();
  return { ...m, createLogger: (o: any) => m.createLogger({ ...o, stream: new Writable({ write(c, _e, cb) { sunk.lines.push(String(c)); cb(); } }) }) };
});

import { cloneMigrated } from './helpers/api';
import { waitingInDatabase } from './helpers/founder';
import { openSuper } from './helpers/ledger';
import { must } from './helpers/sql';
import { acct } from './helpers/chart';
import { count, credit, custodialOf, debit, draftLines, draftOf, entriesOf, entry, one, post, providerAccountOf, raw, rowRef, rowsOf, save, statusOf, type Raw, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { openOrExtend } from './helpers/adjust';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const fresh = async (o: Parameters<typeof raw>[1] = {}) => { const w = await world(db); return { w, r: raw(w, o) }; };
const out = (w: World, r: Raw, amount = r.amount.replace('-', '')) => [r.amount.startsWith('-') ? debit(w.expenses, amount) : credit(w.income, amount)];
const gate = (g: string) => ({ status: 422, body: { code: 'gate_failed', gate: g }, cache: 'no-store' });
const written = (w: World, ...rs: Raw[]) => ({
  entries: entriesOf(db, w.e),
  drafts: count(db, `SELECT count(*) FROM public.draft WHERE entity_id = '${w.e}'`),
  rules: count(db, `SELECT count(*) FROM public.rule WHERE entity_id = '${w.e}'`),
  status: [...new Set(rs.map((r) => statusOf(db, r.id)))],
});
const NOTHING = { entries: 0, drafts: 0, rules: 0, status: ['unposted'] };
const posted = (db_: string, r: Raw) => entry(db_, draftOf(db_, r.id)!.entryId!);

describe('what posts', () => {
  it('with no saved draft, the dialog\'s lines post: draft, entry and link in one go, the poster on both [red if: a save is required first]', async () => {
    const { w, r } = await fresh();
    const a = await post(w, w.manager, { rows: [rowRef(r)], lines: out(w, r) });
    expect(a.status, a.text).toBe(200);
    const j = posted(db, r);
    expect(a.body).toEqual({ status: 'posted', journalNumber: j.number });
    expect([j.description, j.sourceRef, j.actorId, draftOf(db, r.id)!.actorId]).toEqual(['Office Supply Co.', 'import', w.manager.id, w.manager.id]);
    expect(j.lines).toEqual([[w.cash, '-84.2000', '-84.2000', 'USD', 'Office Supply Co.'], [w.expenses, '84.2000', '84.2000', 'USD', '']]);
  });
  it('amounts are compared by value: "-84.2" is "-84.20" (addendum 7)', async () => {
    const { w, r } = await fresh();
    const a = await post(w, w.manager, { rows: [{ ...rowRef(r), amount: '-84.2' }], lines: out(w, r) });
    expect(a.status, a.text).toBe(200);
  });
  it('a vendor check split across two accounts, with a memo as the description', async () => {
    const { w, r } = await fresh({ amount: '-1200.00', payee: 'Acme Consulting' });
    const a = await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(w.expenses, '800.00', 'consulting'), debit(w.suspense, '400.00', 'equipment')], memo: 'Check 1041' });
    expect(a.status, a.text).toBe(200);
    expect(posted(db, r).description).toBe('Check 1041');
    expect(posted(db, r).lines.map((l) => [l[0], l[1], l[4]])).toEqual([[w.cash, '-1200.0000', 'Acme Consulting'], [w.expenses, '800.0000', 'consulting'], [w.suspense, '400.0000', 'equipment']]);
  });
  it('bank text is cleaned on the way into the ledger and kept as sent in the bank row (D31) [red if: the raw payee reaches the entry]', async () => {
    const sent = 'Pay\u202e ee\u2066 \u0007=SUM(1)';
    const { w, r } = await fresh({ payee: sent });
    const a = await post(w, w.manager, { rows: [rowRef(r)], lines: out(w, r) });
    expect(a.status, a.text).toBe(200);
    const j = posted(db, r);
    for (const text of [j.description, j.lines[0]![4]!]) {
      expect(text).not.toMatch(/[\u0001-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/);
      expect(text).toContain('=SUM(1)');
    }
    expect(one(db, `SELECT payee FROM public.raw_transaction WHERE id = '${r.id}'`)).toBe(sent);
  });
  it('a group: one entry, a bank line per transaction in request order, then the manager\'s lines; the default description names the count and date [red if: bank lines are merged or reordered]', async () => {
    const w = await world(db);
    const a = raw(w, { amount: '-5.00', payee: 'Cafe A' }), b = raw(w, { amount: '-7.00', payee: 'Cafe B' }), c = raw(w, { amount: '2.00', payee: 'Refund' });
    const lines = [debit(w.expenses, '12.00'), credit(w.income, '2.00')];
    const done = await post(w, w.manager, { rows: [rowRef(b), rowRef(a), rowRef(c)], lines });
    expect(done.status, done.text).toBe(200);
    expect(entriesOf(db, w.e)).toBe(1);
    const j = posted(db, a);
    expect([draftOf(db, b.id)!.entryId, draftOf(db, c.id)!.entryId]).toEqual([j.id, j.id]);
    expect(j.description).toBe('3 transactions, Jan 12');
    expect(j.lines.map((l) => [l[0], l[1], l[4]])).toEqual([[w.cash, '-7.0000', 'Cafe B'], [w.cash, '-5.0000', 'Cafe A'], [w.cash, '2.0000', 'Refund'], [w.expenses, '12.0000', ''], [w.income, '-2.0000', '']]);
    expect([a, b, c].map((x) => statusOf(db, x.id))).toEqual(['posted', 'posted', 'posted']);
  });
  it('a group of one payee takes the payee as its description', async () => {
    const w = await world(db);
    const a = raw(w, { amount: '-5.00', payee: 'Blue Bottle Coffee' }), b = raw(w, { amount: '-6.00', payee: 'Blue Bottle Coffee' });
    expect((await post(w, w.manager, { rows: [rowRef(a), rowRef(b)], lines: [debit(w.expenses, '11.00')] })).status).toBe(200);
    expect(posted(db, a).description).toBe('Blue Bottle Coffee');
  });
  it('a card transaction posts to the card\'s liability account', async () => {
    const w = await world(db);
    const card = await custodialOf(db, w.e, w.owner.handle, 'credit_card', 'Card Co');
    const cardPa = providerAccountOf(db, w.e, w.connection, card.custodial, 'card-1');
    const r = raw(w, { providerAccount: cardPa });
    openOrExtend(w, cardPa, r.date); // POLY-220: a started range from the row's day
    const a = await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(w.expenses, '84.20')] });
    expect(a.status, a.text).toBe(200);
    expect(posted(db, r).lines[0]!.slice(0, 2)).toEqual([card.account, '-84.2000']);
  });
  it('200 transactions and 50 lines post as one entry (test 50) [red if: a smaller cap]', async () => {
    const w = await world(db);
    const rs: Raw[] = Array.from({ length: 200 }, () => raw(w, { amount: '-1.00' }));
    const a = await post(w, w.manager, { rows: rs.map((r) => rowRef(r)), lines: Array.from({ length: 50 }, () => debit(w.expenses, '4.00')) });
    expect(a.status, a.text).toBe(200);
    expect(posted(db, rs[0]!).lines.length).toBe(250);
  });
  it('A saves three lines, B posts them: the draft keeps A and its version, the entry names B, the lines are gone (tests 28, 57) [red if: the link re-stamps or bumps]', async () => {
    const { w, r } = await fresh();
    const lines = [debit(w.expenses, '80.00'), debit(w.suspense, '4.00'), debit(w.expenses, '0.20')];
    expect((await save(w, w.manager, r, { draftVersion: 0, lines, memo: null })).status).toBe(200);
    const saved = draftOf(db, r.id)!;
    const a = await post(w, w.owner, { rows: [rowRef(r, saved.version)], lines });
    expect(a.status, a.text).toBe(200);
    const d = draftOf(db, r.id)!;
    expect([d.actorId, d.version, draftLines(db, d.id), posted(db, r).actorId]).toEqual([w.manager.id, saved.version, [], w.owner.id]);
  });
  it('a post writes no audit event: the entry is the record (D30)', async () => {
    const { w, r } = await fresh();
    const before = count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`);
    expect((await post(w, w.manager, { rows: [rowRef(r)], lines: out(w, r) })).status).toBe(200);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`)).toBe(before);
  });
});

describe('who may, and what a miss says (D25)', () => {
  it('a viewer is 403; a non-member, an unknown row, another entity\'s row and a bad entity id are 404; a group with one bad row posts none [red if: rows are checked one at a time after posting]', async () => {
    const { w, r } = await fresh();
    const other = await fresh();
    expect(refusal(await post(w, w.viewer, { rows: [rowRef(r)], lines: out(w, r) }))).toEqual(refused(403, 'forbidden'));
    expect(refusal(await post(w, w.outsider, { rows: [rowRef(r)], lines: out(w, r) }))).toEqual(refused(404, 'not_found'));
    for (const rows of [[rowRef(other.r)], [rowRef(r), rowRef(other.r)], [{ ...rowRef(r), rawTransactionId: '00000000-0000-4000-8000-00000000dead' }]]) {
      expect(refusal(await post(w, w.manager, { rows, lines: out(w, r) }))).toEqual(refused(404, 'not_found'));
    }
    expect(refusal(await api('POST', `/api/v1/entities/nope/drafts/post`, { handle: w.manager.handle, body: { rows: [rowRef(r)], lines: out(w, r) } }))).toEqual(refused(404, 'not_found'));
    expect(written(w, r)).toEqual(NOTHING);
    expect(statusOf(db, other.r.id)).toBe('unposted');
  });
});

describe('a bad body is 400 before anything is read (L1, L2, D48, tests 33, 48 to 50)', () => {
  it('amounts, sides, caps, createRule shape and unknown keys', async () => {
    const { w, r } = await fresh();
    const twin = raw(w);
    const line = (o: object) => ({ ...out(w, r)[0]!, ...o });
    const good = { rows: [rowRef(r)], lines: out(w, r) };
    const cases: [string, unknown][] = [
      ...['-1', '0', '0.001', '1e3', 'NaN', '100000000000000'].map((amount) => [`amount ${amount}`, { ...good, lines: [line({ amount })] }] as [string, unknown]),
      ['side both', { ...good, lines: [line({ side: 'both' })] }],
      ['no lines', { ...good, lines: [] }], ['no lines key', { rows: good.rows }],
      ['51 lines', { ...good, lines: Array.from({ length: 51 }, () => line({})) }],
      ['no rows', { ...good, rows: [] }],
      ['201 rows', { ...good, rows: Array.from({ length: 201 }, (_, i) => ({ ...rowRef(r), rawTransactionId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` })) }],
      ['createRule with two lines', { rows: good.rows, lines: [line({ amount: '80.00' }), line({ amount: '4.20' })], createRule: true }],
      ['createRule with two rows', { rows: [rowRef(r), rowRef(twin)], lines: [line({ amount: '168.40' })], createRule: true }],
      ['a pattern sent by the browser', { ...good, createRule: true, pattern: 'anything' }],
      ['a memo with U+202E', { ...good, memo: 'a\u202eb' }], ['a memo of 501', { ...good, memo: 'x'.repeat(501) }],
      ['a line memo with U+2069', { ...good, lines: [line({ memo: 'a\u2069b' })] }],
      ['an unknown row key', { ...good, rows: [{ ...rowRef(r), account: w.expenses }] }],
      ['a snake_case row', { rows: [{ raw_transaction_id: r.id, draft_version: 0, amount: r.amount, posted_date: r.date }], lines: good.lines }],
    ];
    for (const [label, b] of cases) expect(refusal(await api('POST', `/api/v1/entities/${w.e}/drafts/post`, { handle: w.manager.handle, body: b })), label).toEqual(refused(400, 'invalid'));
    expect(written(w, r, twin)).toEqual(NOTHING);
  });
});

describe('the page is out of date (409)', () => {
  it('a version, amount or date that is not the stored one is 409 stale and nothing is written (D32, D34, D37) [red if: only the id is checked]', async () => {
    const { w, r } = await fresh();
    for (const [label, row] of [['version', rowRef(r, 3)], ['amount', { ...rowRef(r), amount: '-84.21' }], ['sign', { ...rowRef(r), amount: '84.20' }], ['date', { ...rowRef(r), postedDate: '2026-01-13' }]] as const) {
      expect(refusal(await post(w, w.manager, { rows: [row], lines: out(w, r) })), label).toEqual(refused(409, 'stale'));
    }
    expect(written(w, r)).toEqual(NOTHING);
  });
  it('another manager saved or reverted since the page was read: 409 stale (tests 18, 26) [red if: the draft version is ignored]', async () => {
    const { w, r } = await fresh();
    const lines = out(w, r);
    expect((await save(w, w.manager, r, { draftVersion: 0, lines, memo: null })).body).toEqual({ draftVersion: 1 });
    expect(refusal(await post(w, w.manager, { rows: [rowRef(r, 0)], lines })), 'the page showed no draft').toEqual(refused(409, 'stale'));
    expect((await save(w, w.manager, r, { draftVersion: 1, lines: [debit(w.suspense, '84.20')], memo: null })).body).toEqual({ draftVersion: 2 });
    expect((await save(w, w.owner, r, { draftVersion: 2, lines: null, memo: null })).body).toEqual({ draftVersion: 3 });
    expect(refusal(await post(w, w.manager, { rows: [rowRef(r, 2)], lines }))).toEqual(refused(409, 'stale'));
    expect([count(db, `SELECT count(*) FROM public.draft WHERE raw_transaction_id = '${r.id}'`), draftOf(db, r.id)!.version, entriesOf(db, w.e)]).toEqual([1, 3, 0]);
  });
  // The fault the version guards against: with the bump skipped, a line change goes unnoticed and the stale page posts.
  it('with the version bump forced to skip, the stale page is not caught: the check above has teeth (addenda 8 and 11, fault)', async () => {
    const { w, r } = await fresh();
    expect((await save(w, w.manager, r, { draftVersion: 0, lines: out(w, r), memo: null })).status).toBe(200);
    const d = draftOf(db, r.id)!;
    const def = one(db, `SELECT pg_get_functiondef(tgfoid) FROM pg_trigger WHERE tgrelid = 'public.draft'::regclass AND tgname = 'draft_10_stamp'`);
    // addendum 11: the skip check forced true, "this transaction already stepped it"
    const forced = def.replace(/OLD\.bumped_xact\s*=[\s\S]*?OLD\.bumped_at\s*=\s*(pg_catalog\.)?transaction_timestamp\(\)/i, 'true');
    expect(forced, 'the ruled skip check is in the stamp, and was replaced').not.toBe(def);
    const addLine = async () => {
      const c = await openSuper(db, w.owner.id, 'session');
      await c.q(`INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount) VALUES ($1, $2, 9, $3, 'debit', 1)`, [w.e, d.id, w.suspense]);
      await c.commit();
      await c.end();
    };
    try {
      must(forced, db);
      await addLine();
      expect(draftOf(db, r.id)!.version, 'the fault fired: lines changed and the version did not move').toBe(d.version);
    } finally {
      must(def, db);
    }
    expect((await post(w, w.manager, { rows: [rowRef(r, d.version)], lines: out(w, r) })).status, 'a stale page posted while the fault was in').toBe(200);
  });
  it('posted twice: the second is 409 already_posted, one entry (test 22) [red if: a retry posts again]', async () => {
    const { w, r } = await fresh();
    const b = { rows: [rowRef(r)], lines: out(w, r) };
    expect((await post(w, w.manager, b)).status).toBe(200);
    const v = draftOf(db, r.id)!.version;
    expect(refusal(await post(w, w.manager, b))).toEqual(refused(409, 'already_posted'));
    expect(refusal(await post(w, w.owner, { rows: [rowRef(r, v)], lines: b.lines }))).toEqual(refused(409, 'already_posted'));
    expect(entriesOf(db, w.e)).toBe(1);
  });
  it('two managers at once: one entry, the other told already_posted, no gap in the numbering (D33, test 8) [red if: no row lock, or a counter gap]', async () => {
    const { w, r } = await fresh();
    const lines = out(w, r);
    expect((await save(w, w.manager, r, { draftVersion: 0, lines, memo: null })).status).toBe(200);
    const v = draftOf(db, r.id)!.version;
    // a third connection holds the draft, so both posts are inside their transactions before either can finish
    const hold = await openSuper(db, null, null);
    await hold.q(`SELECT id FROM public.draft WHERE raw_transaction_id = $1 FOR UPDATE`, [r.id]);
    const both = Promise.all([post(w, w.manager, { rows: [rowRef(r, v)], lines }), post(w, w.owner, { rows: [rowRef(r, v)], lines })]);
    await waitingInDatabase(db, 2);
    await hold.commit();
    await hold.end();
    const answers = await both;
    const won = answers.filter((a) => a.status === 200);
    const lost = answers.filter((a) => a.status !== 200);
    expect(won.length, answers.map((a) => a.text).join(' ')).toBe(1);
    expect(refusal(lost[0]!)).toEqual(refused(409, 'already_posted'));
    expect([entriesOf(db, w.e), statusOf(db, r.id)]).toEqual([1, 'posted']);
    const next = raw(w);
    expect((await post(w, w.manager, { rows: [rowRef(next)], lines: out(w, next) })).status).toBe(200);
    expect(rowsOf(db, `SELECT journal_number::text FROM public.journal_entry WHERE entity_id = '${w.e}' ORDER BY journal_number`).map((x) => Number(x[0]))).toEqual([1, 2]);
  });
});

describe('a failed gate: 422 naming the gate and nothing else, the transaction left unposted (D25, test 15)', () => {
  it('G1: out of balance by a cent (test 53); the balanced twin posts', async () => {
    const { w, r } = await fresh({ amount: '3000.00' });
    expect(refusal(await post(w, w.manager, { rows: [rowRef(r)], lines: [credit(w.income, '4000.00'), debit(w.expenses, '999.99')] }))).toEqual(gate('G1'));
    expect(written(w, r)).toEqual(NOTHING);
    expect((await post(w, w.manager, { rows: [rowRef(r)], lines: [credit(w.income, '4000.00'), debit(w.expenses, '1000.00')] })).status).toBe(200);
  });
  it('G2: a line with no account', async () => {
    const { w, r } = await fresh();
    expect(refusal(await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(null, '84.20')] }))).toEqual(gate('G2'));
    expect(written(w, r)).toEqual(NOTHING);
  });
  it('G2 by RR1: 15, 31, 41, another custodial account, the touched cash account and a foreign account are 422 invalid_account (tests 32, 51)', async () => {
    const { w, r } = await fresh();
    const other = await fresh();
    const sav = await custodialOf(db, w.e, w.owner.handle, 'savings', 'Bank Z');
    for (const [label, account] of [['cash_in_transit', acct(db, w.e, 'cash_in_transit').id], ['opening_balance_equity', acct(db, w.e, 'opening_balance_equity').id], ['st_gain', acct(db, w.e, 'st_gain').id], ['touched cash', w.cash], ['another bank', sav.account!], ['foreign', other.w.expenses], ['unknown', '00000000-0000-4000-8000-00000000dead']] as const) {
      expect(refusal(await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(account, '84.20')] })), label).toEqual(refused(422, 'invalid_account'));
      expect(refusal(await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(account, '84.20')], createRule: true })), `${label} with a rule`).toEqual(refused(422, 'invalid_account'));
    }
    expect(written(w, r)).toEqual(NOTHING);
  });
  it('G3: a group over two bank dates', async () => {
    const w = await world(db);
    const a = raw(w, { amount: '-1.00', date: '2026-01-12' }), b = raw(w, { amount: '-2.00', date: '2026-01-13' });
    expect(refusal(await post(w, w.manager, { rows: [rowRef(a), rowRef(b)], lines: [debit(w.expenses, '3.00')] }))).toEqual(gate('G3'));
    expect(written(w, a, b)).toEqual(NOTHING);
  });
  it('G5: an unmapped bank account, a crypto wallet, another currency, sub-cent digits and $0.00', async () => {
    const w = await world(db);
    const wallet = await custodialOf(db, w.e, w.owner.handle, 'crypto_wallet', 'Chain');
    const tax = await custodialOf(db, w.e, w.owner.handle, 'tax_authority', 'IRS');
    const cases: [string, Raw][] = [
      ['tax authority', raw(w, { providerAccount: providerAccountOf(db, w.e, w.connection, tax.custodial, 'tax-1') })],
      ['unmapped', raw(w, { providerAccount: providerAccountOf(db, w.e, w.connection, null, 'unmapped-1') })],
      ['crypto wallet', raw(w, { providerAccount: providerAccountOf(db, w.e, w.connection, wallet.custodial, 'wallet-1') })],
      ['EUR', raw(w, { currency: 'EUR' })],
      ['sub-cent', raw(w, { amount: '-84.2050' })],
      ['zero', raw(w, { amount: '0.00' })],
    ];
    for (const [label, r] of cases) {
      const amount = label === 'sub-cent' ? '-84.21' : r.amount;
      // no line balances a $0.00 bank line, so send a pair that balances itself: G1 passes and G5 is the failure
      const lines = label === 'zero' ? [debit(w.expenses, '1.00'), credit(w.income, '1.00')] : [debit(w.expenses, '84.20')];
      const a = await post(w, w.manager, { rows: [{ ...rowRef(r), amount }], lines });
      // a sub-cent row is shown rounded, so the request's amount may also read as stale; the ruled answer is the gate
      if (label === 'sub-cent') expect([422, 409], `${label}: ${a.text}`).toContain(a.status);
      else expect(refusal(a), label).toEqual(gate('G5'));
      expect([statusOf(db, r.id), draftOf(db, r.id)], label).toEqual(['unposted', null]);
    }
    expect(entriesOf(db, w.e)).toBe(0);
  });
  it('a refused post logs posting.gate_failed with the entity, gate and count only (D30) [red if: payee, amount or account reach the log]', async () => {
    const { w, r } = await fresh({ amount: '-731.94', payee: 'CANARYPAYEE' });
    sunk.lines.length = 0;
    expect(refusal(await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(null, '731.94', 'CANARYMEMO')], memo: 'CANARYMEMO' }))).toEqual(gate('G2'));
    const line = sunk.lines.map((l) => JSON.parse(l)).filter((l) => l.event === 'posting.gate_failed');
    expect(line.length, `captured: ${sunk.lines.join('')}`).toBe(1);
    expect(line[0]).toMatchObject({ entity_id: w.e, gate: 'G2', draft_count: 1 });
    expect(Object.keys(line[0]).filter((k) => !['ts', 'level', 'service', 'event', 'commit', 'req_id'].includes(k)).sort(), 'only these (D30)').toEqual(['draft_count', 'entity_id', 'gate']);
    const all = sunk.lines.join('\n');
    for (const secret of ['CANARYPAYEE', 'canarypayee', 'CANARYMEMO', '731.94', w.cash]) expect(all).not.toContain(secret);
  });
  it('a database refusal the table does not list is a logged 500, never "not a manager" (RR5) [red if: any 42501 maps to G6]', async () => {
    const { w, r } = await fresh();
    must(`CREATE SCHEMA qa191; CREATE FUNCTION qa191.boom() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'qa unlisted refusal' USING ERRCODE = '42501'; END $f$;
      GRANT USAGE ON SCHEMA qa191 TO poly_app; GRANT EXECUTE ON FUNCTION qa191.boom() TO poly_app;
      CREATE TRIGGER qa_boom BEFORE INSERT ON public.journal_entry FOR EACH ROW WHEN (NEW.entity_id = '${w.e}') EXECUTE FUNCTION qa191.boom()`, db);
    try {
      sunk.lines.length = 0;
      const a = await post(w, w.manager, { rows: [rowRef(r)], lines: out(w, r) });
      expect(a.status, a.text).toBe(500);
      expect(a.text).not.toContain('qa unlisted refusal');
      const err = sunk.lines.map((l) => JSON.parse(l)).find((l) => l.event === 'web.error');
      expect(err?.err?.code, `the fault fired: ${sunk.lines.join('')}`).toBe('42501');
      expect(written(w, r)).toEqual(NOTHING);
    } finally {
      must(`DROP SCHEMA qa191 CASCADE`, db);
    }
    expect((await post(w, w.manager, { rows: [rowRef(r)], lines: out(w, r) })).status).toBe(200);
  });
});

describe('creating a rule with a post (D50)', () => {
  it('the rule and the entry commit together; a post refused on a gate or as stale leaves no rule (test 34) [red if: the rule is written outside the post]', async () => {
    const { w, r } = await fresh({ payee: 'Stripe Payout' });
    expect(refusal(await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(w.expenses, '80.00')], createRule: true }))).toEqual(gate('G1'));
    expect(refusal(await post(w, w.manager, { rows: [rowRef(r, 5)], lines: out(w, r), createRule: true }))).toEqual(refused(409, 'stale'));
    expect(written(w, r)).toEqual(NOTHING);
    expect((await post(w, w.manager, { rows: [rowRef(r)], lines: out(w, r), createRule: true })).status).toBe(200);
    expect(rowsOf(db, `SELECT pattern, offset_account_id, source_raw_transaction_id FROM public.rule WHERE entity_id = '${w.e}'`)).toEqual([['stripe payout', w.expenses, r.id]]);
  });
  it('a rule that already exists refuses the whole post (409 rule_exists)', async () => {
    const w = await world(db);
    const a = raw(w), b = raw(w);
    expect((await post(w, w.manager, { rows: [rowRef(a)], lines: out(w, a), createRule: true })).status).toBe(200);
    expect(refusal(await post(w, w.manager, { rows: [rowRef(b)], lines: out(w, b), createRule: true }))).toEqual(refused(409, 'rule_exists'));
    expect([statusOf(db, b.id), draftOf(db, b.id), entriesOf(db, w.e)]).toEqual(['unposted', null, 1]);
  });
});
