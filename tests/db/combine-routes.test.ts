// POLY-223: the answers of a combine, ledger and route (ruling §3.2, §4's table, A1.4; §8.5, §8.14; seceng SC8, SC10, SC13, SC14; O8, O9).
// Codes, statuses and bodies are the ruling's and seam.md's; nothing here is taken from a builder's output. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import { clearLog, logLines, logStream, rawLog, webErrors } from './helpers/web-log';

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});
import { fedWorld as world } from './helpers/feeds';
import { lockOnly } from './helpers/locked';
import { must } from './helpers/pg';
import { tamper } from './helpers/chain';
import { asUser, one, type World } from './helpers/posting';
import { postEntry } from '../../packages/ledger/src/index.ts';
import { line, pair, posted } from './helpers/manual';
import { correctImportRoute, counterOf, importBody, rejection } from './helpers/import-correct';
import { acct } from './helpers/chart';
import { draftsOn, eachAlone, grouped, managerOf, bankOf, ungroupRoute, type Grouped } from './helpers/import-ungroup';
import { MAX_COMBINE, body, combineLedger, combineRoute, originalsOf, verify } from './helpers/import-combine';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

const UNKNOWN = '00000000-0000-4000-8000-00000000dead';
const ids = { entryId: expect.any(String), journalNumber: expect.any(String) };
const COMBINED_201 = (n: number) => ({ reversals: Array.from({ length: n }, () => ids), entry: ids });
const two = async (): Promise<[Grouped, Grouped]> => [await grouped(w, [{ amount: '-10.00', payee: 'Combine One' }]), await grouped(w, [{ amount: '-20.00', payee: 'Combine Two' }])];
const ok2 = (A: Grouped, B: Grouped) => body([A.entry, B.entry], [line(w.expenses, 'debit', '30.00')]);
const reversed = (entry: string): number => Number(one(db, `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id = '${entry}'`));
const nothingWritten = (before: string, ...os: Grouped[]) => {
  expect(counterOf(db, w.e), 'the journal counter did not move').toBe(before);
  for (const o of os) { expect(reversed(o.entry), o.entry).toBe(0); expect(draftsOn(db, o.entry)).toEqual([...o.drafts].sort()); }
};

// ------------------------------------------------------------------ 201
describe('201 (ruling §4)', () => {
  it('a manager gets 201 with exactly {reversals, entry}; no draftCount on the wire  [red if: no route, or the ledger\'s draftCount sent]', async () => {
    const [A, B] = await two();
    const a = await combineRoute(w.e, w.manager, ok2(A, B));
    expect(a.status, a.text).toBe(201);
    expect(a.body).toEqual(COMBINED_201(2));
    expect(Object.keys(a.body).sort()).toEqual(['entry', 'reversals']);
    expect(originalsOf(db, a.body.entry.entryId)).toEqual([A.entry, B.entry].sort());
  });
  it('the owner may combine; no step-up (SC13)  [red if: owner refused or a step-up asked]', async () => {
    const [A, B] = await two();
    expect((await combineRoute(w.e, w.owner, ok2(A, B))).status).toBe(201);
  });
});

