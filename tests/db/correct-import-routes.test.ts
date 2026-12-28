// POLY-219: the answers of an import correction, ledger and route (ruling §3 steps 1–6, §4's D7 table; seceng SC1, SC5, SC8, SC9;
// preconditions T11–T14, H1–H7). Codes, statuses and bodies are the ruling's; nothing here is taken from a builder's output.
// Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import { clearLog, logLines, logStream, rawLog, webErrors } from './helpers/web-log';

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});
import { fedWorld as world, plantRange } from './helpers/feeds';
import { lockOnly } from './helpers/locked';
import { must } from './helpers/pg';
import { custodialOf, draftOf, handPost, one, providerAccountOf, raw, rowsOf, statusOf, type World } from './helpers/posting';
import { CORRECTED_201, MANUAL_MAX_LINES, correctRoute, line, pair, posted } from './helpers/manual';
import { bankTotal, correctImport, correctImportRoute, counterOf, draftsOf, importBody, linkOf, managerLinesOf, postedImport, rejection, reversalOf } from './helpers/import-correct';
import { acct } from './helpers/chart';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

const body1 = (E: { rows: { amount: string }[] }, account = w.suspense, description = 'Corrected') => importBody([line(account, 'debit', bankTotal(E.rows as never))], description);
const UNKNOWN = '00000000-0000-4000-8000-00000000dead';

