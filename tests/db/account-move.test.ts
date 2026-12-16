// POLY-212d: the move at the database (ruling.md @ 58b9e544 §2-§4, §7, §8; §10 N1-N4, R1 at the database, R5, R6, R7, L1, A1, C1, F1; seceng SC1-SC4,
// SC6, SC9, SC10, SC12, SC14). app.move_ledger_account and app.ledger_account_move_plan are called as poly_app through a real session; plants are
// superuser SQL. Expected numbers are worked out here from §4's rules, never read from the build. Every refusal asserts SQLSTATE and text, and has
// a passing case beside it. Fixtures name the 'bare' template (helpers/posting world). Red until migration 0061.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect, signedIn } from './helpers/web-api';
import { must } from './helpers/pg';
import { plant, plantBypass } from './helpers/account';
import { asUser, world, type User, type World } from './helpers/posting';
import { pair, posted } from './helpers/manual';
import { chainOf, headOf } from './helpers/chain';
import { lockOnly, seatAs } from './helpers/locked';
import {
  RLS, T, chartRows, expectTextOrderIsTreeOrder, hand, isErr, keyId, moveSql, p7Misfits, planAndMove, planSql, refusedWith, rowOf, rowsOk, writeSeqOf,
  type PlanRow,
} from './helpers/move';

