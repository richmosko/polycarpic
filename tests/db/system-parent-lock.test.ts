// POLY-216f, ruling Addendum 2 (seceng-conditions.md §12 @ 0b3ad0df): the parent lock for system accounts and roots. 0054 replaces app.refuse_custodial_reparent()
// (invoker, ENABLE ALWAYS as ledger_account_40_parent_lock): it keeps the custodian and tax-tag checks, then refuses 23514
// "ledger account % is a system account; its parent cannot change" when parent_id changes and OLD.system_key IS NOT NULL OR OLD.parent_id IS NULL.
// Six cases, each with the exact text; a hand-added account still moves, and a no-op parent update passes. Red before 0054: today a manager moves any of them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { openSuper } from './helpers/ledger';
import { acct } from './helpers/chart';
import { world, type World } from './helpers/posting';
import { asUser, bodyOf, one, refusedAt, rowsOf } from './helpers/manual';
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
  // two hand-added equity accounts under the equity root (the seed's first has none): one moves under the other
  const add = (number: string, name: string) => one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
    VALUES ('${w.e}', '${number}', '${name}', 'equity', 'credit', 'USD', '${root3000}') RETURNING id`);
  handA = add('3400', 'Hand equity A');
  handB = add('3450', 'Hand equity B');
}, 120_000);
afterAll(() => disconnect());

const TEXT = (id: string) => `ledger account ${id} is a system account; its parent cannot change`;
const move = (id: string, parent: string | null) => refusedAt(w.manager, (q) => q(`UPDATE public.ledger_account SET parent_id = $1 WHERE id = $2`, [parent, id]));
const parentOf = (id: string) => rowsOf(db, `SELECT coalesce(parent_id::text, '') FROM public.ledger_account WHERE id = '${id}'`)[0]![0]!;

describe('a manager cannot move a system account or a root (the new third check)', () => {
  // Mutants: the check keyed on system_key alone (a root has none for parent_id NULL), or on parent_id NULL alone (3200 and 3100 have a parent).
  it('3200 under a hand-added equity account: refused 23514 with the ruled text, and the parent is unchanged', async () => {
    const x = await move(r3200, handA);
    expect(x).toEqual({ stage: 'insert', code: '23514', message: TEXT(r3200) });
    expect(parentOf(r3200)).toBe(root3000);
  });
  it('3100 under a hand-added equity account: refused with the ruled text', async () => {
    expect(await move(obe, handA)).toEqual({ stage: 'insert', code: '23514', message: TEXT(obe) });
    expect(parentOf(obe)).toBe(root3000);
  });
  // The cycle that leaves the recursive walks with no root: 3000 under its own descendant 3200.
  it('the root 3000 under 3200 (a cycle): refused with the ruled text, and the root stays a root', async () => {
    expect(await move(root3000, r3200)).toEqual({ stage: 'insert', code: '23514', message: TEXT(root3000) });
    expect(parentOf(root3000)).toBe('');
  });
  // The guard against over-reach: POLY-212's hand-added accounts stay movable.
  it('a hand-added equity account moves under another one: passes', async () => {
    const x = await asUser(w.manager, (q) => q(`UPDATE public.ledger_account SET parent_id = $1 WHERE id = $2 RETURNING id`, [handB, handA]));
    expect(x.length).toBe(1);
    expect(parentOf(handA)).toBe(handB);
    await asUser(w.manager, (q) => q(`UPDATE public.ledger_account SET parent_id = $1 WHERE id = $2`, [root3000, handA]));
  });
  // Mutant: the check fires on any UPDATE of the row, not on a changed parent_id.
  it('SET parent_id = parent_id on 3200 passes (the parent did not change)', async () => {
    const x = await asUser(w.manager, (q) => q(`UPDATE public.ledger_account SET parent_id = parent_id WHERE id = $1 RETURNING id`, [r3200]));
    expect(x.length).toBe(1);
  });
});

describe('it holds in replica mode, and the function is shaped as ruled', () => {
  // The trigger is ENABLE ALWAYS: session_replication_role = replica does not skip it.
  it('as the superuser in replica mode, moving 3200 is refused with the same text', async () => {
    const c = await openSuper(db, w.manager.id);
    try {
      await c.q('SET LOCAL session_replication_role = replica');
      let err: any = null;
      try { await c.q(`UPDATE public.ledger_account SET parent_id = $1 WHERE id = $2`, [handA, r3200]); } catch (e: any) { err = e; }
      expect([err?.code, err?.message]).toEqual(['23514', TEXT(r3200)]);
    } finally { await c.end(); }
    expect(parentOf(r3200)).toBe(root3000);
  });
  it('the prosrc carries the new text after the two older checks, and the function stays an invoker behind an ENABLE ALWAYS trigger', () => {
    const src = bodyOf(db, 'app.refuse_custodial_reparent()');
    expect(src).toContain('is a system account; its parent cannot change');
    // order: custodian check, tax-tag check, then the new one
    expect(src.indexOf('is a system account; its parent cannot change')).toBeGreaterThan(src.search(/custodi/i));
    expect(rowsOf(db, `SELECT prosecdef::text FROM pg_proc WHERE oid = 'app.refuse_custodial_reparent()'::regprocedure`)).toEqual([['false']]);
    expect(rowsOf(db, `SELECT tgenabled FROM pg_trigger WHERE tgname = 'ledger_account_40_parent_lock' AND NOT tgisinternal`)).toEqual([['A']]);
  });
  // Seed trees still build: the lock must not trip the seed or the template insert for a new entity.
  it('a new entity is still seeded with its tree (the lock does not fire on INSERT)', async () => {
    const other = await world(db);
    expect(Number(one(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${other.e}' AND system_key IS NOT NULL`))).toBeGreaterThan(17);
  });
});
