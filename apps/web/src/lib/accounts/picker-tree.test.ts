// POLY-262 K2 to K6 (ruling.md @ fdeb90acd, design.md layout B; seam.md): the account picker as a tree built from ids. POLY-240 (indent),
// POLY-241 (every level opens, a choosable parent, the chosen row on open), POLY-260 (one look for the five top levels). Pure; the markup is in
// category-picker.ssr.test.ts and tests/e2e/picker-tree.spec.ts. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import * as P from './picker';
import { EXPENSES_CAP, flatPath, EXPENSES_KEY, PICKER_STEP, pickerIndent, pickerTree, searchItems, showsNumber, startOpenKeys, treeArrow, visibleLines, type PickerGroup, type PickerNode, type TreeRow } from './picker';

const G = {
  assets: { number: '1000', name: 'Assets' },
  liab: { number: '2000', name: 'Liabilities' },
  equity: { number: '3000', name: 'Equity' },
  income: { number: '4000', name: 'Income' },
  inv: { number: '5010', name: 'Investment expenses', cap: EXPENSES_CAP },
  ded: { number: '6000', name: 'Deductible expenses', cap: EXPENSES_CAP },
  liv: { number: '7000', name: 'Non-deductible expenses', cap: EXPENSES_CAP },
} satisfies Record<string, PickerGroup>;
const r = (id: string, parentId: string | null, number: string, name: string, group: PickerGroup): TreeRow => ({ id, parentId, number, name, group });

// The offered items, as a server read gives them: a row directly under a root or a group names that row's id, which is not among the rows.
const ITEMS: TreeRow[] = [
  r('boat', 'root-assets', '1000-001', 'Sailboat', G.assets),
  r('hand', 'cash', '1100-009', 'Cash on hand', G.assets),
  r('tin', 'cash', '1100-010', 'Coin jar', G.assets),
  r('loan', 'root-liab', '2000-001', 'Boat loan', G.liab),
  r('draw', 'root-eq', '3000-001', 'Owner draws', G.equity),
  r('int', 'root-inc', '4400', 'Interest', G.income),
  r('fid', 'grp-inv', '5200', 'Fiduciary fees', G.inv),
  r('tr', 'fid', '5205', 'Trustee fees', G.inv),
  r('gift', 'grp-ded', '6050', 'Charitable donations', G.ded),
  r('ins', 'home', '7410', 'Homeowners or renters insurance', G.liv),
  r('rep1', 'home', '7420', 'Repairs', G.liv),
  r('rep2', 'home', '7430', 'Repairs', G.liv),
  r('misc', 'home', '7450', 'Misc.', G.liv),
  r('misc1', 'misc', '7451', 'Gifts given', G.liv),
  r('misc2', 'misc', '7452', 'Utilities, other', G.liv),
  r('sep', 'home', '7460', 'Garden › Pool', G.liv),
  r('sep1', 'sep', '7461', 'Pool chemicals', G.liv),
  r('elec', 'bills', '7510', 'Electric utility', G.liv),
];
// The in-between parent rows the read gives (accountParents): not offered, so never chosen.
const PARENTS: TreeRow[] = [r('cash', 'root-assets', '1100', 'Cash and cash equivalents', G.assets), r('home', 'grp-liv', '7400', 'Home', G.liv), r('bills', 'grp-liv', '7500', 'Bills & Utilities', G.liv)];

const tree = () => pickerTree(ITEMS, PARENTS);
const walk = <T,>(ns: readonly PickerNode<T>[]): PickerNode<T>[] => ns.flatMap((n) => [n, ...walk(n.children)]);
const find = (key: string) => walk(tree()).filter((n) => n.key === key);
const one = (key: string) => {
  const got = find(key);
  expect(got, key).toHaveLength(1);
  return got[0]!;
};
const kids = (key: string) => one(key).children.map((c) => c.key);
const one2 = <T,>(t: readonly PickerNode<T>[], key: string) => walk(t).filter((n) => n.key === key)[0]!;