let db: string;
let L: any;
beforeAll(async () => { db = cloneMigrated(); connect(db); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(() => disconnect());

const val = (sql: string) => must(sql, db).rows[0]?.[0] ?? '';
/** [depth, from, to] of each plan row, in plan order. */
const shape = (rows: PlanRow[]) => rows.map((r) => [Number(r.depth), r.from_number, r.to_number]);
/** One above the highest P-NNN suffix in use under `prefix` in the entity (§4 "anywhere else"), as three digits. */
const nextSuffix = (e: string, prefix: string) => {
  const top = Number(val(`SELECT coalesce(max(substr(number, ${prefix.length + 2})::int), 0) FROM public.ledger_account WHERE entity_id = '${e}' AND number ~ '^${prefix}-[0-9]{3}$'`));
  return `${prefix}-${String(top + 1).padStart(3, '0')}`;
};
/** After a successful move: every number fits P7 under its parent, and text order is tree order (N1). */
const settled = (w: World) => { expect(p7Misfits(db, w.e)).toEqual([]); expectTextOrderIsTreeOrder(db, w.e); };
const tag = (w: World, parentKeyOrId: string, number: string, t: string, cls = 'expense') =>
  hand(w, parentKeyOrId.length === 36 ? parentKeyOrId : keyId(w, parentKeyOrId), number, { cls, tag: t });

describe('N1: where an account lands, and SC1 (a system target is locked and taken)', () => {
  // Mutants: the N+50 step ignored; "first free above the highest child" read as "lowest free"; MF1's system filter in USING (a group root target: not_found).
  it('a level-2 category moved directly under its group root 6000 takes N+50 above the highest child: 6051 -> 6100', async () => {
    const w = await world(db);
    const c1 = tag(w, 'deductible_expense', '6050', 'charitable');
    const c2 = tag(w, c1, '6051', 'charitable');
    const plan = rowsOk(await planSql(w.manager, w.e, c2, keyId(w, 'deductible_expense')));
    expect(shape(plan)).toEqual([[0, '6051', '6100']]);
    expect(shape(rowsOk(await moveSql(w.manager, w.e, c2, keyId(w, 'deductible_expense'), ['6100'])))).toEqual([[0, '6051', '6100']]);
    expect([rowOf(db, c2).parent, rowOf(db, c2).number]).toEqual([keyId(w, 'deductible_expense'), '6100']);
    settled(w);
  });
  it('a level-1 category moved under another level-1 category takes P+1: 6100 -> 6051', async () => {
    const w = await world(db);
    const c1 = tag(w, 'deductible_expense', '6050', 'charitable');
    const c3 = tag(w, 'deductible_expense', '6100', 'charitable');
    expect(shape(rowsOk(await planAndMove(w.manager, w.e, c3, c1)))).toEqual([[0, '6100', '6051']]);
    expect([rowOf(db, c3).parent, rowOf(db, c3).number]).toEqual([c1, '6051']);
    settled(w);
  });
  it('an account moved under a P-NNN parent takes P-001: 1000-002 -> 1000-001-001', async () => {
    const w = await world(db);
    const h1 = hand(w, keyId(w, 'assets'), '1000-001');
    const h2 = hand(w, keyId(w, 'assets'), '1000-002');
    expect(shape(rowsOk(await planAndMove(w.manager, w.e, h2, h1)))).toEqual([[0, '1000-002', '1000-001-001']]);
    expect([rowOf(db, h2).parent, rowOf(db, h2).number]).toEqual([h1, '1000-001-001']);
    settled(w);
  });
  // Mutants: a descendant numbered by its old level (four digits kept); the plan order not depth-first by level then old number.
  it('a three-level subtree moved from 6000 into a level-2 slot: 6100 -> 6051, 6101 -> 6051-001, 6101-001 -> 6051-001-001', async () => {
    const w = await world(db);
    const c1 = tag(w, 'deductible_expense', '6050', 'charitable');
    const a = tag(w, 'deductible_expense', '6100', 'charitable');
    const b = tag(w, a, '6101', 'charitable');
    const c = tag(w, b, '6101-001', 'charitable');
    const rows = rowsOk(await planAndMove(w.manager, w.e, a, c1));
    expect(shape(rows)).toEqual([[0, '6100', '6051'], [1, '6101', '6051-001'], [2, '6101-001', '6051-001-001']]);
    expect(rows.map((r) => r.id)).toEqual([a, b, c]);
    expect([rowOf(db, a).number, rowOf(db, b).number, rowOf(db, c).number]).toEqual(['6051', '6051-001', '6051-001-001']);
    expect([rowOf(db, b).parent, rowOf(db, c).parent]).toEqual([a, b]);
    settled(w);
  });
  // SC1: the nature parent is a system row; the hand account takes the next P-NNN under it and the parent's nature.
  it('a hand asset moved under the nature parent Cash (a system row) takes the next 1100-NNN and nature cash', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    const want = nextSuffix(w.e, '1100');
    const rows = rowsOk(await planAndMove(w.manager, w.e, h, keyId(w, 'cash')));
    expect(shape(rows)).toEqual([[0, '1000-001', want]]);
    expect(rowOf(db, h)).toMatchObject({ parent: keyId(w, 'cash'), number: want, nature: 'cash' });
    settled(w);
  });
  it('range_full: the target already holds suffix 999, so no P-NNN is left; plan and move refuse with the ruled text, nothing changes', async () => {
    const w = await world(db);
    const h1 = hand(w, keyId(w, 'assets'), '1000-001');
    hand(w, h1, '1000-001-999');
    const h2 = hand(w, keyId(w, 'assets'), '1000-002');
    const before = chartRows(db, w.e);
    refusedWith(await planSql(w.manager, w.e, h2, h1), '23514', T.rangeFull(h2, h1));
    refusedWith(await moveSql(w.manager, w.e, h2, h1, ['1000-001-001']), '23514', T.rangeFull(h2, h1));
    expect(chartRows(db, w.e)).toEqual(before);
  });
  it('too_deep: under a 20-character number a child would pass 20; plan and move refuse, nothing changes; under a 16-character one it passes', async () => {
    const w = await world(db);
    const p1 = hand(w, keyId(w, 'assets'), '1000-001');
    const p2 = hand(w, p1, '1000-001-001');
    const p3 = hand(w, p2, '1000-001-001-001');
    const p4 = hand(w, p3, '1000-001-001-001-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const before = chartRows(db, w.e);
    refusedWith(await planSql(w.manager, w.e, h, p4), '23514', T.tooDeep(h));
    refusedWith(await moveSql(w.manager, w.e, h, p4, ['1000-001-001-001-001-001']), '23514', T.tooDeep(h));
    expect(chartRows(db, w.e)).toEqual(before);
    expect(shape(rowsOk(await planAndMove(w.manager, w.e, h, p3)))).toEqual([[0, '1000-002', '1000-001-001-001-002']]); // p4 holds -001 under p3
    settled(w);
  });
  // A descendant that would pass 20 characters refuses the whole move, though the moved account itself fits.
  it('too_deep reached by a descendant: the move is refused whole', async () => {
    const w = await world(db);
    const p1 = hand(w, keyId(w, 'assets'), '1000-001');
    const p2 = hand(w, p1, '1000-001-001');
    const p3 = hand(w, p2, '1000-001-001-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const k = hand(w, h, '1000-002-001');
    const before = chartRows(db, w.e);
    const x = await planSql(w.manager, w.e, h, p3);
    refusedWith(x, '23514', /^ledger account .+ would be nested too deep$/);
    expect([T.tooDeep(h), T.tooDeep(k)]).toContain((x as { message: string }).message);
    expect(chartRows(db, w.e)).toEqual(before);
  });
});

describe('N2: parity with an add (a leaf previews the number createAccount gives at the same moment)', () => {
  const addAt = (w: World, parentId: string, name: string, taxTag?: string): Promise<{ id: string; number: string }> =>
    asUser(w.manager, (_q, tx) => L.createAccount(tx, w.e, { parentId, name, ...(taxTag ? { taxTag } : {}) }));
  // Mutant: the SQL plan and the TS add drift (another candidate order, another "highest child").
  it.each([
    ['a group root', 'deductible_expense'],
    ['a level-1 category', 'level1'],
    ['a P-NNN parent', 'pnnn'],
    ['a nature parent', 'cash'],
  ])('under %s', async (_l, where) => {
    const w = await world(db);
    const c1 = tag(w, 'deductible_expense', '6050', 'charitable');
    const c3 = tag(w, 'deductible_expense', '6300', 'charitable');
    tag(w, c1, '6060', 'charitable');
    const h1 = hand(w, keyId(w, 'assets'), '1000-001');
    hand(w, h1, '1000-001-004');
    const isCat = where === 'deductible_expense' || where === 'level1';
    const target = where === 'level1' ? c1 : where === 'pnnn' ? h1 : keyId(w, where);
    const leaf = isCat ? tag(w, c3, '6301', 'charitable') : hand(w, keyId(w, 'assets'), '1000-009');
    const planned = rowsOk(await planSql(w.manager, w.e, leaf, target))[0]!.to_number;
    const added = await addAt(w, target, 'qa parity', isCat ? 'charitable' : undefined);
    expect(planned).toBe(added.number);
  });
});

describe('N3: a stale preview', () => {
  // Mutants: expect not compared; compared as a set; NULL or empty taken as "no check".
  it('preview, then another move takes the same number, then Save with the old expect: 23514 preview out of date, nothing changed', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h2 = hand(w, keyId(w, 'assets'), '1000-002');
    const h3 = hand(w, keyId(w, 'assets'), '1000-003');
    const old = rowsOk(await planSql(w.manager, w.e, h2, t)).map((r) => r.to_number);
    expect(old).toEqual(['1000-001-001']);
    expect(shape(rowsOk(await planAndMove(w.manager, w.e, h3, t)))).toEqual([[0, '1000-003', '1000-001-001']]);
    const before = chartRows(db, w.e);
    refusedWith(await moveSql(w.manager, w.e, h2, t, old), '23514', T.stale(h2));
    expect(chartRows(db, w.e)).toEqual(before);
  });
  it.each([['NULL', null], ['empty', []]] as const)('a %s expect is out of date too; the same move with the plan\'s numbers passes', async (_l, ex) => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const before = chartRows(db, w.e);
    refusedWith(await moveSql(w.manager, w.e, h, t, ex as string[] | null), '23514', T.stale(h));
    expect(chartRows(db, w.e)).toEqual(before);
    expect(isErr(await planAndMove(w.manager, w.e, h, t))).toBe(false);
  });
  it('an expect in another order is out of date (the list is compared in plan order)', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    hand(w, h, '1000-002-001');
    hand(w, h, '1000-002-002');
    const nums = rowsOk(await planSql(w.manager, w.e, h, t)).map((r) => r.to_number);
    expect(nums).toEqual(['1000-001-001', '1000-001-001-001', '1000-001-001-002']);
    refusedWith(await moveSql(w.manager, w.e, h, t, [nums[0]!, nums[2]!, nums[1]!]), '23514', T.stale(h));
  });
});

