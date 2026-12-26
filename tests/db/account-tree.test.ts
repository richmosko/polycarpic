// POLY-210g §10.9, §8, §6: the ChartTree the Chart of accounts tab draws. Each row's `add` object (what Add account offers there), the five flags, and
// pageCustodialTypes. The flags are hints the server computes, and every write re-checks them: here each flag is held to what its write does.
// Red today: ChartRow still carries canParent and no `add`, `inactive` or lifecycle flags.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, postEntry, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { createAccount, plant, plantBypass } from './helpers/account';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/chart.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const ent = () => entityOfType(f, O, 'trust');
const tree = (e: string, uid = O) => f.tenant(uid, (tx) => L.chartTree(tx, e)) as Promise<{ accounts: any[]; pageCustodialTypes: string[]; canEdit: boolean; tags: unknown[] }>;
const rowOf = (t: { accounts: any[] }, id: string) => t.accounts.find((r) => r.id === id)!;
const sorted = (x: string[]) => [...x].sort();
const use = (e: string, account: string, amount = '1.0000') => f.tenant(O, (tx) => postEntry(f, tx, e, [{ account, amount }, { account: acct(f.db, e, 'suspense').id, amount: `-${amount}` }]));

describe('the add object for every kind of row (ruling §6 table)', () => {
  const want: [string, string[], 'custodial' | 'ledger'][] = [
    ['cash', ['checking', 'savings', 'brokerage'], 'custodial'],
    ['alternative', ['crypto_wallet'], 'ledger'],
    ['fixed_income', ['brokerage'], 'ledger'],
    ['marketable', ['brokerage'], 'ledger'],
    ['credit_cards', ['credit_card'], 'custodial'],
    ['assets', ['checking', 'savings', 'brokerage', 'crypto_wallet'], 'ledger'],
    ['liabilities', ['credit_card'], 'ledger'],
    // anywhere else: the held-at question is skipped and the ledger form opens
    ['equity', [], 'ledger'], ['income', [], 'ledger'], ['deductible_expense', [], 'ledger'],
  ];
  // Mutants: Cash offering every type; Credit cards preselecting the ledger form; Alternative preselecting yes; a root offering none.
  it.each(want)('under %s: ledger form open, custodial types %j, preselect %s', async (key, types, pre) => {
    const e = await ent();
    const r = rowOf(await tree(e), acct(f.db, e, key).id);
    expect(r.add).not.toBeNull();
    expect(r.add.ledger).toBe(true);
    expect(sorted(r.add.custodialTypes)).toEqual(sorted(types));
    expect(r.add.preselect).toBe(pre);
  });
  it('a hand-added asset, loan and category take the ledger form only', async () => {
    const e = await ent();
    const boat = plant(f.db, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    const cat = plant(f.db, e, { number: '6050', parent: acct(f.db, e, 'deductible_expense').id, tag: 'charitable' });
    const t = await tree(e);
    for (const id of [boat, cat]) expect([rowOf(t, id).add?.ledger, rowOf(t, id).add?.custodialTypes, rowOf(t, id).add?.preselect]).toEqual([true, [], 'ledger']);
  });
  // Mutant: an offer under an account that refuses a child (a closed system account, a custodial sub-account, an inactive account, legacy_expenses): the button would lead to bad_parent.
  it.each(['suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain'])('under the closed system account %s nothing can be added: add is null', async (key) => {
    const e = await ent();
    expect(rowOf(await tree(e), acct(f.db, e, key).id).add).toBeNull();
  });
  it('under a custodial sub-account, an inactive account and legacy_expenses nothing can be added', async () => {
    const e = await ent();
    const chk = await f.tenant(O, async (tx) => (await import('../../packages/ledger/src/index.ts')).createCustodialAccount(tx, { entityId: e, name: 'n', institution: 'Bank', accountType: 'checking' }));
    const sub = must(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${(chk as any).id}'`, f.db).rows[0]![0]!;
    const off = plant(f.db, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${off}'`, f.db);
    // legacy_expenses as a root: the root itself and a row under it both offer nothing (P2). The migrated shape (under 7000) is the next case.
    const legacy = plantBypass(f.db, e, { number: '7990', parent: null, cls: 'expense', key: 'legacy_expenses', name: 'Uncategorized expenses' });
    const underLegacy = plantBypass(f.db, e, { number: '7990-001', parent: legacy, cls: 'expense', name: 'Old row' });
    const t = await tree(e);
    for (const [what, id] of [['custodial sub-account', sub], ['inactive account', off], ['legacy_expenses', legacy], ['a row under legacy_expenses', underLegacy]]) expect(rowOf(t, id!).add, what).toBeNull();
  });
  // Architect's B1: migration 0050 (l.573-576) leaves the old Expenses root as 7990 legacy_expenses UNDER 7000, not as a root, so the walk to the root says living_expense.
  // The add hint must come from the ancestors (as the write's own check does), or the tree offers Add and the write answers bad_parent.
  it('7990 legacy_expenses under 7000, as the migration leaves it: nothing can be added on it or on a row under it, and the write agrees', async () => {
    const e = await ent();
    const legacy = plantBypass(f.db, e, { number: '7990', parent: acct(f.db, e, 'living_expense').id, cls: 'expense', key: 'legacy_expenses', name: 'Uncategorized expenses' });
    const under = plantBypass(f.db, e, { number: '7990-001', parent: legacy, cls: 'expense', name: 'Old row' });
    const t = await tree(e);
    for (const [what, id] of [['7990 itself', legacy], ['a row under 7990', under]]) expect(rowOf(t, id!).add, what).toBeNull();
    // control: its sibling group row and a plain account under 7000's other rows still offer Add, so the null is not a blanket
    expect(rowOf(t, acct(f.db, e, 'living_expense').id).add).not.toBeNull();
    for (const [what, id] of [['7990 itself', legacy], ['a row under 7990', under]]) {
      const x = await f.tenant(O, (tx) => createAccount(tx, e, { parentId: id!, name: 'Nope' })).then(() => null, (err: any) => err.code ?? String(err.message));
      expect(x, what).toBe('bad_parent');
    }
  });
  // Ruling §8 and §10.9 at 884aa5fe: each flag says what this caller's write would do, and a viewer's writes are all refused.
  it('a viewer sees add null, all four flags false and no custodial types; otherwise the tree is the manager\'s', async () => {
    const e = f.S.entity;
    const m = await tree(e); const v = await tree(e, ID.viewer);
    expect(v.canEdit).toBe(false);
    expect(v.pageCustodialTypes).toEqual([]);
    expect(v.accounts.map((r) => r.add)).toEqual(m.accounts.map(() => null));
    for (const r of v.accounts) expect([r.canRename, r.canRemove, r.canDeactivate, r.canReactivate]).toEqual([false, false, false, false]);
    expect(v.accounts.map((r) => r.id)).toEqual(m.accounts.map((r) => r.id));
  });
  // Mutant: tax_authority offered on the Chart (it makes no ledger account, so the Chart would show nothing new).
  it('pageCustodialTypes is every type but tax_authority', async () => {
    const e = await ent();
    expect(sorted((await tree(e)).pageCustodialTypes)).toEqual(sorted(['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card']));
  });
  it('no add object offers tax_authority anywhere', async () => {
    const e = await ent();
    expect(JSON.stringify((await tree(e)).accounts.map((r) => r.add))).not.toContain('tax_authority');
  });
});

describe('the flags are the server\'s hints and equal what the write does', () => {
  /** Runs `fn` as the owner in a transaction that is always rolled back; resolves to null if it succeeded, else the error code. */
  const attempt = async (fn: (tx: any) => Promise<unknown>): Promise<string | null> => {
    const STOP = new Error('rollback');
    let code: string | null = 'unset';
    await f.tenant(O, async (tx) => {
      try { await fn(tx); code = null; throw STOP; } catch (x: any) { if (x !== STOP) code = String(x.code ?? x.message); throw x; }
    }).catch(() => {});
    return code;
  };
  const world = async () => {
    const e = await ent();
    const unused = plant(f.db, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    const usedBoat = plant(f.db, e, { number: '1000-002', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    await use(e, usedBoat);
    const loan = plant(f.db, e, { number: '2000-001', parent: acct(f.db, e, 'liabilities').id, cls: 'liability' });
    plant(f.db, e, { number: '2000-001-001', parent: loan, cls: 'liability' });
    const cat = plant(f.db, e, { number: '6050', parent: acct(f.db, e, 'deductible_expense').id, tag: 'charitable' });
    await use(e, cat);
    const gone = plant(f.db, e, { number: '1000-003', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${gone}'`, f.db);
    return { e, unused, usedBoat, loan, cat, gone };
  };
  // Mutants: a flag computed from the row alone and not from its balance or children; canRename on a system row; canReactivate on an active row.
  it('the expected flags for each kind of row', async () => {
    const { e, unused, usedBoat, loan, cat, gone } = await world();
    const t = await tree(e);
    const flags = (id: string) => { const r = rowOf(t, id); return [r.canRename, r.canDeactivate, r.canReactivate, r.canRemove, r.inactive]; };
    expect(flags(unused)).toEqual([true, true, false, true, false]);
    expect(flags(usedBoat)).toEqual([true, false, false, false, false]); // a balance blocks inactive; a line blocks remove
    expect(flags(loan)).toEqual([true, false, false, false, false]); // an active child blocks both
    expect(flags(cat)).toEqual([true, true, false, false, false]); // a category goes inactive at any balance; a used one is not removed
    expect(flags(gone)).toEqual([true, false, true, true, true]);
    for (const k of ['suspense', 'cash', 'assets', 'income']) expect(flags(acct(f.db, e, k).id), k).toEqual([false, false, false, false, false]);
  });
  it('every flag equals what its write does: true flags succeed, false flags are refused', async () => {
    const w = await world();
    const t = await tree(w.e);
    for (const id of [w.unused, w.usedBoat, w.loan, w.cat, w.gone]) {
      const r = rowOf(t, id);
      if (!r.inactive) expect((await attempt((tx) => f.q(tx, `UPDATE public.ledger_account SET inactive_at = now() WHERE id = $1`, [id]))) === null, `canDeactivate on ${r.number}`).toBe(r.canDeactivate);
      if (r.inactive) expect((await attempt((tx) => f.q(tx, `UPDATE public.ledger_account SET inactive_at = NULL WHERE id = $1`, [id]))) === null, `canReactivate on ${r.number}`).toBe(r.canReactivate);
      expect((await attempt((tx) => f.q(tx, `SELECT app.remove_ledger_account($1, $2)`, [w.e, id]))) === null, `canRemove on ${r.number}`).toBe(r.canRemove);
      expect((await attempt((tx) => f.q(tx, `UPDATE public.ledger_account SET name = name || ' x' WHERE id = $1 AND system_key IS NULL AND custodial_account_id IS NULL`, [id]))) === null, `canRename on ${r.number}`).toBe(r.canRename);
    }
  });
});

describe('the treatments a chart offers fit the entity (POLY-259)', () => {
  // A treatment fits when the entity's template holds a row carrying it, or one of the entity's accounts carries it. `chart_template` NULL means the type's own.
  let n = 0;
  const made = (type: string, classification: string, template: string | null) => f.tenant(O, async (tx) => {
    const name = `qa-259-${type}-${++n}`;
    await f.q(tx, `INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = $1), $2, $3, $4)`, [type, name, classification, template]);
    return (await f.q(tx, `SELECT id FROM public.entity WHERE name = $1`, [name]))[0].id as string;
  });
  const codes = async (e: string) => ((await tree(e)).tags as { code: string }[]).map((t) => t.code);
  const every = () => must(`SELECT code FROM public.tax_tag`, f.db).rows.map((r) => r[0]!);

  // Mutants: every treatment returned whatever the template; the type's template not followed when the column is NULL.
  it.each([
    ['trust', 'trust_grantor', null, ['fiduciary_fee', 'state_local_tax', 'lt_gain'], ['advertising', 'amortization', 'medical', 'mortgage_interest']],
    ['business', 'business_c_corp', null, ['advertising', 'amortization', 'lt_gain'], ['fiduciary_fee', 'medical', 'qualified_dividend']],
    ['person', 'individual', null, ['medical', 'mortgage_interest', 'st_gain'], ['advertising', 'fiduciary_fee', 'officer_compensation']],
    ['person', 'individual', 'trust', ['fiduciary_fee'], ['medical', 'advertising']],
  ] as const)('a %s (%s, template %s) is offered %j and not %j', async (type, classification, template, offered, withheld) => {
    const got = await codes(await made(type, classification, template));
    for (const c of offered) expect(got, c).toContain(c);
    for (const c of withheld) expect(got, c).not.toContain(c);
  });
  // Mutant: a template with no treatment rows offering only the base's two, so no category could be added.
  it('a chart on the bare template is offered every treatment', async () => {
    expect(sorted(await codes(await made('business', 'business_c_corp', 'bare')))).toEqual(sorted(every()));
  });
  // Mutant: the list built from the templates alone. The write still takes any treatment of the group, so a list without this one would hide a value in use.
  it('a treatment one of the entity\'s own accounts carries stays offered', async () => {
    const e = await made('trust', 'trust_grantor', null);
    expect(await codes(e)).not.toContain('advertising');
    await f.tenant(O, (tx) => createAccount(tx, e, { parentId: acct(f.db, e, 'investment_expense').id, name: 'Notices', taxTag: 'advertising' }));
    expect(await codes(e)).toContain('advertising');
  });
  // Mutant: the list built from the entity's accounts alone. A fresh chart carries every treatment of its template, so only a chart that has
  // lost an account shows the difference: without the template, the last account's treatment could never be added back.
  it('a treatment of the template stays offered after the last account carrying it is removed', async () => {
    const e = await made('trust', 'trust_grantor', null);
    // a treatment one leaf account alone carries, and not a system account (those cannot be removed)
    const [id, tag] = must(`SELECT a.id, a.tax_tag FROM public.ledger_account a WHERE a.entity_id = '${e}' AND a.system_key IS NULL AND a.custodial_account_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.ledger_account c WHERE c.entity_id = a.entity_id AND c.parent_id = a.id)
      AND (SELECT count(*) FROM public.ledger_account o WHERE o.entity_id = a.entity_id AND o.tax_tag = a.tax_tag) = 1 ORDER BY a.number LIMIT 1`, f.db).rows[0]! as [string, string];
    expect(await codes(e)).toContain(tag);
    await f.tenant(O, (tx) => L.removeAccount(tx, e, id));
    expect(must(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND tax_tag = '${tag}'`, f.db).rows[0]![0]).toBe('0');
    expect(await codes(e)).toContain(tag);
  });
  // Mutant: the filtered list re-sorted. The order is the full list's (`ORDER BY chart_group, code`), which the screens draw as given.
  it('the list keeps the full list\'s order', async () => {
    const got = await codes(await made('trust', 'trust_grantor', null));
    const full = must(`SELECT code FROM public.tax_tag ORDER BY chart_group, code`, f.db).rows.map((r) => r[0]!);
    expect(got).toEqual(full.filter((c) => got.includes(c)));
    expect(got.length).toBeLessThan(full.length);
  });
});

describe('a template\'s treatments are read by one function, by key (POLY-259, SECURITY C-97)', () => {
  const FN = 'app.template_treatments(uuid,text)';
  const call = (uid: string, type: string | null, template: string | null) =>
    f.tenant(uid, (tx) => f.q(tx, `SELECT app.template_treatments($1::uuid, $2::text) AS codes`, [type, template])).then((r) => sorted(r[0].codes as string[]));
  const typeId = (key: string) => must(`SELECT id FROM public.entity_type WHERE system_key = '${key}'`, f.db).rows[0]![0]!;
  const want = (template: string) => sorted(must(`SELECT DISTINCT tax_tag FROM public.chart_template_account WHERE template_key = '${template}' AND tax_tag IS NOT NULL`, f.db).rows.map((r) => r[0]!));

  // Mutants: an invoker function (the type is read under the caller's policy again); a search_path left open; EXECUTE left with PUBLIC or given to a second role.
  it('it is poly_journal\'s definer, STABLE, search_path empty, and poly_app alone executes it', () => {
    expect(must(`SELECT pg_get_userbyid(p.proowner), p.prosecdef::text, p.provolatile::text, array_to_string(p.proconfig, '|'), p.prorettype::regtype::text
      FROM pg_proc p WHERE p.oid = to_regprocedure('${FN}')`, f.db).rows).toEqual([['poly_journal', 'true', 's', 'search_path=""', 'text[]']]);
    expect(must(`SELECT r.rolname FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a LEFT JOIN pg_roles r ON r.oid = a.grantee
      WHERE p.oid = to_regprocedure('${FN}') AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner ORDER BY 1`, f.db).rows).toEqual([['poly_app']]);
  });
  // Mutants: the named template ignored when a type is given; the type's template not followed when none is named.
  it('the named template wins; with none named, the type\'s template is used', async () => {
    expect(await call(O, typeId('trust'), null)).toEqual(want('trust'));
    expect(await call(O, typeId('person'), 'trust')).toEqual(want('trust'));
    expect(want('trust')).toContain('fiduciary_fee');
  });
  // Mutant: the function answering NULL where there is nothing, which the page's "offer every one" test would read as "offer none".
  it('a bare template, an unknown template, an unknown type and no type at all give an empty array, never NULL', async () => {
    for (const [t, k] of [[typeId('business'), 'bare'], [typeId('trust'), 'no-such-template'], ['00000000-0000-4000-8000-00000000dead', null], [null, null]] as const)
      expect(await call(O, t, k), `${t} ${k}`).toEqual([]);
  });
  // The reason the function needs no member check: its answer is the same for every caller and says nothing of a user's own type.
  // Mutant: a lookup that follows a user's type to a template (by name, say), so a stranger holding the type's id learns something of it.
  it('a user\'s own type answers as an unknown id does, to its owner and to a stranger alike', async () => {
    const own = await f.tenant(O, async (tx) => {
      await f.q(tx, `INSERT INTO public.entity_type (name, kind, owner_user_id) VALUES ('qa-259-own-type', 'base', $1)`, [O]);
      return (await f.q(tx, `SELECT id FROM public.entity_type WHERE name = 'qa-259-own-type' AND system_key IS NULL`))[0].id as string;
    });
    expect(await call(O, own, null)).toEqual([]);
    expect(await call(ID.outsider, own, null)).toEqual([]);
    expect(await call(ID.outsider, typeId('trust'), null)).toEqual(want('trust'));
  });
});

describe('the read stays cheap (ruling §8, unmeasured until now)', () => {
  // Measured on a Person (the template entity): the whole tree with its flags in one read. Limit 200 ms, median of five.
  it('chartTree on a person entity takes under 200 ms (median of five)', async () => {
    const e = await entityOfType(f, O, 'person');
    await tree(e);
    const ms: number[] = [];
    for (let i = 0; i < 5; i++) { const t0 = performance.now(); await tree(e); ms.push(performance.now() - t0); }
    ms.sort((a, b) => a - b);
    expect(ms[2]!, ms.map((x) => x.toFixed(0)).join(' ')).toBeLessThan(200);
  });
});