describe('the tree from ids (K3)', () => {
  it('five top levels, each a node that cannot be chosen, in number order; Expenses holds the three expense groups  [red if: a top level is drawn another way, or the groups are top levels]', () => {
    const t = tree();
    expect(t.map((n) => [n.key, n.name, n.item])).toEqual([
      ['g1000', 'Assets', null],
      ['g2000', 'Liabilities', null],
      ['g3000', 'Equity', null],
      ['g4000', 'Income', null],
      [EXPENSES_KEY, EXPENSES_CAP, null],
    ]);
    expect(kids(EXPENSES_KEY)).toEqual(['g5010', 'g6000', 'g7000']);
  });
  it('a row whose parent is not among the rows sits under its group; children sit under their parentId, in number order  [red if: the tree is built from path names, or a level is flattened]', () => {
    expect(kids('g1000')).toEqual(['boat', 'cash']);
    expect(kids('cash')).toEqual(['hand', 'tin']);
    expect(kids('g7000')).toEqual(['home', 'bills']);
    expect(kids('home')).toEqual(['ins', 'rep1', 'rep2', 'misc', 'sep']);
    expect(kids('fid')).toEqual(['tr']);
  });
  it('1100 Cash and cash equivalents appears once and cannot be chosen, though two offered rows sit under it  [red if: a parent repeats per child, or a parent not offered can be chosen]', () => {
    expect(one('cash').item).toBeNull();
    expect(one('home').item).toBeNull();
  });
  it('two items with the same name under one parent both list  [red if: nodes are keyed by name or path]', () => {
    const reps = one('home').children.filter((c) => c.name === 'Repairs');
    expect(reps.map((c) => c.key)).toEqual(['rep1', 'rep2']);
  });
  it('a name holding " › " nests by its id, not by its text  [red if: the tree splits names on the path separator]', () => {
    expect(one('sep').name).toBe('Garden › Pool');
    expect(kids('sep')).toEqual(['sep1']);
    expect(walk(tree()).some((n) => n.name === 'Garden' || n.name === 'Pool')).toBe(false);
  });
  it('an offered item with offered children (7450 Misc.) is a parent that can be chosen  [red if: a parent that takes postings loses its choice]', () => {
    const misc = one('misc');
    expect(misc.item?.id).toBe('misc');
    expect(misc.children.map((c) => c.key)).toEqual(['misc1', 'misc2']);
  });
  it('a count is the offered items under a node, itself excluded  [red if: parents not offered are counted, or a node counts itself]', () => {
    expect(one('g1000').count).toBe(3);
    expect(one('cash').count).toBe(2);
    expect(one('home').count).toBe(8);
    expect(one('misc').count).toBe(2);
    expect(one('g7000').count).toBe(9);
    expect(one(EXPENSES_KEY).count).toBe(12);
    expect(one('ins').count).toBe(0);
  });
  it('a parent given both as an item and as a parent row is one node, and it can be chosen  [red if: it doubles, or the parent row wins]', () => {
    const t = pickerTree(ITEMS, [...PARENTS, r('misc', 'home', '7450', 'Misc.', G.liv)]);
    const m = walk(t).filter((n) => n.key === 'misc');
    expect(m).toHaveLength(1);
    expect(m[0]!.item?.id).toBe('misc');
  });
  it('a group row that is itself offered (Move: "The group itself") is the group node and can be chosen  [red if: the group draws twice]', () => {
    const t = pickerTree([...ITEMS, r('grp-liv', null, '7000', 'Non-deductible expenses', G.liv)], PARENTS);
    const g = walk(t).filter((n) => n.number === '7000');
    expect(g).toHaveLength(1);
    expect(g[0]!.item?.id).toBe('grp-liv');
  });
});