// ------------------------------------------------------------------ who (SC13)
describe('who may combine: one 404, a viewer\'s 403 (SC13)', () => {
  it('a non-member, a locked seat, an unknown entity and a malformed entity id answer one byte-identical 404 {code:"not_found"}  [red if: the role read removed, or an id read before it]', async () => {
    const [A, B] = await two();
    const locked = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${locked.id}', 'manager')`, db);
    lockOnly(db, locked.id);
    const before = counterOf(db, w.e);
    const answers = [
      await combineRoute(w.e, w.outsider, ok2(A, B)),
      await combineRoute(w.e, locked, ok2(A, B)),
      await combineRoute(UNKNOWN, w.manager, ok2(A, B)),
      await combineRoute('not-a-uuid', w.manager, ok2(A, B)),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(refused(404, 'not_found'));
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    nothingWritten(before, A, B);
  });
  it('a viewer is 403 forbidden, before any id is read: the same 403 for real ids and unknown ones; nothing written  [red if: checkRole removed, so the answer comes from RLS later]', async () => {
    const [A, B] = await two();
    const before = counterOf(db, w.e);
    const a = await combineRoute(w.e, w.viewer, ok2(A, B));
    const b = await combineRoute(w.e, w.viewer, body([UNKNOWN, A.entry], [line(w.expenses, 'debit', '30.00')]));
    expect(refusal(a)).toEqual(refused(403, 'forbidden'));
    expect(b.text).toBe(a.text);
    nothingWritten(before, A, B);
  });
  it('the ledger: a viewer is LedgerForbidden; a non-member and a malformed entity LedgerRefused', async () => {
    const [A, B] = await two();
    expect((await rejection(combineLedger(w, w.viewer, ok2(A, B)))).name).toBe('LedgerForbidden');
    expect((await rejection(combineLedger(w, w.outsider, ok2(A, B)))).name).toBe('LedgerRefused');
    expect((await rejection(combineLedger(w, w.manager, ok2(A, B), 'not-a-uuid'))).name).toBe('LedgerRefused');
  });
});

// ------------------------------------------------------------------ 422 combine_entries (§8.5, SC8, A1.4)
describe('422 combine_entries: one body for every id that is not this entity\'s live imported entry (§8.5; SC8)', () => {
  it('an unknown id, another entity\'s entry, a hand entry, a reversal, two dates: byte-identical 422 {code:"combine_entries"}, nothing written  [red if: an answer tells which, or 404 leaks existence]', async () => {
    const [A, B] = await two();
    const other = await world(db);
    const F = await grouped(other, [{ amount: '-1.00' }]);
    const hand = await posted(w, pair(w.expenses, w.suspense));
    const E = await grouped(w, [{ amount: '-2.00' }]);
    expect((await correctImportRoute(w, w.manager, E.entry, importBody([line(w.suspense, 'debit', '2.00')]))).status).toBe(201);
    const V = one(db, `SELECT id FROM public.journal_entry WHERE reverses_entry_id = '${E.entry}'`);
    const late = await grouped(w, [{ amount: '-3.00', date: '2026-01-13' }]);
    const before = counterOf(db, w.e);
    const L = [line(w.expenses, 'debit', '30.00')];
    const answers = [
      await combineRoute(w.e, w.manager, body([A.entry, UNKNOWN], L)),
      await combineRoute(w.e, w.manager, body([A.entry, F.entry], L)),
      await combineRoute(w.e, w.manager, body([A.entry, hand.entryId], L)),
      await combineRoute(w.e, w.manager, body([A.entry, V], L)),
      await combineRoute(w.e, w.manager, body([A.entry, late.entry], L)),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(refused(422, 'combine_entries'));
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    nothingWritten(before, A, B, late);
    expect(reversed(F.entry), 'another entity\'s entry unreversed').toBe(0);
    expect((await rejection(combineLedger(w, w.manager, body([A.entry, UNKNOWN], L)))).code).toBe('combine_entries');
  });
  it('SC8, A1.4: the caller manages A and views B: an A combine naming a B entry is 422 combine_entries (identical to an unknown id\'s); B\'s entry stays unreversed; B\'s reversed entry is 422 too, never 409 with by/at  [red if: step 3 reads by RLS alone]', async () => {
    const [A] = await two();
    const b = await world(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${b.e}', '${w.manager.id}', 'viewer')`, db);
    const Bx = await grouped(b, [{ amount: '-4.00' }]);
    const By = await grouped(b, [{ amount: '-5.00' }]);
    expect((await correctImportRoute(b, b.manager, By.entry, importBody([line(b.suspense, 'debit', '5.00')]))).status).toBe(201);
    const L = [line(w.expenses, 'debit', '14.00')];
    const unknown = await combineRoute(w.e, w.manager, body([A.entry, UNKNOWN], L));
    const viaB = await combineRoute(w.e, w.manager, body([A.entry, Bx.entry], L));
    const viaReversedB = await combineRoute(w.e, w.manager, body([A.entry, By.entry], L));
    expect(refusal(viaB)).toEqual(refused(422, 'combine_entries'));
    expect(viaB.text).toBe(unknown.text);
    expect(viaReversedB.text).toBe(unknown.text);
    expect(reversed(Bx.entry)).toBe(0);
    expect(bankOf(db, Bx.entry)).toHaveLength(1);
  });
  it('an original with no bank line (an import entry of manager lines only) is 422 combine_entries', async () => {
    const [A] = await two();
    // an import entry must hold a draft to commit, so the fixture is a grouped entry whose bank line is moved to Suspense behind the triggers
    const bareE = { entry: (await grouped(w, [{ amount: '-1.00' }])).entry };
    const bankAcct = must(`SELECT l.account_id FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entry_id = '${bareE.entry}' AND a.custodial_account_id IS NOT NULL`, db).rows[0]![0]!;
    tamper(db, `UPDATE public.journal_line SET account_id = '${w.suspense}' WHERE entry_id = '${bareE.entry}' AND account_id = '${bankAcct}'`, ['public.journal_line']);
    // the line goes back after the case, so this world's chain verifies again for the cases below
    onTestFinished(() => { tamper(db, `UPDATE public.journal_line SET account_id = '${bankAcct}' WHERE entry_id = '${bareE.entry}' AND account_id = '${w.suspense}'`, ['public.journal_line']); });
    expect(bankOf(db, bareE.entry), 'the fixture has no custodial line').toEqual([]);
    expect(refusal(await combineRoute(w.e, w.manager, body([A.entry, bareE.entry], [line(w.expenses, 'debit', '10.00')])))).toEqual(refused(422, 'combine_entries'));
  });
});

// ------------------------------------------------------------------ 409 already_corrected
describe('409 already_corrected (ruling §3.2 step 3, D11)', () => {
  it('an original already reversed: 409 {code, journalNumber, by, at} naming the first such original by journal number; nothing written  [red if: reversed twice, or the wrong original named]', async () => {
    const [A, B] = await two();
    const C = await grouped(w, [{ amount: '-1.00' }]);
    for (const o of [C, B]) expect((await correctImportRoute(w, w.manager, o.entry, importBody([line(w.suspense, 'debit', o === C ? '1.00' : '20.00')]))).status).toBe(201);
    const jnB = one(db, `SELECT journal_number::text FROM public.journal_entry WHERE id = '${B.entry}'`);
    const before = counterOf(db, w.e);
    const a = await combineRoute(w.e, w.manager, body([C.entry, A.entry, B.entry], [line(w.expenses, 'debit', '31.00')]));
    expect(a.status, a.text).toBe(409);
    expect(a.body).toEqual({ code: 'already_corrected', journalNumber: jnB, by: expect.objectContaining({ kind: expect.any(String) }), at: expect.any(String) });
    expect(counterOf(db, w.e)).toBe(before);
    expect(reversed(A.entry)).toBe(0);
  });
  it('two concurrent combines sharing an original: one 201, one 409 already_corrected; one reversal of the shared original  [red if: a 500 on the race]', async () => {
    const [A, B] = await two();
    const C = await grouped(w, [{ amount: '-1.00' }]);
    const both = await Promise.all([
      combineRoute(w.e, w.manager, body([A.entry, B.entry], [line(w.expenses, 'debit', '30.00')])),
      combineRoute(w.e, w.owner, body([B.entry, C.entry], [line(w.expenses, 'debit', '21.00')])),
    ]);
    expect(both.map((a) => a.status).sort()).toEqual([201, 409]);
    expect(both.find((a) => a.status === 409)!.body.code).toBe('already_corrected');
    expect(reversed(B.entry)).toBe(1);
  });
});

// ------------------------------------------------------------------ the body lines (SC10)
describe('422 on the body\'s lines (ruling §3.2 steps 5–6; SC10)', () => {
  it('lines that do not balance the bank lines: 422 unbalanced; nothing written', async () => {
    const [A, B] = await two();
    const before = counterOf(db, w.e);
    expect(refusal(await combineRoute(w.e, w.manager, body([A.entry, B.entry], [line(w.expenses, 'debit', '29.99')])))).toEqual(refused(422, 'unbalanced'));
    expect(refusal(await combineRoute(w.e, w.manager, body([A.entry, B.entry], [])))).toEqual(refused(422, 'unbalanced'));
    nothingWritten(before, A, B);
  });
  it('line k on an inactive category is {code:"inactive_account", line:k}; on Opening Balance Equity, on a bank (custodial) account, on another entity\'s account: not_postable or invalid, never 201; nothing written  [red if: a body line reaches a custodial account]', async () => {
    const [A, B] = await two();
    const dead = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
      SELECT entity_id, '6993', 'Closed category 3', 'expense', 'debit', 'USD', parent_id, tax_tag FROM public.ledger_account WHERE id = '${w.expenses}' RETURNING id`);
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${dead}'`, db);
    const obe = acct(db, w.e, 'opening_balance_equity').id;
    const other = await world(db);
    const before = counterOf(db, w.e);
    const L = (acc: string) => [line(w.expenses, 'debit', '10.00'), line(acc, 'debit', '20.00')];
    const a = await combineRoute(w.e, w.manager, body([A.entry, B.entry], L(dead)));
    expect({ status: a.status, body: a.body }).toEqual({ status: 422, body: { code: 'inactive_account', line: 2 } });
    const b = await combineRoute(w.e, w.manager, body([A.entry, B.entry], L(obe)));
    expect({ status: b.status, body: b.body }).toEqual({ status: 422, body: { code: 'not_postable', line: 2 } });
    for (const acc of [w.cash, other.expenses]) {
      const c = await combineRoute(w.e, w.manager, body([A.entry, B.entry], L(acc)));
      expect([400, 409, 422], `${acc}: ${c.text}`).toContain(c.status);
    }
    nothingWritten(before, A, B);
  });
});

// ------------------------------------------------------------------ 400, 413, 429 (SC13)
describe('400 invalid, 413 too_large, 429 too_many (SC13)', () => {
  it('one id; an id twice; a malformed id; an unknown field; a blank description; a line on a non-uuid account: each 400 {code:"invalid"}, nothing written  [red if: the schema not strict, or a duplicate id combined]', async () => {
    const [A, B] = await two();
    const before = counterOf(db, w.e);
    const ok = ok2(A, B);
    const bad: unknown[] = [
      { ...ok, entryIds: [A.entry] },
      { ...ok, entryIds: [A.entry, A.entry] },
      { ...ok, entryIds: [A.entry, 'not-a-uuid'] },
      { ...ok, extra: 1 },
      { ...ok, description: '   ' },
      { ...ok, lines: [{ ...ok.lines[0]!, accountId: 'nope' }] },
      { entryIds: ok.entryIds, description: ok.description },
    ];
    for (const b of bad) expect(refusal(await combineRoute(w.e, w.manager, b)), JSON.stringify(b).slice(0, 90)).toEqual(refused(400, 'invalid'));
    expect((await rejection(combineLedger(w, w.manager, bad[1]))).code, 'the ledger refuses an id twice').toBe('invalid');
    nothingWritten(before, A, B);
  });
  it('201 entryIds is 400 invalid at the schema; the ledger refuses it too', async () => {
    const many = Array.from({ length: MAX_COMBINE + 1 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect(refusal(await combineRoute(w.e, w.manager, body(many, [])))).toEqual(refused(400, 'invalid'));
    expect((await rejection(combineLedger(w, w.manager, body(many, [])))).code).toBe('invalid');
  });
  it('a body over 131072 bytes is 413 {code:"too_large"}', async () => {
    const [A, B] = await two();
    expect(refusal(await combineRoute(w.e, w.manager, { ...ok2(A, B), description: 'x'.repeat(140_000) }))).toEqual(refused(413, 'too_large'));
    expect(reversed(A.entry)).toBe(0);
  });
  it('limit(\'entry\'), shared with the hand-entry routes: the 61st request of a minute is 429 {code:"too_many"}  [red if: the route not rate-limited]', async () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    // the windows are fixed epoch minutes; Date is frozen 1 s into the next minute, so the 62 requests share one window (CI run 49481581101 straddled a reset)
    const answers: number[] = [];
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime((Math.floor(Date.now() / 60_000) + 1) * 60_000 + 1_000);
      // each request passes the schema and is refused by the ledger without writing (422 combine_entries)
      for (let i = 0; i < 61; i++) answers.push((await combineRoute(w.e, u, body([UNKNOWN, UNKNOWN.replace('dead', 'beef')], []))).status);
      expect(answers.slice(0, 60).every((x) => x === 422), 'the first 60 are 422').toBe(true);
      expect(answers[60]).toBe(429);
      expect(refusal(await combineRoute(w.e, u, body([UNKNOWN, UNKNOWN.replace('dead', 'beef')], [])))).toEqual(refused(429, 'too_many'));
    } finally { vi.useRealTimers(); }
  });
});

// ------------------------------------------------------------------ the 200 cap (O9, D8) at each edge
describe('the cap: 200 bank transactions (O9; D8)', () => {
  it('200 drafts across two entries combine (201, draft_count 200); 201 drafts are 422 combine_entries, nothing written  [red if: the cap is on ids, or off by one]', async () => {
    const big = await grouped(w, Array.from({ length: 199 }, (_, i) => ({ amount: `-${i + 1}.00` })));
    const one1 = await grouped(w, [{ amount: '-1.00' }]);
    const more = await grouped(w, Array.from({ length: 200 }, () => ({ amount: '-1.00' })));
    const one2 = await grouped(w, [{ amount: '-1.00' }]);
    const before = counterOf(db, w.e);
    const over = await combineRoute(w.e, w.manager, body([more.entry, one2.entry], [line(w.expenses, 'debit', '201.00')]));
    expect(refusal(over)).toEqual(refused(422, 'combine_entries'));
    nothingWritten(before, more, one2);
    const total = (199 * 200) / 2 + 1;
    clearLog();
    const at = await combineRoute(w.e, w.manager, body([big.entry, one1.entry], [line(w.expenses, 'debit', `${total}.00`)]));
    expect(at.status, at.text).toBe(201);
    expect(draftsOn(db, at.body.entry.entryId)).toHaveLength(200);
    expect(logLines().filter((l) => l.event === 'journal.import_combined').map((l) => l.draft_count)).toEqual([200]);
  }, 240_000);
  it('200 one-row entries combine (entry_count 200 logged, not dropped)', async () => {
    const os: Grouped[] = [];
    for (let i = 0; i < MAX_COMBINE; i++) os.push(await grouped(w, [{ amount: '-1.00' }]));
    clearLog();
    const a = await combineRoute(w.e, w.manager, body(os.map((o) => o.entry), [line(w.expenses, 'debit', '200.00')]));
    expect(a.status, a.text).toBe(201);
    expect(a.body.reversals).toHaveLength(200);
    const c = logLines().filter((l) => l.event === 'journal.import_combined');
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ draft_count: 200, entry_count: 200 });
    expect(c[0]).not.toHaveProperty('dropped');
    expect(verify(db, w.e)[0]).toBe('ok');
  }, 480_000);
});

