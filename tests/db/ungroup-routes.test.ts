// POLY-222: the answers of an ungroup, ledger and route (ruling §3.4 steps 1–7, §5's table; traps 2, 4, 10, 12; seceng SC5, SC6, SC8).
// Codes, statuses and bodies are the ruling's; nothing here is taken from a builder's output. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { one, type World } from './helpers/posting';
import { line, pair, posted } from './helpers/manual';
import { correctImportRoute, counterOf, importBody, rejection } from './helpers/import-correct';
import { acct } from './helpers/chart';
import { UNGROUPED_201, draftsOn, eachAlone, group, grouped, ungroupLedger, ungroupRoute, type Grouped } from './helpers/import-ungroup';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

const UNKNOWN = '00000000-0000-4000-8000-00000000dead';
const two = () => grouped(w, [{ amount: '-10.00', payee: 'Route One' }, { amount: '-20.00', payee: 'Route Two' }]);
const reversalOf = (entry: string): string | null => (must(`SELECT id FROM public.journal_entry WHERE reverses_entry_id = '${entry}'`, db).rows[0]?.[0] ?? null);
const nothingWritten = (E: Grouped, before: string) => { expect(counterOf(db, w.e), 'the journal counter did not move').toBe(before); expect(reversalOf(E.entry)).toBeNull(); expect(draftsOn(db, E.entry)).toEqual([...E.drafts].sort()); };

// ------------------------------------------------------------------ 201
describe('201 (ruling §5)', () => {
  it('a manager gets 201 {reversal, entries}, entries in group order, each a successor of E holding its group\'s drafts  [red if: no route, or a different body]', async () => {
    const E = await two();
    const a = await ungroupRoute(w, w.manager, E.entry, eachAlone(E.rows, w.suspense));
    expect(a.status, a.text).toBe(201);
    expect(a.body).toEqual(UNGROUPED_201(2));
    expect(reversalOf(E.entry)).toBe(a.body.reversal.entryId);
    expect(draftsOn(db, a.body.entries[0].entryId)).toEqual([E.drafts[0]!]);
    expect(draftsOn(db, a.body.entries[1].entryId)).toEqual([E.drafts[1]!]);
  });
  it('the owner may ungroup (manager and owner, no step-up)  [red if: owner refused or a step-up asked]', async () => {
    const E = await two();
    const a = await ungroupRoute(w, w.owner, E.entry, eachAlone(E.rows, w.suspense));
    expect(a.status, a.text).toBe(201);
  });
});

