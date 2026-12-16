// POLY-215d: the contra API and reads through the real hooks and database (ruling §3, §6; §7 A2 read side, A8, A14; seceng S9, S11 @ f48c8a16).
// Status, code and body come from the ruling, never from the build. Each case names its mutant. Red until 0059, editAccount and the route bodies exist.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { acct } from './helpers/chart';
import { asUser, count, handPost, legs, raw, rowsOf, type User, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { opened } from './helpers/manual';
import { must } from './helpers/pg';
import { clearLog, logLines, logStream, rawLog } from './helpers/web-log';
import { api, connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});

let db: string;
let L: any;
beforeAll(async () => { db = cloneMigrated(); connect(db); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(() => disconnect());

const path = (w: World, tail: string) => `/api/v1/entities/${w.e}${tail}`;
const send = (w: World, u: User, method: 'GET' | 'POST' | 'PATCH', tail: string, body?: unknown) => api(method, path(w, tail), { handle: u.handle, body });
const key = (w: World, k: string) => acct(db, w.e, k).id;
const NOT_FOUND = refused(404, 'not_found');
let n = 0;
/** POST …/accounts by the manager; returns the new id (asserts 201). */
const made = async (w: World, parent: string, o: { contra?: boolean; taxTag?: string; name?: string } = {}): Promise<string> => {
  const a = await send(w, w.manager, 'POST', '/accounts', { parentId: /^[0-9a-f-]{36}$/.test(parent) ? parent : key(w, parent), name: o.name ?? `Acct ${String.fromCharCode(97 + (++n % 26))}${String.fromCharCode(97 + (Math.floor(n / 26) % 26))}`, ...(o.taxTag ? { taxTag: o.taxTag } : {}), ...(o.contra !== undefined ? { contra: o.contra } : {}) });
  expect(a.status, a.text).toBe(201);
  return a.body.id as string;
};
const stored = (id: string) => rowsOf(db, `SELECT class, normal_side, contra::text FROM public.ledger_account WHERE id = '${id}'`)[0];
const use = (w: World, account: string) => { const r = raw(w); return handPost(w, w.manager, [r], legs(w, r, account)); };
const chartRow = async (w: World, id: string, who: User = w.manager) => {
  const a = await send(w, who, 'GET', '/chart');
  expect(a.status, a.text).toBe(200);
  return (a.body.accounts as any[]).find((r) => r.id === id);
};

describe('POST …/accounts with contra (§3)', () => {
  // Mutants: the route's schema strips contra; the flag stored but the side left on the class.
  it('contra: true under Assets -> 201; stored asset, credit, contra', async () => {
    const w = await world(db);
    expect(stored(await made(w, 'assets', { contra: true }))).toEqual(['asset', 'credit', 'true']);
  });
  it('contra: true under a category group (every class, the Principal\'s pick) -> an income contra on debit', async () => {
    const w = await world(db);
    expect(stored(await made(w, 'income', { contra: true, taxTag: 'ordinary_income' }))).toEqual(['income', 'debit', 'true']);
  });
  it('contra: false under a contra parent is stored contra (the server inherits)', async () => {
    const w = await world(db);
    const p = await made(w, 'assets', { contra: true });
    expect(stored(await made(w, p, { contra: false }))).toEqual(['asset', 'credit', 'true']);
  });
  it('contra not a boolean -> 400 invalid, nothing written', async () => {
    const w = await world(db);
    const before = count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`);
    expect(refusal(await send(w, w.manager, 'POST', '/accounts', { parentId: key(w, 'assets'), name: 'Nope', contra: 'yes' }))).toEqual(refused(400, 'invalid'));
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
});

describe('A14 / A2: the chart row carries contra, the stored side and contraLock', () => {
  // Mutants: contraLock always null; the wrong lock first; a side derived from the class in the read.
  it('contraLock is null on an unused account, entries with a line, children with a child, parent under a contra account; null on a system row', async () => {
    const w = await world(db);
    const free = await made(w, 'assets');
    const used = await made(w, 'assets');
    await use(w, used);
    const withChild = await made(w, 'assets');
    await made(w, withChild);
    const cparent = await made(w, 'assets', { contra: true });
    const underContra = await made(w, cparent);
    const got = await Promise.all([free, used, withChild, underContra, key(w, 'suspense')].map((id) => chartRow(w, id)));
    expect(got.map((r) => r.contraLock)).toEqual([null, 'entries', 'children', 'parent', null]);
  });
  it('the order of locks is parent, entries, children: a contra child with a line under a contra parent reads parent', async () => {
    const w = await world(db);
    const p = await made(w, 'deductible_expense', { contra: true, taxTag: 'charitable' });
    const c = await made(w, p, { taxTag: 'charitable' });
    await use(w, c);
    expect((await chartRow(w, c)).contraLock).toBe('parent');
    expect((await chartRow(w, p)).contraLock).toBe('children');
  });
  it('a contra asset reads contra true, normalSide credit; a contra equity reads normalSide debit; a plain asset contra false, debit', async () => {
    const w = await world(db);
    const ca = await made(w, 'assets', { contra: true });
    const ce = await made(w, 'equity', { contra: true });
    const pa = await made(w, 'assets');
    const rows = await Promise.all([ca, ce, pa].map((id) => chartRow(w, id)));
    expect(rows.map((r) => [r.class, r.contra, r.normalSide])).toEqual([['asset', true, 'credit'], ['equity', true, 'debit'], ['asset', false, 'debit']]);
  });
  // Mutant: postableAccounts or entryAccounts derive the side from the class (a contra expense would read debit).
  it('postableAccounts and entryAccounts carry contra and the stored side: a contra expense is credit', async () => {
    const w = await world(db);
    const ce = await made(w, 'deductible_expense', { contra: true, taxTag: 'charitable' });
    const post: any[] = await asUser(w.manager, (_q, tx) => L.postableAccounts(tx, w.e));
    const ent: any[] = await asUser(w.manager, (_q, tx) => L.entryAccounts(tx, w.e));
    const p = post.find((x) => x.id === ce);
    const e = ent.find((x) => x.id === ce);
    expect([p?.contra, p?.normalSide]).toEqual([true, 'credit']);
    expect([e?.contra, e?.normalSide]).toEqual([true, 'credit']);
    expect(post.find((x) => x.id === w.expenses)?.contra).toBe(false);
  });
});

describe('A8: the opening balance signs from the stored side', () => {
  const linesOf = (entry: string) => rowsOf(db, `SELECT account_id::text, base_amount::numeric(20,2)::text FROM public.journal_line WHERE entry_id = '${entry}' ORDER BY line_no`);
  // Mutant: setOpening signing from the class (the entry still balances).
  it('a contra asset: its line is the credit (-6000.00), Opening Balance Equity the debit', async () => {
    const w = await world(db);
    const ca = await made(w, 'assets', { contra: true });
    const { entryId } = await opened(w, ca, '6000.00');
    const ls = linesOf(entryId);
    expect(ls.find((l) => l[0] === ca)?.[1]).toBe('-6000.00');
    expect(ls.find((l) => l[0] === key(w, 'opening_balance_equity'))?.[1]).toBe('6000.00');
  });
  it('a contra liability: its line is the debit (+900.00), Opening Balance Equity the credit', async () => {
    const w = await world(db);
    const cl = await made(w, 'liabilities', { contra: true });
    const { entryId } = await opened(w, cl, '900.00');
    const ls = linesOf(entryId);
    expect(ls.find((l) => l[0] === cl)?.[1]).toBe('900.00');
    expect(ls.find((l) => l[0] === key(w, 'opening_balance_equity'))?.[1]).toBe('-900.00');
  });
});

describe('PATCH …/accounts/{id} with { name, contra } (§3, S11)', () => {
  it('an unused account: 200 { id }; stored contra, credit; the name saved', async () => {
    const w = await world(db);
    const id = await made(w, 'assets', { name: 'Car' });
    const a = await send(w, w.manager, 'PATCH', `/accounts/${id}`, { name: 'Car depreciation', contra: true });
    expect([a.status, a.body], a.text).toEqual([200, { id }]);
    expect(rowsOf(db, `SELECT name, normal_side, contra::text FROM public.ledger_account WHERE id = '${id}'`)).toEqual([['Car depreciation', 'credit', 'true']]);
  });
  // Mutants: a refusal answered 422 or 500; the name saved though the flag was refused.
  it('has entries -> 409 contra_has_entries; has sub-accounts -> 409 contra_has_children; under a contra account -> 422 contra_parent; nothing saved', async () => {
    const w = await world(db);
    const used = await made(w, 'assets', { name: 'Used' });
    await use(w, used);
    const parent = await made(w, 'assets', { name: 'Parent' });
    await made(w, parent);
    const cp = await made(w, 'assets', { contra: true });
    const child = await made(w, cp, { name: 'Child' });
    expect(refusal(await send(w, w.manager, 'PATCH', `/accounts/${used}`, { name: 'Used two', contra: true }))).toEqual(refused(409, 'contra_has_entries'));
    expect(refusal(await send(w, w.manager, 'PATCH', `/accounts/${parent}`, { name: 'Parent two', contra: true }))).toEqual(refused(409, 'contra_has_children'));
    expect(refusal(await send(w, w.manager, 'PATCH', `/accounts/${child}`, { name: 'Child', contra: false }))).toEqual(refused(422, 'contra_parent'));
    expect(rowsOf(db, `SELECT name, contra::text FROM public.ledger_account WHERE id IN ('${used}', '${parent}', '${child}') ORDER BY name`)).toEqual([['Child', 'true'], ['Parent', 'false'], ['Used', 'false']]);
  });
  // Addendum 2 point 5(c): contra_parent answers only a raw call; the name sent with it is not written, nor any audit row.
  it('a raw PATCH { name, contra: false } on a sub-account of a contra account -> 422 contra_parent; name, contra and audit unchanged', async () => {
    const w = await world(db);
    const cp = await made(w, 'assets', { contra: true });
    const child = await made(w, cp, { name: 'Kid' });
    const audits = () => count(db, `SELECT count(*) FROM public.audit_event WHERE payload->>'account_id' = '${child}'`);
    const before = audits();
    expect(refusal(await send(w, w.manager, 'PATCH', `/accounts/${child}`, { name: 'Kid renamed', contra: false }))).toEqual(refused(422, 'contra_parent'));
    expect(rowsOf(db, `SELECT name, contra::text, normal_side FROM public.ledger_account WHERE id = '${child}'`)).toEqual([['Kid', 'true', 'credit']]);
    expect(audits()).toBe(before);
  });
  it('a system account -> 422 not_editable', async () => {
    const w = await world(db);
    expect(refusal(await send(w, w.manager, 'PATCH', `/accounts/${key(w, 'suspense')}`, { name: 'x', contra: true }))).toEqual(refused(422, 'not_editable'));
  });
  // Mutants: a loose body (an extra key admitted, contra alone admitted, contra with inactive).
  it.each([
    ['an extra key', { name: 'x', contra: true, extra: 1 }],
    ['contra alone', { contra: true }],
    ['contra not a boolean', { name: 'x', contra: 'true' }],
    ['contra with inactive', { name: 'x', contra: true, inactive: true }],
  ])('%s -> 400 invalid', async (_l, body) => {
    const w = await world(db);
    const id = await made(w, 'assets');
    expect(refusal(await send(w, w.manager, 'PATCH', `/accounts/${id}`, body))).toEqual(refused(400, 'invalid'));
    expect(stored(id)).toEqual(['asset', 'debit', 'false']);
  });
  // S11 / S9: one 404 for everyone below manager and for anything not theirs; the other entity's account untouched.
  it('a viewer, a non-member, a locked seat\'s unknown entity, an unknown account and another entity\'s account are the one 404; nothing changes', async () => {
    const w = await world(db);
    const other = await world(db);
    const id = await made(w, 'assets');
    const theirs = await made(other, 'assets');
    const body = { name: 'Sneaky', contra: true };
    const before = count(db, `SELECT count(*) FROM public.audit_event WHERE payload->>'account_id' IN ('${id}', '${theirs}')`);
    const answers = [
      await send(w, w.viewer, 'PATCH', `/accounts/${id}`, body),
      await send(w, w.outsider, 'PATCH', `/accounts/${id}`, body),
      await api('PATCH', `/api/v1/entities/00000000-0000-4000-8000-00000000dead/accounts/${id}`, { handle: w.owner.handle, body }),
      await send(w, w.manager, 'PATCH', '/accounts/00000000-0000-4000-8000-00000000beef', body),
      await send(w, w.manager, 'PATCH', `/accounts/${theirs}`, body),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(NOT_FOUND);
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    expect([stored(id), stored(theirs)]).toEqual([['asset', 'debit', 'false'], ['asset', 'debit', 'false']]);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE payload->>'account_id' IN ('${id}', '${theirs}')`)).toBe(before);
  });
  it('a manager of both entities cannot flip the other\'s account through this entity\'s path (404, the other unchanged)', async () => {
    const w = await world(db);
    const other = await world(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${other.e}', '${w.manager.id}', 'manager')`, db);
    const theirs = await made(other, 'assets');
    expect(refusal(await send(w, w.manager, 'PATCH', `/accounts/${theirs}`, { name: 'x', contra: true }))).toEqual(NOT_FOUND);
    expect(stored(theirs)).toEqual(['asset', 'debit', 'false']);
    expect(count(db, `SELECT count(*) FROM public.audit_event WHERE kind = 'account.contra_changed' AND payload->>'account_id' = '${theirs}'`)).toBe(0);
  });
  // S11: account.edited logs entity_id and outcome only; never the name; no `dropped` key.
  it('a 200 logs account.edited with exactly entity_id and outcome; the name is nowhere in the log', async () => {
    const w = await world(db);
    const id = await made(w, 'assets', { name: 'Plain' });
    clearLog();
    expect((await send(w, w.manager, 'PATCH', `/accounts/${id}`, { name: 'Secret contra name', contra: true })).status).toBe(200);
    const ev = logLines().filter((l) => l.event === 'account.edited');
    expect(ev).toHaveLength(1);
    const std = new Set(['event', 'level', 'time', 'ts', 'msg', 'service', 'name', 'pid', 'hostname', 'v']);
    expect(Object.keys(ev[0]!).filter((k) => !std.has(k)).sort()).toEqual(['entity_id', 'outcome']);
    expect(ev[0]).toMatchObject({ entity_id: w.e, outcome: 'ok' });
    expect(ev[0]).not.toHaveProperty('dropped');
    expect(rawLog()).not.toContain('Secret contra name');
  });
  // S11: the `account` bucket (60 a minute per account); the PATCH body counts against it.
  it('the 61st PATCH of a minute by one account is 429 too_many', async () => {
    const w = await world(db);
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    const id = await made(w, 'assets');
    const statuses: number[] = [];
    // the windows are fixed epoch minutes: Date is held 1 s into the next minute, so every request shares one window (PR #247: G10 crossed a minute)
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime((Math.floor(Date.now() / 60_000) + 1) * 60_000 + 1_000);
      for (let i = 0; i < 61; i++) statuses.push((await api('PATCH', path(w, `/accounts/${id}`), { handle: u.handle, body: { name: 'Same', contra: i % 2 === 0 } })).status);
    } finally { vi.useRealTimers(); }
    expect(statuses.slice(0, 60).every((s) => s === 200), statuses.join(',')).toBe(true);
    expect(statuses[60]).toBe(429);
  });
});
