// POLY-212d: the move's races, both orders, two poly_app sessions at read committed (ruling.md @ 58b9e544 §2 steps 3-6, Deadlocks; §10 R3, R4;
// seceng SC7). SERIAL (tests/db/vitest.config.ts): each case holds the first session open, waits until the second is blocked in pg_stat_activity,
// then releases, so the order is built on purpose (as contra-race does). The two sessions are two different managers of one entity (owner and
// manager), so their handles never replace each other. Fixtures name the 'bare' template. Red until migration 0061.
// Plants (seceng): the counter taken after the account (MF4 undone) -> 40P01 in the posting and crossing-move cases; one level read before the
// level above is locked -> R3 add-first leaves a child with the old prefix.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { must } from './helpers/pg';
import { clientOf } from '../../packages/db/src/auth.ts';
import { withSession } from '../../packages/db/src/index.ts';
import { world, type User, type World } from './helpers/posting';
import { rawEntry, rawLine } from './helpers/manual';
import { T, chartRows, hand, keyId, p7Misfits, planSql, rowOf, rowsOk } from './helpers/move';

let db: string;
let L: any;
beforeAll(async () => { db = cloneMigrated(); connect(db); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(() => disconnect());

type Q = (text: string, values?: unknown[]) => Promise<any[]>;
type Out = { code: string; message: string } | null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const outcome = (p: Promise<unknown>): Promise<Out> => p.then(() => null, (x: any) => ({ code: String(x?.code ?? x?.cause?.code ?? ''), message: String(x?.cause?.message ?? x?.message) }));
const session = <T>(u: User, fn: (q: Q, tx: any) => Promise<T>) => withSession(u.handle, (tx) => fn((text, values) => clientOf(tx).query(text, values).then((r: any) => r.rows), tx));

/** Run `fn` as `u` and hold the transaction open after it until `release()`; `ran` resolves once `fn` has finished. */
function held(u: User, fn: (q: Q, tx: any) => Promise<unknown>) {
  let release!: () => void;
  let ran!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const didRun = new Promise<void>((r) => { ran = r; });
  const done = outcome(session(u, async (q, tx) => { await fn(q, tx); ran(); await gate; }));
  return { ran: Promise.race([didRun, done.then((o) => { if (o) throw new Error(`the holding session failed: ${o.code} ${o.message}`); })]), release, done };
}
/** Poll until a backend of this database waits on a lock. */
async function waitBlocked(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (must(`SELECT count(*) FROM pg_stat_activity WHERE datname = '${db}' AND wait_event_type = 'Lock'`, db).rows[0]![0] !== '0') return;
    await sleep(50);
  }
  throw new Error('the second session never blocked: the order was not built');
}
/** s1 runs and holds; s2 starts and must block; s1 commits; both outcomes. */
async function race(first: [User, (q: Q, tx: any) => Promise<unknown>], second: [User, (q: Q, tx: any) => Promise<unknown>]): Promise<[Out, Out]> {
  const s1 = held(...first);
  let s2: Promise<Out> | undefined;
  try {
    await s1.ran;
    s2 = outcome(session(...second));
    await waitBlocked();
    s1.release();
    return [await s1.done, await s2];
  } finally { s1.release(); await s1.done; await s2; }
}
const mv = (w: World, a: string, p: string, ex: string[]) => (q: Q) => q(`SELECT * FROM app.move_ledger_account($1, $2, $3, $4::text[])`, [w.e, a, p, ex]);
const nums = async (w: World, a: string, p: string) => rowsOk(await planSql(w.manager, w.e, a, p)).map((r) => r.to_number);
/** No number left with the moved subtree's old prefix, and every number fits P7. */
const clean = (w: World, oldPrefix: string) => {
  expect(p7Misfits(db, w.e)).toEqual([]);
  expect(chartRows(db, w.e).filter((r) => r.number.startsWith(`${oldPrefix}-`)).map((r) => r.number)).toEqual([]);
};
/** Either the whole move landed or none of it: every row of the subtree under its old or its planned number, never a mix. */
const wholeOrNone = (ids: string[], from: string[], to: string[]) => {
  const now = ids.map((id) => rowOf(db, id).number);
  expect([from, to]).toContainEqual(now);
};

describe('R3: an add under a descendant against a move of its ancestor', () => {
  // Mutant: the subtree read without locking level by level, or before the level above is locked (the new child keeps 1000-002-…).
  it('add first: the add under D holds; the move blocks; after the add commits the move answers preview_stale (its expect lacks the child), and the retry leaves no old prefix', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    const d = hand(w, a, '1000-002-001');
    const ex = await nums(w, a, t);
    const [o1, o2] = await race(
      [w.owner, (_q, tx) => L.createAccount(tx, w.e, { parentId: d, name: 'qa212 r3 add first' })],
      [w.manager, mv(w, a, t, ex)],
    );
    expect(o1).toBeNull();
    expect(o2).toEqual({ code: '23514', message: T.stale(a) });
    const again = await nums(w, a, t);
    expect(again).toHaveLength(3);
    expect(await outcome(session(w.manager, mv(w, a, t, again)))).toBeNull();
    clean(w, '1000-002');
  }, 60_000);
  it('move first: the move holds; the add under D blocks; after the move commits the add numbers under D\'s new number', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    const d = hand(w, a, '1000-002-001');
    let added: { number: string } | undefined;
    const [o1, o2] = await race(
      [w.manager, mv(w, a, t, await nums(w, a, t))],
      [w.owner, async (_q, tx) => { added = await L.createAccount(tx, w.e, { parentId: d, name: 'qa212 r3 move first' }); }],
    );
    expect([o1, o2]).toEqual([null, null]);
    expect(added!.number).toBe('1000-001-001-001-001');
    clean(w, '1000-002');
  }, 60_000);
});