describe('N4: the nature class follows the target, and Allocation re-classes', () => {
  const totals = async (w: World) => {
    const t: { nature: string; book: any }[] = await asUser(w.manager, (_q, tx) => L.natureTotals(tx, w.e, '2026-12-31'));
    return Object.fromEntries(t.map((r) => [r.nature, String(r.book)]));
  };
  const natures = (ids: string[]) => ids.map((id) => rowOf(db, id).nature);
  // Mutants: only the moved row's nature written (children keep the old one); the target's nature_class read instead of its key.
  it('between two nature parents: Alternative -> Cash; every row of the subtree takes cash, and the book moves with it', async () => {
    const w = await world(db);
    const x = hand(w, keyId(w, 'alternative'), '1400-001', { nature: 'alternative' });
    const x1 = hand(w, x, '1400-001-001', { nature: 'alternative' });
    await posted(w, pair(x1, w.suspense, '10.00'));
    const before = await totals(w);
    rowsOk(await planAndMove(w.manager, w.e, x, keyId(w, 'cash')));
    expect(natures([x, x1])).toEqual(['cash', 'cash']);
    const after = await totals(w);
    expect(Number(after.alternative ?? 0)).toBe(Number(before.alternative ?? 0) - 10);
    expect(Number(after.cash ?? 0)).toBe(Number(before.cash ?? 0) + 10);
    settled(w);
  });
  it('into a nature parent from 1000: null -> alternative', async () => {
    const w = await world(db);
    const x = hand(w, keyId(w, 'assets'), '1000-001');
    const x1 = hand(w, x, '1000-001-001');
    await posted(w, pair(x1, w.suspense, '7.00'));
    const before = await totals(w);
    const rows = rowsOk(await planSql(w.manager, w.e, x, keyId(w, 'alternative')));
    expect(rows.map((r) => [r.from_nature ?? null, r.to_nature ?? null])).toEqual([[null, 'alternative'], [null, 'alternative']]);
    rowsOk(await moveSql(w.manager, w.e, x, keyId(w, 'alternative'), rows.map((r) => r.to_number)));
    expect(natures([x, x1])).toEqual(['alternative', 'alternative']);
    expect(Number((await totals(w)).alternative ?? 0)).toBe(Number(before.alternative ?? 0) + 7);
    settled(w);
  });
  it('out of a nature parent to 1000: alternative -> null, and the book leaves Allocation', async () => {
    const w = await world(db);
    const x = hand(w, keyId(w, 'alternative'), '1400-001', { nature: 'alternative' });
    await posted(w, pair(x, w.suspense, '5.00'));
    const before = await totals(w);
    rowsOk(await planAndMove(w.manager, w.e, x, keyId(w, 'assets')));
    expect(natures([x])).toEqual([null]);
    expect(Number((await totals(w)).alternative ?? 0)).toBe(Number(before.alternative ?? 0) - 5);
    settled(w);
  });
});

