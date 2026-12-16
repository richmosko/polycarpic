// POLY-212d: the guards on UPDATE (ruling.md @ 58b9e544 §5, §8 audit; §10 R2, G1, G2, G3, P1, A2; seceng SC5, SC11, SC13).
// G1 and G2 need the definer's own checks out of the way, so this file plants a test-only poly_journal writer (app.qa212_writer: no checks, no plan,
// one UPDATE of the three columns) and drops it in afterAll; the afterAll then reads the catalog so a leaked copy fails here, and the SC8 pins in
// account-move-catalog.test.ts stay apart (SC11). P1 isolates 40_parent_lock by disabling 30_shape inside a rolled-back transaction.
// Every refusal asserts SQLSTATE and the ruled text; each guard has a passing case. Fixtures name the 'bare' template. Red until migration 0061.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { must } from './helpers/pg';
import { openSuper, runAs } from './helpers/ledger';
import { plant, plantBypass } from './helpers/account';
import { asUser, world, type World } from './helpers/posting';
import { RLS, T, chartRows, hand, keyId, moveSql, planSql, rowOf, rowsOk } from './helpers/move';

let db: string;
const WRITER = 'app.qa212_writer(uuid,uuid,uuid,text,text)';
beforeAll(() => {
  db = cloneMigrated();
  connect(db);
  // The planted writer: steps 7 and 8 left out (no checks, no plan). p_moved, when given, is written to app.moved_account as the definer does before step 9.
  must(`CREATE FUNCTION app.qa212_writer(p_moved uuid, p_id uuid, p_parent uuid, p_number text, p_nature text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $q$
    DECLARE n integer;
    BEGIN
      IF p_moved IS NOT NULL THEN PERFORM pg_catalog.set_config('app.moved_account', p_moved::text, true); END IF;
      IF p_parent IS NULL THEN
        UPDATE public.ledger_account SET number = p_number, nature_class = p_nature WHERE id = p_id;
      ELSE
        UPDATE public.ledger_account SET parent_id = p_parent, number = p_number, nature_class = p_nature WHERE id = p_id;
      END IF;
      GET DIAGNOSTICS n = ROW_COUNT;
      RETURN n;
    END $q$;
    ALTER FUNCTION ${WRITER} OWNER TO poly_journal;
    REVOKE ALL ON FUNCTION ${WRITER} FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION ${WRITER} TO poly_app;`, db);
});
afterAll(async () => {
  try {
    must(`DROP FUNCTION IF EXISTS ${WRITER}`, db);
    // SC11: nothing planted is left behind in this database.
    expect(must(`SELECT count(*) FROM pg_proc WHERE proname LIKE 'qa212%'`, db).rows[0]![0]).toBe('0');
    expect(must(`SELECT count(*) FROM pg_policies WHERE policyname LIKE 'qa212%'`, db).rows[0]![0]).toBe('0');
    expect(must(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgname IN ('ledger_account_30_shape', 'ledger_account_40_parent_lock') ORDER BY 1`, db).rows)
      .toEqual([['ledger_account_30_shape', 'A'], ['ledger_account_40_parent_lock', 'A']]);
  } finally { await disconnect(); }
});

type Err = { code: string; message: string } | null;
type W = { id: string; parent?: string | null; number: string; nature?: string | null; moved?: string | null };
/**
 * One transaction as the world's manager calling the planted writer for each write in order (top down). Resolves to null or the error.
 * SC13 (ruling §5 @ eb952998): the guard's walk needs app.moved_account; a write that changes the parent sets it to the row's own id unless the case
 * names `moved` (null = no set_config at all).
 */
const write = (w: World, ws: W[]): Promise<Err> =>
  asUser(w.manager, async (q) => {
    for (const x of ws) await q(`SELECT app.qa212_writer($1, $2, $3, $4, $5)`, [x.moved === undefined ? (x.parent ? x.id : null) : x.moved, x.id, x.parent ?? null, x.number, x.nature ?? null]);
  })
    .then(() => null, (x: any) => ({ code: String(x.code), message: String(x.message) }));
const tag = (w: World, parent: string, number: string, t: string) => hand(w, parent, number, { cls: 'expense', tag: t });

describe('R2: raw writes', () => {
  // Mutant: poly_app granted any of the three columns.
  it.each([['parent_id', 'parent'], ['number', "'1000-077'"], ['nature_class', "'cash'"]])('a raw poly_app UPDATE of %s is refused 42501 permission denied', async (col, v) => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    const value = v === 'parent' ? `'${keyId(w, 'alternative')}'` : v;
    const x = await asUser(w.manager, (q) => q(`UPDATE public.ledger_account SET ${col} = ${value} WHERE id = $1`, [h])).then(() => null, (e: any) => [String(e.code), String(e.message)]);
    expect(x).toEqual(['42501', 'permission denied for table ledger_account']);
    expect(rowOf(db, h)).toMatchObject({ parent: keyId(w, 'assets'), number: '1000-001', nature: null });
  });
  // As poly_journal in a manager's session. The guard returns at once on a no-op (G3), so a no-op SET reaches the policy's WITH CHECK alone.
  /** `moved` sets app.moved_account first, so SC13's walk (which runs right after the current_user check, ruling §5) lets the write reach the later checks. */
  const asJournal = async (uid: string, sql: string, p: unknown[], moved?: string) => {
    const s = await openSuper(db, uid);
    try {
      if (moved) await s.q(`SELECT set_config('app.moved_account', $1, true)`, [moved]);
      await s.q('SET LOCAL ROLE poly_journal');
      const n = (await s.q(sql, p)).length;
      await s.commit();
      return { ok: n };
    } catch (e: any) { return { code: String(e.code), message: String(e.message) }; } finally { await s.end(); }
  };
  // Mutant: the system filter dropped from WITH CHECK (a no-op write to a system row would then pass the policy).
  it('a raw poly_journal UPDATE of a system row is refused by the policy\'s WITH CHECK (42501, row-policy text); the same no-op on a hand row passes', async () => {
    const w = await world(db);
    const cash = keyId(w, 'cash');
    expect(await asJournal(w.manager.id, `UPDATE public.ledger_account SET number = number WHERE id = $1 RETURNING id`, [cash])).toEqual({ code: '42501', message: RLS });
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    expect(await asJournal(w.manager.id, `UPDATE public.ledger_account SET number = number WHERE id = $1 RETURNING id`, [h])).toEqual({ ok: 1 });
  });
  // A real change of a system row as poly_journal meets 30_shape's M1 refusal first (BEFORE triggers run before WITH CHECK).
  // SC13 comes first (no setting: its text); with the setting on the row itself, M1's text.
  it('a raw poly_journal renumber of a system row meets SC13\'s text with no setting and the guard\'s M1 text with one; nothing changes', async () => {
    const w = await world(db);
    const cash = keyId(w, 'cash');
    const sql = `UPDATE public.ledger_account SET number = '1199' WHERE id = $1 RETURNING id`;
    expect(await asJournal(w.manager.id, sql, [cash])).toEqual({ code: '23514', message: T.outsideMove(cash) });
    expect(await asJournal(w.manager.id, sql, [cash], cash)).toEqual({ code: '23514', message: T.notEditable(cash) });
    expect(rowOf(db, cash).number).toBe('1100');
  });
  // Mutant: the policy's USING without the manager check (a viewer's session as poly_journal would reach the row).
  it('a viewer\'s session as poly_journal updates no row (USING hides it: zero rows, no error)', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    expect(await asJournal(w.viewer.id, `UPDATE public.ledger_account SET number = '1000-077' WHERE id = $1 RETURNING id`, [h])).toEqual({ ok: 0 });
    expect(rowOf(db, h).number).toBe('1000-001');
  });
  // Mutant: the UPDATE branch on poly_app only (the owner role passes).
  it('a superuser UPDATE of parent_id meets the guard\'s 42501 with the row-policy text', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    const r = runAs(db, null, `UPDATE public.ledger_account SET parent_id = '${keyId(w, 'alternative')}' WHERE id = '${h}';`);
    expect([r.sqlstate, /ERROR:\s+[0-9A-Z]{5}:\s+(.*)/.exec(r.err)?.[1]]).toEqual(['42501', RLS]);
    expect(rowOf(db, h).parent).toBe(keyId(w, 'assets'));
  });
  // Ruling R2's last item says 40_parent_lock's text. With 30_shape armed, 30 (which fires first by name) refuses a custodial row with M1's text;
  // 40's own text is reached with 30 disabled (P1 below). Both are pinned.
  it('a raw poly_journal reparent of a custodial sub-account is refused: M1\'s text with 30_shape armed, 40\'s custodian text with it disabled', async () => {
    const w = await world(db);
    const to = keyId(w, 'alternative');
    const sql = `UPDATE public.ledger_account SET parent_id = $2 WHERE id = $1 RETURNING id`;
    expect(await asJournal(w.manager.id, sql, [w.cash, to])).toEqual({ code: '23514', message: T.outsideMove(w.cash) });
    expect(await asJournal(w.manager.id, sql, [w.cash, to], w.cash)).toEqual({ code: '23514', message: T.notEditable(w.cash) });
    const s = await openSuper(db, w.manager.id);
    try {
      await s.q('ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape');
      await s.q('SET LOCAL ROLE poly_journal');
      const x = await s.q(`UPDATE public.ledger_account SET parent_id = $2 WHERE id = $1`, [w.cash, to]).then(() => null, (e: any) => [String(e.code), String(e.message)]);
      expect(x).toEqual(['23514', T.custodianLock(w.cash)]);
    } finally { await s.end(); }
    expect(rowOf(db, w.cash).parent).toBe(keyId(w, 'cash'));
  });
});

describe('G3: a no-op SET passes the guard for every role', () => {
  // Mutant: the early return missing (every UPDATE naming the column is refused) or keyed on parent_id alone.
  it.each(['parent_id = parent_id', 'number = number', 'nature_class = nature_class'])('superuser `SET %s, name = …` on a system row passes', async (set) => {
    const w = await world(db);
    const cash = keyId(w, 'cash');
    const r = runAs(db, null, `UPDATE public.ledger_account SET ${set}, name = 'qa212 g3' WHERE id = '${cash}';`);
    expect(r.ok, r.err).toBe(true);
    expect(rowOf(db, cash).name).toBe('qa212 g3');
  });
});

describe('P1 / SC5: the parent lock alone (30_shape disabled inside a rolled-back transaction)', () => {
  /** Reparent as the superuser with 30_shape off; always rolled back. Resolves to null or the error. */
  const lockAlone = (id: string, to: string): Err => {
    const r = runAs(db, null, `BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape;
      UPDATE public.ledger_account SET parent_id = '${to}' WHERE id = '${id}';
      ROLLBACK;`);
    return r.ok ? null : { code: r.sqlstate ?? '', message: /ERROR:\s+[0-9A-Z]{5}:\s+(.*)/.exec(r.err)?.[1] ?? r.err };
  };
  // Mutants: F2 as first written ("custodial only": the system and root rows commit); the nature or tag branch kept (the two passing rows refused).
  it('a system row (3100), a root (3000) and a custodial sub-account each get 40\'s own text', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'equity'), '3000-001', { cls: 'equity' });
    expect(lockAlone(keyId(w, 'opening_balance_equity'), h)).toEqual({ code: '23514', message: T.systemLock(keyId(w, 'opening_balance_equity')) });
    expect(lockAlone(keyId(w, 'equity'), h)).toEqual({ code: '23514', message: T.systemLock(keyId(w, 'equity')) });
    expect(lockAlone(w.cash, keyId(w, 'alternative'))).toEqual({ code: '23514', message: T.custodianLock(w.cash) });
  });
  it('a tagged category and a nature-classed hand-added asset pass the lock', async () => {
    const w = await world(db);
    const other = tag(w, keyId(w, 'living_expense'), '7100', 'not_deductible');
    expect(lockAlone(w.expenses, other)).toBeNull();
    const n = hand(w, keyId(w, 'alternative'), '1400-001', { nature: 'alternative' });
    expect(lockAlone(n, keyId(w, 'assets'))).toBeNull();
  });
});

describe('G1: each check of the guard\'s UPDATE branch refuses with its own text when the definer\'s checks are bypassed (planted writer)', () => {
  // The passing case: the planted writer making a right move passes the guard.
  it('a well-formed write through the planted writer passes (the guard admits poly_journal)', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    expect(await write(w, [{ id: h, parent: t, number: '1000-001-001' }])).toBeNull();
    expect(rowOf(db, h)).toMatchObject({ parent: t, number: '1000-001-001' });
  });
  it('M1: a system row written by poly_journal: not_editable\'s text', async () => {
    const w = await world(db);
    const cash = keyId(w, 'cash');
    expect(await write(w, [{ id: cash, parent: keyId(w, 'alternative'), number: '1400-001', nature: 'alternative' }])).toEqual({ code: '23514', message: T.notEditable(cash) });
  });
  it('R1: an asset under Liabilities: R1\'s class text', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    expect(await write(w, [{ id: h, parent: keyId(w, 'liabilities'), number: '2000-001' }])).toEqual({ code: '23514', message: T.wrongClass(h, 'asset', 'liability') });
  });
  it('R3: an untagged expense (a planted bad row) moved inside a group: R3\'s text', async () => {
    const w = await world(db);
    const u = plantBypass(db, w.e, { number: '6050', parent: keyId(w, 'deductible_expense'), cls: 'expense' });
    expect(await write(w, [{ id: u, parent: keyId(w, 'living_expense'), number: '7100' }])).toEqual({ code: '23514', message: T.needsTag(u) });
  });
  it('R4: a living-expense category under the deductible group: R4\'s text', async () => {
    const w = await world(db);
    expect(await write(w, [{ id: w.expenses, parent: keyId(w, 'deductible_expense'), number: '6050' }])).toEqual({ code: '23514', message: T.tagGroup(w.expenses, 'not_deductible') });
  });
  it('R5: under Suspense: R5\'s text', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    expect(await write(w, [{ id: h, parent: keyId(w, 'suspense'), number: '1900-001' }])).toEqual({ code: '23514', message: T.sitUnder(h, keyId(w, 'suspense')) });
  });
  it('R6: under Cash with the nature left null: R6\'s text', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    expect(await write(w, [{ id: h, parent: keyId(w, 'cash'), number: '1100-077', nature: null }])).toEqual({ code: '23514', message: T.nature(h) });
  });
  it('R7: a plain account under a contra one: R7\'s text', async () => {
    const w = await world(db);
    const c = hand(w, keyId(w, 'assets'), '1000-001', { contra: true });
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    expect(await write(w, [{ id: h, parent: c, number: '1000-001-001' }])).toEqual({ code: '23514', message: T.contraParent(h) });
  });
  it('the cycle: under itself, and under its own child: M3\'s text', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    const k = hand(w, h, '1000-001-001');
    expect(await write(w, [{ id: h, parent: h, number: '1000-001-001' }])).toEqual({ code: '23514', message: T.cycle(h) });
    expect(await write(w, [{ id: h, parent: k, number: '1000-001-001-001' }])).toEqual({ code: '23514', message: T.cycle(h) });
  });
  it('P2: under legacy_expenses: M4\'s text', async () => {
    const w = await world(db);
    const legacy = plant(db, w.e, { number: '7990', parent: keyId(w, 'living_expense'), cls: 'expense', key: 'legacy_expenses' });
    expect(await write(w, [{ id: w.expenses, parent: legacy, number: '7990-001' }])).toEqual({ code: '23514', message: T.badParent(w.expenses, legacy) });
  });
  it('P4: an active account under an inactive parent: M4\'s text; an inactive account passes', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${t}'`, db);
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    expect(await write(w, [{ id: h, parent: t, number: '1000-001-001' }])).toEqual({ code: '23514', message: T.badParent(h, t) });
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${h}'`, db);
    expect(await write(w, [{ id: h, parent: t, number: '1000-001-001' }])).toBeNull();
  });
  it('P7: a number that does not fit under the new parent: P7\'s text', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    expect(await write(w, [{ id: h, parent: t, number: '1000-009-001' }])).toEqual({ code: '23514', message: T.p7(h, '1000-009-001', t) });
    expect(await write(w, [{ id: h, parent: keyId(w, 'deductible_expense'), number: '6051' }])).not.toBeNull(); // class first; P7's own fault is G2's
  });
  // §5 R2 and R8 cannot be reached by a move: the writer sets none of class, normal_side, contra or custodial_account_id, and M1 refuses a custodial row first.
});

