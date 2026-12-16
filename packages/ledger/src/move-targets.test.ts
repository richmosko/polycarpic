// POLY-212 T1 (ruling §6, Addendum 2): moveTargets, pure, no database. Each of the ten reasons alone; the first that applies wins, pinned pair by
// adjacent pair along MOVE_REASONS (with each reason shown alone, adjacent pairs fix the whole order); every row but the account is offered or
// left exactly once, in tree order; the exceptions (an inactive mover, a contra mover, a system or custodial same-named child). The server's
// agreement on a sample is tests/db/account-move-routes.test.ts > T1 (each row offered previews 200, each left row answers its reason's code).
import { describe, expect, it } from 'vitest';
import { MOVE_REASONS, moveTargets, type ChartRow, type ChartTree, type MoveReason } from './chart-types.ts';

const row = (o: Partial<ChartRow> & { id: string }): ChartRow =>
  ({ number: o.id, name: o.id, parentId: null, depth: 0, class: 'asset', group: null, taxTag: null, natureClass: null, custodial: null, inactive: false,
    contra: false, canMove: true, systemKey: null, ...o }) as ChartRow;
const tree = (accounts: ChartRow[]): ChartTree => ({ accounts, tags: [], canEdit: true }) as unknown as ChartTree;
const CUST = { id: 'c', name: 'Card', institution: 'Bank', accountType: 'credit_card', numberLast4: null };

/** A small chart: root A (asset), the mover M under A, a free target T under A. Extra rows go after. */
const base = (m: Partial<ChartRow> = {}, extra: ChartRow[] = []) => {
  const rows = [row({ id: 'A', systemKey: 'assets', canMove: false }), row({ id: 'M', parentId: 'A', depth: 1, ...m }), row({ id: 'T', parentId: 'A', depth: 1 }), ...extra];
  return moveTargets(tree(rows), 'M');
};
const reasonOf = (t: ReturnType<typeof moveTargets>, id: string): MoveReason | 'offered' | undefined =>
  t.offered.includes(id) ? 'offered' : t.left.find((x) => x.id === id)?.reason;

describe('MOVE_REASONS', () => {
  it('is the ruling\'s ten, in its order', () => {
    expect([...MOVE_REASONS]).toEqual(['same_parent', 'cycle', 'custodial', 'kept', 'legacy', 'inactive', 'wrong_class', 'bad_tag', 'contra_parent', 'duplicate']);
  });
});

describe('each reason alone', () => {
  // Mutants: a reason missing (its row offered); a reason's test widened (the free target T left out).
  const cases: [MoveReason, Partial<ChartRow>, ChartRow[]][] = [
    ['same_parent', {}, []], // X is A itself, below
    ['cycle', {}, [row({ id: 'X', parentId: 'M', depth: 2 })]],
    ['custodial', {}, [row({ id: 'X', parentId: 'A', depth: 1, custodial: CUST, canMove: false })]],
    ['kept', {}, [row({ id: 'X', parentId: 'A', depth: 1, systemKey: 'cash_in_transit', canMove: false })]],
    ['legacy', { class: 'expense', group: 'living_expense' }, [
      row({ id: 'L', class: 'expense', group: 'living_expense', systemKey: 'legacy_expenses', canMove: false }),
      row({ id: 'X', parentId: 'L', depth: 1, class: 'expense', group: 'living_expense' })]],
    ['inactive', {}, [row({ id: 'X', parentId: 'A', depth: 1, inactive: true })]],
    ['wrong_class', {}, [row({ id: 'X', class: 'liability', systemKey: 'liabilities', canMove: false })]],
    ['bad_tag', { class: 'expense', group: 'living_expense' }, [row({ id: 'X', class: 'expense', group: 'deductible_expense' })]],
    ['contra_parent', {}, [row({ id: 'X', parentId: 'A', depth: 1, contra: true })]],
    ['duplicate', { name: 'Boat' }, [row({ id: 'X', parentId: 'A', depth: 1 }), row({ id: 'Y', parentId: 'X', depth: 2, name: 'bOAT' })]],
  ];
  it.each(cases)('%s', (reason, m, extra) => {
    const t = base(m, extra);
    expect(reasonOf(t, reason === 'same_parent' ? 'A' : 'X')).toBe(reason);
    if (reason !== 'legacy' && reason !== 'bad_tag') expect(reasonOf(t, 'T')).toBe('offered');
  });
  it('kept is exactly the six keys the system posts to; another system key (a group root) is offered', () => {
    for (const k of ['suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain', 'reconciliation_adjustments']) {
      expect(reasonOf(base({}, [row({ id: 'X', systemKey: k, canMove: false })]), 'X'), k).toBe('kept');
    }
    expect(reasonOf(base({}, [row({ id: 'X', systemKey: 'cash', canMove: false })]), 'X')).toBe('offered');
  });
  it('legacy reaches through ancestors: a row two below legacy_expenses, and legacy_expenses itself', () => {
    const t = base({ class: 'expense', group: 'living_expense' }, [
      row({ id: 'L', class: 'expense', group: 'living_expense', systemKey: 'legacy_expenses', canMove: false }),
      row({ id: 'X', parentId: 'L', depth: 1, class: 'expense', group: 'living_expense' }),
      row({ id: 'Z', parentId: 'X', depth: 2, class: 'expense', group: 'living_expense' })]);
    expect([reasonOf(t, 'L'), reasonOf(t, 'Z')]).toEqual(['legacy', 'legacy']);
  });
});

