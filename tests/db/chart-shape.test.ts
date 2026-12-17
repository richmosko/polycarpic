// POLY-65f row 5: ledger_account_30_shape and the grants around it (ruling §4, §10.4, Addenda 1-2; S6-S11, P3, P5). The statements
// run as poly_app through a real session (the branch that matters), and as the superuser where the guard holds for every inserter.
// Every refusal asserts SQLSTATE and message; each has a passing case beside it. Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, fail, ledgerFixture, expectRefused, runAs, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';

let f: LedgerFx;
beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

const RLS = 'new row violates row-level security policy for table "ledger_account"';
const PERM = 'permission denied for table ledger_account';
type Ins = { number: string; name?: string; cls?: string; side?: string; parent: string | null; tag?: string | null; key?: string; nature?: string; cust?: string };
/** poly_app insert as `uid`, naming exactly the columns given. Returns the new id. */
const ins = (uid: string, e: string, o: Ins) => f.tenant(uid, async (tx) => {
  const cols = ['entity_id', 'number', 'name', 'class', 'normal_side', 'currency', 'parent_id'];
  const vals: unknown[] = [e, o.number, o.name ?? `qa ${o.number}`, o.cls ?? 'expense', o.side ?? 'debit', 'USD', o.parent];
  if (o.tag !== undefined) { cols.push('tax_tag'); vals.push(o.tag); }
  if (o.key) { cols.push('system_key'); vals.push(o.key); }
  if (o.nature) { cols.push('nature_class'); vals.push(o.nature); }
  if (o.cust) { cols.push('custodial_account_id'); vals.push(o.cust); }
  return (await f.q(tx, `INSERT INTO public.ledger_account (${cols.join(', ')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, vals))[0].id as string;
});
const upd = (uid: string, sql: string, p: unknown[]) => f.tenant(uid, (tx) => f.q(tx, sql, p));
const world = async () => {
  const e = await entityOfType(f, ID.owner, 'trust');
  return { e, ded: acct(f.db, e, 'deductible_expense'), inc: acct(f.db, e, 'income'), liv: acct(f.db, e, 'living_expense') };
};

describe('the poly_app branch (S7): what a manager may insert', () => {
  // The passing case beside every refusal below.
  it('a tagged expense under a group root at N050 is accepted, with a null system_key', async () => {
    const { e, ded } = await world();
    const id = await ins(ID.owner, e, { number: `${Number(ded.number) + 50}`, parent: ded.id, tag: 'charitable' });
    expect(must(`SELECT system_key IS NULL FROM public.ledger_account WHERE id = '${id}'`, f.db).rows[0]![0]).toBe('t');
  });
  // Mutant: the tag/group check missing or reading the wrong group. P5: 23514 and the ruled message.
  it('a tag from another group is refused 23514 "ledger account % tax tag % does not belong to its group"', async () => {
    const { e, ded } = await world();
    const x = await fail(ins(ID.owner, e, { number: `${Number(ded.number) + 50}`, parent: ded.id, tag: 'ordinary_income' }));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(/^ledger account .+ tax tag ordinary_income does not belong to its group$/);
  });
  // Mutants: the missing-tag refusal absent (R3, now 23514 for every inserter); a root parent allowed; a message other than the row policy's own text.
  it('an untagged category under a group is refused 23514 "under a category group needs a tax tag" (R3)', async () => {
    const { e, ded } = await world();
    const x = await fail(ins(ID.owner, e, { number: `${Number(ded.number) + 50}`, parent: ded.id, tag: null }));
    expect([x.code, /^ledger account .+ under a category group needs a tax tag$/.test(x.message)]).toEqual(['23514', true]);
  });
  // No tag and no parent: no integrity rule (R1-R6) applies to a parentless row, so the manager branch (P1) is what refuses it.
  it('a category with no parent is refused 42501 with the row policy text', async () => {
    const { e } = await world();
    const x = await fail(ins(ID.owner, e, { number: '6050', parent: null }));
    expect([x.code, x.message]).toEqual(['42501', RLS]);
  });
  // POLY-65's "an asset with no custodial" and "a nature class" refusals moved: an asset anywhere is admitted (account-guard-app), and an asset or a
  // nature class under a group breaks R1 / the class CHECK for every inserter (account-guard-all).
  // Mutant: poly_app allowed to name system_key (S9): refused by the column grant first.
  it('naming system_key in the INSERT is refused 42501 "permission denied for table ledger_account"', async () => {
    const { e, ded } = await world();
    const x = await fail(ins(ID.owner, e, { number: `${Number(ded.number) + 50}`, parent: ded.id, tag: 'charitable', key: 'suspense' }));
    expect([x.code, x.message]).toEqual(['42501', PERM]);
  });
  // Mutant: a category under a system account (Suspense, st_gain) is allowed: R5, 23514 for every inserter. Under a nature parent or the cards parent the
  // category's class differs from its parent's: R1.
  it.each([['suspense', /cannot sit under account/], ['st_gain', /cannot sit under account/], ['cash', /class expense differs from its parent's class asset$/], ['credit_cards', /class expense differs from its parent's class liability$/]])(
    'a category under the system account %s is refused 23514', async (key, msg) => {
      const { e } = await world();
      const p = acct(f.db, e, key as string);
      // Each row satisfies R1-R4 for its parent (the parent's own class, a tag only where the root is a group), so R5 or R1 is the refusal that speaks.
      const o = key === 'suspense' ? { cls: 'asset' } : key === 'st_gain' ? { cls: 'income', side: 'credit', tag: 'ordinary_income' } : { tag: 'charitable' };
      const x = await fail(ins(ID.owner, e, { number: `${p.number}-001`, parent: p.id, ...o }));
      expect([x.code, (msg as RegExp).test(x.message), x.message]).toEqual(['23514', true, x.message]);
    });
  // Mutant: the walk is an existence oracle: a parent in another entity answers differently from a non-member's refusal (S7).
  it("a parent in another entity is refused with the same text as a plain refusal", async () => {
    const { e, ded } = await world();
    const other = acct(f.db, f.S.otherEntity, 'deductible_expense');
    const x = await fail(ins(ID.owner, e, { number: `${Number(other.number) + 50}`, parent: other.id, tag: 'charitable' }));
    expect([x.code, x.message]).toEqual(['42501', RLS]);
    const y = await fail(ins(ID.owner, e, { number: `${Number(ded.number) + 50}`, parent: crypto.randomUUID(), tag: 'charitable' }));
    expect([y.code, y.message]).toEqual(['42501', RLS]);
  });
  // Mutant: a viewer's insert answers differently (S23: the probe must fail for RLS's own reason, not the CHECK or the trigger).
  it('a viewer inserting a perfectly valid category gets exactly the row policy text', async () => {
    const ded = acct(f.db, f.S.entity, 'deductible_expense');
    const x = await fail(ins(ID.viewer, f.S.entity, { number: `${Number(ded.number) + 50}`, parent: ded.id, tag: 'charitable' }));
    expect([x.code, x.message]).toEqual(['42501', RLS]);
  });
});

describe('S25: the number form is part of the poly_app branch (Addendum 2, P5)', () => {
  // Mutants: step of ten; a number outside the parent's block; a number that does not begin with the parent's.
  it.each([
    ['under a group root, N010 (a step of ten)', 10, false],
    ['under a group root, N050 (a multiple of 50)', 50, true],
    ['under a group root, N075 (not a multiple of 50)', 75, false],
    ['under a group root, N960 (past N950)', 960, false],
  ])('%s', async (_l, off, ok) => {
    const { e, ded } = await world();
    const n = `${Number(ded.number) + (off as number)}`;
    if (ok) await ins(ID.owner, e, { number: n, parent: ded.id, tag: 'charitable' });
    else { const x = await fail(ins(ID.owner, e, { number: n, parent: ded.id, tag: 'charitable' })); expect([x.code, x.message]).toEqual(['42501', RLS]); }
  });
  it('under N000 the suffix form N000-001 is accepted', async () => {
    const { e, ded } = await world();
    await ins(ID.owner, e, { number: `${ded.number}-001`, parent: ded.id, tag: 'charitable' });
  });
  it.each([
    ['P+1', 1, true], ['P+49', 49, true], ['P+50 (the next level-1 number)', 50, false], ['P+0', 0, false],
  ])('under a level-1 category P: %s', async (_l, off, ok) => {
    const { e, ded } = await world();
    const P = Number(ded.number) + 50;
    const p = await ins(ID.owner, e, { number: `${P}`, parent: ded.id, tag: 'charitable' });
    const n = `${P + (off as number)}`;
    if (ok) await ins(ID.owner, e, { number: n, parent: p, tag: 'charitable' });
    else { const x = await fail(ins(ID.owner, e, { number: n, parent: p, tag: 'charitable' })); expect([x.code, x.message]).toEqual(['42501', RLS]); }
  });
  it('under a level-1 P, P-001 is accepted; under a level-2 C only C-NNN is (a plain four-digit number is refused)', async () => {
    const { e, ded } = await world();
    const P = Number(ded.number) + 50;
    const p = await ins(ID.owner, e, { number: `${P}`, parent: ded.id, tag: 'charitable' });
    await ins(ID.owner, e, { number: `${P}-001`, parent: p, tag: 'charitable' });
    const c = await ins(ID.owner, e, { number: `${P + 1}`, parent: p, tag: 'charitable' });
    await ins(ID.owner, e, { number: `${P + 1}-001`, parent: c, tag: 'charitable' });
    for (const bad of [`${P + 2}`, `${P + 1}-1`, `${P + 1}-0001`]) {
      const x = await fail(ins(ID.owner, e, { number: bad, parent: c, tag: 'charitable' }));
      expect([x.code, x.message], bad).toEqual(['42501', RLS]);
    }
  });
});

describe('S6, S8: the trigger and the parent lock', () => {
  // Mutant: the trigger is not ENABLE ALWAYS (replica mode skips it).
  it('ledger_account_30_shape is a BEFORE INSERT row trigger, ENABLE ALWAYS', () => {
    expect(must(`SELECT tgenabled, (tgtype & 2) <> 0, (tgtype & 4) <> 0 FROM pg_trigger WHERE tgrelid = 'public.ledger_account'::regclass AND tgname = 'ledger_account_30_shape'`, f.db).rows).toEqual([['A', 't', 't']]);
  });
  // Mutant: the group check holding only for poly_app. The superuser (every inserter) is refused 23514 too.
  it('a superuser insert with a wrong-group tag is refused 23514 with the same message (every inserter)', async () => {
    const { e, ded } = await world();
    const r = runAs(f.db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag) VALUES ('${e}', '${Number(ded.number) + 50}', 'x', 'expense', 'debit', 'USD', '${ded.id}', 'interest');`);
    expectRefused(r, '23514', /^ledger account .+ tax tag interest does not belong to its group$/);
  });
  it('a superuser insert with the right group tag passes', async () => {
    const { e, ded } = await world();
    const r = runAs(f.db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag) VALUES ('${e}', '${Number(ded.number) + 50}', 'x', 'expense', 'debit', 'USD', '${ded.id}', 'charitable');`);
    expect(r.ok, r.err).toBe(true);
  });
  // S8 / P3: poly_app holds no UPDATE on parent_id; a rename still works. Roots, groups, system rows and categories.
  it.each(['assets', 'deductible_expense', 'suspense'])('poly_app re-parenting the system account %s is refused 42501 permission denied', async (key) => {
    const { e, liv } = await world();
    const a = acct(f.db, e, key);
    const x = await fail(upd(ID.owner, `UPDATE public.ledger_account SET parent_id = $1 WHERE id = $2`, [liv.id, a.id]));
    expect([x.code, x.message]).toEqual(['42501', PERM]);
  });
  it('poly_app re-parenting a category is refused 42501 permission denied, and renaming it succeeds', async () => {
    const { e, ded, liv } = await world();
    const c = await ins(ID.owner, e, { number: `${Number(ded.number) + 50}`, parent: ded.id, tag: 'charitable' });
    const x = await fail(upd(ID.owner, `UPDATE public.ledger_account SET parent_id = $1 WHERE id = $2`, [liv.id, c]));
    expect([x.code, x.message]).toEqual(['42501', PERM]);
    await upd(ID.owner, `UPDATE public.ledger_account SET name = $1 WHERE id = $2`, ['Renamed', c]);
    expect(must(`SELECT name FROM public.ledger_account WHERE id = '${c}'`, f.db).rows[0]![0]).toBe('Renamed');
  });
  // S9: system_key never updated by a login role.
  it('poly_app updating system_key is refused 42501 permission denied', async () => {
    const { e } = await world();
    const a = acct(f.db, e, 'suspense');
    const x = await fail(upd(ID.owner, `UPDATE public.ledger_account SET system_key = 'x' WHERE id = $1`, [a.id]));
    expect([x.code, x.message]).toEqual(['42501', PERM]);
  });
  // The second line of defence for every updater. POLY-212 (ruling §5, Addendum 1 MF2): the parent lock's tax-tag branch is gone, and 30_shape's
  // UPDATE branch refuses any role but poly_journal with the row policy's text, so the superuser now meets 42501 before the parent lock. The tag
  // rules a move must keep (R3, R4, M6) are proved on the move's own path in account-move.test.ts and account-move-guard.test.ts (G1).
  it('a superuser parent change on a tagged category is refused 42501 by 30_shape, and the parent is unchanged', async () => {
    const { e, ded, liv } = await world();
    const c = await ins(ID.owner, e, { number: `${Number(ded.number) + 50}`, parent: ded.id, tag: 'charitable' });
    expectRefused(runAs(f.db, null, `UPDATE public.ledger_account SET parent_id = '${liv.id}' WHERE id = '${c}';`), '42501', RLS);
    expect(must(`SELECT parent_id FROM public.ledger_account WHERE id = '${c}'`, f.db).rows[0]![0]).toBe(ded.id);
    // passing case: the same superuser renames the row (a column outside the guard's UPDATE OF list)
    const ok = runAs(f.db, null, `UPDATE public.ledger_account SET name = 'qa renamed' WHERE id = '${c}';`);
    expect(ok.ok, ok.err).toBe(true);
  });
});

describe('S9: column grants, pinned exactly', () => {
  const cols = (role: string, p: string) => must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.ledger_account'::regclass AND attnum > 0 AND NOT attisdropped
    AND has_column_privilege('${role}', 'public.ledger_account', attname, '${p}') ORDER BY 1`, f.db).rows.map((r) => r[0]);
  it('poly_app INSERT is unchanged (no system_key); UPDATE is exactly (inactive_at, name) (K3.1)', () => {
    expect(cols('poly_app', 'INSERT')).toEqual(['class', 'contra', 'currency', 'custodial_account_id', 'entity_id', 'name', 'nature_class', 'normal_side', 'number', 'parent_id', 'tax_tag']); // POLY-215 §2.3
    expect(cols('poly_app', 'UPDATE')).toEqual(['contra', 'inactive_at', 'name']);
  });
  it('poly_worker has no INSERT or UPDATE on ledger_account columns, and no grant on tax_tag (P7)', () => {
    for (const p of ['INSERT', 'UPDATE']) expect(cols('poly_worker', p), p).toEqual([]);
    expect(must(`SELECT has_table_privilege('poly_worker', 'public.tax_tag', 'SELECT')`, f.db).rows[0]![0]).toBe('f');
  });
  // S6: poly_journal's SELECT widened by exactly (parent_id, system_key, tax_tag); INSERT adds system_key.
  it('poly_journal SELECT is exactly (id, entity_id, custodial_account_id, class, currency, nature_class, parent_id, system_key, tax_tag, inactive_at, contra since POLY-215 §2.3, number since POLY-212 §2a); INSERT includes system_key', () => {
    expect(cols('poly_journal', 'SELECT')).toEqual(['class', 'contra', 'currency', 'custodial_account_id', 'entity_id', 'id', 'inactive_at', 'nature_class', 'number', 'parent_id', 'system_key', 'tax_tag']);
    expect(cols('poly_journal', 'INSERT')).toContain('system_key');
  });
});