// ------------------------------------------------------------------ $0.00 (O8, D6) and a transfer (D7)
describe('a combine that adds up to $0.00, and a matched transfer (O8; D7; §8.10)', () => {
  it('a charge and its refund with lines: [] is 201; R holds exactly its two bank lines and no other line  [red if: a $0.00 manager line written]', async () => {
    const charge = await grouped(w, [{ amount: '-42.00', payee: 'Shop' }]);
    const refund = await grouped(w, [{ amount: '42.00', payee: 'Shop refund' }], { offset: w.expenses });
    const a = await combineRoute(w.e, w.manager, body([charge.entry, refund.entry], []));
    expect(a.status, a.text).toBe(201);
    const R = a.body.entry.entryId;
    expect(managerOf(db, R)).toEqual([]);
    expect(bankOf(db, R).map((l) => l[2])).toEqual(['-42.0000', '42.0000']);
    expect(Number(one(db, `SELECT count(*) FROM public.journal_line WHERE entry_id = '${R}'`))).toBe(2);
  });
  it('a $0.00 combine with a manager line of 0.00 is refused (no zero line)  [red if: a zero line admitted]', async () => {
    const charge = await grouped(w, [{ amount: '-7.00' }]);
    const refund = await grouped(w, [{ amount: '7.00' }]);
    const a = await combineRoute(w.e, w.manager, body([charge.entry, refund.entry], [line(w.expenses, 'debit', '0.00')]));
    expect([400, 422]).toContain(a.status);
  });
});

