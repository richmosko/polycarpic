// POLY-222: the mover app.route_import_drafts(successor, drafts), every check pinned as raw SQL with no application gate (ruling §2.3; traps 5
// and 11; seceng SC1, SC2). As poly_app in a withSession transaction, or by SET LOCAL ROLE poly_app inside a planted superuser transaction that
// never commits (openPlanted) when the caller's identity must be one the product cannot give it. Texts: ruling @ c3ba985c, verbatim.
// Each refusal asserts SQLSTATE and the whole text, and that no draft left E. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect, signedIn } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { lockOnly } from './helpers/locked';
import { must } from './helpers/pg';
import { asUser, type Q, type World } from './helpers/posting';
import { line, openPlanted } from './helpers/manual';
import { correctImport, importBody } from './helpers/import-correct';
import { LIVE, M, draftState, draftsOn, entryOfDraft, grouped, refusalOf, reverseRaw, route, successorLines, successorRaw, type Grouped } from './helpers/import-ungroup';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

const three = () => grouped(w, [{ amount: '-10.25' }, { amount: '-11.25' }, { amount: '-12.25' }]);
const UNKNOWN = '00000000-0000-4000-8000-00000000beef';
/** Every draft of E still links E (nothing moved). */
const unmoved = (E: Grouped) => expect(E.drafts.map((d) => entryOfDraft(db, d)), 'no draft left E').toEqual(E.drafts.map(() => E.entry));

/** As the manager: V of E and one successor R header; then `fn`. The transaction is expected to abort. */
async function refusedAfterStage(E: Grouped, fn: (q: Q, R: string, V: string) => Promise<unknown>): Promise<{ code: string; message: string }> {
  return refusalOf(asUser(w.manager, async (q) => { const V = await reverseRaw(q, E.entry); const R = await successorRaw(q, E.entry); await fn(q, R, V); }));
}
/** A planted superuser transaction: the manager's session marker, V and R written, then the marker rewritten by `identity`, then SET LOCAL ROLE poly_app. */
async function plantedCall(E: Grouped, identity: (q: Q) => Promise<unknown>, drafts: string[]): Promise<{ code: string; message: string }> {
  const p = await openPlanted(db, w.manager.id);
  try {
    await reverseRaw(p.q, E.entry);
    const R = await successorRaw(p.q, E.entry);
    await identity(p.q);
    await p.q(`SET LOCAL ROLE poly_app`);
    return await refusalOf(route(p.q, R, drafts));
  } finally { await p.end(); }
}

// ------------------------------------------------------------------ the positive case (every refusal below is a variant of it)
describe('the mover admits the ungroup it exists for (ruling §2.3; trap 3)', () => {
  it('as poly_app: V, then R1 routed two drafts and R2 routed one, each call returning its count; the transaction commits and no draft is left on E  [red if: no route_import_drafts, or X5 still moves every draft at R1\'s insert]', async () => {
    const E = await three();
    const before = draftState(db, E.drafts);
    const [R1, R2, n1, n2] = await asUser(w.manager, async (q) => {
      await reverseRaw(q, E.entry);
      const r1 = await successorRaw(q, E.entry);
      expect((await q(`SELECT count(*)::int AS n FROM public.draft WHERE entry_id = $1`, [r1]))[0].n, 'R1\'s insert moved no draft (X5 narrowed, A3)').toBe(0);
      await successorLines(q, w, E, r1, [0, 1]);
      const a = await route(q, r1, [E.drafts[0]!, E.drafts[1]!]);
      const r2 = await successorRaw(q, E.entry);
      await successorLines(q, w, E, r2, [2]);
      const b = await route(q, r2, [E.drafts[2]!]);
      return [r1, r2, a, b] as const;
    });
    expect([n1, n2]).toEqual([2, 1]);
    expect(draftsOn(db, R1)).toEqual([E.drafts[0]!, E.drafts[1]!].sort());
    expect(draftsOn(db, R2)).toEqual([E.drafts[2]!]);
    expect(draftsOn(db, E.entry)).toEqual([]);
    expect(draftState(db, E.drafts), 'version, actor, memo, updated_at unchanged: only entry_id moved').toEqual(before);
  });
});

