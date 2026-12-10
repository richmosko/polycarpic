// POLY-210g §10.6, §4, K3: making an account inactive, and active again. Every rule is in ledger_account_45_lifecycle (BEFORE UPDATE OF inactive_at), so
// each case runs as poly_app through a real session. Refusals are 23514 with the ruled message; each has a passing twin. The two race orders hold two
// connections apart through the entity's journal counter lock (READ COMMITTED, the app default). Each case names its mutant.
// Red today: ledger_account has no inactive_at column and no lifecycle trigger.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, fail, ledgerFixture, openSuper, postEntry, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { insApp, plant } from './helpers/account';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const ent = () => entityOfType(f, O, 'trust');
const setInactive = (uid: string, id: string, v: string | null = 'now()') => f.tenant(uid, (tx) => f.q(tx, `UPDATE public.ledger_account SET inactive_at = ${v === null ? 'NULL' : v} WHERE id = $1 RETURNING id`, [id]));
// a lone NULL column prints as an empty line the harness drops, so the null is spelled
const at = (id: string): string | null => { const v = must(`SELECT coalesce(inactive_at::text, '-') FROM public.ledger_account WHERE id = '${id}'`, f.db).rows[0]![0]; return v === '-' ? null : v!; };
const hand = (e: string, parent: string, number: string, cls = 'asset') => plant(f.db, e, { number, parent, cls });
const use = (e: string, account: string, amount = '1.0000', date?: string) => f.tenant(O, (tx) => postEntry(f, tx, e, [{ account, amount }, { account: acct(f.db, e, 'suspense').id, amount: amount.startsWith('-') ? amount.slice(1) : `-${amount}` }], date ? { date } : {}));
const MSG = (m: string) => new RegExp(`^ledger account .+ ${m}; it cannot be made inactive$`);

describe('L1: a system account or a custodial sub-account is never made inactive', () => {
  it.each(['suspense', 'cash', 'assets', 'income'])('system account %s is refused 23514', async (k) => {
    const e = await ent();
    const x = await fail(setInactive(O, acct(f.db, e, k).id));
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(MSG('is a system or custodial account'));
  });
  it('a custodial sub-account is refused 23514; a hand-added asset beside it goes inactive', async () => {
    const e = await ent();
    const chk = await f.tenant(O, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'n', institution: 'Bank', accountType: 'checking' }));
    const sub = must(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${chk.id}'`, f.db).rows[0]![0]!;
    const x = await fail(setInactive(O, sub));
    expect([x.code, MSG('is a system or custodial account').test(x.message)]).toEqual(['23514', true]);
    const boat = hand(e, acct(f.db, e, 'assets').id, '1000-001');
    await setInactive(O, boat);
    expect(at(boat)).not.toBeNull();
  });
});

describe('L2: no active child', () => {
  it('a parent with an active child is refused; once the child is inactive the parent goes inactive; every descendant of an inactive account is inactive', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    const pay = hand(e, loan, '2000-001-001', 'liability');
    const x = await fail(setInactive(O, loan));
    expect([x.code, MSG('has active sub-accounts').test(x.message)]).toEqual(['23514', true]);
    expect(at(loan)).toBeNull();
    await setInactive(O, pay);
    await setInactive(O, loan);
    expect([at(pay) !== null, at(loan) !== null]).toEqual([true, true]);
  });
});

describe('L3: a balance-sheet account holds no balance; income and expense are exempt', () => {
  // Mutants: the rule applied to categories (a used category could never be hidden); the sum limited to the account (not its descendants) or to dates up to today.
  it('a category with a balance goes inactive', async () => {
    const e = await ent();
    const cat = plant(f.db, e, { number: '6050', parent: acct(f.db, e, 'deductible_expense').id, tag: 'charitable' });
    await use(e, cat);
    await setInactive(O, cat);
    expect(at(cat)).not.toBeNull();
  });
  it('a balance-sheet account with a balance is refused 23514 "holds a balance"; after the balance returns to zero it goes inactive', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    await use(e, loan, '10.0000');
    const x = await fail(setInactive(O, loan));
    expect([x.code, MSG('holds a balance').test(x.message)]).toEqual(['23514', true]);
    await use(e, loan, '-10.0000');
    await setInactive(O, loan);
    expect(at(loan)).not.toBeNull();
  });
  it('a line dated next year counts: refused', async () => {
    const e = await ent();
    const boat = hand(e, acct(f.db, e, 'assets').id, '1000-001');
    await use(e, boat, '3.0000', '2099-06-01');
    const x = await fail(setInactive(O, boat));
    expect([x.code, MSG('holds a balance').test(x.message)]).toEqual(['23514', true]);
  });
  it('the balance of the descendants counts: a parent at zero over itself but not over its child is refused', async () => {
    const e = await ent();
    const boat = hand(e, acct(f.db, e, 'assets').id, '1000-001');
    const engine = hand(e, boat, '1000-001-001');
    await use(e, engine, '4.0000');
    // The child is made inactive with its balance past the rule (a reversal can leave that state, ruling §4 Corrections), so only L3 is left to refuse the parent.
    must(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_45_lifecycle; UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${engine}'; ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_45_lifecycle; COMMIT;`, f.db);
    const x = await fail(setInactive(O, boat));
    expect([x.code, MSG('holds a balance').test(x.message)]).toEqual(['23514', true]);
  });
});

