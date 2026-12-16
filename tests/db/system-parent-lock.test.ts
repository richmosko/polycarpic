// POLY-216f, ruling Addendum 2 (seceng-conditions.md §12 @ 0b3ad0df): the parent lock for system accounts and roots. 0054 replaces app.refuse_custodial_reparent()
// (invoker, ENABLE ALWAYS as ledger_account_40_parent_lock): it keeps the custodian and tax-tag checks, then refuses 23514
// "ledger account % is a system account; its parent cannot change" when parent_id changes and OLD.system_key IS NOT NULL OR OLD.parent_id IS NULL.
// Six cases, each with the exact text; a hand-added account still moves, and a no-op parent update passes. Red before 0054.
//
// FINDING (sent to architect-216): Addendum 2 says a manager may move any root or system account today (poly_app UPDATE (parent_id), 0034:20). 0050:138 REVOKEd that
// column from poly_app (S8: no login role moves an account), so a manager's UPDATE of parent_id is 42501 before any trigger. The lock therefore binds the superuser
// and the definers; the cases run as the superuser, and the manager's own answer is pinned as the control that the privilege stays revoked.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { openSuper } from './helpers/ledger';
import { acct } from './helpers/chart';
import { world, type World } from './helpers/posting';
import { bodyOf, one, refusedAt, rowsOf } from './helpers/manual';
import { reconAccount } from './helpers/adjust';