// ------------------------------------------------------------------ step 1
describe('step 1: a session user is required (SC1)', () => {
  it('a non-session marker (kind auth, the user kept) on the transaction is 42501 "no user in context"  [red if: step 1 reads only current_user_id()]', async () => {
    const E = await three();
    expect(await plantedCall(E, (q) => q(`UPDATE app.tx_identity SET kind = 'auth' WHERE xid = pg_current_xact_id()`), [E.drafts[0]!])).toEqual(M.NO_USER);
    unmoved(E);
  });
  it('no marker at all is 42501 "no user in context"  [red if: step 1 removed]', async () => {
    const E = await three();
    expect(await plantedCall(E, (q) => q(`DELETE FROM app.tx_identity WHERE xid = pg_current_xact_id()`), [E.drafts[0]!])).toEqual(M.NO_USER);
    unmoved(E);
  });
});

// ------------------------------------------------------------------ step 2
describe('step 2: the target is an import successor written in this transaction (trap 5)', () => {
  it('E itself (import, replaces nothing) is 42501 with the ruled text naming E  [red if: replaces_entry_id IS NOT NULL dropped]', async () => {
    const E = await three();
    expect(await refusedAfterStage(E, (q) => route(q, E.entry, [E.drafts[0]!]))).toEqual(M.NOT_SUCCESSOR(E.entry));
    unmoved(E);
  });
  it('an import entry written in this transaction that replaces nothing is 42501 naming it  [red if: replaces_entry_id IS NOT NULL dropped (plant M3)]', async () => {
    const E = await three();
    let x = '';
    const f = await refusedAfterStage(E, async (q) => {
      x = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) SELECT entity_id, posting_date, 'qa plain import', 'import' FROM public.journal_entry WHERE id = $1 RETURNING id`, [E.entry]))[0].id as string;
      return route(q, x, [E.drafts[0]!]);
    });
    expect(f).toEqual(M.NOT_SUCCESSOR(x));
    unmoved(E);
  });
  it('the reversal V is 42501 naming V  [red if: reverses_entry_id IS NULL dropped]', async () => {
    const E = await three();
    let v = '';
    const f = await refusedAfterStage(E, (q, _R, V) => { v = V; return route(q, V, [E.drafts[0]!]); });
    expect(f).toEqual(M.NOT_SUCCESSOR(v));
    unmoved(E);
  });
  it('a successor of the same entry marked other than import (planted: source_ref NULL refused by journal_entry_marked, so a hand marker) is 42501  [red if: source_ref = \'import\' dropped]', async () => {
    // A hand-marked replacement of an import is refused by repoint step 1 at its insert (S1), so it can only exist planted with the trigger off.
    const E = await three();
    const p = await openPlanted(db, w.manager.id);
    try {
      await p.q(`ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_41_import_repoint`);
      await reverseRaw(p.q, E.entry);
      const R = await successorRaw(p.q, E.entry, 'manual');
      await p.q(`SET LOCAL ROLE poly_app`);
      expect(await refusalOf(route(p.q, R, [E.drafts[0]!]))).toEqual(M.NOT_SUCCESSOR(R));
    } finally { await p.end(); }
    unmoved(E);
  });
  it('a successor committed in an EARLIER transaction (a 1→1 correction\'s R0) is 42501 naming R0  [red if: created_txid = pg_current_xact_id() dropped]', async () => {
    const E0 = await grouped(w, [{ amount: '-5.00' }]);
    const c = await correctImport(w, w.manager, E0.entry, importBody([line(w.suspense, 'debit', '5.00')]));
    const R0 = c.replacement.entryId;
    const E = await three();
    expect(await refusedAfterStage(E, (q) => route(q, R0, [E.drafts[0]!]))).toEqual(M.NOT_SUCCESSOR(R0));
    expect(await refusalOf(asUser(w.manager, (q) => route(q, R0, [E0.drafts[0]!]))), 'R0 routing its own draft, alone').toEqual(M.NOT_SUCCESSOR(R0));
    expect(entryOfDraft(db, E0.drafts[0]!)).toBe(R0);
    unmoved(E);
  });
  it('an unknown id is 42501 naming it  [red if: a missing successor passes]', async () => {
    const E = await three();
    expect(await refusedAfterStage(E, (q) => route(q, UNKNOWN, [E.drafts[0]!]))).toEqual(M.NOT_SUCCESSOR(UNKNOWN));
    unmoved(E);
  });
});

// ------------------------------------------------------------------ step 3
describe('step 3: only a manager on an unlocked seat routes (SC1)', () => {
  it('a viewer\'s marker on the same transaction is 42501 "a draft is routed only by a manager"  [red if: has_role(…, \'manager\') dropped]', async () => {
    const E = await three();
    expect(await plantedCall(E, (q) => q(`UPDATE app.tx_identity SET user_id = $1 WHERE xid = pg_current_xact_id()`, [w.viewer.id]), [E.drafts[0]!])).toEqual(M.NOT_MANAGER);
    unmoved(E);
  });
  it('a manager whose seat is locked is 42501 the same text  [red if: seat_locked dropped]', async () => {
    const E = await three();
    const locked = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${locked.id}', 'manager')`, db);
    lockOnly(db, locked.id);
    expect(await plantedCall(E, (q) => q(`UPDATE app.tx_identity SET user_id = $1 WHERE xid = pg_current_xact_id()`, [locked.id]), [E.drafts[0]!])).toEqual(M.NOT_MANAGER);
    unmoved(E);
  });
  it('the positive beside both: the manager\'s own marker in the same planted form passes step 3 (and fails only at commit, never here)  [the passing case]', async () => {
    const E = await three();
    const p = await openPlanted(db, w.manager.id);
    try {
      await reverseRaw(p.q, E.entry);
      const R = await successorRaw(p.q, E.entry);
      await p.q(`SET LOCAL ROLE poly_app`);
      expect(await route(p.q, R, [E.drafts[0]!])).toBe(1);
    } finally { await p.end(); }
    unmoved(E);
  });
});

