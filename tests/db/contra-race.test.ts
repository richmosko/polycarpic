// POLY-215d: the contra races, both orders, two poly_app sessions at READ COMMITTED (ruling §2.4 FOR SHARE, §2.5 C3/C4; §7 A9; seceng S6 a-c @ f48c8a16).
// SERIAL (tests/db/vitest.config.ts): each case waits until the second session is blocked in pg_stat_activity, as account-inactive-race does, so the
// order is built on purpose and not by timing luck. Plants (seceng S6): the guard's parent read without FOR SHARE; C4 without the counter lock; the
// opening signed from its pre-lock read. Each turns one case below red. Red until migration 0059.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, postEntry, type LedgerFx, type Tx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { plant } from './helpers/account';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });
const O = ID.owner;

const R7 = /^ledger account .+ is under a contra account and must be contra too$/;
const C3 = /^ledger account .+ has sub-accounts; it cannot change to or from contra$/;
const C4 = /^ledger account .+ has entries; it cannot change to or from contra$/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Out = { code: string; message: string } | null;
const outcome = (p: Promise<unknown>): Promise<Out> => p.then(() => null, (x: any) => ({ code: String(x?.code ?? x?.cause?.code ?? ''), message: String(x?.cause?.message ?? x?.message) }));

/** Run `fn` in its own poly_app session and hold the transaction open after it until `release()`; `ran` resolves once `fn` has finished. */
function held(fn: (tx: Tx) => Promise<unknown>) {
  let release!: () => void;
  let ran!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const didRun = new Promise<void>((r) => { ran = r; });
  const done = outcome(f.tenantFresh(O, async (tx) => { await fn(tx); ran(); await gate; }));
  return { ran: Promise.race([didRun, done.then((o) => { if (o) throw new Error(`the holding session failed: ${o.code} ${o.message}`); })]), release, done };
}
/** Poll until a backend of this database waits on a lock. */
async function waitBlocked(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (must(`SELECT count(*) FROM pg_stat_activity WHERE datname = '${f.db}' AND wait_event_type = 'Lock'`, f.db).rows[0]![0] !== '0') return;
    await sleep(50);
  }
  throw new Error('the second session never blocked: the order was not built');
}
const flip = (tx: Tx, e: string, id: string, contra = true) => f.q(tx, `UPDATE public.ledger_account SET contra = $2 WHERE entity_id = $1 AND id = $3`, [e, contra, id]);
const insChild = (tx: Tx, e: string, parent: string, number: string) =>
  f.q(tx, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ($1, $2, $3, 'asset', 'debit', 'USD', $4) RETURNING id`, [e, number, `qa ${number}`, parent]);
const read = (id: string) => must(`SELECT normal_side, contra::text FROM public.ledger_account WHERE id = '${id}'`, f.db).rows[0];
const kids = (p: string) => must(`SELECT count(*) FROM public.ledger_account WHERE parent_id = '${p}'`, f.db).rows[0]![0];

describe('S6a / A9: R7 against C3, both orders', () => {
  // Plant: the shape guard's parent read without FOR SHARE. The insert then reads contra = false from its snapshot and a plain child lands under a contra parent.
  it('flip first: P flipped uncommitted, a plain child INSERT blocks; after the commit the INSERT ends in R7\'s text and no child exists', async () => {
    const e = await entityOfType(f, O, 'trust');
    const p = plant(f.db, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    const s1 = held((tx) => flip(tx, e, p));
    let s2: Promise<Out> | undefined;
    try {
      await s1.ran;
      s2 = outcome(f.tenantFresh(O, (tx) => insChild(tx, e, p, '1000-001-001')));
      await waitBlocked();
      s1.release();
      expect(await s1.done).toBeNull();
      const x = await s2;
      expect(x?.code, x?.message).toBe('23514');
      expect(x?.message).toMatch(R7);
    } finally { s1.release(); await s1.done; await s2; }
    expect(read(p)).toEqual(['credit', 'true']);
    expect(kids(p)).toBe('0');
  }, 60_000);
  // The reverse: the insert's share lock makes the flip wait; C3, a new statement, sees the committed child.
  it('insert first: a plain child inserted uncommitted, the flip of P blocks; after the commit the flip ends in C3\'s text', async () => {
    const e = await entityOfType(f, O, 'trust');
    const p = plant(f.db, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    const s1 = held((tx) => insChild(tx, e, p, '1000-001-001'));
    let s2: Promise<Out> | undefined;
    try {
      await s1.ran;
      s2 = outcome(f.tenantFresh(O, (tx) => flip(tx, e, p)));
      await waitBlocked();
      s1.release();
      expect(await s1.done).toBeNull();
      const x = await s2;
      expect(x?.code, x?.message).toBe('23514');
      expect(x?.message).toMatch(C3);
    } finally { s1.release(); await s1.done; await s2; }
    expect(read(p)).toEqual(['debit', 'false']);
    expect(kids(p)).toBe('1');
  }, 60_000);
});

describe('S6b: C4 against a concurrent post', () => {
  // Plant: C4 without the counter FOR UPDATE. The flip then reads no line from its snapshot and commits beside the posting.
  it('a line on X posted uncommitted, the flip of X blocks; after the commit the flip ends in C4\'s text', async () => {
    const e = await entityOfType(f, O, 'trust');
    const x = plant(f.db, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    const s1 = held((tx) => postEntry(f, tx, e, [{ account: x, amount: '4.0000' }, { account: acct(f.db, e, 'suspense').id, amount: '-4.0000' }]));
    let s2: Promise<Out> | undefined;
    try {
      await s1.ran;
      s2 = outcome(f.tenantFresh(O, (tx) => flip(tx, e, x)));
      await waitBlocked();
      s1.release();
      expect(await s1.done).toBeNull();
      const r = await s2;
      expect(r?.code, r?.message).toBe('23514');
      expect(r?.message).toMatch(C4);
    } finally { s1.release(); await s1.done; await s2; }
    expect(read(x)).toEqual(['debit', 'false']);
  }, 60_000);
});

describe('S6c: the opening balance against a flip', () => {
  // Plant: writeOpening signing from `pre` (read before the counter lock). X was plain then, so its line would be the debit.
  it('X flipped to contra uncommitted, postOpeningBalance on X blocks; after the commit X\'s line is the credit', async () => {
    const e = await entityOfType(f, O, 'trust');
    const x = plant(f.db, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    const s1 = held((tx) => flip(tx, e, x));
    let s2: Promise<Out> | undefined;
    let posted: { entryId: string } | undefined;
    try {
      await s1.ran;
      s2 = outcome(f.tenantFresh(O, async (tx) => { posted = await L.postOpeningBalance(tx, e, { accountId: x, postingDate: '2026-01-01', amount: '6000.00' }); }));
      await waitBlocked();
      s1.release();
      expect(await s1.done).toBeNull();
      expect(await s2).toBeNull();
    } finally { s1.release(); await s1.done; await s2; }
    expect(read(x)).toEqual(['credit', 'true']);
    expect(must(`SELECT base_amount::numeric(20,2)::text FROM public.journal_line WHERE entry_id = '${posted!.entryId}' AND account_id = '${x}'`, f.db).rows).toEqual([['-6000.00']]);
  }, 60_000);
});
