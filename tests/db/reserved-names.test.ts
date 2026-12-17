// POLY-212 (the Principal's ruling, relayed by the lead): "Retained earnings" and "Net income" are refused as names of Equity accounts, on Add and on
// rename, with 422 `reserved_name`. Case and spacing do not get round it; outside Equity, and with more words, the name passes. An account that already
// holds such a name (from before the rule) can still be edited without a rename, moved and copied. The body carries the code only, never the name.
// Plants: the case folding removed (a lower-case name passes); the fold reduced to lower case only (NBSP, a zero-width space, a soft hyphen and
// full-width letters pass); the class test removed (an asset of that name is refused). Fixtures name 'bare'.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';
import { asUser, world, type World } from './helpers/posting';
import { hand, keyId, rowOf } from './helpers/move';

let db: string;
let L: any;
beforeAll(async () => { db = cloneMigrated(); connect(db); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(() => disconnect());

const RESERVED = refused(422, 'reserved_name');
// POLY-190 C8: a zero-width space or a soft hyphen is refused as a name character before the reserved-name fold runs, so those two spellings answer
// 422 bad_name; the name is refused either way (same status, nothing written, the body does not echo it).
const BAD_NAME = refused(422, 'bad_name');
const expected = (s: string) => (/[​­]/.test(s) ? BAD_NAME : RESERVED);
const add = (w: World, parentId: string, name: string, taxTag?: string) =>
  api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId, name, ...(taxTag ? { taxTag } : {}) } });
