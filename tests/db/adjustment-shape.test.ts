// POLY-216f, SC4 (the adjustment's shape holds at each line and at commit: L5 and A1), D2 (the Principal's pick: the other line is 3200 or ANY
// account on the hand predicate) and SC5's 3200 cells (ruling §3.4 to §3.7, §10.7, Addendum 1). Raw SQL as poly_app under a manager session,
// past the package. Texts are the ruling's: L5 and A1 share "journal entry % is not a reconciliation adjustment" (23514).
// Each refusal asserts SQLSTATE, the exact text and WHERE it came from (insert time = L5 at the line, commit time = A1 at the entry).
// Red before 0054: an 'adjustment' marker is unknown to the hand guards (it commits onto anything) and account 3200 does not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { must, psql } from './helpers/pg';
import { openSuper } from './helpers/ledger';
import { providerAccountOf, raw, world, type World } from './helpers/posting';
import { T, asUser, handAccounts, rawEntry, rawLine, refusedAt, rowsOf, type HandAccounts, type Q } from './helpers/manual';
import { T216, feedRowOn, linked, reconAccount } from './helpers/adjust';
import { postAdjustment } from '../../packages/ledger/src/index.ts';

let db: string;
let w: World;
let w2: World; // another entity: its accounts must never be reachable from w's entry
let h: HandAccounts;
let r3200: string;
let second: { custodial: string; account: string; providerAccount: string }; // a second linked account: a second locked line
let inactiveLocked: string;
let contra: { custodial: string; account: string; providerAccount: string }; // a locked account whose stored side (credit) differs from its class (asset)
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  // F2 (POLY-216 ruling R9): an adjustment needs a feed start on or before its date, so the linked accounts get one early bank row (qa-fixture-changes.md).
  w2 = await world(db);
  h = await handAccounts(w);
  r3200 = reconAccount(db, w.e) ?? '';
  raw(w, { date: '2020-01-01' });
  // the card (made by handAccounts) gets a provider account and an early row too
  const cardCustodial = rowsOf(db, `SELECT custodial_account_id FROM public.ledger_account WHERE id = '${h.cardLiability}'`)[0]![0]!;
  feedRowOn(w, providerAccountOf(db, w.e, w.connection, cardCustodial, `card-shape-${cardCustodial.slice(0, 8)}`), '2020-01-01');
  second = await linked(w, 'second');
  feedRowOn(w, second.providerAccount, '2020-01-01');
  const gone = await linked(w, 'gone');
  feedRowOn(w, gone.providerAccount, '2020-01-01');
  inactiveLocked = gone.account;
  // seceng §11: a custodial's locked account cannot be made inactive through the product (0052 ledger_account_45_lifecycle), so this branch of the line guard can't be
  // reached any other way. The plant disables that one trigger on this throwaway clone, inside one transaction, and enables it ALWAYS again before the commit; the
  // afterAll below pins tgenabled = 'A'. The line guards under test are never touched.
  must(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_45_lifecycle; UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${gone.account}'; ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_45_lifecycle; COMMIT;`, db);
  // POLY-211 Addendum 2 point 2 (architect-216, ruling §10.2): the sign follows the account's stored normal_side, which only an account whose side differs from its
  // class can tell from a build that signs by class. The plant is a superuser write no login role can make (poly_app has no UPDATE on normal_side); the shape guard
  // fires on BEFORE INSERT only, so it stays armed (seceng §13). One transaction on this throwaway clone.
  contra = await linked(w, 'contra');
  feedRowOn(w, contra.providerAccount, '2020-01-01');
  must(`BEGIN; UPDATE public.ledger_account SET normal_side = 'credit' WHERE id = '${contra.account}'; COMMIT;`, db);
}, 120_000);
afterAll(async () => {
  const t = rowsOf(db, `SELECT tgname, tgenabled FROM pg_trigger WHERE tgname IN ('ledger_account_45_lifecycle', 'ledger_account_30_shape') AND NOT tgisinternal ORDER BY tgname`);
  await disconnect();
  expect(t, 'both plants armed ALWAYS again').toEqual([['ledger_account_30_shape', 'A'], ['ledger_account_45_lifecycle', 'A']]);
});

