// POLY-65f slice 1 (thin): the base chart by system_key, and one category made through the product path. Ruling §1, §2, §5.
// Each case names its mutant. Numbers come from the ruling's map via BASE_NUMBERS; categories are found by system_key and the group.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, fail, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { BASE_NUMBERS, GROUP_KEYS, acct, entityOfType, subtree } from './helpers/chart';
import { createCategory } from './helpers/chart-product';

let f: LedgerFx;
beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

describe('the base chart of a new entity', () => {
  // Mutants: a wrong number or parent, a missing system_key, a missing 6000/7000 root, a legacy_expenses row on a new entity.
  it('holds the 19 base rows, each found by system_key with its ruled number and parent', async () => {
    const e = await entityOfType(f, ID.owner, 'trust');
    for (const [key, [number, parentKey]] of Object.entries(BASE_NUMBERS)) {
      const a = acct(f.db, e, key);
      expect(a.number, key).toBe(number);
      expect(a.parentId, key).toBe(parentKey ? acct(f.db, e, parentKey).id : null);
    }
    expect(Number(must(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NOT NULL`, f.db).rows[0]![0])).toBe(19); // POLY-243: + Expenses
    expect(Number(must(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = 'legacy_expenses'`, f.db).rows[0]![0])).toBe(0);
  });
  // Mutant: a template keyed on the number's digits instead of the group's system_key.
  it('the four group roots carry the number their range is derived from', async () => {
    const e = await entityOfType(f, ID.owner, 'trust');
    expect(GROUP_KEYS.map((k) => acct(f.db, e, k).number)).toEqual(['4000', '5010', '6000', '7000']); // POLY-243 K1: the investment group is 5010
    expect(subtree(f.db, e, 'income').map((r) => r[0])).toEqual(['4000', '4100', '4200']);
  });
});

describe('a category through the product path', () => {
  // Mutants: the server not computing the number; the number outside the 50-step of Addendum 2; no parent; no tag stored.
  it('under a bare group the first category takes N050 and carries its tag', async () => {
    const e = await entityOfType(f, ID.owner, 'trust');
    const parent = acct(f.db, e, 'deductible_expense');
    const made = await f.tenant(ID.owner, (tx) => createCategory(tx, e, { parentId: parent.id, name: 'Charity', taxTag: 'charitable' }));
    expect(made.number).toBe('6050');
    const row = must(`SELECT name, coalesce(tax_tag, ''), parent_id, coalesce(system_key, '') FROM public.ledger_account WHERE id = '${made.id}'`, f.db).rows[0]!;
    expect(row).toEqual(['Charity', 'charitable', parent.id, '']);
  });
  // Mutant: the tag/group check living only in the app. Refusal asserts the ruled code (§8 bad_tag), not a thrown anything.
  it('a tag from another group is refused with bad_tag', async () => {
    const e = await entityOfType(f, ID.owner, 'trust');
    const parent = acct(f.db, e, 'living_expense');
    const x = await fail(f.tenant(ID.owner, (tx) => createCategory(tx, e, { parentId: parent.id, name: 'Wrong', taxTag: 'charitable' })));
    expect(x.code).toBe('bad_tag');
  });
});