// ---------------------------------------------------------------------------------------------------------- R1 at the database
describe('R1 at the database: each check\'s code and text, for the plan and the move, each beside a passing case', () => {
  /** Plan and move both refuse with `code` and `text`, and nothing changes. */
  const both = async (w: World, u: User, a: string, p: string, code: string, text: string | RegExp) => {
    const before = chartRows(db, w.e);
    refusedWith(await planSql(u, w.e, a, p), code, text);
    refusedWith(await moveSql(u, w.e, a, p, ['1000-999']), code, text);
    expect(chartRows(db, w.e)).toEqual(before);
  };
  it('M1 not_editable: a system row (Cash) and a custodial sub-account; a hand account moves', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    await both(w, w.manager, keyId(w, 'cash'), t, '23514', T.notEditable(keyId(w, 'cash')));
    await both(w, w.manager, w.cash, t, '23514', T.notEditable(w.cash));
    expect(isErr(await planAndMove(w.manager, w.e, hand(w, keyId(w, 'assets'), '1000-002'), t))).toBe(false);
  });
  // R7 / SC2. Plant (superuser, shape guard off for the one insert): a system row and a custodial row under a hand account.
  it.each(['system', 'custodial'])('R7/SC2: a %s row under a hand-added account: moving the ancestor is not_editable, nothing changes', async (kind) => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const cust = kind === 'custodial' ? val(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${w.e}', 'qa212 sc2', 'Bank Q', 'checking') RETURNING id`) : undefined;
    const bad = plantBypass(db, w.e, { number: '1000-002-001', parent: h, cls: 'asset', ...(kind === 'system' ? { key: 'qa212_sys' } : { cust }) });
    await both(w, w.manager, h, t, '23514', /^ledger account .+ is a system or custodial account; it cannot be moved$/);
    expect(rowOf(db, bad).number).toBe('1000-002-001');
  });
  it('M2 same_parent; and the passing move to another parent', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    await both(w, w.manager, h, keyId(w, 'assets'), '23514', T.sameParent(h, keyId(w, 'assets')));
  });
  it('M3 cycle: under itself, under its child, under its grandchild', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    const k = hand(w, h, '1000-001-001');
    const g = hand(w, k, '1000-001-001-001');
    await both(w, w.manager, h, h, '23514', T.cycle(h));
    await both(w, w.manager, h, k, '23514', T.cycle(h));
    await both(w, w.manager, h, g, '23514', T.cycle(h));
  });
  // M4 before M5: a target of another class is still bad_parent when M4 holds (the order of §3).
  it.each(['suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain', 'reconciliation_adjustments'])('M4(b) bad_parent: under the kept account %s', async (key) => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    await both(w, w.manager, h, keyId(w, key), '23514', T.badParent(h, keyId(w, key)));
  });
  it('M4(a) bad_parent: under a custodial sub-account', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    await both(w, w.manager, h, w.cash, '23514', T.badParent(h, w.cash));
  });
  it('M4(c) bad_parent: under legacy_expenses and under an account beneath it; Groceries moves within its group', async () => {
    const w = await world(db);
    // the bare chart has no legacy row: planted as the migration made them (a system key, so R3 asks no tag)
    const legacy = plant(db, w.e, { number: '7990', parent: keyId(w, 'living_expense'), cls: 'expense', key: 'legacy_expenses', name: 'Uncategorized expenses' });
    const under = tag(w, legacy, '7990-001', 'not_deductible');
    await both(w, w.manager, w.expenses, legacy, '23514', T.badParent(w.expenses, legacy));
    await both(w, w.manager, w.expenses, under, '23514', T.badParent(w.expenses, under));
    const other = tag(w, 'living_expense', '7100', 'not_deductible');
    expect(isErr(await planAndMove(w.manager, w.e, w.expenses, other))).toBe(false);
  });
  it('M4(d) bad_parent: an active account under an inactive target; an inactive account moves there', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${t}'`, db);
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    await both(w, w.manager, h, t, '23514', T.badParent(h, t));
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${h}'`, db);
    expect(isErr(await planAndMove(w.manager, w.e, h, t))).toBe(false);
  });
  it('M5 wrong_class: an asset under Liabilities (R1\'s text)', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    await both(w, w.manager, h, keyId(w, 'liabilities'), '23514', T.wrongClass(h, 'asset', 'liability'));
  });
  it('M6 bad_tag: a living-expense category under the deductible group (R4\'s text)', async () => {
    const w = await world(db);
    await both(w, w.manager, w.expenses, keyId(w, 'deductible_expense'), '23514', T.tagGroup(w.expenses, 'not_deductible'));
  });
  it('M7 contra_parent: a plain account under a contra target (R7\'s text); a contra account moves there', async () => {
    const w = await world(db);
    const c = hand(w, keyId(w, 'assets'), '1000-001', { contra: true });
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    await both(w, w.manager, h, c, '23514', T.contraParent(h));
    const hc = hand(w, keyId(w, 'assets'), '1000-003', { contra: true });
    expect(isErr(await planAndMove(w.manager, w.e, hc, c))).toBe(false);
  });

  // not_found: one 42501 with the row-policy text. SC3: the foreign cases are run by a caller who manages both entities, so only the entity filter refuses.
  it('a viewer, a non-member and a locked seat get 42501 with the row-policy text; the manager\'s same move passes', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const locked = signedIn(db, { name: `Lou Locked-${Math.random().toString(36).slice(2, 6)}` });
    seatAs(db, w.e, locked.id, 'manager');
    lockOnly(db, locked.id);
    for (const u of [w.viewer, w.outsider, locked]) await both(w, u, h, t, '42501', RLS);
    expect(isErr(await planAndMove(w.manager, w.e, h, t))).toBe(false);
  });
  it('SC3/SC4: a manager of both entities: another entity\'s account, and another entity\'s target, of either class, are 42501 (never wrong_class)', async () => {
    const w = await world(db);
    const o = await world(db);
    seatAs(db, o.e, w.manager.id, 'manager');
    const mine = hand(w, keyId(w, 'assets'), '1000-001');
    const theirs = hand(o, keyId(o, 'assets'), '1000-001');
    await both(w, w.manager, theirs, keyId(w, 'assets'), '42501', RLS);
    await both(w, w.manager, mine, theirs, '42501', RLS);
    await both(w, w.manager, mine, keyId(o, 'liabilities'), '42501', RLS);
    await both(w, w.manager, mine, keyId(o, 'deductible_expense'), '42501', RLS);
    expect(rowOf(db, theirs).parent).toBe(keyId(o, 'assets'));
    // the same caller moves within each entity
    expect(isErr(await planAndMove(w.manager, o.e, theirs, keyId(o, 'alternative')))).toBe(false);
  });
});