const D = '10.0000';
const NEG = '-10.0000';
const L5 = T216.L5;
const adjustment = (q: Q) => rawEntry(q, w, 'adjustment');
const at = (fn: (q: Q) => Promise<unknown>) => refusedAt(w.manager, fn);
const NO_POSTINGS = (a: string) => `journal line posts to account ${a}, which takes no postings`;

describe('the 3200 account exists to be used (D1, R2)', () => {
  it('the entity holds it: found by system_key', () => { expect(r3200, 'reconciliation_adjustments account of the world entity').not.toBe(''); });
});

describe('L5 and A1 admit the ruled shapes (positive controls, each guard)', () => {
  // Mutant: A1 or L5 written for one order of lines only.
  it.each([['locked first', true], ['3200 first', false]] as const)('a locked account against 3200 commits, %s, increase and decrease', async (_n, lockedFirst) => {
    for (const sign of [1, -1]) {
      await asUser(w.manager, async (q) => {
        const e = await adjustment(q);
        const a = sign > 0 ? D : NEG;
        const b = sign > 0 ? NEG : D;
        if (lockedFirst) { await rawLine(q, w, e, 1, w.cash, a); await rawLine(q, w, e, 2, r3200, b); }
        else { await rawLine(q, w, e, 1, r3200, b); await rawLine(q, w, e, 2, w.cash, a); }
      });
    }
  });
  // D2: the other line may be ANY account on the hand predicate. Mutant: A1 or L5 still keyed to 3200 alone (the ruling's first text).
  it('D2: a locked account against a hand-predicate category or asset account commits', async () => {
    for (const other of [w.expenses, w.income, h.asset, h.liability]) {
      await asUser(w.manager, async (q) => {
        const e = await adjustment(q);
        await rawLine(q, w, e, 1, w.cash, D);
        await rawLine(q, w, e, 2, other, NEG);
      });
    }
  });
  it('a card (a locked liability account) against 3200 commits', async () => {
    await asUser(w.manager, async (q) => {
      const e = await adjustment(q);
      await rawLine(q, w, e, 1, h.cardLiability, NEG);
      await rawLine(q, w, e, 2, r3200, D);
    });
  });
});

describe('L5 per line: refused at the line insert with the L5 text (§10.7)', () => {
  const refusedAtLine = async (line1: string, a1: string, line2: string, a2: string) => {
    let id = '';
    const x = await at(async (q) => {
      id = await adjustment(q);
      await rawLine(q, w, id, 1, line1, a1);
      await rawLine(q, w, id, 2, line2, a2);
    });
    return { x, id };
  };
  // Mutants (one per case): L5 admits any non-closed account as the second line; a closed-account check living only at commit.
  it.each([
    ['locked + 3100 (Opening Balance Equity)', () => h.obe],
    ['locked + Cash in Transit', () => h.cashInTransit],
    ['locked + realized short-term gains 4100', () => h.gains],
    ['locked + realized long-term gains 4200', () => h.gainsLoss],
    ['locked + a root', () => h.root],
    ['locked + a custodial account that is not locked (securities sub-account)', () => h.lots],
  ] as const)('%s', async (name, other) => {
    const { x, id } = await refusedAtLine(w.cash, D, other(), NEG);
    // the line is refused at its insert, 23514, with L5's text or the closed account's own "takes no postings" (both refuse; L5 is the ruled text for a locked + non-hand pair)
    expect([name, x.stage, x.code], name).toEqual([name, 'insert', '23514']);
    expect([L5(id), NO_POSTINGS(other())], name).toContain(x.message);
  });
  // Mutant: L5's "neither is on a locked account" rule missing: two hand accounts commit as an adjustment (the marker would then launder a plain entry).
  it('no locked line at all: 3200 + a hand account is refused at its second line', async () => {
    const { x, id } = await refusedAtLine(r3200, NEG, w.expenses, D);
    expect(x).toEqual({ stage: 'insert', code: '23514', message: L5(id) });
  });
  it('no locked line at all: two hand accounts are refused at the second line', async () => {
    const { x, id } = await refusedAtLine(w.expenses, D, w.income, NEG);
    expect(x).toEqual({ stage: 'insert', code: '23514', message: L5(id) });
  });
  // Mutant: L5 counts the existing locked line only on account id, not on "is locked".
  it('two locked lines (two linked accounts) are refused at the second line', async () => {
    const { x, id } = await refusedAtLine(w.cash, D, second.account, NEG);
    expect(x).toEqual({ stage: 'insert', code: '23514', message: L5(id) });
  });
  it('a third line after two good ones is refused at the third insert, even under SET CONSTRAINTS ALL IMMEDIATE', async () => {
    let id = '';
    const x = await at(async (q) => {
      id = await adjustment(q);
      await rawLine(q, w, id, 1, w.cash, D);
      await rawLine(q, w, id, 2, r3200, NEG);
      await q('SET CONSTRAINTS ALL IMMEDIATE');
      await rawLine(q, w, id, 3, w.expenses, '1.0000');
    });
    expect(x).toEqual({ stage: 'insert', code: '23514', message: L5(id) });
  });
  // Mutant: the other entity's account is looked up by id alone. The composite key (entity_id, account_id) answers first with 23503.
  it("a locked line against another entity's account is refused 23503 at the insert", async () => {
    const x = await at(async (q) => {
      const e = await adjustment(q);
      await rawLine(q, w, e, 1, w.cash, D);
      await rawLine(q, w, e, 2, w2.income, NEG);
    });
    expect([x.stage, x.code]).toEqual(['insert', '23503']);
  });
  // The inactive case: a locked account of an inactive account is refused by the line trigger (ruling R3).
  it('a line on the locked account of an inactive custodial account is refused "takes no postings"', async () => {
    const x = await at(async (q) => {
      const e = await adjustment(q);
      await rawLine(q, w, e, 1, inactiveLocked, D);
      await rawLine(q, w, e, 2, r3200, NEG);
    });
    expect(x).toEqual({ stage: 'insert', code: '23514', message: NO_POSTINGS(inactiveLocked) });
  });
});

