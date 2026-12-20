// POLY-243 K9 (ruling.md): the reads follow the five-root shape. Every path starts at one of the four other roots or at an expense group, never
// at "Expenses ›"; the group number and name come from the group; the Expenses total is the roll-up of its three groups. A Person made through
// createEntity as poly_app (the person template's categories), at head. Titles end [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, seedAccounts, type LedgerFx } from './helpers/ledger';
import { acct } from './helpers/chart';
import { createAs } from './helpers/chart-templates';

let f: LedgerFx;
let L: any;
const O = ID.owner;
const GROUP_NAME = { investment_expense: 'Investment expenses', deductible_expense: 'Deductible expenses', living_expense: 'Non-deductible expenses' } as const;
type G = keyof typeof GROUP_NAME;
let e = '';
let cat: Record<G, { id: string; name: string }>;
let entryId = '';
let today = '';

/** A tagged category directly under the group, the lowest number. */
const firstUnder = (g: G) => {
  const [id, name] = must(`SELECT a.id, a.name FROM public.ledger_account a JOIN public.ledger_account p ON p.id = a.parent_id
    WHERE a.entity_id = '${e}' AND p.system_key = '${g}' AND a.tax_tag IS NOT NULL ORDER BY a.number COLLATE "C" LIMIT 1`, f.db).rows[0]!;
  return { id: id!, name: name! };
};
/** Every path in a read's result, wherever it sits. */
const paths = (x: unknown): string[] => JSON.stringify(x, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : v instanceof Set ? [...v] : v))
  .match(/"path":"[^"]*"/g)?.map((s) => s.slice(8, -1)) ?? [];

beforeAll(async () => {
  f = await ledgerFixture();
  L = await import('../../packages/ledger/src/index.ts');
  e = await createAs(f, O, 'person');
  cat = { investment_expense: firstUnder('investment_expense'), deductible_expense: firstUnder('deductible_expense'), living_expense: firstUnder('living_expense') };
  const { cash } = seedAccounts(f.db, e);
  today = must(`SELECT ((statement_timestamp() AT TIME ZONE 'UTC')::date)::text`, f.db).rows[0]![0]!;
  entryId = (await f.tenant(O, (tx) => L.postManualEntry(tx, e, { postingDate: today, description: 'qa five tops', lines: [
    { accountId: cat.living_expense.id, side: 'debit', amount: '10.00', memo: null },
    { accountId: cat.investment_expense.id, side: 'debit', amount: '3.00', memo: null },
    { accountId: cash, side: 'credit', amount: '13.00', memo: null }] }))).entryId;
}, 120_000);
afterAll(async () => { await f?.close(); });

describe('K9: paths start at the group, never at Expenses', () => {
  it('postableAccounts and entryAccounts: an expense category\'s path starts with its group\'s short name; its groupNumber and groupName are the group\'s; no path runs through Expenses  [red if: a path starts "Expenses ›", or the group is read as Expenses]', async () => {
    for (const read of ['postableAccounts', 'entryAccounts'] as const) {
      const list: any[] = await f.tenant(O, (tx) => L[read](tx, e));
      expect(list.length, read).toBeGreaterThan(0);
      for (const p of paths(list)) expect(p, `${read}: ${p}`).not.toMatch(/^Expenses( ›|$)/);
      for (const g of Object.keys(GROUP_NAME) as G[]) {
        const row = list.find((r) => r.id === cat[g].id);
        expect(row, `${read} ${g}`).toBeTruthy();
        expect(row.path, `${read} ${g}`).toBe(`${GROUP_NAME[g]} › ${cat[g].name}`);
        expect([row.groupNumber, row.groupName], `${read} ${g}`).toEqual([acct(f.db, e, g).number, GROUP_NAME[g]]);
      }
    }
  });
  it('accountPaths, the register header, the entry\'s legs and account search read the same path  [red if: any one of the five readers still walks to the root]', async () => {
    const want = `${GROUP_NAME.living_expense} › ${cat.living_expense.name}`;
    const byId: Map<string, string> = await f.tenant(O, (tx) => L.accountPaths(tx, e, [cat.living_expense.id, cat.investment_expense.id]));
    expect(byId.get(cat.living_expense.id)).toBe(want);
    expect(byId.get(cat.investment_expense.id)).toBe(`${GROUP_NAME.investment_expense} › ${cat.investment_expense.name}`);
    const reg = await f.tenant(O, (tx) => L.accountRegister(tx, e, cat.living_expense.id, {}, today));
    expect(reg.account.path).toBe(want);
    const entry = await f.tenant(O, (tx) => L.ledgerEntry(tx, e, entryId));
    const legs = paths(entry);
    expect(legs).toContain(want);
    for (const p of legs) expect(p).not.toMatch(/^Expenses( ›|$)/);
    const word = cat.living_expense.name.toLowerCase().match(/[a-z]+/)![0]!;
    const found = await f.tenant(O, (tx) => L.searchAccounts(tx, [e], { tsquery: `${word}:*`, prefix: word }, 50));
    const hit = found.rows.find((r: any) => r.accountId === cat.living_expense.id);
    expect(hit, `search "${word}"`).toBeTruthy();
    expect(hit.path).toBe(want);
    for (const p of paths(found)) expect(p).not.toMatch(/^Expenses ›/);
  });
});

describe('K9: the Expenses total', () => {
  it('chartTree: Expenses totals its three groups, 13.00 here, and each group its own categories  [red if: Expenses has no figure, or one that is not the roll-up]', async () => {
    const t = await f.tenant(O, (tx) => L.chartTree(tx, e, today));
    const tot = (key: string) => Number(t.accounts.find((r: any) => r.id === acct(f.db, e, key).id)?.total ?? NaN);
    expect(tot('expenses')).toBe(13);
    expect(tot('investment_expense') + tot('deductible_expense') + tot('living_expense')).toBe(tot('expenses'));
    expect([tot('investment_expense'), tot('deductible_expense'), tot('living_expense')]).toEqual([3, 0, 10]);
  });
});