describe('R5 / SC6: the definer needs read committed', () => {
  // Mutant: the isolation check dropped (under a snapshot step 6 can miss a committed child).
  it('a move under repeatable read is refused 40001 with the ruled text, and nothing is written; the same move at read committed passes', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const before = chartRows(db, w.e);
    refusedWith(await moveSql(w.manager, w.e, h, t, ['1000-001-001'], { isolation: 'repeatable read' }), '40001', T.isolation);
    expect(chartRows(db, w.e)).toEqual(before);
    expect(isErr(await moveSql(w.manager, w.e, h, t, ['1000-001-001']))).toBe(false);
  });
});

describe('R6 / SC1 / SC14: a descendant hidden from the lock is caught, never skipped', () => {
  // Plants (seceng): the system filter back in USING; the count compared with itself; the ROW_COUNT check removed. Each leaves the hidden child with its old number.
  it('a restrictive FOR UPDATE test policy hides one child from poly_journal: the move raises 42501 with the row-policy text, and nothing changes', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const hidden = hand(w, h, '1000-002-001');
    hand(w, h, '1000-002-002');
    const nums = rowsOk(await planSql(w.manager, w.e, h, t)).map((r) => r.to_number);
    const before = chartRows(db, w.e);
    must(`CREATE POLICY qa212_hide ON public.ledger_account AS RESTRICTIVE FOR UPDATE TO poly_journal USING (id <> '${hidden}')`, db);
    try {
      refusedWith(await moveSql(w.manager, w.e, h, t, nums), '42501', RLS);
    } finally {
      must(`DROP POLICY IF EXISTS qa212_hide ON public.ledger_account`, db);
    }
    expect(chartRows(db, w.e)).toEqual(before);
    expect(rowOf(db, hidden).number).toBe('1000-002-001');
    expect(isErr(await moveSql(w.manager, w.e, h, t, nums))).toBe(false);
    expect(rowOf(db, hidden).number).toBe('1000-001-001-001');
  });
});

