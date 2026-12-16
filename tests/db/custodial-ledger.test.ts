// POLY-108d slice 2: what 0035/0036 add to public.ledger_account: the INSERT grant, frozen columns (S3.1), the parent lock (S3.2, S6 row 7),
// the same-entity link (S1.7, S6 row 6), the two partial unique indexes (S6 row 8), tax tag and nature checks, and the purge order.
// Every refusal asserts SQLSTATE and message; each has a positive case beside it. Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must, psql } from './helpers/pg';
import { ID, expectRefused, fail, ledgerFixture, runAs, scratchEntity, tombstone, type LedgerFx } from './helpers/ledger';

let f: LedgerFx;
let E: string;
const sup = (sql: string) => must(sql, f.db);
const one = (sql: string): string => sup(sql).rows[0]![0]!;
let k = 0;
const custodial = (entity = E, name = `c${++k}`, type = 'checking'): string =>
  one(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${entity}', '${name}', 'Bank Y', '${type}') RETURNING id`);
const oneBypass = (sql: string): string => sup(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape; ${sql}; ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape; COMMIT;`).rows[0]![0]!;
const numberOf = (): string => `7${String(++k).padStart(3, '0')}`; // valid under the number CHECK; superuser inserts are not bound by the shape guard's number form
/** Superuser insert of one ledger account; `extra` columns as [name, sqlLiteral] pairs. */
const acct = (entity: string, o: { cls?: string; side?: string; parent?: string | null; nature?: string | null; cust?: string | null; tag?: string | null; name?: string } = {}): string =>
  // POLY-210: the shape guard (R1-R6) speaks for every inserter, so a plant that is deliberately off-shape (a nature outside a nature parent) goes in with that one trigger off, in a transaction; the triggers under test stay on.
  oneBypass(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, nature_class, custodial_account_id, tax_tag)
    VALUES ('${entity}', '${numberOf()}', '${o.name ?? 'qa acct'}', '${o.cls ?? 'asset'}', '${o.side ?? 'debit'}', 'USD',
    ${o.parent ? `'${o.parent}'` : 'NULL'}, ${o.nature ? `'${o.nature}'` : 'NULL'}, ${o.cust ? `'${o.cust}'` : 'NULL'}, ${o.tag ? `'${o.tag}'` : 'NULL'}) RETURNING id`);
/** The seeded account by system_key (POLY-65): the old seeded numbers the cases wrote map to keys, never to re-pinned four-digit literals. */
const KEY: Record<string, string> = { '1': 'assets', '11': 'cash', '12': 'fixed_income', '13': 'marketable', '14': 'alternative', '21': 'credit_cards' };
const parentNo = (entity: string, no: string): string => one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = '${KEY[no] ?? no}'`);
const cashParent = (entity = E) => parentNo(entity, '11');

beforeAll(async () => {
  f = await ledgerFixture();
  E = f.S.entity;
});
afterAll(async () => { await f?.close(); });

describe('poly_app grants on ledger_account (S0.5, S3)', () => {
  const cols = (p: string) => sup(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.ledger_account'::regclass AND attnum > 0 AND NOT attisdropped
    AND has_column_privilege('poly_app', 'public.ledger_account', attname, '${p}') ORDER BY 1`).rows.map((r) => r[0]);
  // Mutant: a grant that lists more or fewer than the three new columns.
  it('INSERT gains exactly nature_class, custodial_account_id and tax_tag', () => {
    expect(cols('INSERT')).toEqual(['class', 'contra', 'currency', 'custodial_account_id', 'entity_id', 'name', 'nature_class', 'normal_side', 'number', 'parent_id', 'tax_tag']);
  });
  // Mutant: UPDATE widened (the whole freeze story rests on this staying (name, parent_id)).
  it('UPDATE is exactly (inactive_at, name) (POLY-210 K3.1)', () => {
    expect(cols('UPDATE')).toEqual(['contra', 'inactive_at', 'name']); // POLY-210 K3.1; POLY-215 §2.6 adds contra (its own trigger guards it)
  });
});