describe('the open list (K4)', () => {
  it('nothing open: the five top levels only, each level 0, a closed parent  [red if: a top level starts open, or draws as a caption or a Show line]', () => {
    const lines = visibleLines(tree(), new Set());
    expect(lines.map((l) => [l.key, l.level, l.parent, l.open, l.choosable])).toEqual([
      ['g1000', 0, true, false, false],
      ['g2000', 0, true, false, false],
      ['g3000', 0, true, false, false],
      ['g4000', 0, true, false, false],
      [EXPENSES_KEY, 0, true, false, false],
    ]);
  });
  it('an open node shows its children one level deeper; a closed one hides them, at every depth  [red if: only the top levels open]', () => {
    const lines = visibleLines(tree(), new Set([EXPENSES_KEY, 'g7000', 'home', 'misc']));
    const at = (k: string) => lines.find((l) => l.key === k);
    expect([at('g7000')?.level, at('home')?.level, at('misc')?.level, at('misc1')?.level]).toEqual([1, 2, 3, 4]);
    expect(at('misc')).toMatchObject({ parent: true, open: true, choosable: true });
    expect(at('ins')).toMatchObject({ parent: false, choosable: true });
    expect(at('sep1')).toBeUndefined();
    expect(at('elec')).toBeUndefined();
    expect(lines.map((l) => l.key).slice(0, 7)).toEqual(['g1000', 'g2000', 'g3000', 'g4000', EXPENSES_KEY, 'g5010', 'g6000']);
  });
  it('a value at depth 3 opens exactly its ancestors  [red if: the chosen row is hidden on open, or other branches open]', () => {
    expect([...startOpenKeys(tree(), 'ins', null)].sort()).toEqual([EXPENSES_KEY, 'g7000', 'home'].sort());
    const lines = visibleLines(tree(), startOpenKeys(tree(), 'ins', null));
    expect(lines.some((l) => l.key === 'ins')).toBe(true);
  });
  it('a value that is a parent opens its ancestors, not itself', () => {
    expect([...startOpenKeys(tree(), 'misc', null)].sort()).toEqual([EXPENSES_KEY, 'g7000', 'home'].sort());
  });
  it('nothing chosen: Move opens on startGroup (and the top level above it); otherwise nothing is open  [red if: startGroup is ignored]', () => {
    expect([...startOpenKeys(tree(), null, '7000')].sort()).toEqual([EXPENSES_KEY, 'g7000'].sort());
    expect([...startOpenKeys(tree(), null, '2000')]).toEqual(['g2000']);
    expect(startOpenKeys(tree(), null, null).size).toBe(0);
    expect(startOpenKeys(tree(), 'gone', null).size).toBe(0);
  });
});

// Lead ruling 2026-12-20: the five top levels are always drawn. One with nothing to choose opens to one muted line that is not a row to choose;
// a lower parent with nothing to choose under it is not drawn at all.
describe('a top level with nothing to choose (lead ruling)', () => {
  const noLiab = ITEMS.filter((i) => i.group.number !== '2000');
  const parentsPlus = [...PARENTS, r('empty', 'grp-liv', '7600', 'Travel', G.liv)];
  const t = () => pickerTree(noLiab, parentsPlus);
  it('still draws all five top levels, the empty one with count 0 and nothing to choose  [red if: a top level without accounts disappears]', () => {
    expect(t().map((n) => [n.key, n.name, n.count, n.item])).toEqual([
      ['g1000', 'Assets', 3, null],
      ['g2000', 'Liabilities', 0, null],
      ['g3000', 'Equity', 1, null],
      ['g4000', 'Income', 1, null],
      [EXPENSES_KEY, EXPENSES_CAP, 12, null],
    ]);
    expect(one2(t(), 'g2000').children).toEqual([]);
  });
  it('opened, it shows one muted line that is not choosable and is not a parent; closed, none  [red if: the empty line can be chosen, or the top level opens to nothing]', () => {
    const lines = visibleLines(t(), new Set(['g2000']));
    const at = lines.findIndex((l) => l.key === 'g2000');
    const empty = lines[at + 1]!;
    expect(empty).toMatchObject({ key: 'g2000:empty', level: 1, parent: false, open: false, choosable: false, empty: true });
    expect(lines.filter((l) => l.empty)).toHaveLength(1);
    expect(lines.filter((l) => l.choosable).map((l) => l.key)).not.toContain('g2000:empty');
    expect(visibleLines(t(), new Set()).some((l) => l.empty)).toBe(false);
  });
  it('a lower parent with nothing to choose under it is not drawn  [red if: 7600 Travel shows with no accounts]', () => {
    expect(walk(t()).some((n) => n.key === 'empty')).toBe(false);
  });
});

