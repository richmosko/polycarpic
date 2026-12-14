// POLY-191f: what the database refuses on its own when an import entry is written by hand, with every application gate skipped.
// Texts: ruling §3 and addenda 1, 5, 6; seceng D8 to D12 (re-issued), D15, D33, D60 and tests 3 to 6, 13, 51, 52.
// Every refusal asserts SQLSTATE and message, beside a positive case. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { expectGuardsArmed, fail, openSuper, expectRefused, runAs, withLineGuardOff } from './helpers/ledger';
import { must, psql } from './helpers/pg';
import { cardWith, count, custodialOf, draftOf, entry, handDraft, handPost, legs, asUser, one, providerAccountOf, raw, statusOf, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { openOrExtend } from './helpers/adjust';
import { connect, disconnect } from './helpers/web-api';
import { chainOf, headOf } from './helpers/chain';
import { postEntry } from '../../packages/ledger/src/index.ts';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { try { expectGuardsArmed(db); } finally { await disconnect(); } });

const UUID = '[0-9a-f-]{36}';
const re = (text: string) => new RegExp(`^${text.replace('%', UUID)}$`);
const refusedAt = async (p: Promise<unknown>, code: string, text: string | RegExp) => {
  const f = await fail(p);
  expect(f.code, f.message).toBe(code);
  if (typeof text === 'string') expect(f.message).toBe(text); else expect(f.message).toMatch(text);
};
const MISMATCH = re('journal entry % custodial leg does not match its raw transactions');

describe('a correct hand-written import entry commits (the positive case of everything below)', () => {
  it('commits, flips the bank transaction and leaves the draft linked [red if: the database refuses a correct entry, or the flip is not a trigger]', async () => {
    const r = raw(w);
    const { entry: id } = await handPost(w, w.manager, [r], legs(w, r));
    expect(statusOf(db, r.id)).toBe('posted');
    expect(draftOf(db, r.id)!.entryId).toBe(id);
  });
});

