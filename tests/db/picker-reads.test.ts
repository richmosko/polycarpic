// POLY-262 K11 and §3 (ruling.md @ fdeb90acd; seam.md): the picker tree is built from ids, so the two account-list reads gain `parentId`, and
// Review and Post gains `accountParents` (pickerParents): the in-between parents of the postable rows, which are never chosen. The rows come from
// the same entity's tree under the same role and RLS, behind the same manager gate; the postable set and its predicate do not change.
// World: two bare trusts A and B in one database (helpers/posting world), each with a hand-added cash account under 1100 Cash, a card liability
// under 2100 Credit cards, and a tagged parent category (7450) with a child. Titles end [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { asUser, rowsOf, world, type World } from './helpers/posting';
import { acct } from './helpers/chart';
import { plant } from './helpers/account';

let db: string;
let A: World;
let B: World;
let L: any;
let P: any;
type Planted = { hand: string; card: string; misc: string; misc1: string; cash: string; cards: string };
let a: Planted;
let b: Planted;

function seedChart(w: World): Planted {
  const cash = acct(db, w.e, 'cash').id;
  const cards = acct(db, w.e, 'credit_cards').id;
  const liv = acct(db, w.e, 'living_expense').id;
  const hand = plant(db, w.e, { number: '1100-009', parent: cash, cls: 'asset', nature: 'cash', name: 'Cash on hand' });
  const card = plant(db, w.e, { number: '2100-005', parent: cards, cls: 'liability', name: 'Store card' });
  const misc = plant(db, w.e, { number: '7450', parent: liv, tag: 'not_deductible', name: 'Misc.' });
  const misc1 = plant(db, w.e, { number: '7451', parent: misc, tag: 'not_deductible', name: 'Gifts given' });
  return { hand, card, misc, misc1, cash, cards };
}

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  A = await world(db);
  B = await world(db);
  a = seedChart(A);
  b = seedChart(B);
  L = await import('../../packages/ledger/src/index.ts');
  P = await import('../../packages/posting/src/index.ts');
}, 180_000);
afterAll(() => disconnect());

/** Every account id of an entity, and its stored parent. */
const stored = (e: string): Map<string, string | null> => new Map(rowsOf(db, `SELECT id, coalesce(parent_id::text, '') FROM public.ledger_account WHERE entity_id = '${e}'`).map(([id, p]) => [id!, p || null]));
/** The postable predicate, as reads.ts states it at fdeb90acd: the oracle for "the id set does not change". */
const oracle = (e: string): Set<string> => new Set(rowsOf(db, `
  WITH RECURSIVE tree AS (
    SELECT a.id, a.class, a.custodial_account_id, a.tax_tag, a.system_key, a.inactive_at, 0 AS depth
      FROM public.ledger_account a WHERE a.entity_id = '${e}'
       AND ((a.parent_id IS NULL AND a.system_key IS DISTINCT FROM 'expenses')
         OR a.parent_id IN (SELECT x.id FROM public.ledger_account x WHERE x.entity_id = '${e}' AND x.system_key = 'expenses' AND x.parent_id IS NULL))
    UNION ALL
    SELECT c.id, c.class, c.custodial_account_id, c.tax_tag, c.system_key, c.inactive_at, tree.depth + 1
      FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id WHERE c.entity_id = '${e}')
  SELECT id FROM tree WHERE custodial_account_id IS NULL AND depth > 0 AND inactive_at IS NULL
    AND ((class IN ('income', 'expense') AND system_key IS NULL AND tax_tag IS NOT NULL)
      OR (class IN ('asset', 'liability', 'equity') AND (system_key IS NULL OR system_key = 'suspense')))`).map(([id]) => id!));
/** The tree's tops: the roots other than Expenses, and the three groups under it (depth 0 in the read's tree). */
const tops = (e: string): Set<string> => new Set(rowsOf(db, `
  SELECT a.id FROM public.ledger_account a WHERE a.entity_id = '${e}'
     AND ((a.parent_id IS NULL AND a.system_key IS DISTINCT FROM 'expenses')
       OR a.parent_id IN (SELECT x.id FROM public.ledger_account x WHERE x.entity_id = '${e}' AND x.system_key = 'expenses' AND x.parent_id IS NULL))`).map(([id]) => id!));
/** The in-between parents a tree of the postable rows needs: every ancestor of a postable row below the tops that is not itself postable. */
function neededParents(e: string): Set<string> {
  const parent = stored(e);
  const ok = oracle(e);
  const top = tops(e);
  const out = new Set<string>();
  for (const id of ok) for (let p = parent.get(id) ?? null; p !== null && !top.has(p); p = parent.get(p) ?? null) if (!ok.has(p)) out.add(p);
  return out;
}
const ids = (rows: readonly { id: string }[]) => new Set(rows.map((r) => r.id));
const sorted = (s: Iterable<string>) => [...s].sort();