describe('A1 at commit (the line guard dropped, so A1 is the only guard left; each refusal comes at COMMIT)', () => {
  // The same shape as manual-entry-disabled.test.ts `alone`: DDL is transactional, the transaction rolls back, and the call under test runs as poly_app in it.
  async function alone(fn: (q: (t: string, v?: unknown[]) => Promise<any[]>) => Promise<void>): Promise<{ code: string; message: string } | null> {
    const c = await openSuper(db, w.manager.id);
    try {
      await c.q('DROP TRIGGER journal_line_13_manual ON public.journal_line');
      await c.q('SET LOCAL ROLE poly_app');
      await fn(c.q);
      await c.q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
      return null;
    } catch (e: any) {
      return { code: String(e.code ?? ''), message: String(e.message) };
    } finally {
      await c.end();
    }
  }
  const entry = async (q: (t: string, v?: unknown[]) => Promise<any[]>) =>
    (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, DATE '2026-01-15', 'qa', 'adjustment') RETURNING id`, [w.e]))[0].id as string;
  const line = (q: (t: string, v?: unknown[]) => Promise<any[]>, id: string, n: number, account: string, amt: string) =>
    q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5::numeric, $5::numeric)`, [id, w.e, n, account, amt]);
  // Mutants (one per case): A1 missing; A1 counting lines but not the locked one; A1 reading the other line as 3200 only (D2). A one-line entry never reaches A1: journal_entry_20_lines fires first.
  it.each([
    ['three lines', async (q: any, id: string) => { await line(q, id, 1, w.cash, '10'); await line(q, id, 2, r3200, '-4'); await line(q, id, 3, w.expenses, '-6'); }],
    ['two locked lines', async (q: any, id: string) => { await line(q, id, 1, w.cash, '10'); await line(q, id, 2, second.account, '-10'); }],
    ['locked + 3100', async (q: any, id: string) => { await line(q, id, 1, w.cash, '10'); await line(q, id, 2, h.obe, '-10'); }],
    ['locked + Cash in Transit', async (q: any, id: string) => { await line(q, id, 1, w.cash, '10'); await line(q, id, 2, h.cashInTransit, '-10'); }],
    ['no locked line (3200 + a hand account)', async (q: any, id: string) => { await line(q, id, 1, r3200, '-10'); await line(q, id, 2, w.expenses, '10'); }],
    ['two hand accounts', async (q: any, id: string) => { await line(q, id, 1, w.expenses, '10'); await line(q, id, 2, w.income, '-10'); }],
  ])('%s is refused with the A1 text at commit', async (name, build) => {
    let id = '';
    const f = await alone(async (q) => { id = await entry(q); await build(q, id); });
    expect([name, f?.code, f?.message]).toEqual([name, '23514', L5(id)]);
  });
  it('control: the good pair passes A1 alone (a refusal above is A1, not a broken fixture)', async () => {
    const f = await alone(async (q) => { const id = await entry(q); await line(q, id, 1, w.cash, '10'); await line(q, id, 2, r3200, '-10'); });
    expect(f).toBeNull();
  });
  it('control: D2, the good pair with a hand-predicate account in place of 3200, passes A1 alone', async () => {
    const f = await alone(async (q) => { const id = await entry(q); await line(q, id, 1, w.cash, '10'); await line(q, id, 2, w.expenses, '-10'); });
    expect(f).toBeNull();
  });
});