describe('G2: a planted plan fault meets P7 in the guard (a check that does not share the plan\'s source)', () => {
  // Plant A: a descendant's number with one added to the last digit of its parent's part (the prefix no longer its parent's number).
  it('a descendant written as 1000-001-002-001 under 1000-001-001: P7\'s text, and the whole move rolls back', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    const k = hand(w, a, '1000-002-001');
    const plan = rowsOk(await planSql(w.manager, w.e, a, t));
    expect(plan.map((r) => r.to_number)).toEqual(['1000-001-001', '1000-001-001-001']);
    const before = chartRows(db, w.e);
    expect(await write(w, [{ id: a, parent: t, number: '1000-001-001', moved: a }, { id: k, number: '1000-001-002-001', moved: a }]))
      .toEqual({ code: '23514', message: T.p7(k, '1000-001-002-001', a) });
    expect(chartRows(db, w.e)).toEqual(before);
  });
  // Plant B: the moved account directly under a group root with one added to its last digit (N+50 becomes N+51).
  it('a category written as 6101 directly under 6000 (N+50 steps): P7\'s text', async () => {
    const w = await world(db);
    const c1 = tag(w, keyId(w, 'deductible_expense'), '6050', 'charitable');
    const c2 = tag(w, c1, '6051', 'charitable');
    expect(rowsOk(await planSql(w.manager, w.e, c2, keyId(w, 'deductible_expense'))).map((r) => r.to_number)).toEqual(['6100']);
    expect(await write(w, [{ id: c2, parent: keyId(w, 'deductible_expense'), number: '6101' }])).toEqual({ code: '23514', message: T.p7(c2, '6101', keyId(w, 'deductible_expense')) });
  });
});