// ------------------------------------------------------------------ the refusal bodies, and the log (SC14)
describe('the refusal bodies carry the code only; the log line (SC14)', () => {
  it('combine_entries and unbalanced bodies hold no id, amount or payee', async () => {
    const [A, B] = await two();
    const a = await combineRoute(w.e, w.manager, body([A.entry, UNKNOWN], [line(w.expenses, 'debit', '33.33')]));
    const b = await combineRoute(w.e, w.manager, body([A.entry, B.entry], [line(w.expenses, 'debit', '33.33')]));
    for (const x of [a, b]) {
      expect(Object.keys(x.body)).toEqual(['code']);
      for (const s of [A.entry, B.entry, UNKNOWN, '33.33', 'Combine One', ...A.drafts]) expect(x.text, s).not.toContain(s);
    }
  });
  it('a combine logs journal.import_combined with exactly entity_id, draft_count, entry_count; no "dropped"; no amount, payee, memo, account, description, entry or original id  [red if: an entry_ids key added, or a description logged]', async () => {
    const A = await grouped(w, [{ amount: '-77.31', payee: 'Secret Payee' }, { amount: '-1.00' }]);
    const B = await grouped(w, [{ amount: '-2.00' }]);
    clearLog();
    const a = await combineRoute(w.e, w.manager, body([A.entry, B.entry], [line(w.expenses, 'debit', '80.31', 'secret memo')], 'secretive description'));
    expect(a.status, a.text).toBe(201);
    const c = logLines().filter((l) => l.event === 'journal.import_combined');
    expect(c).toHaveLength(1);
    const std = new Set(['event', 'level', 'time', 'ts', 'msg', 'service', 'name', 'pid', 'hostname', 'v']);
    expect(Object.keys(c[0]!).filter((k) => !std.has(k)).sort()).toEqual(['draft_count', 'entity_id', 'entry_count']);
    expect(c[0]).toMatchObject({ entity_id: w.e, draft_count: 3, entry_count: 2 });
    expect(c[0]).not.toHaveProperty('dropped');
    const text = rawLog();
    for (const s of ['77.31', '80.31', 'Secret Payee', 'secret memo', 'secretive', w.expenses, w.cash, w.manager.name, A.entry, B.entry, a.body.entry.entryId, ...A.drafts]) expect(text, s).not.toContain(s);
    expect(webErrors()).toEqual([]);
  });
  it('no log line on a refusal', async () => {
    const [A] = await two();
    clearLog();
    await combineRoute(w.e, w.manager, body([A.entry, UNKNOWN], []));
    expect(logLines().filter((l) => l.event === 'journal.import_combined')).toEqual([]);
  });
});