describe('3200 is closed to every other marker and to children (SC5, ruling R2)', () => {
  // Mutant: 3200 treated as a hand account: a manual line on it commits (the key list edits of §3.4/§3.5 missing).
  it('a manual line on 3200 is refused with the M1 text, at the line', async () => {
    const x = await at(async (q) => {
      const e = await rawEntry(q, w, 'manual');
      await rawLine(q, w, e, 1, w.expenses, D);
      await rawLine(q, w, e, 2, r3200, NEG);
    });
    expect(x).toEqual({ stage: 'insert', code: '23514', message: T.M1(r3200) });
  });
  it('an opening balance line on 3200 is refused: "is not an opening balance"', async () => {
    const x = await at(async (q) => {
      const e = await rawEntry(q, w, 'opening');
      await rawLine(q, w, e, 1, h.obe, '-10.0000');
      await rawLine(q, w, e, 2, r3200, D);
    });
    expect([x.stage, x.code]).toEqual(['insert', '23514']);
    expect(x.message).toMatch(/^journal entry [0-9a-f-]{36} is not an opening balance$/);
  });
  // R5: nothing sits under an account the system posts to by key. Superuser first: the guard is a trigger, not a privilege.
  it('a child account under 3200 is refused: "cannot sit under account"', async () => {
    const c = await openSuper(db, w.manager.id);
    try {
      let err: any = null;
      try {
        await c.q(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ($1, '3250', 'Child of 3200', 'equity', 'credit', 'USD', $2)`, [w.e, r3200]);
      } catch (e: any) { err = e; }
      expect(err?.code).toBe('23514');
      expect(String(err?.message)).toMatch(/^ledger account [0-9a-f-]{36} cannot sit under account [0-9a-f-]{36}$/);
      expect(String(err?.message)).toContain(r3200);
    } finally { await c.end(); }
  });
  it('3200 cannot be made inactive: "is a system or custodial account; it cannot be made inactive"', () => {
    const r = psql(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${r3200}'`, db);
    expect(r.ok).toBe(false);
    expect(r.sqlstate).toBe('23514');
    expect(r.err).toContain(`ledger account ${r3200} is a system or custodial account; it cannot be made inactive`);
  });
});

describe('the direction follows the stored normal_side, not the class (POLY-211 Addendum 2 point 2, ruling §10.2)', () => {
  // Mutant: the writer reads class (asset: a decrease credits it). Here the asset account is credit-normal, so a decrease debits it and 3200 takes the credit.
  it('decrease 10.00 on a locked asset account whose normal_side is credit: the account line is the debit and 3200 the credit [red if: the writer reads class]', async () => {
    expect(rowsOf(db, `SELECT class, normal_side FROM public.ledger_account WHERE id = '${contra.account}'`)).toEqual([['asset', 'credit']]);
    const lines = await asUser(w.manager, async (q, tx) => {
      await postAdjustment(tx, w.e, { custodialAccountId: contra.custodial, direction: 'decrease', amount: '10.00', postingDate: '2026-01-15', reason: 'Contra side check', offsetAccountId: null });
      return q(`SELECT a.number, l.native_amount::text FROM public.journal_entry e JOIN public.journal_line l ON l.entry_id = e.id JOIN public.ledger_account a ON a.id = l.account_id
        WHERE e.entity_id = $1 AND e.description = 'Contra side check' ORDER BY l.line_no`, [w.e]);
    });
    const byAccount = Object.fromEntries((lines as any[]).map((r) => [r.number ?? r[0], r.native_amount ?? r[1]]));
    expect(byAccount[rowsOf(db, `SELECT number FROM public.ledger_account WHERE id = '${contra.account}'`)[0]![0]!]).toBe(D);
    expect(byAccount['3200']).toBe(NEG);
  });
});