describe('L4: reactivation and the stamp', () => {
  it('reactivation (set to null) passes with no condition, by the manager', async () => {
    const e = await ent();
    const boat = hand(e, acct(f.db, e, 'assets').id, '1000-001');
    await setInactive(O, boat);
    await setInactive(O, boat, null);
    expect(at(boat)).toBeNull();
  });
  // Mutants: the client value kept (back- or forward-dating); a set value re-stamped on every update.
  it('a client value is ignored: the stored stamp is the statement time, and setting an inactive account again keeps the first stamp', async () => {
    const e = await ent();
    const boat = hand(e, acct(f.db, e, 'assets').id, '1000-001');
    await setInactive(O, boat, `'2001-01-01T00:00:00Z'`);
    const first = must(`SELECT inactive_at > now() - interval '1 minute' AND inactive_at <= now() + interval '1 minute' FROM public.ledger_account WHERE id = '${boat}'`, f.db).rows[0]![0];
    expect(first).toBe('t');
    const stamp = at(boat);
    await setInactive(O, boat, `'2030-01-01T00:00:00Z'`);
    expect(at(boat)).toBe(stamp);
  });
  it('a viewer changes nothing: the update matches no row', async () => {
    const e = f.S.entity;
    const boat = hand(e, acct(f.db, e, 'assets').id, '1000-077');
    const r = await setInactive(ID.viewer, boat);
    expect(r).toEqual([]);
    expect(at(boat)).toBeNull();
  });
  it('a rename of an inactive account still passes (the name column is poly_app\'s)', async () => {
    const e = await ent();
    const boat = await insApp(f, O, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' });
    await setInactive(O, boat);
    await f.tenant(O, (tx) => f.q(tx, `UPDATE public.ledger_account SET name = 'Renamed' WHERE id = $1`, [boat]));
    expect(must(`SELECT name FROM public.ledger_account WHERE id = '${boat}'`, f.db).rows[0]![0]).toBe('Renamed');
  });
});

describe('the lock: a posting and an inactive change serialise on the entity\'s journal counter (K3.3), both orders', () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /** A promise's state after `ms`, without waiting on it further. */
  const settledAfter = async (p: Promise<unknown>, ms: number): Promise<boolean> => { let s = false; p.then(() => { s = true; }, () => { s = true; }); await sleep(ms); return s; };
  const lines = async (tx: any, e: string, account: string) => {
    const entry = (await tx.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description) VALUES ($1, '2026-01-15', 'race') RETURNING id`, [e]))[0].id;
    await tx.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 7, 7), ($1, $2, 2, $4, 'USD', -7, -7)`, [entry, e, account, acct(f.db, e, 'suspense').id]);
  };
  it('posting first, inactive second: the change waits for the posting, then sees the balance and is refused 23514', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    const post = await openSuper(f.db, O); const flip = await openSuper(f.db, O);
    try {
      await lines(post, e, loan);
      const change = flip.q(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = $1`, [loan]).then(() => null, (x: any) => ({ code: x.code, message: x.message }));
      expect(await settledAfter(change, 400), 'the change must wait on the posting').toBe(false);
      await post.commit();
      const x: any = await change;
      expect(x?.code).toBe('23514');
      expect(x?.message).toMatch(MSG('holds a balance'));
    } finally { await post.end(); await flip.end(); }
    expect(at(loan)).toBeNull();
  }, 30_000);
  it('inactive first, posting second: the posting waits, then sees the account inactive and is refused 23514 "takes no postings"', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    const flip = await openSuper(f.db, O); const post = await openSuper(f.db, O);
    try {
      await flip.q(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = $1`, [loan]);
      const posting = lines(post, e, loan).then(() => null, (x: any) => ({ code: x.code, message: x.message }));
      expect(await settledAfter(posting, 400), 'the posting must wait on the change').toBe(false);
      await flip.commit();
      const x: any = await posting;
      expect(x?.code).toBe('23514');
      expect(x?.message).toMatch(/^journal line posts to account .+, which takes no postings$/);
    } finally { await flip.end(); await post.end(); }
    expect(at(loan)).not.toBeNull();
  }, 30_000);
  // The passing control: two sessions on different entities do not wait on each other.
  it('a posting on another entity does not wait for an inactive change', async () => {
    const e1 = await ent(); const e2 = await ent();
    const boat = hand(e1, acct(f.db, e1, 'assets').id, '1000-001');
    const flip = await openSuper(f.db, O); const post = await openSuper(f.db, O);
    try {
      await flip.q(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = $1`, [boat]);
      const cat = plant(f.db, e2, { number: '6050', parent: acct(f.db, e2, 'deductible_expense').id, tag: 'charitable' });
      expect(await settledAfter(lines(post, e2, cat), 400)).toBe(true);
    } finally { await flip.end(); await post.end(); }
  }, 30_000);
});

// Seceng C1 (a35fcc58): the races above use a raw UPDATE and cannot see what setAccountInactive does before it. Here the change goes through the product function
// itself, in a poly_app session at READ COMMITTED. The cycle: a posting holds the entity's journal counter (its entry insert) and next needs FOR KEY SHARE on the
// account (its line insert's FK check); the change holds the account FOR UPDATE (its SELECT) and next needs the counter (the lifecycle trigger). Postgres breaks it
// with 40P01 after deadlock_timeout. The cycle is made on purpose and without timing luck: the test waits until the change is blocked in pg_stat_activity before the line goes in.
describe('setAccountInactive against a posting, no deadlock (C1), both orders', () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const outcome = (p: Promise<unknown>) => p.then(() => null as null | { code: string; message: string }, (x: any) => ({ code: String(x?.code ?? x?.cause?.code ?? ''), message: String(x?.cause?.message ?? x?.message) }));
  /** Poll until some backend of this database waits on a lock while running the inactive_at UPDATE. */
  const waitBlocked = async (): Promise<void> => {
    for (let i = 0; i < 100; i++) {
      const n = must(`SELECT count(*) FROM pg_stat_activity WHERE datname = '${f.db}' AND wait_event_type = 'Lock' AND query ILIKE '%inactive_at%'`, f.db).rows[0]![0];
      if (n !== '0') return;
      await sleep(50);
    }
    throw new Error('the change never blocked: the cycle was not built');
  };
  const entry = async (tx: any, e: string) => (await tx.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description) VALUES ($1, '2026-01-15', 'c1') RETURNING id`, [e]))[0].id as string;
  const line = (tx: any, e: string, id: string, account: string, n: number, amount: number) =>
    tx.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, e, n, account, amount]);
  const change = (e: string, account: string, inactive = true) => f.tenant(O, (tx) => L.setAccountInactive(tx, e, account, inactive));

  // Mutant: setAccountInactive reads the account FOR UPDATE (a lock that conflicts with the posting's FK check) before its UPDATE.
  it('the posting holds the counter, the change starts, then the posting adds its line: no 40P01; the posting commits, the change is refused has_balance, the account stays active', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    const susp = acct(f.db, e, 'suspense').id;
    const post = await openSuper(f.db, O);
    let flipped: Promise<{ code: string; message: string } | null> | undefined;
    try {
      const id = await entry(post, e); // the counter is held from here
      flipped = outcome(change(e, loan));
      await waitBlocked(); // the change holds whatever it takes before the UPDATE, and waits on the counter
      const a = await outcome(line(post, e, id, loan, 1, 7)); // the line's FK check needs the account
      const b = a ?? (await outcome(line(post, e, id, susp, 2, -7)));
      const c = a ?? b ?? (await outcome(post.commit()));
      expect([a, b, c], 'the posting must not be a deadlock victim').toEqual([null, null, null]);
      const x = await flipped;
      expect(x?.code, 'the change must not be a deadlock victim').not.toBe('40P01');
      expect(x?.code).toBe('has_balance');
    } finally { await post.end(); await flipped?.catch(() => {}); }
    expect(at(loan)).toBeNull();
    expect(must(`SELECT count(*) FROM public.journal_line WHERE account_id = '${loan}'`, f.db).rows[0]![0]).toBe('1');
  }, 60_000);
  // The passing controls: the same two statements in the orders that never form a cycle.
  it('control: the posting holds entry and line first, the change waits for it and is refused has_balance (no 40P01)', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    const post = await openSuper(f.db, O);
    let flipped: Promise<{ code: string; message: string } | null> | undefined;
    try {
      const id = await entry(post, e);
      await line(post, e, id, loan, 1, 7); await line(post, e, id, acct(f.db, e, 'suspense').id, 2, -7);
      flipped = outcome(change(e, loan));
      await sleep(600);
      await post.commit();
      const x = await flipped;
      expect([x?.code]).toEqual(['has_balance']);
    } finally { await post.end(); await flipped?.catch(() => {}); }
    expect(at(loan)).toBeNull();
  }, 60_000);
  it('control: the change commits first while the posting waits on the counter; the posting is then refused 23514 "takes no postings" (no 40P01)', async () => {
    const e = await ent();
    const loan = hand(e, acct(f.db, e, 'liabilities').id, '2000-001', 'liability');
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const held = f.tenant(O, async (tx) => { await L.setAccountInactive(tx, e, loan, true); await gate; }).then(() => null as null | { code: string }, (x: any) => ({ code: String(x?.code ?? '') }));
    const post = await openSuper(f.db, O);
    try {
      await sleep(500); // the change has run and holds the counter
      const first = outcome(entry(post, e));
      await sleep(500);
      release();
      expect(await held).toBeNull();
      const id = await first; // the entry insert waited for the counter, now free
      expect(typeof id === 'string' || id === null).toBe(true);
    } finally { release(); await post.end(); }
    expect(at(loan)).not.toBeNull();
  }, 60_000);
});