// POLY-65 M1 (security build review): check_import_entry's P1 branch. The manual line trigger admits five system accounts, but an IMPORTED entry's non-custodial
// line must sit on a category, Suspense or another plain asset. Mutant: the P1 branch of check_import_entry absent or widened to the manual allowlist.
describe('an imported entry refuses a line on an account that takes no import postings (POLY-65 P1)', () => {
  const NO_POST = re('journal line posts to account %, which takes no postings');
  it.each(['cash_in_transit', 'opening_balance_equity', 'st_gain', 'living_expense'])('a manager line on %s is 23514 with the ruled text and the bank row stays unposted', async (key) => {
    const r = raw(w);
    const target = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = '${key}'`);
    await refusedAt(handPost(w, w.manager, [r], legs(w, r, target)), '23514', NO_POST);
    expect(statusOf(db, r.id)).toBe('unposted');
  });
  it('the same entry on a category and on Suspense commits  [the passing cases beside every refusal]', async () => {
    for (const offset of [w.expenses, w.suspense]) {
      const r = raw(w);
      await handPost(w, w.manager, [r], legs(w, r, offset));
      expect(statusOf(db, r.id)).toBe('posted');
    }
  });
});

// POLY-109 H10: the hash chain is written by a deferred trigger beside these gates, so an entry a gate refuses leaves no link behind.
describe('an import entry the database refuses leaves no chain row (POLY-109)', () => {
  it('a wrong bank amount commits no link and moves no head; the correct entry adds one link  [red if: the chain row outlives a refused commit]', async () => {
    const r = raw(w);
    const before = { chain: chainOf(db, w.e), head: headOf(db, w.e) };
    await refusedAt(handPost(w, w.manager, [r], [{ account: w.cash, amount: '-80.00' }, { account: w.expenses, amount: '80.00' }]), '23514', MISMATCH);
    expect({ chain: chainOf(db, w.e), head: headOf(db, w.e) }).toEqual(before);
    const { entry: id } = await handPost(w, w.manager, [r], legs(w, r));
    expect(chainOf(db, w.e).at(-1)!.entryId).toBe(id);
    expect(chainOf(db, w.e)).toHaveLength(before.chain.length + 1);
  });
});

describe('G5: the bank lines are the bank transactions, one each (D12 re-issued, test 52)', () => {
  const cases: [string, (x: World, amount: string) => { account: string; amount: string }[]][] = [
    ['a wrong amount', (x) => [{ account: x.cash, amount: '-80.00' }, { account: x.expenses, amount: '80.00' }]],
    ['a flipped sign', (x) => [{ account: x.cash, amount: '84.20' }, { account: x.expenses, amount: '-84.20' }]],
    ['no bank line at all', (x) => [{ account: x.income, amount: '-84.20' }, { account: x.expenses, amount: '84.20' }]],
    ['the bank line split in two', (x) => [{ account: x.cash, amount: '-80.00' }, { account: x.cash, amount: '-4.20' }, { account: x.expenses, amount: '84.20' }]],
    ['a manager line on the same cash account (test 51)', (x) => [{ account: x.cash, amount: '-84.20' }, { account: x.cash, amount: '84.20' }, { account: x.cash, amount: '-84.20' }, { account: x.expenses, amount: '84.20' }]],
  ];
  for (const [label, lines] of cases) {
    it(`${label} fails at COMMIT and leaves nothing [red if: the trigger sums, compares magnitudes, or is missing]`, async () => {
      const r = raw(w);
      const before = count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`);
      await refusedAt(handPost(w, w.manager, [r], lines(w, r.amount)), '23514', MISMATCH);
      expect([statusOf(db, r.id), draftOf(db, r.id), count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`)]).toEqual(['unposted', null, before]);
    });
  }
  it('two -50.00 transactions booked as -60 and -40, or as one -100 line, fail; as two -50 lines they commit [red if: the sums are compared]', async () => {
    const a = raw(w, { amount: '-50.00' }), b = raw(w, { amount: '-50.00' });
    const other = { account: w.expenses, amount: '100.00' };
    await refusedAt(handPost(w, w.manager, [a, b], [{ account: w.cash, amount: '-60.00' }, { account: w.cash, amount: '-40.00' }, other]), '23514', MISMATCH);
    await refusedAt(handPost(w, w.manager, [a, b], [{ account: w.cash, amount: '-100.00' }, other]), '23514', MISMATCH);
    await handPost(w, w.manager, [a, b], [{ account: w.cash, amount: '-50.00' }, { account: w.cash, amount: '-50.00' }, other]);
    expect([statusOf(db, a.id), statusOf(db, b.id)]).toEqual(['posted', 'posted']);
  });
  it("a line currency that differs from the bank transaction's fails (test 3) [red if: only amounts are compared]", async () => {
    const r = raw(w, { currency: 'EUR' });
    await refusedAt(handPost(w, w.manager, [r], legs(w, r)), '23514', MISMATCH);
  });
  it('a bank account mapped to no custodial account is refused with its own text [red if: an unmapped row posts]', async () => {
    const pa = providerAccountOf(db, w.e, w.connection, null, 'unmapped-1');
    const r = raw(w, { providerAccount: pa });
    const f = await fail(handPost(w, w.manager, [r], legs(w, r)));
    expect([f.code, f.message]).toEqual(['23514', `raw transaction ${r.id} has no custodial account`]);
  });
  it("a line on another custodial account's cash is refused; the same amount on an expense account commits (ruling §3, §8 C) [red if: a transfer can skip matching]", async () => {
    const sav = await custodialOf(db, w.e, w.owner.handle, 'savings', 'Bank Z');
    const r = raw(w);
    await refusedAt(handPost(w, w.manager, [r], legs(w, r, sav.account!)), '23514', re('journal entry % posts to a custodial account its raw transactions do not touch'));
    await handPost(w, w.manager, [r], legs(w, r, w.expenses));
    expect(statusOf(db, r.id)).toBe('posted');
  });
  it("a card's bank line is its liability account (ruling §8 F) [red if: the lookup reads only cash accounts]", async () => {
    const card = await custodialOf(db, w.e, w.owner.handle, 'credit_card', 'Card Co');
    expect(one(db, `SELECT class FROM public.ledger_account WHERE id = '${card.account}'`)).toBe('liability');
    const pa = providerAccountOf(db, w.e, w.connection, card.custodial, 'card-1');
    const r = raw(w, { providerAccount: pa, amount: '-12.00' });
    openOrExtend(w, pa, r.date); // POLY-220: a started range from the row's day
    await handPost(w, w.manager, [r], [{ account: card.account!, amount: '-12.00' }, { account: w.expenses, amount: '12.00' }]);
    expect(statusOf(db, r.id)).toBe('posted');
  });
});

describe('a card has a locked leg only when it has exactly one liability account (addendum 12, seceng condition 4 a, c, d)', () => {
  const entries = () => count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`);
  const bank = (account: string) => [{ account, amount: '-12.00' }, { account: w.expenses, amount: '12.00' }];
  const noLeg = async (r: Awaited<ReturnType<typeof cardWith>>['r'], lines: { account: string; amount: string }[]) => {
    const before = entries();
    const f = await fail(handPost(w, w.manager, [r], lines));
    // POLY-65 Addendum 4 (A): a card with no liability account, or more than one, has its own raise; "no custodial account" is for an unlinked row only
    expect([f.code, f.message]).toEqual(['23514', `raw transaction ${r.id} has no card account`]);
    expect([statusOf(db, r.id), draftOf(db, r.id), entries()]).toEqual(['unposted', null, before]);
  };
  it('(a) two liability accounts: a bank line on the first and a bank line on the second are both refused [red if: the lookup picks one by LIMIT 1 or by order, or matches either]', async () => {
    const card = await cardWith(w, 2);
    for (const account of card.accounts) await noLeg(card.r, bank(account));
  });
  it('(c) no liability account: refused with the same text [red if: the missing leg is reported as a mismatch, or the row posts without a bank line]', async () => {
    const card = await cardWith(w, 0);
    await noLeg(card.r, [{ account: w.income, amount: '-12.00' }, { account: w.expenses, amount: '12.00' }]);
  });
  it('(d) exactly one liability account posts [red if: the count refuses every card]', async () => {
    const card = await cardWith(w, 1);
    await handPost(w, w.manager, [card.r], bank(card.accounts[0]!));
    expect(statusOf(db, card.r.id)).toBe('posted');
  });
});

describe('G3: one bank date (decision 3)', () => {
  it('an entry dated another day than its bank transaction fails [red if: G3 is the app only]', async () => {
    const r = raw(w, { date: '2026-01-12' });
    await refusedAt(handPost(w, w.manager, [r], legs(w, r), { date: '2026-01-13' }), '23514', re('journal entry % date differs from its raw transactions'));
  });
  it('a group holding two bank dates fails whichever date the entry takes [red if: only the first row is checked]', async () => {
    const a = raw(w, { date: '2026-01-12', amount: '-1.00' }), b = raw(w, { date: '2026-01-13', amount: '-2.00' });
    const lines = [{ account: w.cash, amount: '-1.00' }, { account: w.cash, amount: '-2.00' }, { account: w.expenses, amount: '3.00' }];
    for (const date of ['2026-01-12', '2026-01-13']) await refusedAt(handPost(w, w.manager, [a, b], lines, { date }), '23514', re('journal entry % date differs from its raw transactions'));
  });
});

describe('G4: an import entry and its bank transactions come together (D10, test 6)', () => {
  it("an entry marked 'import' with no draft is refused; the same entry marked manual commits [red if: a manual entry can pose as imported]", async () => {
    const make = (sourceRef: 'import' | 'manual') => asUser(w.manager, (_q, tx) => postEntry(tx, {
      entityId: w.e, postingDate: '2026-01-12', description: 'manual', sourceRef,
      lines: [{ accountId: w.expenses, currency: 'USD', nativeAmount: '1.00', baseAmount: '1.00' }, { accountId: w.income, currency: 'USD', nativeAmount: '-1.00', baseAmount: '-1.00' }],
    }));
    await refusedAt(make('import'), '23514', re('journal entry % is linked to no draft'));
    await expect(make('manual')).resolves.toBeTruthy();
  });
  it('an entry a draft links that is not marked imported is refused [red if: the mark is not checked from the draft side]', async () => {
    const r = raw(w);
    // POLY-216: an unmarked or foreign-marked entry no longer reaches this guard (journal_entry_marked refuses it at the insert); a hand marker does, once the hand
    // line guards are off (the locked cash leg is refused by L3 under every hand marker). SC §4.1 exemption, per-file database, re-armed in finally.
    for (const sourceRef of ['manual', 'adjustment'] as const) {
      await refusedAt(withLineGuardOff(db, () => handPost(w, w.manager, [r], legs(w, r), { sourceRef })), '23514', re('journal entry % links drafts but is not marked imported'));
    }
  });
  it('as the table owner, flipping a bank transaction to posted with no entry fails at COMMIT (D10 third text) [red if: raw_transaction_40_import is missing]', () => {
    const r = raw(w);
    const bad = psql(`BEGIN; UPDATE public.raw_transaction SET status = 'posted' WHERE id = '${r.id}'; COMMIT;`, db);
    expectRefused(bad, '23514', `raw transaction ${r.id} is posted without an entry`);
    expect(statusOf(db, r.id)).toBe('unposted');
  });
});

describe('D11: a draft links only an entry of its own transaction (test 5)', () => {
  it('linking an older entry is refused [red if: G5 can be skipped by linking an old entry]', async () => {
    const a = raw(w), b = raw(w);
    const old = await handPost(w, w.manager, [a], legs(w, a));
    const f = await fail(asUser(w.manager, async (q) => {
      const d = await handDraft(q, w, b);
      await q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [old.entry, d]);
    }));
    expect(f.code, f.message).toBe('42501');
    expect(f.message).toMatch(re('draft % can only link an entry of its own transaction'));
    expect(statusOf(db, b.id)).toBe('unposted');
  });
});

describe('the bank transaction: frozen once posted, and only ever unposted to posted (D5, D15, tests 2)', () => {
  // As the table owner: as poly_app the missing privilege answers 42501 first and would hide the trigger.
  it('an unposted row refuses any other change; the flip alone is let through (rolled back) [red if: the change guard is missing]', () => {
    const r = raw(w);
    for (const set of [`payee = 'x'`, `amount = amount + 1`, `posted_date = posted_date + 1`, `status = 'posted', payee = 'x'`]) {
      expectRefused(psql(`BEGIN; UPDATE public.raw_transaction SET ${set} WHERE id = '${r.id}'; ROLLBACK;`, db), '42501', 'a raw transaction changes only from unposted to posted', set);
    }
    expect(psql(`BEGIN; UPDATE public.raw_transaction SET status = 'posted' WHERE id = '${r.id}'; ROLLBACK;`, db).ok).toBe(true);
  });
  it('a posted row refuses UPDATE and DELETE [red if: the freeze was replaced by the change guard]', async () => {
    const r = raw(w);
    await handPost(w, w.manager, [r], legs(w, r));
    for (const sql of [`UPDATE public.raw_transaction SET status = 'unposted' WHERE id = '${r.id}'`, `UPDATE public.raw_transaction SET payee = 'x' WHERE id = '${r.id}'`, `DELETE FROM public.raw_transaction WHERE id = '${r.id}'`]) {
      expectRefused(psql(`BEGIN; ${sql}; ROLLBACK;`, db), '42501', 'a posted raw transaction is frozen', sql);
    }
  });
});

describe('D33: a second post is stopped by three guards, each alone', () => {
  let r: ReturnType<typeof raw>;
  let posted: { entry: string; drafts: string[] };
  beforeAll(async () => { r = raw(w); posted = await handPost(w, w.manager, [r], legs(w, r)); });
  const relink = (disable: string) => psql(`BEGIN; ${disable} UPDATE public.draft SET entry_id = '${posted.entry}' WHERE id = '${posted.drafts[0]}'; ROLLBACK;`, db);
  const off = (table: string, name: string) => `ALTER TABLE public.${table} DISABLE TRIGGER ${name};`;
  it('the frozen draft alone (the own-entry check off)', () => expectRefused(relink(off('draft', 'draft_20_own_entry')), '42501', 'a posted draft is frozen'));
  // another old entry: writing the value the draft already holds links nothing
  it('the own-entry check alone (the frozen draft off)', async () => {
    const x = raw(w);
    const second = await handPost(w, w.manager, [x], legs(w, x));
    expectRefused(psql(`BEGIN; ${off('draft', 'draft_90_frozen')} UPDATE public.draft SET entry_id = '${second.entry}' WHERE id = '${posted.drafts[0]}'; ROLLBACK;`, db), '42501', `draft ${posted.drafts[0]} can only link an entry of its own transaction`);
  });
  it('the frozen bank transaction alone (both draft guards and the change guard off)', () => {
    const q = psql(`BEGIN; ${off('draft', 'draft_20_own_entry')}${off('draft', 'draft_90_frozen')}${off('raw_transaction', 'raw_transaction_80_change')}
      UPDATE public.raw_transaction SET status = 'posted' WHERE id = '${r.id}'; ROLLBACK;`, db);
    expectRefused(q, '42501', 'a posted raw transaction is frozen');
  });
});

describe('D60: the database drops the working lines at post', () => {
  const addLine = async (q: (t: string, v?: unknown[]) => Promise<any[]>, x: World, draft: string) =>
    q(`INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount) VALUES ($1, $2, 1, $3, 'debit', 84.20)`, [x.e, draft, x.expenses]);
  const lines = (draft: string) => count(db, `SELECT count(*) FROM public.draft_line WHERE draft_id = '${draft}'`);
  it("posting one draft removes its lines and leaves another draft's alone [red if: the delete is wider than the posted draft]", async () => {
    const a = raw(w), b = raw(w);
    const [da, dbb] = await asUser(w.manager, async (q) => {
      const x = await handDraft(q, w, a), y = await handDraft(q, w, b);
      await addLine(q, w, x);
      await addLine(q, w, y);
      return [x, y];
    });
    await handPost(w, w.manager, [a], legs(w, a));
    expect([lines(da), lines(dbb)]).toEqual([0, 1]);
  });
  // The fault: with the trigger off, the lines stay. So nothing else (confirm included) deletes them.
  it('with draft_70_drop_lines disabled the lines survive a post (fault injected, then restored)', async () => {
    const r = raw(w);
    const d = await asUser(w.manager, async (q) => { const x = await handDraft(q, w, r); await addLine(q, w, x); return x; });
    must(`ALTER TABLE public.draft DISABLE TRIGGER draft_70_drop_lines`, db);
    try {
      expect(one(db, `SELECT tgenabled FROM pg_trigger WHERE tgrelid = 'public.draft'::regclass AND tgname = 'draft_70_drop_lines'`), 'the fault is in place').toBe('D');
      await handPost(w, w.manager, [r], legs(w, r));
      expect(lines(d)).toBe(1);
    } finally {
      must(`ALTER TABLE public.draft ENABLE ALWAYS TRIGGER draft_70_drop_lines`, db);
    }
  });
});

describe('under session_replication_role = replica the guards still refuse (test 13)', () => {
  it('D11, D14 and D10 third text, as the owner', async () => {
    const a = raw(w), b = raw(w);
    const posted = await handPost(w, w.manager, [a], legs(w, a));
    const d = await asUser(w.manager, (q) => handDraft(q, w, b));
    // a session marker, or draft_10_stamp refuses first (D16)
    const marker = `INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${w.manager.id}', NULL, 'session');`;
    expectRefused(runAs(db, null, `BEGIN; ${marker} UPDATE public.draft SET entry_id = '${posted.entry}' WHERE id = '${d}'; ROLLBACK;`, { replica: true }), '42501', `draft ${d} can only link an entry of its own transaction`, 'D11');
    expectRefused(runAs(db, null, `BEGIN; UPDATE public.draft SET memo = 'x' WHERE id = '${posted.drafts[0]}'; ROLLBACK;`, { replica: true }), '42501', 'a posted draft is frozen', 'D14');
    expectRefused(runAs(db, null, `BEGIN; UPDATE public.raw_transaction SET status = 'posted' WHERE id = '${b.id}'; COMMIT;`, { replica: true }), '23514', `raw transaction ${b.id} is posted without an entry`, 'D10');
  });
  // The journal rows are the thing under test here and ledger.postEntry cannot run on a superuser connection, so they are raw SQL.
  it('D10 first text and D12 at COMMIT, in replica mode', async () => {
    const r = raw(w);
    const attempt = async (amount: string, link: boolean) => {
      const c = await openSuper(db, w.manager.id, 'session');
      try {
        await c.q('SET LOCAL session_replication_role = replica');
        const id = (await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-12', 'replica', 'import') RETURNING id`, [w.e]))[0].id;
        let n = 0;
        for (const [account, v] of [[w.cash, `-${amount}`], [w.expenses, amount]]) await c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, w.e, ++n, account, v]);
        if (link) {
          await c.q(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2)`, [w.e, r.id]);
          await c.q(`UPDATE public.draft SET entry_id = $1 WHERE raw_transaction_id = $2`, [id, r.id]);
        }
        await c.commit();
      } finally {
        await c.end();
      }
    };
    await refusedAt(attempt('84.20', false), '23514', re('journal entry % is linked to no draft'));
    await refusedAt(attempt('80.00', true), '23514', MISMATCH);
    await attempt('84.20', true);
    expect(statusOf(db, r.id)).toBe('posted');
    expect(entry(db, draftOf(db, r.id)!.entryId!).sourceRef).toBe('import');
  });
});