describe('S10: one liability per custodial', () => {
  const mkCustodial = (e: string, name: string) => must(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${e}', '${name}', 'Bank Y', 'credit_card') RETURNING id`, f.db).rows[0]![0]!;
  const liab = (e: string, c: string, parent: string, no: string) => runAs(f.db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, custodial_account_id) VALUES ('${e}', '${no}', 'Card', 'liability', 'credit', 'USD', '${parent}', '${c}');`);
  // Mutant: no index (the second liability is stored), or a global one (two custodials cannot each have one).
  it('a second liability on one custodial is refused 23505 naming the index; two custodials with one each pass', async () => {
    const e = await entityOfType(f, ID.owner, 'trust');
    const cc = acct(f.db, e, 'credit_cards');
    const c1 = mkCustodial(e, 'c1'); const c2 = mkCustodial(e, 'c2');
    expect(liab(e, c1, cc.id, '2100-001').ok).toBe(true);
    expect(liab(e, c2, cc.id, '2100-002').ok).toBe(true);
    const idx = 'ledger_account_custodial_liability_key'; // Addendum 5 item 2
    expect(must(`SELECT indexdef FROM pg_indexes WHERE indexname = '${idx}'`, f.db).rows[0]![0]).toMatch(/UNIQUE.*\(custodial_account_id\).*liability/);
    const r = liab(e, c1, cc.id, '2100-003');
    expectRefused(r, '23505', `duplicate key value violates unique constraint "${idx}"`);
  });
});

describe('Addendum 1(a): sibling names among categories; P6 the name text check', () => {
  const mk = (e: string, parent: string, no: string, name: string) => runAs(f.db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag) VALUES ('${e}', '${no}', '${name}', 'expense', 'debit', 'USD', '${parent}', 'charitable');`);
  // Mutants: case-sensitive index; the index spanning parents or entities; custodial siblings (unmasked, share names) swept in.
  it('a same-name sibling in another case is refused 23505 on ledger_account_sibling_name_key; another parent and another entity pass', async () => {
    const { e, ded } = await world();
    const P = Number(ded.number);
    expect(mk(e, ded.id, `${P + 50}`, 'Groceries').ok).toBe(true);
    expectRefused(mk(e, ded.id, `${P + 100}`, 'GROCERIES'), '23505', 'duplicate key value violates unique constraint "ledger_account_sibling_name_key"');
    const child = must(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND number = '${P + 50}'`, f.db).rows[0]![0]!;
    expect(mk(e, child, `${P + 51}`, 'Groceries').ok, 'same name under another parent').toBe(true);
    const w2 = await world();
    expect(mk(w2.e, w2.ded.id, `${Number(w2.ded.number) + 50}`, 'Groceries').ok, 'same name in another entity').toBe(true);
  });
  it('a rename into a clash is refused 23505 for poly_app; a rename to a free name passes', async () => {
    const { e, ded } = await world();
    const P = Number(ded.number);
    await ins(ID.owner, e, { number: `${P + 50}`, name: 'One', parent: ded.id, tag: 'charitable' });
    const two = await ins(ID.owner, e, { number: `${P + 100}`, name: 'Two', parent: ded.id, tag: 'charitable' });
    const x = await fail(upd(ID.owner, `UPDATE public.ledger_account SET name = 'one' WHERE id = $1`, [two]));
    expect([x.code, x.constraint]).toEqual(['23505', 'ledger_account_sibling_name_key']);
    await upd(ID.owner, `UPDATE public.ledger_account SET name = 'Three' WHERE id = $1`, [two]);
  });
  // P6: the same character class as draft_memo_text_check, NOT VALID (existing rows are not swept).
  it('a name with a bidi override or a control character is refused 23514 on ledger_account_name_text_check; a plain name passes', async () => {
    const { e, ded } = await world();
    const P = Number(ded.number);
    for (const [i, bad] of ['a\u202eb', 'a\u0007b', 'a\u061cb', 'a\u200eb'].entries()) {
      const r = runAs(f.db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag) VALUES ('${e}', '${P + 50 * (i + 1)}', E'${bad.replace(/[\u0000-\u001f\u061c\u200e\u202e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}', 'expense', 'debit', 'USD', '${ded.id}', 'charitable');`);
      expectRefused(r, '23514', /violates check constraint "ledger_account_name_text_check"/, JSON.stringify(bad));
    }
    expect(mk(e, ded.id, `${P + 300}`, 'Plain name').ok).toBe(true);
    // POLY-190 C8: 0063 re-adds the check with the invisible characters and validates it (ruling §3 C8).
    expect(must(`SELECT convalidated FROM pg_constraint WHERE conname = 'ledger_account_name_text_check'`, f.db).rows).toEqual([['t']]);
  });
});