// ------------------------------------------------------------------ who (SC6)
describe('who may ungroup: one 404, a viewer\'s 403 (SC6)', () => {
  it('a non-member, a locked seat, an unknown entry, a malformed id and another entity\'s entry answer one byte-identical 404 {code:"not_found"}  [red if: the role read removed, or a partition answer before it]', async () => {
    const E = await two();
    const locked = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${locked.id}', 'manager')`, db);
    lockOnly(db, locked.id);
    const other = await world(db);
    const F = await grouped(other, [{ amount: '-1.00' }, { amount: '-2.00' }]);
    const b = eachAlone(E.rows, w.suspense);
    const answers = [
      await ungroupRoute(w, w.outsider, E.entry, b),
      await ungroupRoute(w, locked, E.entry, b),
      await ungroupRoute(w, w.manager, UNKNOWN, b),
      await ungroupRoute(w, w.manager, 'not-a-uuid', b),
      await ungroupRoute(w, w.manager, F.entry, eachAlone(F.rows, w.suspense)),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(refused(404, 'not_found'));
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    expect(reversalOf(E.entry)).toBeNull();
    expect(reversalOf(F.entry)).toBeNull();
  });
  it('a viewer is 403 forbidden  [red if: the viewer reaches the partition or the pairing]', async () => {
    const E = await two();
    expect(refusal(await ungroupRoute(w, w.viewer, E.entry, eachAlone(E.rows, w.suspense)))).toEqual(refused(403, 'forbidden'));
    expect(reversalOf(E.entry)).toBeNull();
  });
  it('the ledger: a viewer is LedgerForbidden; a non-member and a malformed id LedgerRefused  [red if: step 2 out of order]', async () => {
    const E = await two();
    expect((await rejection(ungroupLedger(w, w.viewer, E.entry, eachAlone(E.rows, w.suspense)))).name).toBe('LedgerForbidden');
    expect((await rejection(ungroupLedger(w, w.outsider, E.entry, eachAlone(E.rows, w.suspense)))).name).toBe('LedgerRefused');
    expect((await rejection(ungroupLedger(w, w.manager, 'not-a-uuid', eachAlone(E.rows, w.suspense)))).name).toBe('LedgerRefused');
  });
});

// ------------------------------------------------------------------ 409
describe('409 (ruling §5; traps 2, 12)', () => {
  it('E already corrected (1→1) is 409 already_corrected; E already ungrouped likewise; the counter does not move  [red if: E reversed twice]', async () => {
    const E = await two();
    expect((await correctImportRoute(w, w.manager, E.entry, importBody([line(w.suspense, 'debit', '30.00')]))).status).toBe(201);
    const before = counterOf(db, w.e);
    const a = await ungroupRoute(w, w.manager, E.entry, eachAlone(E.rows, w.suspense));
    expect(a.status, a.text).toBe(409);
    expect(a.body.code).toBe('already_corrected');
    const E2 = await two();
    expect((await ungroupRoute(w, w.manager, E2.entry, eachAlone(E2.rows, w.suspense))).status).toBe(201);
    const mid = counterOf(db, w.e);
    const b = await ungroupRoute(w, w.manager, E2.entry, eachAlone(E2.rows, w.suspense));
    expect([b.status, b.body.code]).toEqual([409, 'already_corrected']);
    expect(counterOf(db, w.e)).toBe(mid);
  });
  it('two concurrent ungroups of E: one 201, one 409 already_corrected, one reversal  [red if: a 500 on the race]', async () => {
    const E = await two();
    const both = await Promise.all([ungroupRoute(w, w.manager, E.entry, eachAlone(E.rows, w.suspense)), ungroupRoute(w, w.owner, E.entry, eachAlone(E.rows, w.expenses))]);
    expect(both.map((a) => a.status).sort()).toEqual([201, 409]);
    expect(both.find((a) => a.status === 409)!.body.code).toBe('already_corrected');
    expect(Number(one(db, `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id = '${E.entry}'`))).toBe(1);
  });
  it('trap 2: a line memo planted to differ from its row (no exact pairing) is 409 {code:"ungroup_unmatched"}, nothing written; the ledger answers ungroup_unmatched  [red if: "first fit" pairing]', async () => {
    const E = await grouped(w, [{ amount: '-10.00', payee: 'Kept Payee' }, { amount: '-20.00', payee: 'Drifted Payee' }], { memos: ['Kept Payee', 'Not the payee'] });
    const before = counterOf(db, w.e);
    const a = await ungroupRoute(w, w.manager, E.entry, eachAlone(E.rows, w.suspense));
    expect({ status: a.status, body: a.body }).toEqual({ status: 409, body: { code: 'ungroup_unmatched' } });
    expect((await rejection(ungroupLedger(w, w.manager, E.entry, eachAlone(E.rows, w.suspense)))).code).toBe('ungroup_unmatched');
    nothingWritten(E, before);
  });
  it('a NULL line memo pairs with nothing: 409 ungroup_unmatched  [red if: NULL memo matched to an empty payee]', async () => {
    const E = await grouped(w, [{ amount: '-10.00', payee: '' }, { amount: '-20.00', payee: 'Has Payee' }], { memos: [null, 'Has Payee'] });
    const before = counterOf(db, w.e);
    const a = await ungroupRoute(w, w.manager, E.entry, eachAlone(E.rows, w.suspense));
    expect({ status: a.status, body: a.body }).toEqual({ status: 409, body: { code: 'ungroup_unmatched' } });
    nothingWritten(E, before);
  });
});

// ------------------------------------------------------------------ 422 ungroup_groups (trap 10, P5, P7)
describe('422 ungroup_groups: not a partition of E\'s transactions (trap 10, P7)', () => {
  it('a transaction left out, a transaction twice, another entity\'s transaction, an unknown id: four byte-identical 422 {code:"ungroup_groups"} bodies, nothing written  [red if: an answer tells which, or a partial ungroup]', async () => {
    const E = await grouped(w, [{ amount: '-1.00' }, { amount: '-2.00' }, { amount: '-3.00' }]);
    const other = await world(db);
    const F = await grouped(other, [{ amount: '-5.00' }, { amount: '-6.00' }]);
    const [r1, r2, r3] = E.rows as [typeof E.rows[0], typeof E.rows[0], typeof E.rows[0]];
    const before = counterOf(db, w.e);
    const bodies = [
      { groups: [group([r1], w.suspense), group([r2], w.suspense)] },
      { groups: [group([r1, r2], w.suspense), group([r2, r3], w.suspense)] },
      { groups: [group([r1, r2], w.suspense), group([r3], w.suspense), group([F.rows[0]!], w.suspense)] },
      { groups: [group([r1, r2, r3], w.suspense), { rawTransactionIds: [UNKNOWN], description: 'x', accountId: w.suspense }] },
    ];
    const answers = [];
    for (const b of bodies) answers.push(await ungroupRoute(w, w.manager, E.entry, b));
    for (const a of answers) expect({ status: a.status, body: a.body }).toEqual({ status: 422, body: { code: 'ungroup_groups' } });
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical').toBe(1);
    for (const b of bodies) expect((await rejection(ungroupLedger(w, w.manager, E.entry, b))).code).toBe('ungroup_groups');
    nothingWritten(E, before);
    expect(reversalOf(F.entry)).toBeNull();
  });
  it('a group that sums to zero is 422 {code:"ungroup_groups", group} with the 1-based index; nothing written  [red if: a zero-sum successor posted, or group counted from 0]', async () => {
    const E = await grouped(w, [{ amount: '-7.00' }, { amount: '-5.00' }, { amount: '5.00' }]);
    const before = counterOf(db, w.e);
    const a = await ungroupRoute(w, w.manager, E.entry, { groups: [group([E.rows[0]!], w.suspense), group([E.rows[1]!, E.rows[2]!], w.suspense)] });
    expect({ status: a.status, body: a.body }).toEqual({ status: 422, body: { code: 'ungroup_groups', group: 2 } });
    const err = await rejection(ungroupLedger(w, w.manager, E.entry, { groups: [group([E.rows[1]!, E.rows[2]!], w.suspense), group([E.rows[0]!], w.suspense)] }));
    expect([err.code, err.group]).toEqual(['ungroup_groups', 1]);
    nothingWritten(E, before);
  });
});

// ------------------------------------------------------------------ 422 per group, not_correctable
describe('422 on a group\'s category, and not_correctable (ruling §3.4 steps 3, 4, 7)', () => {
  it('group k on an inactive category is {code:"inactive_account", group:k}; on 3100 Opening Balance Equity {code:"not_postable", group:k}; the savepoint rolls back V  [red if: group counted wrong, or V left]', async () => {
    const E = await two();
    const dead = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
      SELECT entity_id, '6992', 'Closed category 2', 'expense', 'debit', 'USD', parent_id, tax_tag FROM public.ledger_account WHERE id = '${w.expenses}' RETURNING id`);
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${dead}'`, db);
    const obe = acct(db, w.e, 'opening_balance_equity').id;
    const before = counterOf(db, w.e);
    const a = await ungroupRoute(w, w.manager, E.entry, { groups: [group([E.rows[0]!], w.suspense), group([E.rows[1]!], dead)] });
    expect({ status: a.status, body: a.body }).toEqual({ status: 422, body: { code: 'inactive_account', group: 2 } });
    const b = await ungroupRoute(w, w.manager, E.entry, { groups: [group([E.rows[0]!], obe), group([E.rows[1]!], w.suspense)] });
    expect({ status: b.status, body: b.body }).toEqual({ status: 422, body: { code: 'not_postable', group: 1 } });
    const c = await ungroupRoute(w, w.manager, E.entry, { groups: [group([E.rows[0]!], w.suspense), group([E.rows[1]!], w.cash)] });
    expect({ status: c.status, body: c.body }, 'a bank account as a category').toEqual({ status: 422, body: { code: 'not_postable', group: 2 } });
    const err = await rejection(ungroupLedger(w, w.manager, E.entry, { groups: [group([E.rows[0]!], w.suspense), group([E.rows[1]!], dead)] }));
    expect([err.code, err.group]).toEqual(['inactive_account', 2]);
    nothingWritten(E, before);
  });
  it('a reversal, a hand entry, and an import entry with one bank line are 422 not_correctable  [red if: a one-line entry or a hand entry admitted]', async () => {
    const E = await two();
    const done = await ungroupRoute(w, w.manager, E.entry, eachAlone(E.rows, w.suspense));
    expect(done.status).toBe(201);
    const hand = await posted(w, pair(w.expenses, w.suspense));
    const single = await grouped(w, [{ amount: '-9.00' }]);
    const before = counterOf(db, w.e);
    const body = (rows: typeof E.rows) => ({ groups: [group([rows[0]!], w.suspense), group([rows[0]!], w.suspense)] });
    expect(refusal(await ungroupRoute(w, w.manager, done.body.reversal.entryId, eachAlone(E.rows, w.suspense)))).toEqual(refused(422, 'not_correctable'));
    expect(refusal(await ungroupRoute(w, w.manager, hand.entryId, eachAlone(E.rows, w.suspense)))).toEqual(refused(422, 'not_correctable'));
    expect(refusal(await ungroupRoute(w, w.manager, single.entry, body(single.rows)))).toEqual(refused(422, 'not_correctable'));
    expect((await rejection(ungroupLedger(w, w.manager, single.entry, body(single.rows)))).code).toBe('not_correctable');
    expect(counterOf(db, w.e)).toBe(before);
  });
});