describe('Right and Left on the tree (K6)', () => {
  const open = new Set([EXPENSES_KEY, 'g7000', 'home']);
  const lines = () => visibleLines(tree(), open);
  it('Right on a closed parent opens it and keeps the row; again moves to its first child  [red if: Right does nothing below the top levels]', () => {
    const a = treeArrow(lines(), open, 'misc', 'right');
    expect([a.open.has('misc'), a.active]).toEqual([true, 'misc']);
    const b = treeArrow(visibleLines(tree(), a.open), a.open, 'misc', 'right');
    expect(b.active).toBe('misc1');
  });
  it('Right on a leaf changes nothing', () => {
    const a = treeArrow(lines(), open, 'ins', 'right');
    expect([[...a.open].sort(), a.active]).toEqual([[...open].sort(), 'ins']);
  });
  it('Left on an open parent closes it; on a child moves to its parent; on a closed top level stays  [red if: Left closes the whole list or jumps to the top]', () => {
    expect(treeArrow(lines(), open, 'home', 'left').open.has('home')).toBe(false);
    expect(treeArrow(lines(), open, 'ins', 'left').active).toBe('home');
    const top = treeArrow(lines(), open, 'g1000', 'left');
    expect([top.active, top.open.has('g1000')]).toEqual(['g1000', false]);
  });
  it('the arrows never change the open set they were given (a new Set comes back)', () => {
    const before = [...open];
    treeArrow(lines(), open, 'misc', 'right');
    treeArrow(lines(), open, 'home', 'left');
    expect([...open]).toEqual(before);
  });
});

describe('search (K5)', () => {
  it('typed text gives one flat list of matches in number order  [red if: a search keeps the tree, or reorders]', () => {
    expect(searchItems(ITEMS, 'util').map((i) => i.number)).toEqual(['7452', '7510']);
    expect(searchItems(ITEMS, 'repairs').map((i) => i.id)).toEqual(['rep1', 'rep2']);
    expect(searchItems(ITEMS, 'yacht')).toEqual([]);
  });
  it('a match on the number alone shows the number; a name match does not (layout B)  [red if: every row shows its number, or a number match hides it]', () => {
    const ins = ITEMS.find((i) => i.id === 'ins')!;
    expect(searchItems(ITEMS, '74').map((i) => i.number)).toEqual(['7410', '7420', '7430', '7450', '7451', '7452', '7460', '7461']);
    expect(showsNumber(ins, '74')).toBe(true);
    expect(showsNumber(ins, 'home')).toBe(false);
    expect(showsNumber(ins, 'insurance')).toBe(false);
  });
  it('a match’s path runs from its group by name, with no number (layout B; account-picker.html #search)  [red if: the path starts "7000 Non-deductible expenses"]', () => {
    expect(flatPath({ id: 'ins', number: '7410', name: 'Homeowners or renters insurance', group: G.liv, depth: 1, trail: 'Home' })).toBe('Non-deductible expenses › Home');
    expect(flatPath({ id: 'x', number: '7100', name: 'Rent', group: G.liv, depth: 0, trail: '' })).toBe('Non-deductible expenses');
  });
});

describe('one indent step (K2)', () => {
  it('24px a level, 16px at 760px and below; a top level has none  [red if: the step differs from the drawing, or depth indents in rem]', () => {
    expect(PICKER_STEP).toEqual({ wide: 24, phone: 16 });
    expect([0, 1, 2, 4].map((l) => [pickerIndent(l, PICKER_STEP.wide), pickerIndent(l, PICKER_STEP.phone)])).toEqual([[0, 0], [24, 16], [48, 32], [96, 64]]);
  });
  it('the three line kinds of the old list are gone from the module (K4)  [red if: the balance-sheet line or the grouped entries survive]', () => {
    for (const gone of ['isBalanceGroup', 'entries', 'startOpen']) expect(Object.keys(P), gone).not.toContain(gone);
  });
});