// ------------------------------------------------------------------ who (SC9, T11, H5, H6)
describe('who may correct an imported entry: one 404, a viewer\'s 403 (T11, SC9)', () => {
  it('a non-member, a locked seat, an unknown entry, a malformed id and another entity\'s entry answer one byte-identical 404 {code:"not_found"}  [red if: the role read removed, or not_correctable answered before it]', async () => {
    const E = await postedImport(w, 1);
    const hand = await posted(w, pair(w.expenses, w.suspense)); // not_correctable for a manager: a non-member must not learn that
    const locked = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${locked.id}', 'manager')`, db);
    lockOnly(db, locked.id);
    const other = await world(db);
    const foreign = await handPost(other, other.manager, [raw(other)], [{ account: other.cash, amount: '-84.20' }, { account: other.expenses, amount: '84.20' }]);
    const b = body1(E);
    const answers = [
      await correctImportRoute(w, w.outsider, E.entry, b),
      await correctImportRoute(w, w.outsider, hand.entryId, b),
      await correctImportRoute(w, locked, E.entry, b),
      await correctImportRoute(w, w.manager, UNKNOWN, b),
      await correctImportRoute(w, w.manager, 'not-a-uuid', b),
      await correctImportRoute(w, w.manager, foreign.entry, b),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(refused(404, 'not_found'));
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    const varying = (a: (typeof answers)[number]) => JSON.stringify([...a.headers.entries()].filter(([k]) => !/^(date|x-request-id)$/i.test(k)).sort());
    expect(new Set(answers.map(varying)).size, 'identical headers (date and request id aside)').toBe(1);
    expect(reversalOf(db, E.entry)).toBeNull();
  });
  it('a viewer is 403 forbidden, on an import entry and on a hand entry alike (the role before the kind)  [red if: the viewer reaches not_correctable]', async () => {
    const E = await postedImport(w, 1);
    const hand = await posted(w, pair(w.expenses, w.suspense));
    expect(refusal(await correctImportRoute(w, w.viewer, E.entry, body1(E)))).toEqual(refused(403, 'forbidden'));
    expect(refusal(await correctImportRoute(w, w.viewer, hand.entryId, body1(E)))).toEqual(refused(403, 'forbidden'));
    expect(reversalOf(db, E.entry)).toBeNull();
  });
  it('the ledger: a viewer is LedgerForbidden, a non-member and a malformed id LedgerRefused  [red if: step 2 out of order]', async () => {
    const E = await postedImport(w, 1);
    expect((await rejection(correctImport(w, w.viewer, E.entry, body1(E)))).name).toBe('LedgerForbidden');
    expect((await rejection(correctImport(w, w.outsider, E.entry, body1(E)))).name).toBe('LedgerRefused');
    expect((await rejection(correctImport(w, w.manager, 'not-a-uuid', body1(E)))).name).toBe('LedgerRefused');
  });
  it('the owner may correct (manager and owner, no step-up)  [red if: owner refused or a step-up asked]', async () => {
    const E = await postedImport(w, 1);
    const a = await correctImportRoute(w, w.owner, E.entry, body1(E));
    expect(a.status, a.text).toBe(201);
  });
});

// ------------------------------------------------------------------ the D7 table, one row each
describe('the refusals of §4 (D7), each writing nothing', () => {
  it('a second correction of E is 409 already_corrected; the journal counter moves only for the first  [red if: E corrected twice]', async () => {
    const E = await postedImport(w, 1);
    expect((await correctImportRoute(w, w.manager, E.entry, body1(E))).status).toBe(201);
    const before = counterOf(db, w.e);
    const again = await correctImportRoute(w, w.manager, E.entry, body1(E));
    expect(again.status, again.text).toBe(409);
    expect(again.body.code).toBe('already_corrected');
    expect(counterOf(db, w.e)).toBe(before);
    expect((await rejection(correctImport(w, w.manager, E.entry, body1(E)))).code).toBe('already_corrected');
  });
  it('two concurrent corrections: one 201, one 409 already_corrected (the 23505 path), one reversal  [red if: a 500 on the race]', async () => {
    const E = await postedImport(w, 1);
    const both = await Promise.all([correctImportRoute(w, w.manager, E.entry, body1(E)), correctImportRoute(w, w.owner, E.entry, body1(E, w.income))]);
    expect(both.map((a) => a.status).sort()).toEqual([201, 409]);
    expect(both.find((a) => a.status === 409)!.body.code).toBe('already_corrected');
    expect(Number(one(db, `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id = '${E.entry}'`))).toBe(1);
  });
  it('H7: the live replacement R may be corrected again (R → R2); the drafts move again and R is reversed  [red if: a replacement treated as not correctable]', async () => {
    const E = await postedImport(w, 2);
    const first = await correctImportRoute(w, w.manager, E.entry, body1(E));
    const R = first.body.replacement.entryId as string;
    const second = await correctImportRoute(w, w.manager, R, body1(E, w.income));
    expect(second.status, second.text).toBe(201);
    expect(linkOf(db, second.body.replacement.entryId)).toMatchObject({ sourceRef: 'import', replaces: R });
    expect(draftsOf(db, second.body.replacement.entryId)).toEqual([...E.drafts].sort());
  });
  it('a reversal, a hand entry and E itself after correction: not_correctable, not_correctable, already_corrected  [red if: a reversal or a manual entry admitted]', async () => {
    const E = await postedImport(w, 1);
    const done = await correctImportRoute(w, w.manager, E.entry, body1(E));
    expect(refusal(await correctImportRoute(w, w.manager, done.body.reversal.entryId, body1(E)))).toEqual(refused(422, 'not_correctable'));
    const hand = await posted(w, pair(w.expenses, w.suspense));
    expect(refusal(await correctImportRoute(w, w.manager, hand.entryId, body1(E)))).toEqual(refused(422, 'not_correctable'));
    expect((await rejection(correctImport(w, w.manager, hand.entryId, body1(E)))).code).toBe('not_correctable');
    expect(reversalOf(db, hand.entryId)).toBeNull();
  });
  it('D5: a transfer (an import entry with no line off a custodial account) is 422 not_correctable  [red if: a transfer offered]', async () => {
    const sav = await custodialOf(db, w.e, w.owner.handle, 'savings', 'Bank Z');
    plantRange(db, w, { custodial: sav.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
    const pa = providerAccountOf(db, w.e, w.connection, sav.custodial, `sav-${sav.custodial}`);
    const out = raw(w, { amount: '-30.00' });
    const into = raw(w, { amount: '30.00', providerAccount: pa });
    const T = await handPost(w, w.manager, [out, into], [{ account: w.cash, amount: '-30.00' }, { account: sav.account!, amount: '30.00' }]);
    const before = counterOf(db, w.e);
    expect(refusal(await correctImportRoute(w, w.manager, T.entry, importBody([line(w.suspense, 'debit', '1.00')])))).toEqual(refused(422, 'not_correctable'));
    expect((await rejection(correctImport(w, w.manager, T.entry, importBody([line(w.suspense, 'debit', '1.00')])))).code).toBe('not_correctable');
    expect(counterOf(db, w.e)).toBe(before);
  });
  // POLY-290: the same description and the same manager lines in the same order is not a correction.
  it('a correction that names what E already has is 422 unchanged by route and by ledger, writing nothing; a new memo, description or account each still post  [red if: an unchanged correction writes a reversal and a twin, or the check refuses a real change]', async () => {
    const fresh = async () => {
      const E = await postedImport(w, 1, { amounts: ['-50.00'] });
      return { E, desc: one(db, `SELECT description FROM public.journal_entry WHERE id = '${E.entry}'`) };
    };
    const { E, desc } = await fresh();
    expect(managerLinesOf(db, E.entry)).toEqual([[w.expenses, 'USD', '50.0000', '50.0000', '']]);
    const same = importBody([line(w.expenses, 'debit', '50.00')], desc);
    const before = counterOf(db, w.e);
    expect(refusal(await correctImportRoute(w, w.manager, E.entry, same))).toEqual(refused(422, 'unchanged'));
    const err = await rejection(correctImport(w, w.manager, E.entry, same));
    expect([err.name, err.code, err.message]).toEqual(['LedgerInputError', 'unchanged', 'this correction changes nothing']);
    // the same account and amount spelled another way are the same line
    expect((await rejection(correctImport(w, w.manager, E.entry, importBody([line(w.expenses.toUpperCase(), 'debit', '50.00')], desc)))).code, 'the id in capitals').toBe('unchanged');
    expect(refusal(await correctImportRoute(w, w.manager, E.entry, importBody([line(w.expenses.toUpperCase(), 'debit', '50.00')], desc))), 'the id in capitals, by route').toEqual(refused(422, 'unchanged'));
    expect((await rejection(correctImport(w, w.manager, E.entry, importBody([line(w.expenses, 'debit', '50')], desc)))).code, 'the amount with no cents').toBe('unchanged');
    // a direct ledger call with an account that is not text goes on to the account check, as before
    expect((await rejection(correctImport(w, w.manager, E.entry, importBody([line(7 as never, 'debit', '50.00')], desc)))).code, 'an account sent as a number').toBe('not_postable');
    expect(counterOf(db, w.e)).toBe(before);
    expect(reversalOf(db, E.entry), 'no reversal').toBeNull();
    // each real change posts
    expect((await correctImportRoute(w, w.manager, E.entry, importBody([line(w.expenses, 'debit', '50.00', 'lunch')], desc))).status, 'a memo').toBe(201);
    const b = await fresh();
    expect((await correctImportRoute(w, w.manager, b.E.entry, importBody([line(w.expenses, 'debit', '50.00')], `${b.desc}, corrected`))).status, 'a description').toBe(201);
    const c = await fresh();
    expect((await correctImportRoute(w, w.manager, c.E.entry, importBody([line(w.suspense, 'debit', '50.00')], c.desc))).status, 'an account').toBe(201);
    const d = await fresh();
    expect((await correctImportRoute(w, w.manager, d.E.entry, importBody([line(w.expenses, 'debit', '30.00'), line(w.expenses, 'debit', '20.00')], d.desc))).status, 'a split on one account').toBe(201);
  });
  it('a split: the same lines in the same order with their memos is unchanged; the same lines in another order, or with one memo gone, post  [red if: only the first line compared, or memos ignored]', async () => {
    const E = await postedImport(w, 1, { amounts: ['-50.00'] });
    const split = [line(w.expenses, 'debit', '30.00'), line(w.suspense, 'debit', '20.00', 'food')]; // the memo on the second line: a check of the first line alone misses it
    const R = (await correctImportRoute(w, w.manager, E.entry, importBody(split, 'Split'))).body.replacement.entryId as string;
    const before = counterOf(db, w.e);
    expect(refusal(await correctImportRoute(w, w.manager, R, importBody(split, 'Split')))).toEqual(refused(422, 'unchanged'));
    expect(counterOf(db, w.e)).toBe(before);
    const R2 = await correctImportRoute(w, w.manager, R, importBody([line(w.expenses, 'debit', '30.00'), line(w.suspense, 'debit', '20.00')], 'Split'));
    expect(R2.status, 'a memo removed').toBe(201);
    const moved = await correctImportRoute(w, w.manager, R2.body.replacement.entryId, importBody([line(w.expenses, 'debit', '20.00'), line(w.suspense, 'debit', '30.00')], 'Split'));
    expect(moved.status, 'amounts moved between lines').toBe(201);
    const R3 = await correctImportRoute(w, w.manager, moved.body.replacement.entryId, importBody([line(w.suspense, 'debit', '30.00'), line(w.expenses, 'debit', '20.00')], 'Split'));
    expect(R3.status, 'another order').toBe(201);
    // a credit line of the same amount is not the debit line: 40 in and 10 back is not 30 and 20
    const R4 = await correctImportRoute(w, w.manager, R3.body.replacement.entryId, importBody([line(w.suspense, 'debit', '60.00'), line(w.expenses, 'credit', '10.00')], 'Split'));
    expect(R4.status, 'a side').toBe(201);
    const four = [line(w.suspense, 'debit', '60.00'), line(w.expenses, 'credit', '10.00')];
    expect(refusal(await correctImportRoute(w, w.manager, R4.body.replacement.entryId, importBody(four, 'Split')))).toEqual(refused(422, 'unchanged'));
    // a longer and a shorter request that begin with the same lines are changes
    const R5 = await correctImportRoute(w, w.manager, R4.body.replacement.entryId, importBody([...four, line(w.income, 'debit', '5.00'), line(w.income, 'credit', '5.00')], 'Split'));
    expect(R5.status, 'a cancelling pair added').toBe(201);
    // two equal lines with their sides swapped still balance, and are a change
    const R5b = await correctImportRoute(w, w.manager, R5.body.replacement.entryId, importBody([...four, line(w.income, 'credit', '5.00'), line(w.income, 'debit', '5.00')], 'Split'));
    expect(R5b.status, 'sides swapped on an equal pair').toBe(201);
    const R6 = await correctImportRoute(w, w.manager, R5b.body.replacement.entryId, importBody(four, 'Split'));
    expect(R6.status, 'a cancelling pair removed').toBe(201);
  });
  it('a split that does not sum to the bank amount is 422 unbalanced, writing nothing  [red if: the balance read from the body alone]', async () => {
    const E = await postedImport(w, 1, { amounts: ['-50.00'] });
    const before = counterOf(db, w.e);
    const b = importBody([line(w.expenses, 'debit', '30.00'), line(w.suspense, 'debit', '19.99')]);
    expect(refusal(await correctImportRoute(w, w.manager, E.entry, b))).toEqual(refused(422, 'unbalanced'));
    expect((await rejection(correctImport(w, w.manager, E.entry, b))).code).toBe('unbalanced');
    expect(counterOf(db, w.e)).toBe(before);
  });
  it('a manager line on an inactive account is 422 {code:"inactive_account", line} and on 3100 Opening Balance Equity {code:"not_postable", line}; line is the 1-based index in the request  [red if: line counted over R\'s lines, bank lines included]', async () => {
    const E = await postedImport(w, 1, { amounts: ['-50.00'] });
    const dead = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
      SELECT entity_id, '6991', 'Closed category', 'expense', 'debit', 'USD', parent_id, tax_tag FROM public.ledger_account WHERE id = '${w.expenses}' RETURNING id`);
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${dead}'`, db);
    const before = counterOf(db, w.e);
    const a = await correctImportRoute(w, w.manager, E.entry, importBody([line(w.expenses, 'debit', '20.00'), line(dead, 'debit', '30.00')]));
    expect({ status: a.status, body: a.body }).toEqual({ status: 422, body: { code: 'inactive_account', line: 2 } });
    const obe = acct(db, w.e, 'opening_balance_equity').id;
    const b = await correctImportRoute(w, w.manager, E.entry, importBody([line(obe, 'debit', '50.00')]));
    expect({ status: b.status, body: b.body }).toEqual({ status: 422, body: { code: 'not_postable', line: 1 } });
    const err = await rejection(correctImport(w, w.manager, E.entry, importBody([line(w.expenses, 'debit', '20.00'), line(dead, 'debit', '30.00')])));
    expect([err.code, err.line]).toEqual(['inactive_account', 2]);
    expect(counterOf(db, w.e)).toBe(before);
    expect(reversalOf(db, E.entry), 'the savepoint rolled back the reversal').toBeNull();
  });
  it('shape: no lines, 51 lines, an unknown field, a blank or control-character description are 400 invalid at the route; the ledger answers too_few_lines, too_many_lines, bad_text  [red if: a shape check missing]', async () => {
    const E = await postedImport(w, 1, { amounts: ['-51.00'] });
    const many = Array.from({ length: MANUAL_MAX_LINES + 1 }, () => line(w.expenses, 'debit', '1.00'));
    for (const b of [importBody([]), importBody(many), { ...body1(E), bankLines: [] }, body1(E, w.suspense, '   '), body1(E, w.suspense, 'a\u0007b'), body1(E, w.suspense, 'x'.repeat(501))]) {
      const a = await correctImportRoute(w, w.manager, E.entry, b);
      expect(refusal(a), JSON.stringify(b).slice(0, 80)).toEqual(refused(400, 'invalid'));
    }
    expect((await rejection(correctImport(w, w.manager, E.entry, importBody([])))).code).toBe('too_few_lines');
    expect((await rejection(correctImport(w, w.manager, E.entry, importBody(many)))).code).toBe('too_many_lines');
    for (const d of ['', '   ', 'a\u0007b', 'x'.repeat(501), 'a\u202Eb']) expect((await rejection(correctImport(w, w.manager, E.entry, body1(E, w.suspense, d)))).code, JSON.stringify(d)).toBe('bad_text');
    expect(reversalOf(db, E.entry)).toBeNull();
  });
});
const body1Of = (x: World, E: { rows: { amount: string }[] }) => importBody([line(x.suspense, 'debit', bankTotal(E.rows as never))]);

// ------------------------------------------------------------------ what lands
describe('a split, the description and the memos land as sent (AC 4, M4)', () => {
  it('one imported amount across three accounts: R holds E\'s bank line, then the three manager lines in request order with their memos; R\'s description is the body\'s  [red if: a split collapsed, or memos dropped]', async () => {
    const E = await postedImport(w, 1, { amounts: ['-100.00'] });
    const a = await correctImportRoute(w, w.manager, E.entry, importBody([line(w.expenses, 'debit', '60.00', 'food'), line(w.suspense, 'debit', '30.00'), line(w.income, 'debit', '10.00', 'refund')], 'Market run, split'));
    expect(a.status, a.text).toBe(201);
    const R = a.body.replacement.entryId as string;
    expect(managerLinesOf(db, R)).toEqual([[w.expenses, 'USD', '60.0000', '60.0000', 'food'], [w.suspense, 'USD', '30.0000', '30.0000', ''], [w.income, 'USD', '10.0000', '10.0000', 'refund']]);
    expect(rowsOf(db, `SELECT description, actor_id FROM public.journal_entry WHERE id = '${R}'`)).toEqual([['Market run, split', w.manager.id]]);
    expect(rowsOf(db, `SELECT line_no FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entry_id = '${R}' AND a.custodial_account_id IS NOT NULL`)).toEqual([['1']]);
  });
  it('a credit manager line (an inflow corrected) balances by sign: the signed sum equals the negated bank sum  [red if: sides ignored]', async () => {
    const E = await postedImport(w, 1, { amounts: ['40.00'] });
    const a = await correctImportRoute(w, w.manager, E.entry, importBody([line(w.income, 'credit', '25.00'), line(w.suspense, 'credit', '15.00')]));
    expect(a.status, a.text).toBe(201);
    expect(managerLinesOf(db, a.body.replacement.entryId).map((l) => l[2])).toEqual(['-25.0000', '-15.0000']);
  });
});

// ------------------------------------------------------------------ after a correction (T13, H1, H3, H4)
describe('after a correction: chain, review, de-dupe (T13)', () => {
  it('the chain verifies ok over E, V and R; the bank rows stay posted on a live entry; a re-import of the same bank line is refused by the de-dupe key  [red if: a planted UPDATE of raw_transaction.status, or a chained row edited]', async () => {
    const x = await world(db);
    const E = await postedImport(x, 2);
    const a = await correctImportRoute(x, x.manager, E.entry, body1Of(x, E));
    expect(a.status, a.text).toBe(201);
    expect(must(`SET ROLE poly_worker; SELECT verdict, coalesce(journal_number::text, ''), entries FROM app.verify_chain('${x.e}')`, db).rows).toEqual([['ok', '', '3']]);
    for (const r of E.rows) {
      expect(statusOf(db, r.id)).toBe('posted');
      expect(draftOf(db, r.id)!.entryId).toBe(a.body.replacement.entryId);
    }
    expect(Number(one(db, `SELECT count(*) FROM public.draft d WHERE d.entity_id = '${x.e}' AND EXISTS (SELECT 1 FROM public.journal_entry v WHERE v.reverses_entry_id = d.entry_id)`)), 'no draft on a reversed entry').toBe(0);
    const hash = one(db, `SELECT encode(dedup_hash, 'hex') FROM public.raw_transaction WHERE id = '${E.rows[0]!.id}'`);
    const dup = (await import('./helpers/pg')).psql(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
      VALUES ('${x.e}', '${x.connection}', '${x.batch}', '${x.providerAccount}', DATE '${E.rows[0]!.date}', ${E.rows[0]!.amount}, 'USD', 'again', decode('${hash}', 'hex'))`, db);
    expect(dup.ok).toBe(false);
    expect(dup.err).toMatch(/duplicate key value violates unique constraint/);
  });
});

// ------------------------------------------------------------------ the log (SC1, T12, H2)
describe('the log line (SC1, T12)', () => {
  it('a correction logs journal.manual_corrected with entity_id and entry_kind "import" and nothing else; no "dropped"; no amount, payee, description, memo or account  [red if: import left out of the schema enum, or a description logged]', async () => {
    const E = await postedImport(w, 1, { amounts: ['-77.31'] });
    clearLog();
    const a = await correctImportRoute(w, w.manager, E.entry, importBody([line(w.expenses, 'debit', '77.31', 'secret memo')], 'secretive description'));
    expect(a.status, a.text).toBe(201);
    const c = logLines().filter((l) => l.event === 'journal.manual_corrected');
    expect(c).toHaveLength(1);
    const std = new Set(['event', 'level', 'time', 'ts', 'msg', 'service', 'name', 'pid', 'hostname', 'v']);
    expect(Object.keys(c[0]!).filter((k) => !std.has(k)).sort()).toEqual(['entity_id', 'entry_kind']);
    expect(c[0]).toMatchObject({ entity_id: w.e, entry_kind: 'import' });
    expect(c[0]).not.toHaveProperty('dropped');
    const text = rawLog();
    for (const s of ['77.31', 'secretive', 'secret memo', 'QA Payee', w.expenses, w.cash, w.manager.name, E.entry]) expect(text, s).not.toContain(s);
    expect(webErrors()).toEqual([]);
  });
});