// ------------------------------------------------------------------ 400, 413
describe('400 invalid and 413 too_large (ruling §3.4 step 1, §5)', () => {
  it('one group; an unknown field at the top or in a group; a malformed id; a blank or control-character description; a non-UUID account; an empty group: each 400 {code:"invalid"}, nothing written  [red if: a shape check missing or the schema not strict]', async () => {
    const E = await two();
    const before = counterOf(db, w.e);
    const ok = eachAlone(E.rows, w.suspense);
    const bad: unknown[] = [
      { groups: [group(E.rows, w.suspense)] },
      { ...ok, extra: 1 },
      { groups: [{ ...ok.groups[0]!, amount: '-1.00' }, ok.groups[1]] },
      { groups: [{ ...ok.groups[0]!, rawTransactionIds: ['not-a-uuid'] }, ok.groups[1]] },
      { groups: [{ ...ok.groups[0]!, description: '   ' }, ok.groups[1]] },
      { groups: [{ ...ok.groups[0]!, description: 'a\u0007b' }, ok.groups[1]] },
      { groups: [{ ...ok.groups[0]!, accountId: 'nope' }, ok.groups[1]] },
      { groups: [{ ...ok.groups[0]!, rawTransactionIds: [] }, ok.groups[1]] },
      { groups: ok.groups, draftIds: E.drafts },
    ];
    for (const b of bad) expect(refusal(await ungroupRoute(w, w.manager, E.entry, b)), JSON.stringify(b).slice(0, 90)).toEqual(refused(400, 'invalid'));
    expect((await rejection(ungroupLedger(w, w.manager, E.entry, bad[0]))).code, 'the ledger refuses one group').toBe('invalid');
    nothingWritten(E, before);
  });
  it('a body over 131072 bytes is 413 {code:"too_large"}  [red if: the cap not read before parsing]', async () => {
    const E = await two();
    const huge = { groups: E.rows.map((r, i) => ({ rawTransactionIds: [r.id], description: 'x'.repeat(70_000) + i, accountId: w.suspense })) };
    expect(refusal(await ungroupRoute(w, w.manager, E.entry, huge))).toEqual(refused(413, 'too_large'));
    expect(reversalOf(E.entry)).toBeNull();
  });
  it('trap 4 / SC5: the 1→1 /correct body still refuses a draftIds field (400 invalid)  [red if: the correction body widened]', async () => {
    const E = await two();
    const a = await correctImportRoute(w, w.manager, E.entry, { ...importBody([line(w.suspense, 'debit', '30.00')]), draftIds: [E.drafts[0]] });
    expect(refusal(a)).toEqual(refused(400, 'invalid'));
    expect(reversalOf(E.entry)).toBeNull();
  });
});

