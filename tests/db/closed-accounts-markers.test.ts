// POLY-216f, SC5 (closed accounts stay closed to every marker) and SC12's reverse-order race (ruling §10.6, Addendum 1).
// SC5 here covers the markers `manual`, `opening` and `adjustment` against the four closed system accounts that exist today (Opening Balance
// Equity 3100, Cash in Transit, realized short-term gains 4100, realized long-term gains 4200), as poly_app under a manager session, raw SQL past the package.
// `import` is closed to these accounts by check_import_entry P1 (posting-gates-db.test.ts holds it); a bare import entry cannot reach that rule from raw SQL
// because the draft-link rules answer first. 3200 (Reconciliation adjustments) is held with D1. Red before 0054: an `adjustment` entry is unknown to the hand
// guards, so it commits onto every closed account. Each refusal asserts SQLSTATE 23514, the exact text and WHERE it came from (insert time or commit).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { acct } from './helpers/chart';
import { handDraft, providerAccountOf, world, type World } from './helpers/posting';
import { postEntry as postLedgerEntry } from '../../packages/ledger/src/index.ts';
import { T, asUser, handAccounts, one, rawEntry, rawLine, refusedAt, rowsOf, type HandAccounts } from './helpers/manual';
import { feedRowOn, linked } from './helpers/adjust';

let db: string;
let w: World;
let h: HandAccounts;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  h = await handAccounts(w);
});
afterAll(() => disconnect());

const CLOSED = (): [string, string][] => [
  ['Opening Balance Equity', h.obe], ['Cash in Transit', h.cashInTransit], ['realized short-term gains', h.gains], ['realized long-term gains', h.gainsLoss],
];
const ENTRY = /^journal entry [0-9a-f-]{36} is not an opening balance$/;
const ADJUSTMENT = /^journal entry [0-9a-f-]{36} is not a reconciliation adjustment$/;

describe('manual: no hand line on any of the four (L3), refused at the line', () => {
  it.each([0, 1, 2, 3])('closed account #%i, as the second line and as the first', async (i) => {
    const [name, id] = CLOSED()[i]!;
    for (const closedFirst of [false, true]) {
      const x = await refusedAt(w.manager, async (q) => {
        const e = await rawEntry(q, w, 'manual');
        if (closedFirst) { await rawLine(q, w, e, 1, id, '10.0000'); await rawLine(q, w, e, 2, w.income, '-10.0000'); }
        else { await rawLine(q, w, e, 1, w.expenses, '10.0000'); await rawLine(q, w, e, 2, id, '-10.0000'); }
      });
      expect(x, `${name}, closed first: ${closedFirst}`).toEqual({ stage: 'insert', code: '23514', message: T.M1(id) });
    }
  });
  it('positive control: the same entry on two hand accounts commits', async () => {
    await asUser(w.manager, async (q) => {
      const e = await rawEntry(q, w, 'manual');
      await rawLine(q, w, e, 1, w.expenses, '10.0000');
      await rawLine(q, w, e, 2, w.income, '-10.0000');
    });
  });
});

describe('opening: 3100 takes the opening line, the other three take nothing (L4)', () => {
  it.each([1, 2, 3])('closed account #%i as the second line is refused: "is not an opening balance"', async (i) => {
    const [name, id] = CLOSED()[i]!;
    const x = await refusedAt(w.manager, async (q) => {
      const e = await rawEntry(q, w, 'opening');
      await rawLine(q, w, e, 1, h.obe, '-10.0000');
      await rawLine(q, w, e, 2, id, '10.0000');
    });
    expect(x.stage, name).toBe('insert');
    expect(x.code).toBe('23514');
    expect(x.message).toMatch(ENTRY);
  });
  it('positive control: 3100 against a hand asset account commits as an opening', async () => {
    const asset = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT entity_id, '1590', 'SC5 asset', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets' RETURNING id`);
    await asUser(w.manager, async (q) => {
      const e = await rawEntry(q, w, 'opening');
      await rawLine(q, w, e, 1, asset, '10.0000');
      await rawLine(q, w, e, 2, h.obe, '-10.0000');
    });
  });
});

