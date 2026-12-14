// POLY-210g §10.7, §5, K6: removing an account that nothing has ever used, through the definer app.remove_ledger_account(entity, account), called
// as poly_app through a real session. The five foreign keys refuse a used account (23503, the constraint named); system and custodial accounts are
// refused 23514; a viewer, a non-member and a missing or foreign account get the row-policy 42501. Each case names its mutant.
// Red today: the definer does not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { acct } from './helpers/chart';
import { RLS, plant } from './helpers/account';
import { asUser, count, handPost, legs, one, raw, type User, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { must } from './helpers/pg';
import { openSuper, runAs } from './helpers/ledger';
import { connect, disconnect } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

type Err = { code: string; message: string; constraint?: string };
/** The definer as `u`; resolves to null on success, else the database error. */
const rm = (u: User, e: string, id: string): Promise<Err | null> =>
  asUser(u, (q) => q(`SELECT app.remove_ledger_account($1, $2)`, [e, id])).then(() => null, (x: any) => ({ code: String(x.code), message: String(x.message), constraint: x.constraint }));
const exists = (id: string) => count(db, `SELECT count(*) FROM public.ledger_account WHERE id = '${id}'`) === 1;
const hand = (w: World, parentKey: string, number: string, o: { cls?: string; tag?: string } = {}) => plant(db, w.e, { number, parent: acct(db, w.e, parentKey).id, cls: o.cls ?? 'asset', tag: o.tag });
const asSuper = (w: World, sql: string) => must(`BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${w.manager.id}', NULL, 'session');\n${sql}\nCOMMIT;`, db);

describe('what is removed', () => {
  // Mutants: the delete path absent; the audit missing; write_seq not bumped; a name in the payload.
  it('an unused hand-added account is removed, with one account.removed event (ids, number, class, tag, no name) and one write_seq bump', async () => {
    const w = await world(db);
    const id = hand(w, 'assets', '1000-001');
    const seq = Number(one(db, `SELECT seq FROM app.entity_write_seq WHERE entity_id = '${w.e}'`));
    expect(await rm(w.manager, w.e, id)).toBeNull();
    expect(exists(id)).toBe(false);
    const ev = must(`SELECT payload::text FROM public.audit_event WHERE kind = 'account.removed' AND payload->>'account_id' = '${id}'`, db).rows;
    expect(ev.length).toBe(1);
    expect(Object.keys(JSON.parse(ev[0]![0]!)).sort()).toEqual(['account_id', 'class', 'number', 'parent_id', 'tax_tag']);
    expect(Number(one(db, `SELECT seq FROM app.entity_write_seq WHERE entity_id = '${w.e}'`)) - seq).toBe(1);
  });
  it('an unused category is removed too', async () => {
    const w = await world(db);
    const id = hand(w, 'deductible_expense', '6050', { cls: 'expense', tag: 'charitable' });
    expect(await rm(w.owner, w.e, id)).toBeNull();
    expect(exists(id)).toBe(false);
  });
});

describe('an account that has been used is refused 23503 on the named foreign key, and stays', () => {
  const stays = async (w: World, id: string, constraint: string) => {
    const x = await rm(w.manager, w.e, id);
    expect([x?.code, x?.constraint]).toEqual(['23503', constraint]);
    expect(exists(id)).toBe(true);
  };
  it('a posted line: journal_line_account_fk', async () => {
    const w = await world(db);
    const id = hand(w, 'assets', '1000-001');
    const r = raw(w);
    await handPost(w, w.manager, [r], legs(w, r, id)); // an imported entry (a draft links it), through the database's own checks
    await stays(w, id, 'journal_line_account_fk');
  });
  it('a draft line: draft_line_account_fk', async () => {
    const w = await world(db);
    const id = hand(w, 'deductible_expense', '6050', { cls: 'expense', tag: 'charitable' });
    const r = raw(w);
    asSuper(w, `INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ('${w.e}', '${r.id}');
      INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount) SELECT '${w.e}', id, 1, '${id}', 'debit', 84.20 FROM public.draft WHERE raw_transaction_id = '${r.id}';`);
    await stays(w, id, 'draft_line_account_fk');
  });
  it('a rule: rule_offset_account_fk', async () => {
    const w = await world(db);
    const id = hand(w, 'deductible_expense', '6050', { cls: 'expense', tag: 'charitable' });
    const r = raw(w);
    asSuper(w, `INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ('${w.e}', 'contains', 'acme', '${id}', '${r.id}');`);
    await stays(w, id, 'rule_offset_account_fk');
  });
  it('a bank category map: provider_category_map_account_fk', async () => {
    const w = await world(db);
    const id = hand(w, 'deductible_expense', '6050', { cls: 'expense', tag: 'charitable' });
    asSuper(w, `INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id, created_by) VALUES ('${w.e}', 'fake', 'FOOD', '${id}', '${w.manager.id}');`);
    await stays(w, id, 'provider_category_map_account_fk');
  });
  it('a child account: ledger_account_parent_fk', async () => {
    const w = await world(db);
    const p = hand(w, 'liabilities', '2000-001', { cls: 'liability' });
    plant(db, w.e, { number: '2000-001-001', parent: p, cls: 'liability' });
    await stays(w, p, 'ledger_account_parent_fk');
  });
});

describe('what is never removed, and who may not', () => {
  it.each(['suspense', 'cash', 'assets', 'deductible_expense'])('the system account %s is refused 23514 "is a system or custodial account; it cannot be removed"', async (k) => {
    const w = await world(db);
    const id = acct(db, w.e, k).id;
    const x = await rm(w.manager, w.e, id);
    expect([x?.code, /^ledger account .+ is a system or custodial account; it cannot be removed$/.test(x?.message ?? '')]).toEqual(['23514', true]);
    expect(exists(id)).toBe(true);
  });
  it('a custodial sub-account is refused 23514', async () => {
    const w = await world(db);
    const { custodialOf } = await import('./helpers/posting');
    const chk = await custodialOf(db, w.e, w.manager.handle, 'checking');
    const x = await rm(w.manager, w.e, chk.account!);
    expect([x?.code, /cannot be removed$/.test(x?.message ?? '')]).toEqual(['23514', true]);
    expect(exists(chk.account!)).toBe(true);
  });
  // Mutants (K6.1, K7): a viewer allowed; a non-member answered differently; a foreign or missing id distinguishable.
  // Mutant: the definer deletes by id alone. A manager of both entities passes RLS on both, so only the entity argument can refuse.
  it('a manager of both entities naming the wrong entity for an account is refused 42501, and the account stays', async () => {
    const w = await world(db);
    const other = await world(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${other.e}', '${w.manager.id}', 'manager')`, db);
    const theirs = hand(other, 'assets', '1000-001');
    const x = await rm(w.manager, w.e, theirs);
    expect([x?.code, x?.message]).toEqual(['42501', RLS]);
    expect(exists(theirs)).toBe(true);
  });
  it('a viewer, a non-member, a foreign account and a missing account all get 42501 with the row policy text, and nothing is removed', async () => {
    const w = await world(db);
    const other = await world(db);
    const id = hand(w, 'assets', '1000-001');
    const theirs = hand(other, 'assets', '1000-001');
    const got = [await rm(w.viewer, w.e, id), await rm(w.outsider, w.e, id), await rm(w.manager, w.e, theirs), await rm(w.manager, w.e, '00000000-0000-4000-8000-00000000beef')];
    for (const x of got) expect([x?.code, x?.message]).toEqual(['42501', RLS]);
    expect(exists(id) && exists(theirs)).toBe(true);
  });
});

describe('the delete guard is narrow (catalog)', () => {
  const q = (sql: string) => must(sql, db).rows;
  // Mutant: poly_app holds DELETE on a journal-family table, or a general delete policy.
  it('poly_app holds no DELETE on ledger_account and EXECUTE on the definer only; poly_journal owns it', () => {
    expect(q(`SELECT has_table_privilege('poly_app', 'public.ledger_account', 'DELETE'), has_function_privilege('poly_app', 'app.remove_ledger_account(uuid, uuid)', 'EXECUTE')`)).toEqual([['f', 't']]);
    expect(q(`SELECT pg_get_userbyid(proowner), prosecdef FROM pg_proc WHERE oid = 'app.remove_ledger_account(uuid, uuid)'::regprocedure`)).toEqual([['poly_journal', 't']]);
  });
  // Mutant (K6.2): a later CASCADE turns removal into silent deletion of drafts, rules or lines.
  it('every foreign key that references ledger_account is NO ACTION or RESTRICT', () => {
    expect(q(`SELECT conname, confdeltype FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public.ledger_account'::regclass AND confdeltype NOT IN ('a', 'r')`)).toEqual([]);
    expect(Number(q(`SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public.ledger_account'::regclass`)[0]![0])).toBeGreaterThanOrEqual(5);
  });
  // Mutant: another poly_journal definer deletes a system row (the refuse functions let poly_journal through).
  it('no poly_journal function other than remove_ledger_account deletes from ledger_account', () => {
    const rows = q(`SELECT p.proname FROM pg_proc p WHERE pg_get_userbyid(p.proowner) = 'poly_journal' AND p.prosrc ~* 'delete\\s+from\\s+(public\\.)?ledger_account' AND p.proname <> 'remove_ledger_account'`);
    expect(rows).toEqual([]);
  });
  it('a poly_journal DELETE of a system row does not delete it (the guard re-checks the row itself)', () => {
    runAs(db, 'poly_journal', `DELETE FROM public.ledger_account WHERE system_key = 'suspense';`);
    expect(count(db, `SELECT count(*) FROM public.ledger_account WHERE system_key = 'suspense'`)).toBeGreaterThan(0);
    const w = must(`SELECT count(*) FROM public.ledger_account WHERE system_key = 'suspense' AND entity_id IN (SELECT id FROM public.entity)`, db).rows[0]![0];
    expect(Number(w)).toBe(count(db, `SELECT count(*) FROM public.entity WHERE purged_at IS NULL`));
  });
});

describe('the delete policy of poly_journal is a guard of its own (K6.1, seceng rider: the manager check in the delete path as depth)', () => {
  const del = async (uid: string, id: string) => {
    const s = await openSuper(db, uid);
    try {
      await s.q('SET LOCAL ROLE poly_journal');
      const r = await s.q(`DELETE FROM public.ledger_account WHERE id = $1 RETURNING id`, [id]).then((x) => ({ rows: x.length, err: null as string | null }), (e: any) => ({ rows: -1, err: `${e.code} ${e.message}` }));
      if (r.err === null) await s.commit();
      return r;
    } finally { await s.end(); }
  };
  // Mutant: the policy loses its has_role test. The row then reaches refuse_journal_row, which refuses with its own error, so the viewer's attempt is no longer a silent 0 rows.
  it('a viewer session deleting through poly_journal sees no row (the policy hides it): zero rows, no error, the account stays', async () => {
    const w = await world(db);
    const id = hand(w, 'assets', '1000-001');
    expect(await del(w.viewer.id, id)).toEqual({ rows: 0, err: null });
    expect(exists(id)).toBe(true);
  });
  it('twin: a manager session deletes the same row through the same path', async () => {
    const w = await world(db);
    const id = hand(w, 'assets', '1000-001');
    expect(await del(w.manager.id, id)).toEqual({ rows: 1, err: null });
    expect(exists(id)).toBe(false);
  });
  it('the policy does not reach a system account: even a manager session sees zero rows for it', async () => {
    const w = await world(db);
    const sys = acct(db, w.e, 'suspense').id;
    expect(await del(w.manager.id, sys)).toEqual({ rows: 0, err: null });
    expect(exists(sys)).toBe(true);
  });
});