describe('postableAccounts and entryAccounts carry parentId (§3)', () => {
  it('every postableAccounts row carries its stored parent_id  [red if: parentId is missing or read from another column]', async () => {
    const got = (await asUser(A.manager, (_q, tx) => L.postableAccounts(tx, A.e))) as { id: string; parentId: string | null }[];
    const parent = stored(A.e);
    expect(got.length).toBeGreaterThan(3);
    for (const r of got) expect(r.parentId, r.id).toBe(parent.get(r.id));
  });
  it('the postable id set is the predicate’s, unchanged: no parent row joins it (K11)  [red if: parent rows are merged into accounts]', async () => {
    const got = ids((await asUser(A.manager, (_q, tx) => L.postableAccounts(tx, A.e))) as { id: string }[]);
    expect(sorted(got)).toEqual(sorted(oracle(A.e)));
    expect(got.has(a.cash)).toBe(false);
    expect(got.has(a.cards)).toBe(false);
    expect([got.has(a.misc), got.has(a.misc1), got.has(a.hand), got.has(a.card)]).toEqual([true, true, true, true]);
  });
  it('every entryAccounts row carries its stored parent_id, and its row set is A’s alone  [red if: parentId is missing, or B’s rows appear]', async () => {
    const got = (await asUser(A.manager, (_q, tx) => L.entryAccounts(tx, A.e))) as { id: string; parentId: string | null }[];
    const parent = stored(A.e);
    expect(got.length).toBeGreaterThan(3);
    for (const r of got) {
      expect(parent.has(r.id), `${r.id} is A's`).toBe(true);
      expect(r.parentId, r.id).toBe(parent.get(r.id));
    }
  });
});

describe('pickerParents: the parents a picker tree needs, and nothing more (K11)', () => {
  it('is exported from @poly/ledger and gives exactly the non-postable ancestors of postable rows below the tops  [red if: it is missing, gives a top, or a postable row]', async () => {
    expect(typeof L.pickerParents).toBe('function');
    const got = (await asUser(A.manager, (_q, tx) => L.pickerParents(tx, A.e))) as { id: string }[];
    expect(sorted(ids(got))).toEqual(sorted(neededParents(A.e)));
    expect(ids(got).has(a.cash)).toBe(true);
    expect(ids(got).has(a.cards)).toBe(true);
    expect(ids(got).has(a.misc)).toBe(false);
    for (const t of tops(A.e)) expect(ids(got).has(t), `top ${t}`).toBe(false);
    expect(got.filter((r) => r.id === a.cash)).toHaveLength(1);
  });
  it('each row has its stored parent, its number and name, its group and its depth  [red if: a field is missing or not the stored one]', async () => {
    const got = (await asUser(A.manager, (_q, tx) => L.pickerParents(tx, A.e))) as Record<string, unknown>[];
    const cash = got.find((r) => r.id === a.cash)!;
    const assets = acct(db, A.e, 'assets');
    expect(cash).toEqual({ id: a.cash, parentId: assets.id, number: '1100', name: acct(db, A.e, 'cash').name, groupNumber: assets.number, groupName: assets.name, depth: 1 });
  });
  it('holds no account of another entity, read by a member of both  [red if: the CTE loses entity_id at either level]', async () => {
    rowsOf(db, `INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${B.e}', '${A.manager.id}', 'manager') RETURNING 1`);
    const fromA = ids((await asUser(A.manager, (_q, tx) => L.pickerParents(tx, A.e))) as { id: string }[]);
    const bIds = new Set(stored(B.e).keys());
    expect([...fromA].filter((id) => bIds.has(id))).toEqual([]);
    expect(fromA.has(b.cash)).toBe(false);
    const accountsA = ids((await asUser(A.manager, (_q, tx) => L.postableAccounts(tx, A.e))) as { id: string }[]);
    expect([...accountsA].filter((id) => bIds.has(id))).toEqual([]);
    const entryA = ids((await asUser(A.manager, (_q, tx) => L.entryAccounts(tx, A.e))) as { id: string }[]);
    expect([...entryA].filter((id) => bIds.has(id))).toEqual([]);
  });
});

describe('Review and Post: accountParents behind the manager gate (K11)', () => {
  it('a manager gets accounts = postableAccounts and accountParents = pickerParents  [red if: accountParents is missing or merged]', async () => {
    const list = await asUser(A.manager, (_q, tx) => P.reviewList(tx, A.e));
    expect(sorted(ids(list.accounts))).toEqual(sorted(oracle(A.e)));
    expect(Array.isArray(list.accountParents)).toBe(true);
    expect(sorted(ids(list.accountParents))).toEqual(sorted(neededParents(A.e)));
    const overlap = [...ids(list.accounts)].filter((id) => ids(list.accountParents).has(id));
    expect(overlap).toEqual([]);
  });
  it('a viewer gets [] for both lists  [red if: accountParents bypasses the manager gate]', async () => {
    const list = await asUser(A.viewer, (_q, tx) => P.reviewList(tx, A.e));
    expect(list.accounts).toEqual([]);
    expect(list.accountParents).toEqual([]);
  });
  it('a manager of B reading A gets [] for both lists  [red if: another entity’s rows reach the list]', async () => {
    const list = await asUser(B.manager, (_q, tx) => P.reviewList(tx, A.e)).catch((e: unknown) => ({ refused: String(e) }));
    if ('refused' in list) return expect(list.refused).toMatch(/./);
    expect(list.accounts).toEqual([]);
    expect(list.accountParents).toEqual([]);
  });
});