describe('frozen columns: one refusal per column (S3.1, S6 row 3b)', () => {
  const NOGRANT = 'permission denied for table ledger_account';
  const acc = (): string => acct(E);
  it.each([
    ['class', "'liability'"], ['normal_side', "'credit'"], ['currency', "'EUR'"], ['number', "'9999'"],
    ['nature_class', "'cash'"], ['custodial_account_id', 'NULL'], ['tax_tag', "'st_gain'"],
  ])('a manager updating %s is refused 42501', async (col, val) => {
    const id = acc();
    const r = await fail(f.tenant(ID.manager, (tx) => f.q(tx, `UPDATE public.ledger_account SET ${col} = ${val} WHERE id = '${id}'`)));
    expect([r.code, r.message]).toEqual(['42501', NOGRANT]);
  });
  // Mutant: a grant widened to a frozen column, or the name update refused by the new trigger.
  it('updating name is allowed (positive), also on a custodian sub-account', async () => {
    const c = custodial();
    const id = acct(E, { parent: cashParent(), nature: null, cust: c, name: 'before' });
    await f.tenant(ID.manager, (tx) => f.q(tx, `UPDATE public.ledger_account SET name = 'after' WHERE id = '${id}'`));
    expect(one(`SELECT name FROM public.ledger_account WHERE id = '${id}'`)).toBe('after');
  });
});