const patch = (w: World, id: string, body: unknown) => api('PATCH', `/api/v1/entities/${w.e}/accounts/${id}`, { handle: w.manager.handle, body });
const fullWidth = (n: string) => n.replace(/[A-Za-z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
/** The forms that fold onto the name (seceng-212): case, padding, repeated spaces, a zero-width space inside, a soft hyphen, NBSP for the space, full-width letters. */
const SPELLINGS = (n: string) => [
  n, n.toLowerCase(), n.toUpperCase(), `  ${n}  `, n.replace(' ', '   '),
  `${n.slice(0, 3)}\u200b${n.slice(3)}`, `${n.slice(0, 3)}\u00ad${n.slice(3)}`, n.replace(' ', '\u00a0'), fullWidth(n), fullWidth(n.toUpperCase()),
];
// A Cyrillic look-alike (е for e) passes: a known, recorded gap, not tested here (the lead's word).

describe('Add and rename in Equity refuse the two names, however spelled; the body does not echo the name', () => {
  // Mutant: the case folding removed (a lower-case name passes); spaces not collapsed (a doubled space passes).
  it.each(['Retained earnings', 'Net income'])('%s: Add under Equity is 422 reserved_name in every spelling, and nothing is added', async (n) => {
    const w = await world(db);
    const equity = keyId(w, 'equity');
    for (const s of SPELLINGS(n)) {
      const r = await add(w, equity, s);
      expect(refusal(r), JSON.stringify(s)).toEqual(expected(s));
      expect(r.text.toLowerCase()).not.toContain(n.toLowerCase().split(' ')[0]);
    }
    const ok = await add(w, equity, `${n} 2020`);
    expect(ok.status, ok.text).toBe(201);
  });
  it.each(['Retained earnings', 'Net income'])('%s: rename of an Equity account is 422 reserved_name in every spelling; its name is unchanged', async (n) => {
    const w = await world(db);
    const a = hand(w, keyId(w, 'equity'), '3000-001', { cls: 'equity', name: 'Owner capital' });
    for (const s of SPELLINGS(n)) {
      const r = await patch(w, a, { name: s });
      expect(refusal(r), JSON.stringify(s)).toEqual(expected(s));
      expect(r.text.toLowerCase()).not.toContain(n.toLowerCase().split(' ')[0]);
    }
    expect(rowOf(db, a).name).toBe('Owner capital');
    expect((await patch(w, a, { name: `${n} 2020` })).status).toBe(200);
  });
  // Ruled: a case-only rename onto a reserved name is a rename, and refused.
  it('a case-only rename of an Equity account already named "net income" to "Net Income" is 422 reserved_name', async () => {
    const w = await world(db);
    const a = hand(w, keyId(w, 'equity'), '3000-001', { cls: 'equity', name: 'net income' });
    expect(refusal(await patch(w, a, { name: 'Net Income' }))).toEqual(RESERVED);
    expect(rowOf(db, a).name).toBe('net income');
  });
  // Edit's own path (name and contra together) refuses the same.
  it('Edit (name and contra together) to a reserved name is 422 reserved_name', async () => {
    const w = await world(db);
    const a = hand(w, keyId(w, 'equity'), '3000-001', { cls: 'equity', name: 'Owner capital' });
    expect(refusal(await patch(w, a, { name: 'net INCOME', contra: false }))).toEqual(RESERVED);
    expect(rowOf(db, a).name).toBe('Owner capital');
  });
});

describe('outside Equity the names pass', () => {
  // Mutant: the class test removed (every class refused).
  it.each(['assets', 'liabilities'])('under %s: Add and rename to Retained earnings and Net income pass', async (root) => {
    const w = await world(db);
    const r1 = await add(w, keyId(w, root), 'Retained earnings');
    expect(r1.status, r1.text).toBe(201);
    const r2 = await add(w, keyId(w, root), 'Other');
    expect(r2.status, r2.text).toBe(201);
    expect((await patch(w, r2.body.id, { name: 'Net income' })).status).toBe(200);
  });
  it('under Income: a category named Net income (with its tax tag) can be added', async () => {
    const w = await world(db);
    const r = await add(w, keyId(w, 'income'), 'Net income', 'ordinary_income');
    expect(r.status, r.text).toBe(201);
  });
});

describe('an existing account of that name (from before the rule) is not stuck', () => {
  const legacy = (w: World) => hand(w, keyId(w, 'equity'), '3000-001', { cls: 'equity', name: 'Retained earnings' });
  // Mutant: the check runs on every write of the row, not only on a name change.
  it('Edit without a rename (the same name, contra changed) passes; the inactive switch passes', async () => {
    const w = await world(db);
    const a = legacy(w);
    const e1 = await patch(w, a, { name: 'Retained earnings', contra: true });
    expect(e1.status, e1.text).toBe(200);
    expect(rowOf(db, a).name).toBe('Retained earnings');
    expect((await patch(w, a, { inactive: true })).status).toBe(200);
    expect((await patch(w, a, { inactive: false })).status).toBe(200);
  });
  it('it moves under another Equity account', async () => {
    const w = await world(db);
    const a = legacy(w);
    const t = hand(w, keyId(w, 'equity'), '3000-002', { cls: 'equity', name: 'Capital' });
    const p = await api('GET', `/api/v1/entities/${w.e}/accounts/${a}/move-preview?parentId=${t}`, { handle: w.manager.handle });
    expect(p.status, p.text).toBe(200);
    const m = await api('POST', `/api/v1/entities/${w.e}/accounts/${a}/move`, { handle: w.manager.handle, body: { parentId: t, expect: p.body.expect } });
    expect(m.status, m.text).toBe(200);
    expect(rowOf(db, a).parent).toBe(t);
  });
  it('it is copied with the chart', async () => {
    const w = await world(db);
    legacy(w);
    const c = await asUser(w.manager, (_q, tx) => L.copyChart(tx, { name: `qa212 reserved copy ${Math.random().toString(36).slice(2, 6)}`, type: 'trust', tax: 'trust_grantor', copyFrom: w.e }));
    const got = (await asUser(w.manager, (q) => q(`SELECT name FROM public.ledger_account WHERE entity_id = $1 AND number = '3000-001'`, [c.id]))) as { name: string }[];
    expect(got).toEqual([{ name: 'Retained earnings' }]);
  });
});