describe('the first reason that applies wins, pair by adjacent pair', () => {
  // Mutant: two reasons swapped in the chain (the later one reported).
  const pairs: [MoveReason, MoveReason, () => ReturnType<typeof moveTargets>][] = [
    // M's parent X sits under M as well (a loop no real chart holds; the walk is bounded).
    ['same_parent', 'cycle', () => moveTargets(tree([row({ id: 'M', parentId: 'X', depth: 1 }), row({ id: 'X', parentId: 'M', depth: 2 })]), 'M')],
    ['cycle', 'custodial', () => base({}, [row({ id: 'X', parentId: 'M', depth: 2, custodial: CUST })])],
    ['custodial', 'kept', () => base({}, [row({ id: 'X', parentId: 'A', depth: 1, custodial: CUST, systemKey: 'suspense' })])],
    ['kept', 'legacy', () => base({}, [row({ id: 'L', systemKey: 'legacy_expenses' }), row({ id: 'X', parentId: 'L', depth: 1, systemKey: 'suspense' })])],
    ['legacy', 'inactive', () => base({}, [row({ id: 'L', systemKey: 'legacy_expenses' }), row({ id: 'X', parentId: 'L', depth: 1, inactive: true })])],
    ['inactive', 'wrong_class', () => base({}, [row({ id: 'X', class: 'liability', inactive: true })])],
    ['wrong_class', 'bad_tag', () => base({ class: 'expense', group: 'living_expense' }, [row({ id: 'X', class: 'income', group: 'income' })])],
    ['bad_tag', 'contra_parent', () => base({ class: 'expense', group: 'living_expense' }, [row({ id: 'X', class: 'expense', group: 'deductible_expense', contra: true })])],
    ['contra_parent', 'duplicate', () => base({ name: 'Boat' }, [row({ id: 'X', parentId: 'A', depth: 1, contra: true }), row({ id: 'Y', parentId: 'X', depth: 2, name: 'boat', contra: true })])],
  ];
  it.each(pairs)('%s before %s', (first, _second, t) => {
    expect(reasonOf(t(), 'X')).toBe(first);
  });
  it('the pairs walk MOVE_REASONS end to end', () => {
    expect(pairs.map((p) => p[0])).toEqual(MOVE_REASONS.slice(0, -1));
    expect(pairs.map((p) => p[1])).toEqual(MOVE_REASONS.slice(1));
  });
});

describe('the exceptions', () => {
  // Mutants: inactive refused for an inactive mover; contra_parent refused for a contra mover; a system or custodial same-named child counted.
  it('an inactive mover may go under an inactive row', () => {
    expect(reasonOf(base({ inactive: true }, [row({ id: 'X', parentId: 'A', depth: 1, inactive: true })]), 'X')).toBe('offered');
  });
  it('a contra mover may go under a contra row', () => {
    expect(reasonOf(base({ contra: true }, [row({ id: 'X', parentId: 'A', depth: 1, contra: true })]), 'X')).toBe('offered');
  });
  it('a same-named child that is a system row or a custodial row is no duplicate', () => {
    const t = base({ name: 'Boat' }, [
      row({ id: 'X', parentId: 'A', depth: 1 }), row({ id: 'Y', parentId: 'X', depth: 2, name: 'Boat', systemKey: 'boat_key' }),
      row({ id: 'W', parentId: 'A', depth: 1 }), row({ id: 'V', parentId: 'W', depth: 2, name: 'Boat', custodial: CUST })]);
    expect([reasonOf(t, 'X'), reasonOf(t, 'W')]).toEqual(['offered', 'offered']);
  });
  it('a category of the same group is offered (no bad_tag)', () => {
    expect(reasonOf(base({ class: 'expense', group: 'living_expense' }, [row({ id: 'X', class: 'expense', group: 'living_expense' })]), 'X')).toBe('offered');
  });
});

describe('the partition', () => {
  // Mutants: the account itself listed; a row in both lists or in neither; tree order lost.
  it('every row but the account is offered or left exactly once, each list in tree order', () => {
    const rows = [
      row({ id: 'A', systemKey: 'assets', canMove: false }), row({ id: 'M', parentId: 'A', depth: 1, name: 'Boat' }), row({ id: 'K', parentId: 'M', depth: 2 }),
      row({ id: 'T', parentId: 'A', depth: 1 }), row({ id: 'S', parentId: 'A', depth: 1, systemKey: 'suspense', canMove: false }),
      row({ id: 'I', parentId: 'A', depth: 1, inactive: true }), row({ id: 'U', parentId: 'A', depth: 1 }), row({ id: 'R', class: 'liability', systemKey: 'liabilities', canMove: false }),
    ];
    const t = moveTargets(tree(rows), 'M');
    const order = rows.map((r) => r.id);
    const ids = [...t.offered, ...t.left.map((x) => x.id)];
    expect(ids.slice().sort()).toEqual(order.filter((x) => x !== 'M').sort());
    expect(new Set(ids).size).toBe(ids.length);
    expect(t.offered).toEqual(order.filter((x) => t.offered.includes(x)));
    expect(t.left.map((x) => x.id)).toEqual(order.filter((x) => t.left.some((y) => y.id === x)));
    expect(t.offered).toEqual(['T', 'U']);
    expect(t.left).toEqual([{ id: 'A', reason: 'same_parent' }, { id: 'K', reason: 'cycle' }, { id: 'S', reason: 'kept' }, { id: 'I', reason: 'inactive' }, { id: 'R', reason: 'wrong_class' }]);
  });
  it('an account that cannot move (canMove false, a viewer\'s tree) and an unknown id give both lists empty', () => {
    expect(base({ canMove: false })).toEqual({ offered: [], left: [] });
    expect(moveTargets(tree([row({ id: 'A' })]), 'nope')).toEqual({ offered: [], left: [] });
  });
});