// ------------------------------------------------------------------ step 4
describe('step 4: the list is 1 to 200 distinct ids (SC1)', () => {
  const cases: [string, (E: Grouped) => (string | null)[] | null][] = [
    ['NULL', () => null],
    ['empty', () => []],
    ['201 ids', (E) => [E.drafts[0]!, ...Array.from({ length: 200 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)]],
    ['a NULL element', (E) => [E.drafts[0]!, null]],
    ['a duplicate', (E) => [E.drafts[0]!, E.drafts[0]!]],
  ];
  for (const [name, list] of cases) {
    it(`${name} is 22023 "a draft list is 1 to 200 distinct ids"  [red if: that bound of step 4 dropped]`, async () => {
      const E = await three();
      expect(await refusedAfterStage(E, (q, R) => route(q, R, list(E)))).toEqual(M.LIST);
      unmoved(E);
    });
  }
  it('200 distinct ids pass step 4 (and fail step 5 on the unknown ones, naming E)  [the bound is 200, not 199]', async () => {
    const E = await three();
    const list = [E.drafts[0]!, ...Array.from({ length: 199 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)];
    expect(await refusedAfterStage(E, (q, R) => route(q, R, list))).toEqual(M.NOT_OF(E.entry));
  });
});

// ------------------------------------------------------------------ step 5
describe('step 5: every draft named is a draft of the original, of this entity (trap 5, SC1, A4)', () => {
  it('another entity\'s draft is 42501 naming E; that draft stays on its own entry  [red if: entity_id = v_entity dropped]', async () => {
    const other = await world(db);
    const F = await grouped(other, [{ amount: '-3.00' }, { amount: '-4.00' }]);
    const E = await three();
    expect(await refusedAfterStage(E, (q, R) => route(q, R, [F.drafts[0]!]))).toEqual(M.NOT_OF(E.entry));
    expect(entryOfDraft(db, F.drafts[0]!)).toBe(F.entry);
    unmoved(E);
  });
  it('a draft of a live entry of the same entity is 42501 naming E  [red if: entry_id = v_original dropped]', async () => {
    const F = await grouped(w, [{ amount: '-3.00' }, { amount: '-4.00' }]);
    const E = await three();
    expect(await refusedAfterStage(E, (q, R) => route(q, R, [F.drafts[0]!]))).toEqual(M.NOT_OF(E.entry));
    expect(entryOfDraft(db, F.drafts[0]!)).toBe(F.entry);
    unmoved(E);
  });
  it('a draft of another original reversed in the same transaction, named to E\'s successor, is 42501 naming E  [red if: v_original read from anything but the successor]', async () => {
    const E = await three();
    const E2 = await grouped(w, [{ amount: '-6.00' }, { amount: '-7.00' }]);
    const f = await refusedAfterStage(E, async (q, R) => { await reverseRaw(q, E2.entry); await successorRaw(q, E2.entry); return route(q, R, [E2.drafts[0]!]); });
    expect(f).toEqual(M.NOT_OF(E.entry));
    unmoved(E); unmoved(E2);
  });
  it('one good draft and one unknown id refuse the whole call (no partial move)  [red if: ROW_COUNT not compared with the list]', async () => {
    const E = await three();
    expect(await refusedAfterStage(E, (q, R) => route(q, R, [E.drafts[0]!, UNKNOWN]))).toEqual(M.NOT_OF(E.entry));
    unmoved(E);
  });
  it('a draft already routed to R1 in this transaction, named again to R2, is 42501 naming E  [red if: a draft can be routed twice]', async () => {
    const E = await three();
    const f = await refusedAfterStage(E, async (q, R1) => { expect(await route(q, R1, [E.drafts[0]!])).toBe(1); const R2 = await successorRaw(q, E.entry); return route(q, R2, [E.drafts[0]!]); });
    expect(f).toEqual(M.NOT_OF(E.entry));
    unmoved(E);
  });
});

// ------------------------------------------------------------------ X4 with the mover (trap 11, SC2)
describe('X4 still holds around the mover (trap 11, SC2)', () => {
  it('SET CONSTRAINTS ALL IMMEDIATE right after V refuses there with X4\'s text naming E and one of its drafts  [red if: draft_49_entry_live or journal_entry_49_reversed_drafts dropped]', async () => {
    const E = await three();
    const f = await refusalOf(asUser(w.manager, async (q) => { await reverseRaw(q, E.entry); await q(`SET CONSTRAINTS ALL IMMEDIATE`); }));
    expect(f.code).toBe('23514');
    expect(f.message).toMatch(LIVE(E.entry, E.drafts));
    unmoved(E);
  });
  it('SET CONSTRAINTS ALL IMMEDIATE between two route calls refuses with X4\'s text naming E and a draft still on it  [red if: the check reads only the moved draft\'s new entry]', async () => {
    const E = await three();
    const f = await refusalOf(asUser(w.manager, async (q) => {
      await reverseRaw(q, E.entry);
      const R1 = await successorRaw(q, E.entry);
      await successorLines(q, w, E, R1, [0]);
      await route(q, R1, [E.drafts[0]!]);
      await q(`SET CONSTRAINTS ALL IMMEDIATE`);
    }));
    expect(f.code).toBe('23514');
    expect(f.message).toMatch(LIVE(E.entry, [E.drafts[1]!, E.drafts[2]!]));
    unmoved(E);
  });
  it('a full route that leaves one draft on E is refused at commit with X4\'s text naming that draft  [red if: X4 skipped for a routed entry]', async () => {
    const E = await three();
    const f = await refusalOf(asUser(w.manager, async (q) => {
      await reverseRaw(q, E.entry);
      const R1 = await successorRaw(q, E.entry);
      await successorLines(q, w, E, R1, [0, 1]);
      await route(q, R1, [E.drafts[0]!, E.drafts[1]!]);
    }));
    expect(f.code).toBe('23514');
    expect(f.message).toMatch(LIVE(E.entry, [E.drafts[2]!]));
    unmoved(E);
  });
});