describe('A2 / SC13: app.moved_account', () => {
  // SC13 (seceng-212, P17): the definer resets the setting at its end, so a later write in the same transaction does not inherit the move's id.
  // Plant: drop the closing reset, and the renumber commits.
  it('in one transaction, a move and then the planted writer renumbering a row under the moved account with no set_config: SC13\'s text, nothing kept', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    const k = hand(w, a, '1000-002-001');
    const err = await asUser(w.manager, async (q) => {
      await q(`SELECT * FROM app.move_ledger_account($1, $2, $3, $4)`, [w.e, a, t, ['1000-001-001', '1000-001-001-001']]);
      await q(`SELECT app.qa212_writer(NULL, $1, NULL, '1000-001-001-005', NULL)`, [k]);
    }).then(() => null, (x: any) => ({ code: String(x.code), message: String(x.message) }));
    expect(err).toEqual({ code: '23514', message: T.outsideMove(k) });
    expect([rowOf(db, a).number, rowOf(db, k).number]).toEqual(['1000-002', '1000-002-001']);
    // The passing twin: the same renumber naming the moved account.
    expect(await asUser(w.manager, async (q) => {
      await q(`SELECT * FROM app.move_ledger_account($1, $2, $3, $4)`, [w.e, a, t, ['1000-001-001', '1000-001-001-001']]);
      await q(`SELECT app.qa212_writer($1, $2, NULL, '1000-001-001-005', NULL)`, [a, k]);
    }).then(() => null, (x: any) => String(x.message))).toBeNull();
    expect(rowOf(db, k).number).toBe('1000-001-001-005');
  });
  const renumbered = (e: string) => must(`SELECT payload->>'account_id', payload->>'moved_account_id' FROM public.audit_event WHERE entity_id = '${e}' AND kind = 'account.renumbered' ORDER BY 1`, db).rows;
  // Mutant: the audit reads a caller-set setting (a foreign id lands in the payload).
  it('a caller that sets app.moved_account to another entity\'s account and then moves: every renumbered row carries the moved account\'s id', async () => {
    const w = await world(db);
    const o = await world(db);
    const foreign = hand(o, keyId(o, 'assets'), '1000-001');
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    const k = hand(w, a, '1000-002-001');
    const nums = rowsOk(await planSql(w.manager, w.e, a, t)).map((r) => r.to_number);
    await asUser(w.manager, async (q) => {
      await q(`SELECT set_config('app.moved_account', $1, true)`, [foreign]);
      await q(`SELECT * FROM app.move_ledger_account($1, $2, $3, $4::text[])`, [w.e, a, t, nums]);
    });
    expect(renumbered(w.e)).toEqual([[k, a]]);
  });
  // SC13 lives in 30_shape's UPDATE branch (ruling §5 @ eb952998): the walk from NEW.id (itself included) must reach the setting.
  // Plant (A2): drop the guard's walk, and the foreign-id case commits. Mutant: a check of "set" alone, not "reached in the entity".
  it('a renumber through the planted writer with no setting raises SC13\'s text; with a foreign id it raises too; with the ancestor\'s id it passes', async () => {
    const w = await world(db);
    const o = await world(db);
    const foreign = hand(o, keyId(o, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    const k = hand(w, a, '1000-002-001');
    const sib = hand(w, keyId(w, 'assets'), '1000-003');
    expect(await write(w, [{ id: k, number: '1000-002-005', moved: null }])).toEqual({ code: '23514', message: T.outsideMove(k) });
    expect(await write(w, [{ id: k, number: '1000-002-005', moved: foreign }])).toEqual({ code: '23514', message: T.outsideMove(k) });
    expect(await write(w, [{ id: k, number: '1000-002-005', moved: sib }])).toEqual({ code: '23514', message: T.outsideMove(k) }); // in the entity, not above k
    expect(rowOf(db, k).number).toBe('1000-002-001');
    expect(await write(w, [{ id: k, number: '1000-002-005', moved: a }])).toBeNull();
    expect(renumbered(w.e)).toEqual([[k, a]]);
  });
  // On the moved row (parent_id changes) the setting must equal NEW.id itself.
  it('a reparent through the planted writer with the setting on its parent (not itself) raises SC13\'s text; with its own id it passes', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    expect(await write(w, [{ id: a, parent: t, number: '1000-001-001', moved: keyId(w, 'assets') }])).toEqual({ code: '23514', message: T.outsideMove(a) });
    expect(await write(w, [{ id: a, parent: t, number: '1000-001-001', moved: null }])).toEqual({ code: '23514', message: T.outsideMove(a) });
    expect(await write(w, [{ id: a, parent: t, number: '1000-001-001', moved: a }])).toBeNull();
  });
  it('the setting is empty after a move\'s transaction', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    hand(w, a, '1000-002-001');
    const nums = rowsOk(await planSql(w.manager, w.e, a, t)).map((r) => r.to_number);
    rowsOk(await moveSql(w.manager, w.e, a, t, nums));
    for (let i = 0; i < 4; i++) {
      const v = await asUser(w.manager, (q) => q(`SELECT coalesce(current_setting('app.moved_account', true), '') AS v`));
      expect(v[0].v).toBe('');
    }
  });
});