describe('adjustment (the new marker): a locked account against any of the four is refused at the line (L5)', () => {
  // The locked line is the checking account's cash (w.cash). Both orders: the closed line second, and first.
  it.each([0, 1, 2, 3])('closed account #%i, in both orders', async (i) => {
    const [name, id] = CLOSED()[i]!;
    for (const closedFirst of [false, true]) {
      const x = await refusedAt(w.manager, async (q) => {
        const e = await rawEntry(q, w, 'adjustment');
        if (closedFirst) { await rawLine(q, w, e, 1, id, '-10.0000'); await rawLine(q, w, e, 2, w.cash, '10.0000'); }
        else { await rawLine(q, w, e, 1, w.cash, '10.0000'); await rawLine(q, w, e, 2, id, '-10.0000'); }
      });
      expect(x.stage, `${name}, closed first: ${closedFirst}`).toBe('insert');
      expect(x.code).toBe('23514');
      expect(x.message).toMatch(ADJUSTMENT);
    }
  });
});

describe('SC12, reverse order: an import commits first, the opening that was racing it is refused at commit by the line already on the account', () => {
  // The racing opening starts while the import's transaction holds the entity's counter lock, so it waits; the import commits;
  // the opening then commits and is refused by F1 (the feed starts on the import's date; clause 2 alone is the sequential case in linked-opening.test.ts).
  it('B (import, D) holds the lock; A (opening D+1) waits, then is refused F1 at commit; D-1 would have committed (sequential positive in linked-opening)', async () => {
    const D = '2026-02-10';
    const a = await linked(w, 'race');
    const p2 = providerAccountOf(db, w.e, w.connection, a.custodial, `pa-race2-${a.custodial.slice(0, 8)}`);
    const r1 = feedRowOn(w, a.providerAccount, D);
    feedRowOn(w, p2, '2026-03-15');
    const obe = acct(db, w.e, 'opening_balance_equity').id;
    let releaseB!: () => void;
    const bMayCommit = new Promise<void>((res) => { releaseB = res; });
    let bHasLock!: () => void;
    const bLocked = new Promise<void>((res) => { bHasLock = res; });
    // B: the import entry on the locked account, written but not committed
    const B = asUser(w.manager, async (q, tx) => {
      const draft = await handDraft(q, w, r1);
      const made = await postLedgerEntry(tx, {
        entityId: w.e, postingDate: D, description: 'race import', sourceRef: 'import',
        lines: [{ accountId: a.account, currency: 'USD', nativeAmount: r1.amount, baseAmount: r1.amount },
                { accountId: w.expenses, currency: 'USD', nativeAmount: r1.amount.slice(1), baseAmount: r1.amount.slice(1) }],
      });
      await q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [made.id, draft]);
      bHasLock();
      await bMayCommit;
    });
    await Promise.race([bLocked, B.then(() => { throw new Error('B ended before holding the lock'); })]); // surfaces B's own failure instead of a hang
    // A: starts now; its entry insert needs the counter lock B holds
    let aSettled = false;
    let aMidway!: () => void;
    const aReady = new Promise<void>((res) => { aMidway = res; });
    let aMayCommit!: () => void;
    const aGate = new Promise<void>((res) => { aMayCommit = res; });
    const A = refusedAt(w.owner, async (q) => {
      const e = await rawEntry(q, w, 'opening', { date: '2026-02-11' });
      await rawLine(q, w, e, 1, a.account, '100.0000');
      await rawLine(q, w, e, 2, obe, '-100.0000');
      aMidway();
      await aGate;
    }).finally(() => { aSettled = true; });
    await new Promise((r) => setTimeout(r, 750));
    expect(aSettled, 'A must still be waiting for the counter lock').toBe(false);
    releaseB();
    await B;
    // A got the lock after B committed and wrote its lines; if a line was refused at insert, A ends early and the test says so instead of hanging
    await Promise.race([aReady, A.then((x) => { throw new Error(`A was refused before commit: ${JSON.stringify(x)}`); })]);
    // No unlink here: a provider_account UPDATE takes the entity's write-sequence lock, which A holds from its first insert until it ends (POLY-110), and the
    // synchronous psql would freeze this process, and with it A. Clause 2 in isolation (unlink first) is the sequential case in linked-opening.test.ts.
    expect(one(db, `SELECT count(*) FROM public.journal_line WHERE account_id = '${a.account}'`), 'the import committed').toBe('1');
    aMayCommit();
    const x = await A;
    expect(x).toEqual({ stage: 'commit', code: '23514', message: `ledger account ${a.account} opening balance is not before its feed` });
    expect(rowsOf(db, `SELECT 1 FROM public.journal_line WHERE account_id = '${a.account}' AND entry_id IN (SELECT id FROM public.journal_entry WHERE source_ref = 'opening')`), 'no opening was written').toEqual([]);
  }, 60_000);
});