let db: string;
let w: World;
let r3200: string;
let obe: string;
let root3000: string;
let handA: string;
let handB: string;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  r3200 = reconAccount(db, w.e) ?? '';
  obe = acct(db, w.e, 'opening_balance_equity').id;
  root3000 = acct(db, w.e, 'equity').id;
  // two hand-added equity accounts under the equity root: one moves under the other
  const add = (number: string, name: string) => one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
    VALUES ('${w.e}', '${number}', '${name}', 'equity', 'credit', 'USD', '${root3000}') RETURNING id`);
  handA = add('3400', 'Hand equity A');
  handB = add('3450', 'Hand equity B');
}, 120_000);
afterAll(() => disconnect());

const TEXT = (id: string) => `ledger account ${id} is a system account; its parent cannot change`;
const parentOf = (id: string) => rowsOf(db, `SELECT coalesce(parent_id::text, '') FROM public.ledger_account WHERE id = '${id}'`)[0]![0]!;
/**
 * One UPDATE of parent_id as the superuser; resolves to what it threw, or null. The trigger is an invoker, so it binds every role that can reach the column.
 * POLY-212 (ruling §5): 30_shape now fires on UPDATE OF parent_id and refuses every role but poly_journal first, so the parent lock is isolated here by
 * disabling 30_shape inside the same transaction (seceng-212-read SC5). A refusal rolls the ALTER back; a pass re-arms it ALWAYS before the commit.
 * `shape: true` leaves 30_shape armed (the control below).
 */
async function superMove(id: string, parent: string | null, replica = false, shape = false): Promise<{ code?: string; message?: string } | null> {
  const c = await openSuper(db, w.manager.id);
  try {
    if (replica) await c.q('SET LOCAL session_replication_role = replica');
    if (!shape) await c.q('ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape');
    await c.q(`UPDATE public.ledger_account SET parent_id = $1 WHERE id = $2`, [parent, id]);
    if (!shape) await c.q('ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape');
    await c.commit();
    return null;
  } catch (e: any) {
    return { code: e.code, message: e.message };
  } finally { await c.end(); }
}

describe('the lock refuses a move of a system account or a root (the new third check)', () => {
  // Mutants: the check keyed on system_key alone (a root has none for parent_id NULL), or on parent_id NULL alone (3200 and 3100 have a parent).
  it('3200 under a hand-added equity account: refused 23514 with the ruled text, and the parent is unchanged', async () => {
    expect(await superMove(r3200, handA)).toEqual({ code: '23514', message: TEXT(r3200) });
    expect(parentOf(r3200)).toBe(root3000);
  });
  it('3100 under a hand-added equity account: refused with the ruled text', async () => {
    expect(await superMove(obe, handA)).toEqual({ code: '23514', message: TEXT(obe) });
    expect(parentOf(obe)).toBe(root3000);
  });
  // The cycle that leaves the recursive walks with no root: 3000 under its own descendant 3200.
  it('the root 3000 under 3200 (a cycle): refused with the ruled text, and the root stays a root', async () => {
    expect(await superMove(root3000, r3200)).toEqual({ code: '23514', message: TEXT(root3000) });
    expect(parentOf(root3000)).toBe('');
  });
  // The guard against over-reach: POLY-212's hand-added accounts stay movable.
  it('a hand-added equity account moves under another one: passes', async () => {
    expect(await superMove(handA, handB)).toBeNull();
    expect(parentOf(handA)).toBe(handB);
    expect(await superMove(handA, root3000)).toBeNull();
  });
  // Mutant: the check fires on any UPDATE of the row, not on a changed parent_id.
  it('setting 3200 to the parent it already has passes (the parent did not change)', async () => {
    expect(await superMove(r3200, root3000)).toBeNull();
    // POLY-212 G3: with 30_shape armed too, a no-op parent write on a system row passes (the UPDATE branch returns at once).
    expect(await superMove(r3200, root3000, false, true)).toBeNull();
  });
  // POLY-212: with 30_shape armed the superuser never reaches the parent lock; the move's one path is app.move_ledger_account.
  it('control: with 30_shape armed, the superuser\'s move of a hand-added account is refused 42501 with the row-policy text, and 30_shape is ALWAYS again after every case', async () => {
    expect(await superMove(handA, handB, false, true)).toEqual({ code: '42501', message: 'new row violates row-level security policy for table "ledger_account"' });
    expect(parentOf(handA)).toBe(root3000);
    expect(rowsOf(db, `SELECT tgenabled FROM pg_trigger WHERE tgname = 'ledger_account_30_shape'`)).toEqual([['A']]);
  });
  it('control: a manager has no UPDATE on parent_id at all: 42501 "permission denied for table ledger_account", before any trigger (0050:138, S8)', async () => {
    const x = await refusedAt(w.manager, (q) => q(`UPDATE public.ledger_account SET parent_id = $1 WHERE id = $2`, [handA, r3200]));
    expect(x).toEqual({ stage: 'insert', code: '42501', message: 'permission denied for table ledger_account' });
    expect(parentOf(r3200)).toBe(root3000);
  });
});

describe('it holds in replica mode, and the function is shaped as ruled', () => {
  // The trigger is ENABLE ALWAYS: session_replication_role = replica does not skip it.
  it('as the superuser in replica mode, moving 3200 is refused with the same text', async () => {
    expect(await superMove(r3200, handA, true)).toEqual({ code: '23514', message: TEXT(r3200) });
    expect(parentOf(r3200)).toBe(root3000);
  });
  it('the prosrc carries the new text after the two older checks, and the function stays an invoker behind an ENABLE ALWAYS trigger', () => {
    const src = bodyOf(db, 'app.refuse_custodial_reparent()');
    expect(src).toContain('is a system account; its parent cannot change');
    expect(src.indexOf('is a system account; its parent cannot change')).toBeGreaterThan(src.search(/custodi/i));
    expect(rowsOf(db, `SELECT prosecdef::text FROM pg_proc WHERE oid = 'app.refuse_custodial_reparent()'::regprocedure`)).toEqual([['false']]);
    expect(rowsOf(db, `SELECT tgenabled FROM pg_trigger WHERE tgname = 'ledger_account_40_parent_lock' AND NOT tgisinternal`)).toEqual([['A']]);
  });
  // Seed trees still build: the lock must not trip the template insert for a new entity.
  it('a new entity is still seeded with its tree (the lock does not fire on INSERT)', async () => {
    const other = await world(db);
    expect(Number(one(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${other.e}' AND system_key IS NOT NULL`))).toBeGreaterThan(17);
  });
});