describe('the parent lock (S3.2, S6 row 7)', () => {
  const lock = (id: string) => `ledger account ${id} is a custodian sub-account; its parent cannot change`;
  // POLY-65 (ruling §4): poly_app holds no UPDATE on parent_id any more (chart-shape pins that), so the lock is proved where a role can still reach it: the superuser, whose trigger is ENABLE ALWAYS.
  // POLY-212 (ruling §5): 30_shape now fires on UPDATE OF parent_id and refuses every role but poly_journal first (42501), so the lock is isolated by
  // disabling 30_shape inside the statement's own transaction (seceng-212-read SC5). `alone` rolls back; `alonePass` re-arms ALWAYS and commits.
  const alone = (sql: string, replica = false) => runAs(f.db, null, `BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape;\n${sql}\nROLLBACK;`, { replica });
  const alonePass = (sql: string) => sup(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape; ${sql}; ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape; COMMIT;`);
  const reparent = async (_who: string, id: string, to: string) => { const r = alone(`UPDATE public.ledger_account SET parent_id = '${to}' WHERE id = '${id}';`); expect(r.ok, 'expected a refusal').toBe(false); return { code: r.sqlstate, message: /ERROR:\s+[0-9A-Z]{5}:\s+(.*)/.exec(r.err)?.[1] ?? '' }; };
  const sysLock = (id: string) => `ledger account ${id} is a system account; its parent cannot change`;
  // Mutant 7 of S7: a trigger that tests custodial_account_id only, or nature_class only. Each column alone.
  it('re-parenting an account with custodial_account_id only (nature null) is refused 23514 and the parent is unchanged', async () => {
    const id = acct(E, { parent: cashParent(), cust: custodial() });
    const r = await reparent(ID.manager, id, acct(E, { name: 'new parent' }));
    expect([r.code, r.message]).toEqual(['23514', lock(id)]);
    expect(one(`SELECT parent_id FROM public.ledger_account WHERE id = '${id}'`)).toBe(cashParent());
  });
  // POLY-212 Addendum 1 MF2: the nature part of the first branch is gone; the seeded Fixed income is a system row, so the system-and-root branch refuses it.
  it('re-parenting the seeded Fixed income (nature_class, system_key, no custodian) is refused 23514 by the system branch', async () => {
    const seeded = parentNo(E, '12');
    const r = await reparent(ID.manager, seeded, acct(E, { name: 'new parent' }));
    expect([r.code, r.message]).toEqual(['23514', sysLock(seeded)]);
    expect(one(`SELECT parent_id FROM public.ledger_account WHERE id = '${seeded}'`)).toBe(parentNo(E, '1'));
  });
  it('both set: refused as well', async () => {
    const c = custodial();
    const id = acct(E, { parent: cashParent(), nature: 'alternative', cust: c });
    const r = await reparent(ID.manager, id, parentNo(E, '1'));
    expect([r.code, r.message]).toEqual(['23514', lock(id)]);
  });
  // Mutant 9 of S7: a trigger that refuses every UPDATE of a custodian sub-account breaks the mask-suffix rename.
  it('an account with both null re-parents (positive); a custodian sub-account renames (positive)', async () => {
    const plain = acct(E, { parent: parentNo(E, '1') });
    const to = acct(E, { parent: parentNo(E, '1'), name: 'other parent' });
    alonePass(`UPDATE public.ledger_account SET parent_id = '${to}' WHERE id = '${plain}'`);
    expect(one(`SELECT parent_id FROM public.ledger_account WHERE id = '${plain}'`)).toBe(to);
    const sub = acct(E, { parent: cashParent(), cust: custodial() });
    await f.tenant(ID.manager, (tx) => f.q(tx, `UPDATE public.ledger_account SET name = 'Bank Y checking ··1234' WHERE id = '${sub}'`));
    expect(one(`SELECT name FROM public.ledger_account WHERE id = '${sub}'`)).toBe('Bank Y checking ··1234');
  });
  // Mutant: setting parent_id to its own value counts as a change (IS DISTINCT FROM, not <>).
  it('an UPDATE that leaves the parent unchanged is allowed on a custodian sub-account', async () => {
    const sub = acct(E, { parent: cashParent(), cust: custodial() });
    // POLY-212 G3: run with 30_shape armed; its UPDATE branch returns at once when none of the three values changes.
    sup(`UPDATE public.ledger_account SET parent_id = parent_id, name = 'same parent' WHERE id = '${sub}'`);
    expect(one(`SELECT name FROM public.ledger_account WHERE id = '${sub}'`)).toBe('same parent');
  });
  // Mutant: trigger left ordinary (O): normal mode refuses, replica mode commits.
  it('is ENABLE ALWAYS, SECURITY INVOKER, and refuses a superuser in replica mode', () => {
    expect(sup(`SELECT t.tgenabled, p.prosecdef, (tgtype & 1) = 1, (tgtype & 2) = 2, (tgtype & 16) = 16 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = 'public.ledger_account'::regclass AND t.tgname = 'ledger_account_40_parent_lock'`).rows).toEqual([['A', 'f', 't', 't', 't']]);
    expect(one(`SELECT tgfoid::regproc::text FROM pg_trigger WHERE tgname = 'ledger_account_40_parent_lock'`)).toBe('app.refuse_custodial_reparent');
    const sub = acct(E, { parent: cashParent(), cust: custodial() });
    const other = acct(E);
    expectRefused(alone(`UPDATE public.ledger_account SET parent_id = '${other}' WHERE id = '${sub}';`, true), '23514', lock(sub), 'replica');
    expectRefused(alone(`UPDATE public.ledger_account SET parent_id = '${other}' WHERE id = '${sub}';`), '23514', lock(sub), 'superuser');
    // POLY-212: with 30_shape armed the superuser meets its 42501 first, in replica mode too (ENABLE ALWAYS).
    const RLS_TEXT = 'new row violates row-level security policy for table "ledger_account"';
    expectRefused(runAs(f.db, null, `UPDATE public.ledger_account SET parent_id = '${other}' WHERE id = '${sub}';`, { replica: true }), '42501', RLS_TEXT, 'replica, 30_shape armed');
    expectRefused(runAs(f.db, null, `UPDATE public.ledger_account SET parent_id = '${other}' WHERE id = '${sub}';`), '42501', RLS_TEXT, 'superuser, 30_shape armed');
    expect(one(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'ledger_account_30_shape'`)).toBe('A');
  });
});

