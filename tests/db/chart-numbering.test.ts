// POLY-65f row 4: the numbering rule of ruling Addendum 2 (replaces §2's group bullets), §10.3, S25's product side. Every entity is a
// bare Trust (base template only), so no template row is in the way. Categories go through the product path (createCategory, which now calls createAccount); the
// superuser only plants (a hole, a near-full range) or reads. Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, fail, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { createCategory } from './helpers/chart-product';

let f: LedgerFx;
beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

const TAG = 'charitable'; // valid under deductible_expense
const make = (e: string, parentId: string, name: string) => f.tenant(ID.owner, (tx) => createCategory(tx, e, { parentId, name, taxTag: TAG }));
const numberOfId = (id: string) => must(`SELECT number FROM public.ledger_account WHERE id = '${id}'`, f.db).rows[0]![0]!;
const del = (id: string) => must(`ALTER TABLE public.ledger_account DISABLE TRIGGER USER; DELETE FROM public.ledger_account WHERE id = '${id}'; ALTER TABLE public.ledger_account ENABLE TRIGGER USER;`, f.db);
async function group(): Promise<{ e: string; root: string; base: number }> {
  const e = await entityOfType(f, ID.owner, 'trust');
  return { e, root: acct(f.db, e, 'deductible_expense').id, base: Number(acct(f.db, e, 'deductible_expense').number) };
}

describe('level 1: a category directly under a group root N000 (multiples of 50, N050 to N950)', () => {
  // Mutants: step of ten (the old rule); starting at N000 or N010; a constant range instead of the root's own number.
  it('takes N050, N100, N150 in order, the range coming from the root (6000), and 19 clean numbers fit', async () => {
    const { e, root, base } = await group();
    const got: string[] = [];
    for (let i = 0; i < 19; i++) got.push((await make(e, root, `L1 ${i}`)).number);
    expect(got.slice(0, 3)).toEqual([`${base + 50}`, `${base + 100}`, `${base + 150}`]);
    expect(got.at(-1)).toBe(`${base + 950}`);
    expect(new Set(got).size).toBe(19);
  }, 120_000);
  // Mutant: the next number taken from the count of children rather than the highest (a hole would repeat a number).
  it('takes the next multiple of 50 above the HIGHEST existing level-1 number, not the first hole', async () => {
    const { e, root, base } = await group();
    const a = await make(e, root, 'a'); const b = await make(e, root, 'b'); await make(e, root, 'c');
    del(a.id);
    expect(b.number).toBe(`${base + 100}`);
    expect((await make(e, root, 'd')).number).toBe(`${base + 200}`);
  });
  // Mutant: wrapping to the first hole is skipped (the create fails or takes a suffix while a clean number is free).
  it('past N950 it takes the lowest free multiple of 50', async () => {
    const { e, root, base } = await group();
    const made = [];
    for (let i = 0; i < 19; i++) made.push(await make(e, root, `w${i}`));
    del(made[3]!.id); // N200 free
    del(made[0]!.id); // N050 free
    expect((await make(e, root, 'wrap')).number).toBe(`${base + 50}`);
    expect((await make(e, root, 'wrap2')).number).toBe(`${base + 200}`);
  }, 120_000);
  // Mutant: the suffix form chosen too early, or range_full instead of the suffix at level 1.
  it('with all 19 taken the next is N000-001, then N000-002', async () => {
    const { e, root, base } = await group();
    for (let i = 0; i < 19; i++) await make(e, root, `f${i}`);
    expect((await make(e, root, 'full1')).number).toBe(`${base}-001`);
    expect((await make(e, root, 'full2')).number).toBe(`${base}-002`);
  }, 120_000);
  // Mutant: the seeded 4100 and 4200 counted as outside the 50-step ("fit" per Addendum 2): a new Income category goes above them.
  it('under Income (4000) the seeded 4100 and 4200 are level 1: the first new category is 4250', async () => {
    const e = await entityOfType(f, ID.owner, 'trust');
    const inc = acct(f.db, e, 'income');
    const x = await f.tenant(ID.owner, (tx) => createCategory(tx, e, { parentId: inc.id, name: 'Wages', taxTag: 'ordinary_income' }));
    expect(x.number).toBe('4250');
  });
  // Mutant (ruling "7990 ... is ignored"): a level-1 row that is not a multiple of 50 pushes the next number up to 8000 or breaks it.
  it('a level-1 row that is not a multiple of 50 (7990) is ignored by the next-number rule', async () => {
    const e = await entityOfType(f, ID.owner, 'trust');
    const g = acct(f.db, e, 'living_expense');
    must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, system_key)
      VALUES ('${e}', '7990', 'Uncategorized expenses', 'expense', 'debit', 'USD', '${g.id}', 'legacy_expenses')`, f.db);
    const x = await f.tenant(ID.owner, (tx) => createCategory(tx, e, { parentId: g.id, name: 'Rent', taxTag: 'not_deductible' }));
    expect(x.number).toBe('7050');
  });
});

describe('level 2: a child of a level-1 category P takes P+1 to P+49', () => {
  // Mutants: the 5-step of the template applied to run-time children; P-001 form used at level 2; the range starting at P+0.
  it('the first child is P+1, the next P+2, and 49 fit', async () => {
    const { e, root } = await group();
    const p = await make(e, root, 'parent');
    const P = Number(p.number);
    const got: string[] = [];
    for (let i = 0; i < 49; i++) got.push((await make(e, p.id, `c${i}`)).number);
    expect(got[0]).toBe(`${P + 1}`);
    expect(got[1]).toBe(`${P + 2}`);
    expect(got.at(-1)).toBe(`${P + 49}`);
    expect(new Set(got).size).toBe(49);
  }, 120_000);
  // Mutant: the highest rule replaced by the first hole (repeat) or the wrap skipped.
  it('past P+49 it takes the lowest free; with none free it takes P-001', async () => {
    const { e, root } = await group();
    const p = await make(e, root, 'parent');
    const P = Number(p.number);
    const kids = [];
    for (let i = 0; i < 49; i++) kids.push(await make(e, p.id, `c${i}`));
    del(kids[4]!.id); // P+5 free
    expect((await make(e, p.id, 'hole')).number).toBe(`${P + 5}`);
    expect((await make(e, p.id, 'full')).number).toBe(`${p.number}-001`);
  }, 120_000);
});

describe('level 3 and below, and non-group parents: P-NNN only', () => {
  // Mutant: a level-3 category numbered by the level-2 rule (P+1 would collide with a level-2 sibling or leave the block).
  it('a child of a level-2 category is P-001, then P-002', async () => {
    const { e, root } = await group();
    const p = await make(e, root, 'p');
    const c = await make(e, p.id, 'c');
    expect((await make(e, c.id, 'g1')).number).toBe(`${c.number}-001`);
    expect((await make(e, c.id, 'g2')).number).toBe(`${c.number}-002`);
  });
  // Mutants: a fourth suffix digit (breaks text order); the error not reported as range_full; the refusal after a partial write.
  it('past P-999 the create is refused range_full and writes nothing; the passing case is P-999 itself', async () => {
    const { e, root } = await group();
    const p = await make(e, root, 'p');
    const c = await make(e, p.id, 'c');
    must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
      VALUES ('${e}', '${c.number}-998', 'near', 'expense', 'debit', 'USD', '${c.id}', '${TAG}')`, f.db);
    expect((await make(e, c.id, 'last')).number).toBe(`${c.number}-999`);
    const count = () => Number(must(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`, f.db).rows[0]![0]);
    const before = count();
    const x = await fail(make(e, c.id, 'over'));
    expect(x.code).toBe('range_full');
    expect(count()).toBe(before);
  });
  // The same refusal on the group suffix form N000-999.
  it('past N000-999 under a group with all 19 taken is range_full too', async () => {
    const { e, root, base } = await group();
    for (let i = 0; i < 19; i++) await make(e, root, `g${i}`);
    must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
      VALUES ('${e}', '${base}-998', 'near', 'expense', 'debit', 'USD', '${root}', '${TAG}')`, f.db);
    expect((await make(e, root, 'last')).number).toBe(`${base}-999`);
    expect((await fail(make(e, root, 'over'))).code).toBe('range_full');
  }, 120_000);
});