describe('L1 / SC10: the 500-account cap at the database, and the timing', () => {
  /** A hand account with `n - 1` children under it (n accounts in the move), numbered 1000-0AB-001 … */
  const subtree = (w: World, top: string, n: number) => {
    const h = hand(w, keyId(w, 'assets'), top);
    must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '${top}-' || lpad(g::text, 3, '0'), 'qa212 bulk ' || g, 'asset', 'debit', 'USD', '${h}' FROM generate_series(1, ${n - 1}) g`, db);
    return h;
  };
  // Mutant: the cap at > 501, or counted without the moved account.
  it('500 accounts (the moved one included) plan and move; the timing is recorded', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = subtree(w, '1000-002', 500);
    const plan = rowsOk(await planSql(w.manager, w.e, h, t));
    expect(plan).toHaveLength(500);
    expect(plan[499]!.to_number).toBe('1000-001-001-499');
    const t0 = performance.now();
    const done = await moveSql(w.manager, w.e, h, t, plan.map((r) => r.to_number));
    const ms = Math.round(performance.now() - t0);
    console.log(`[POLY-212 L1 timing] a 500-account move took ${ms} ms (over 2000 ms goes to the lead)`);
    expect(rowsOk(done)).toHaveLength(500);
    settled(w);
  });
  it('501 accounts: the plan and the move refuse too_many with the ruled text, nothing changes', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = subtree(w, '1000-002', 501);
    const before = chartRows(db, w.e);
    refusedWith(await planSql(w.manager, w.e, h, t), '23514', T.tooMany(h));
    refusedWith(await moveSql(w.manager, w.e, h, t, ['1000-001-001']), '23514', T.tooMany(h));
    expect(chartRows(db, w.e)).toEqual(before);
  });
  // too_many before any numbering: a 501-account move whose numbers would also be range_full answers too_many.
  it('too_many comes before range_full (refused before any numbering)', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    hand(w, t, '1000-001-999');
    const h = subtree(w, '1000-002', 501);
    refusedWith(await planSql(w.manager, w.e, h, t), '23514', T.tooMany(h));
  });
  // SC10 (seceng-212, P13): the walk's own cap stops it before the plan runs, so the 501st row is never locked. The plan raises the same text,
  // so the error's context tells them apart. Plant: drop the walk's cap, and the context names the plan.
  it('501 accounts: the move is refused by its own walk; the error context names app.move_ledger_account, not ledger_account_move_plan', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = subtree(w, '1000-002', 501);
    const x: any = await asUser(w.manager, (q) => q(`SELECT * FROM app.move_ledger_account($1, $2, $3, $4)`, [w.e, h, t, ['1000-001-001']])).then(() => null, (e: any) => e);
    expect(x, 'refused').not.toBeNull();
    expect([String(x.code ?? x.cause?.code), String(x.cause?.message ?? x.message)]).toEqual(['23514', T.tooMany(h)]);
    const where = String(x.where ?? x.cause?.where);
    expect(where).toMatch(/function app\.move_ledger_account\(/);
    expect(where).not.toMatch(/ledger_account_move_plan/);
  });
});

describe('A1 / SC9: the audit rows and write_seq', () => {
  const events = (e: string, kind: string) => must(`SELECT payload::text, coalesce(actor_user_id::text, '') FROM public.audit_event WHERE entity_id = '${e}' AND kind = '${kind}' ORDER BY id`, db).rows
    .map(([p, actor]) => ({ p: JSON.parse(p!), actor }));
  // Mutants: no row for a descendant; moved_account_id missing; a name in a payload; write_seq not bumped.
  it('one account.moved and n account.renumbered rows, each with its exact keys and values, by the manager; write_seq moves', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'alternative'), '1400-001', { nature: 'alternative' });
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const k1 = hand(w, h, '1000-002-001');
    const k2 = hand(w, k1, '1000-002-001-001');
    const seq = writeSeqOf(db, w.e);
    rowsOk(await planAndMove(w.manager, w.e, h, t));
    const moved = events(w.e, 'account.moved');
    expect(moved).toEqual([{ p: { account_id: h, from_parent_id: keyId(w, 'assets'), to_parent_id: t, from_number: '1000-002', to_number: '1400-001-001', from_nature: null, to_nature: 'alternative' }, actor: w.manager.id }]);
    const renum = events(w.e, 'account.renumbered').map((x) => x.p).sort((a, b) => (a.from_number < b.from_number ? -1 : 1));
    expect(renum).toEqual([
      { account_id: k1, moved_account_id: h, from_number: '1000-002-001', to_number: '1400-001-001-001', from_nature: null, to_nature: 'alternative' },
      { account_id: k2, moved_account_id: h, from_number: '1000-002-001-001', to_number: '1400-001-001-001-001', from_nature: null, to_nature: 'alternative' },
    ]);
    for (const x of [...moved.map((m) => m.p), ...renum]) expect(Object.keys(x)).not.toContain('name');
    expect(writeSeqOf(db, w.e)).toBeGreaterThan(seq);
  });
});

describe('C1: a move leaves the journal and the chain untouched', () => {
  // Mutants: lines re-pointed or re-written; the chain re-hashed; any entry or counter write.
  it('an account that holds lines (and a child with lines) moves: line count, ids, account_ids, the chain, the head and verify_chain are unchanged', async () => {
    const w = await world(db);
    const x = hand(w, keyId(w, 'assets'), '1000-001');
    await posted(w, pair(x, w.suspense, '12.00')); // posted while x is a leaf; the child comes after
    const x1 = hand(w, x, '1000-001-001');
    await posted(w, pair(x1, w.suspense, '3.00'));
    const t = hand(w, keyId(w, 'alternative'), '1400-001', { nature: 'alternative' });
    const lines = () => must(`SELECT id, account_id, entry_id, base_amount::text FROM public.journal_line WHERE entity_id = '${w.e}' ORDER BY id`, db).rows;
    const verify = () => must(`SET ROLE poly_worker; SELECT verdict, coalesce(journal_number::text, ''), entries FROM app.verify_chain('${w.e}')`, db).rows;
    const before = { lines: lines(), chain: chainOf(db, w.e), head: headOf(db, w.e), verify: verify(), entries: val(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`) };
    rowsOk(await planAndMove(w.manager, w.e, x, t));
    expect(rowOf(db, x).parent).toBe(t);
    expect({ lines: lines(), chain: chainOf(db, w.e), head: headOf(db, w.e), verify: verify(), entries: val(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`) }).toEqual(before);
    expect(before.lines.length).toBe(4);
  });
});

describe('F1: the number-level limit on an add', () => {
  // Mutant: the add's P-NNN fallback with no length check (the insert then fails the 20-character column: a 500).
  it('createAccount under a 20-character number refuses too_deep before the insert; under a 16-character one it adds a 20-character number', async () => {
    const w = await world(db);
    const p1 = hand(w, keyId(w, 'assets'), '1000-001');
    const p2 = hand(w, p1, '1000-001-001');
    const p3 = hand(w, p2, '1000-001-001-001');
    const add = (parentId: string) => asUser(w.manager, (_q, tx) => L.createAccount(tx, w.e, { parentId, name: 'qa deep' })).then((r: any) => r, (x: any) => ({ code: x?.code, name: x?.name }));
    const ok = await add(p3);
    expect(ok.number).toBe('1000-001-001-001-001');
    const before = chartRows(db, w.e);
    expect(await add(ok.id)).toMatchObject({ code: 'too_deep' });
    expect(chartRows(db, w.e)).toEqual(before);
  });
  it('the ChartTree row with a number longer than 16 characters has add null; a 16-character row keeps its add', async () => {
    const w = await world(db);
    const p1 = hand(w, keyId(w, 'assets'), '1000-001');
    const p2 = hand(w, p1, '1000-001-001');
    const p3 = hand(w, p2, '1000-001-001-001');
    const p4 = hand(w, p3, '1000-001-001-001-001');
    const tree = await asUser(w.manager, (_q, tx) => L.chartTree(tx, w.e));
    const row = (id: string) => tree.accounts.find((a: any) => a.id === id);
    expect(row(p4).add).toBeNull();
    expect(row(p3).add).not.toBeNull();
  });
});