describe('same-entity link (S1.7, S6 row 6)', () => {
  const FK = 'insert or update on table "ledger_account" violates foreign key constraint "ledger_account_custodial_fk"';
  // POLY-65: poly_app can no longer insert a custodian-linked account (Addendum 6: only the ledger service does, as poly_journal), so the composite FK is proved on the superuser's insert; an FK does not read RLS.
  const insert = async (entity: string, cust: string | null) => { const r = runAs(f.db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, custodial_account_id)
     VALUES ('${entity}', '${numberOf()}', 'linked', 'asset', 'debit', 'USD', ${cust ? `'${cust}'` : 'NULL'});`); expect(r.ok, 'expected a refusal').toBe(false); return { code: r.sqlstate, message: /ERROR:\s+[0-9A-Z]{5}:\s+(.*)/.exec(r.err)?.[1] ?? '' }; };
  // Mutant 15 of S7: an RLS-only defence. The manager manages BOTH entities, so only the composite FK can refuse.
  it('a manager of A and of B cannot link an account in A to a custodial of B (23503), and can link within A', async () => {
    const B = await scratchEntity(f, ID.manager);
    expect(one(`SELECT role FROM public.membership WHERE entity_id = '${B}' AND user_id = '${ID.manager}'`)).toBe('owner');
    const inB = custodial(B);
    const r = await insert(E, inB);
    expect([r.code, r.message]).toEqual(['23503', FK]);
    // positive: the same-entity link
    expect(runAs(f.db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, custodial_account_id)
      VALUES ('${E}', '${numberOf()}', 'linked', 'asset', 'debit', 'USD', '${custodial()}');`).ok).toBe(true);
    // positive: a null link
    expect(runAs(f.db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency)
      VALUES ('${E}', '${numberOf()}', 'unlinked', 'asset', 'debit', 'USD');`).ok).toBe(true);
  });
});

describe('uniqueness and checks (S6 row 8)', () => {
  const dup = 'duplicate key value violates unique constraint "ledger_account_custodial_nature_key"';
  const ins = (cust: string, nature: string, parentNumber = '11') => psql(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, nature_class, custodial_account_id)
    VALUES ('${E}', '${numberOf()}', 'n', 'asset', 'debit', 'USD', '${parentNo(E, parentNumber)}', '${nature}', '${cust}');`, f.db);
  // Mutants: index absent; index on nature alone (blocks a second custodial); index without the WHERE.
  it('a second sub-account of one nature for one custodial is 23505; other natures and other custodials are fine', () => {
    const c1 = custodial();
    const c2 = custodial();
    expect(ins(c1, 'cash').ok).toBe(true);
    expectRefused(ins(c1, 'cash'), '23505', dup, 'same custodial, same nature');
    expect(ins(c1, 'marketable', '13').ok).toBe(true);
    expect(ins(c2, 'cash').ok).toBe(true);
  });
  it('the partial indexes carry the ruled names and WHERE clauses', () => {
    const d = sup(`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'ledger_account' AND indexname IN ('ledger_account_custodial_nature_key','ledger_account_entity_nature_key') ORDER BY 1`).rows;
    expect(d.map((r) => r[0])).toEqual(['ledger_account_custodial_nature_key', 'ledger_account_entity_nature_key']);
    expect(d[0]![1]).toMatch(/UNIQUE.*\(custodial_account_id, nature_class\) WHERE \(\(custodial_account_id IS NOT NULL\) AND \(nature_class IS NOT NULL\)\)/);
    expect(d[1]![1]).toMatch(/UNIQUE.*\(entity_id, nature_class\) WHERE \(\(custodial_account_id IS NULL\) AND \(nature_class IS NOT NULL\) AND \(system_key IS NOT NULL\)\)/); // POLY-210 K10: seeded rows only
  });
  // Mutant: a null nature (a card's liability, a tax authority's accounts) constrained like a nature.
  // POLY-65 (ruling §6, one liability per custodial): two ASSET sub-accounts with a null nature stay fine; a second LIABILITY is the retired case, refused by ledger_account_custodial_liability_key (23505).
  it('two asset sub-accounts with a null nature under one custodial are fine; a second liability one is 23505', () => {
    const c = custodial(E, 'card', 'credit_card');
    // the shape guard (R6) refuses a null nature under Cash, so these off-shape rows go in with that one trigger off, in a transaction; the indexes under test stay on
    const mk = (cls: string, side: string, parent: string) => psql(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape;
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, custodial_account_id)
      VALUES ('${E}', '${numberOf()}', 'sub', '${cls}', '${side}', 'USD', '${parent}', '${c}');
      ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape; COMMIT;`, f.db);
    expect(mk('asset', 'debit', parentNo(E, '11')).ok).toBe(true);
    expect(mk('asset', 'debit', parentNo(E, '11')).ok).toBe(true);
    expect(mk('liability', 'credit', parentNo(E, '21')).ok).toBe(true);
    expectRefused(mk('liability', 'credit', parentNo(E, '21')), '23505', 'duplicate key value violates unique constraint "ledger_account_custodial_liability_key"', 'second liability');
  });
  it('tax_tag and nature_class outside their vocabularies are 23514', () => {
    const bad = (col: string, val: string, cls = 'income') => psql(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, ${col})
      VALUES ('${E}', '${numberOf()}', 'x', '${cls}', 'credit', 'USD', '${val}');`, f.db);
    // POLY-65 (P5): the shape trigger runs before the CHECK, so an unknown tag now answers its own text; the foreign key to tax_tag stays as the backstop (pinned in the catalog).
    expectRefused(bad('tax_tag', 'other'), '23514', /^ledger account [0-9a-f-]{36} tax tag other does not belong to its group$/, 'tax');
    expect(sup(`SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.ledger_account'::regclass AND contype = 'f' AND confrelid = 'public.tax_tag'::regclass`).rows[0]![0]).toBe('1'); // the vocabulary is now the tax_tag table, the backstop behind the trigger
    expectRefused(psql(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape;
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, nature_class) VALUES ('${E}', '${numberOf()}', 'x', 'asset', 'debit', 'USD', 'bonds');
      ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape; COMMIT;`, f.db), '23514', 'new row for relation "ledger_account" violates check constraint "ledger_account_nature_class_check"', 'nature');
    // the passing tag case lives in chart-shape (a tag is valid only under a parent of its group; this fixture has none).
  });
});

describe('purge order (S1.5)', () => {
  // Mutant: an FK with CASCADE would delete the custodial row under a ledger account, or SET NULL would detach it.
  it('on a tombstoned entity, a custodial still referenced by a ledger account cannot be purged (23503); after the account, it can', async () => {
    const e = await scratchEntity(f, ID.owner); // through poly_app: the creator trigger needs a user in context
    const c = custodial(e, 'to purge');
    const a = acct(e, { parent: cashParent(e), cust: c });
    tombstone(f.db, e);
    expectRefused(runAs(f.db, 'poly_purge', `DELETE FROM public.custodial_account WHERE id = '${c}';`), '23503',
      'update or delete on table "custodial_account" violates foreign key constraint "ledger_account_custodial_fk" on table "ledger_account"', 'custodial first');
    expect(one(`SELECT count(*) FROM public.custodial_account WHERE id = '${c}'`)).toBe('1');
    const del = runAs(f.db, 'poly_purge', `DELETE FROM public.ledger_account WHERE id = '${a}';\nDELETE FROM public.custodial_account WHERE id = '${c}';`);
    expect(del.ok, del.err).toBe(true);
    expect(one(`SELECT count(*) FROM public.custodial_account WHERE id = '${c}'`)).toBe('0');
  });
});