// ------------------------------------------------------------------ O10: combine, ungroup, combine (§8.13)
describe('the round trip: combine, ungroup the combined entry, combine again (O10; §8.13)', () => {
  it('each step 201; the chain verifies ok at every step; the last R\'s originals are the ungroup\'s successors  [red if: a combined entry cannot be ungrouped, or the chain breaks]', async () => {
    const A = await grouped(w, [{ amount: '-11.00', payee: 'Trip A' }]);
    const B = await grouped(w, [{ amount: '-12.00', payee: 'Trip B' }]);
    const c1 = await combineRoute(w.e, w.manager, body([A.entry, B.entry], [line(w.expenses, 'debit', '23.00')]));
    expect(c1.status, c1.text).toBe(201);
    expect(verify(db, w.e)[0]).toBe('ok');
    const rows = [...A.rows, ...B.rows];
    const u = await ungroupRoute(w, w.manager, c1.body.entry.entryId, eachAlone(rows, w.suspense));
    expect(u.status, u.text).toBe(201);
    expect(verify(db, w.e)[0]).toBe('ok');
    const succ = u.body.entries.map((e: { entryId: string }) => e.entryId);
    const c2 = await combineRoute(w.e, w.manager, body(succ, [line(w.expenses, 'debit', '23.00')]));
    expect(c2.status, c2.text).toBe(201);
    expect(originalsOf(db, c2.body.entry.entryId)).toEqual([...succ].sort());
    expect(draftsOn(db, c2.body.entry.entryId)).toEqual([...A.drafts, ...B.drafts].sort());
    expect(verify(db, w.e)[0]).toBe('ok');
  });
});