describe('R4 / SC7: the loser is clean, and a move never deadlocks with a posting or another move', () => {
  // Mutant (SC7): the counter taken after the account: the second move holds its account and waits for the counter, the first waits for it -> 40P01.
  it.each([['A under B first'], ['B under A first']])('two crossing moves (%s): the second ends in cycle, never busy; the first stands whole', async (order) => {
    const w = await world(db);
    const x = hand(w, keyId(w, 'assets'), '1000-001');
    const y = hand(w, keyId(w, 'assets'), '1000-002');
    const [a, b] = order.startsWith('A') ? [x, y] : [y, x];
    const exAB = await nums(w, a, b);
    const exBA = await nums(w, b, a);
    const [o1, o2] = await race([w.manager, mv(w, a, b, exAB)], [w.owner, mv(w, b, a, exBA)]);
    expect(o1).toBeNull();
    expect(o2).toEqual({ code: '23514', message: T.cycle(b) });
    expect(rowOf(db, a).parent).toBe(b);
    expect(rowOf(db, b).parent).toBe(keyId(w, 'assets'));
    expect(p7Misfits(db, w.e)).toEqual([]);
  }, 60_000);

  // Mutant (SC7): as above; the posting holds the counter and then KEY SHARE on the account, so a move that took the account first deadlocks.
  it.each([['posting first'], ['move first']])('a move against a posting to the moved account (%s): both commit, no 40P01', async (order) => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'alternative'), '1400-001', { nature: 'alternative' });
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    const ex = await nums(w, a, t);
    const post = async (q: Q) => { const e = await rawEntry(q, w, 'manual'); await rawLine(q, w, e, 1, a, '5.00'); await rawLine(q, w, e, 2, w.suspense, '-5.00'); };
    const [o1, o2] = order === 'posting first' ? await race([w.owner, post], [w.manager, mv(w, a, t, ex)]) : await race([w.manager, mv(w, a, t, ex)], [w.owner, post]);
    expect([o1, o2]).toEqual([null, null]);
    expect(rowOf(db, a)).toMatchObject({ parent: t, number: ex[0], nature: 'alternative' });
    expect(must(`SELECT count(*) FROM public.journal_line WHERE account_id = '${a}'`, db).rows[0]![0]).toBe('1');
  }, 60_000);

  // The one inversion the ruling keeps (§2 Deadlocks): the edit locks the descendant and then the counter. Either side may lose with 40P01 (busy at the
  // route); the loser rolls back whole. Held this way the edit has its counter lock before the move starts, so the move waits and then succeeds.
  const edits: [string, (w: World, d: string) => (q: Q, tx: any) => Promise<unknown>][] = [
    ['a contra edit', (w, d) => (_q, tx) => L.editAccount(tx, w.e, d, { name: 'qa212 contra', contra: true })],
    ['an inactive edit', (w, d) => (_q, tx) => L.setAccountInactive(tx, w.e, d, true)],
  ];
  describe.each(edits)('a move against %s of a descendant', (_l, edit) => {
    const setup = async () => {
      const w = await world(db);
      const t = hand(w, keyId(w, 'assets'), '1000-001');
      const a = hand(w, keyId(w, 'assets'), '1000-002');
      const d = hand(w, a, '1000-002-001');
      return { w, t, a, d, ex: await nums(w, a, t) };
    };
    const okOrBusy = (o: Out) => expect(o === null || o.code === '40P01', JSON.stringify(o)).toBe(true);
    it('edit first: the move waits; each side ends clean (null or 40P01), and the move is whole or absent', async () => {
      const { w, t, a, d, ex } = await setup();
      const [o1, o2] = await race([w.owner, edit(w, d)], [w.manager, mv(w, a, t, ex)]);
      okOrBusy(o1);
      okOrBusy(o2);
      wholeOrNone([a, d], ['1000-002', '1000-002-001'], ex);
      expect(p7Misfits(db, w.e)).toEqual([]);
    }, 60_000);
    it('move first: the edit waits; each side ends clean (null or 40P01), and the move is whole or absent', async () => {
      const { w, t, a, d, ex } = await setup();
      const [o1, o2] = await race([w.manager, mv(w, a, t, ex)], [w.owner, edit(w, d)]);
      okOrBusy(o1);
      okOrBusy(o2);
      wholeOrNone([a, d], ['1000-002', '1000-002-001'], ex);
      expect(p7Misfits(db, w.e)).toEqual([]);
    }, 60_000);
  });
});