// ------------------------------------------------------------------ answers carry nothing else (SC6)
describe('the refusal bodies carry code and group only (SC6)', () => {
  it('ungroup_unmatched and ungroup_groups bodies hold no id, amount or payee  [red if: an answer leaks what failed]', async () => {
    const E = await grouped(w, [{ amount: '-10.00', payee: 'Leak Check A' }, { amount: '-33.33', payee: 'Leak Check B' }], { memos: ['Leak Check A', 'other'] });
    const a = await ungroupRoute(w, w.manager, E.entry, eachAlone(E.rows, w.suspense));
    const b = await ungroupRoute(w, w.manager, E.entry, { groups: [group([E.rows[0]!], w.suspense), group([E.rows[0]!], w.suspense)] });
    for (const x of [a, b]) {
      expect(Object.keys(x.body).filter((k) => k !== 'code' && k !== 'group')).toEqual([]);
      for (const s of [...E.rows.map((r) => r.id), ...E.drafts, E.entry, '33.33', 'Leak Check']) expect(x.text, s).not.toContain(s);
    }
  });
});

// ------------------------------------------------------------------ the log (SC8, P17)
describe('the log line (SC8)', () => {
  it('an ungroup logs journal.import_ungrouped with entity_id, draft_count and entry_count only; no "dropped"; no payee, amount, description, account or id but the entity  [red if: entry_count left out of the schema, or a description logged]', async () => {
    const E = await grouped(w, [{ amount: '-77.31', payee: 'Secret Payee' }, { amount: '-1.00' }, { amount: '-2.00' }]);
    clearLog();
    const a = await ungroupRoute(w, w.manager, E.entry, { groups: [group([E.rows[0]!, E.rows[1]!], w.expenses, 'secretive description'), group([E.rows[2]!], w.suspense)] });
    expect(a.status, a.text).toBe(201);
    const c = logLines().filter((l) => l.event === 'journal.import_ungrouped');
    expect(c).toHaveLength(1);
    const std = new Set(['event', 'level', 'time', 'ts', 'msg', 'service', 'name', 'pid', 'hostname', 'v']);
    expect(Object.keys(c[0]!).filter((k) => !std.has(k)).sort()).toEqual(['draft_count', 'entity_id', 'entry_count']);
    expect(c[0]).toMatchObject({ entity_id: w.e, draft_count: 3, entry_count: 2 });
    expect(c[0]).not.toHaveProperty('dropped');
    const text = rawLog();
    for (const s of ['77.31', 'Secret Payee', 'secretive', w.expenses, w.cash, w.manager.name, E.entry, ...E.drafts]) expect(text, s).not.toContain(s);
    expect(webErrors()).toEqual([]);
  });
});