describe('concurrency and text order', () => {
  // Mutant: no parent lock, so two writers read the same highest number: one gets 23505 instead of waiting (ruling §2 last bullet).
  it('two concurrent creates under one parent both succeed with different numbers', async () => {
    const { e, root } = await group();
    const [a, b] = await Promise.all([
      f.tenantFresh(ID.owner, (tx) => createCategory(tx, e, { parentId: root, name: 'race a', taxTag: TAG })),
      f.tenantFresh(ID.owner, (tx) => createCategory(tx, e, { parentId: root, name: 'race b', taxTag: TAG })),
    ]);
    expect(a.number).not.toBe(b.number);
    expect([a.number, b.number].sort()).toEqual([`${acct(f.db, e, 'deductible_expense').number.slice(0, 1)}050`, `${acct(f.db, e, 'deductible_expense').number.slice(0, 1)}100`]);
  });
  // Mutant: any number placed under one parent that sorts inside another parent's block (Addendum 2's invariant), checked over a tree.
  it('text order equals tree order over a generated tree (full level 1, full level 2, suffix children)', async () => {
    const { e, root } = await group();
    const parents = [];
    for (let i = 0; i < 19; i++) parents.push(await make(e, root, `p${i}`));
    for (const [i, p] of parents.entries()) {
      const kids = i === 0 ? 49 : 3;
      for (let k = 0; k < kids; k++) await make(e, p.id, `k${i}-${k}`);
    }
    await make(e, root, 'suffix-top'); // N000-001
    const first = await make(e, parents[0]!.id, 'over-49'); // P-001 (range full under parents[0])
    expect(first.number).toBe(`${parents[0]!.number}-001`);
    await make(e, first.id, 'deep'); // P-001-001
    // depth-first walk by parent_id, siblings by number as text; the list must equal the whole group sorted as text (C collation)
    const rows = must(`SELECT id, coalesce(parent_id::text,''), number FROM public.ledger_account WHERE entity_id = '${e}' AND (id = '${root}' OR tax_tag IS NOT NULL)`, f.db).rows as string[][];
    const kidsOf = new Map<string, string[][]>();
    for (const r of rows) kidsOf.set(r[1]!, [...(kidsOf.get(r[1]!) ?? []), r]);
    const walk: string[] = [];
    const go = (id: string) => { for (const r of (kidsOf.get(id) ?? []).sort((a, b) => (a[2]! < b[2]! ? -1 : 1))) { walk.push(r[2]!); go(r[0]!); } };
    walk.push(acct(f.db, e, 'deductible_expense').number);
    go(root);
    const sorted = [...walk].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(walk).toEqual(sorted);
    expect(new Set(walk).size).toBe(walk.length);
  }, 300_000);
});
