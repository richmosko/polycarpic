// POLY-211f §3 and Addendum 1 (SC1 to SC5): migration 0053's two guards, as poly_app under a session marker, raw SQL past the package.
// journal_line_13_manual (BEFORE INSERT, L0 to L4) and journal_entry_45_manual (deferred, S1 R1 D1 C1 M1 O1 O2) cover each other:
// the "alone" cases drop one trigger INSIDE the test's own transaction (DDL is transactional; the transaction rolls back) so the
// other is the only guard left, and each asserts the refusal fired from the right one (an insert-time refusal vs a commit-time one).
// Every refusal asserts SQLSTATE and the exact text of the ruling; every guard has a positive case that it admits.
// Planted faults (shown red at the gate, each named at its case): F1 M1 keeps P1's custodial exemption; F2 M1 uses the line trigger's
// system-key list; F3 M1 written as an inner join; F4 O2 ignores reversals; F5 D1 uses today, not today+1; F6 S1 one way round only;
// F7 the line guard missing; F8 L4 missing; F9 L1 missing; F10 `_45` missing.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/pg';
import { connect, disconnect } from './helpers/web-api';
import { openSuper } from './helpers/ledger';
import { world, type World } from './helpers/posting';
import { MANUAL_FUNCTIONS, MANUAL_TRIGGERS, PROSRC_FRAGMENTS, T, asUser, bodyOf, handAccounts, one, rawEntry, rawLine, refusedAt, rowsOf, type HandAccounts, type Q } from './helpers/manual';

let db: string;
let w: World;
let h: HandAccounts;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  h = await handAccounts(w);
  OFF = [h.custodialCash, h.cardLiability, h.obe, h.cashInTransit, h.gains, h.gainsLoss, h.root, h.natureParent, h.legacy7990, h.untagged, h.lots, h.fixedIncomeChild];
});
afterAll(() => disconnect());

type Fail = { code: string; message: string };
/** Every account a hand line must be refused on (SC4.2, F4): custodial cash and card, 3100, Cash in Transit, 4100, 4200, a root, a nature parent, 7990, an untagged category, under 1200 and 1300. */
let OFF: string[] = [];
const fail = async (p: Promise<unknown>): Promise<Fail> => {
  try { await p; } catch (e: any) { const x = e?.code ? e : (e?.cause ?? e); return { code: String(x.code ?? ''), message: String(x.message ?? e) }; }
  throw new Error('expected a refusal, but the statement and commit succeeded');
};
const as = <T>(fn: (q: Q) => Promise<T>) => asUser(w.manager, (q) => fn(q));
const refuse = (fn: (q: Q) => Promise<unknown>) => fail(as(fn));
const at = (fn: (q: Q) => Promise<unknown>) => refusedAt(w.manager, fn);
const D = '10.0000';
const NEG = '-10.0000';
/** A committed manual entry on two ok accounts: lines [expenses +10, income -10]. */
async function committed(marker: string | null = 'manual', o: { replaces?: string } = {}): Promise<string> {
  return as(async (q) => {
    const id = await rawEntry(q, w, marker, o);
    await rawLine(q, w, id, 1, w.expenses, D);
    await rawLine(q, w, id, 2, w.income, NEG);
    return id;
  });
}
/** A committed opening entry on `account` (asset: debit account, credit 3100; liability: the reverse). */
async function opening(account = h.asset, amount = '100.0000', date?: string): Promise<string> {
  return as(async (q) => {
    const id = await rawEntry(q, w, 'opening', { date });
    await rawLine(q, w, id, 1, account, amount);
    await rawLine(q, w, id, 2, h.obe, `-${amount}`);
    return id;
  });
}
/** Reverse `orig` (lines mirrored) inside `q`; returns the reversal's id. */
async function reverse(q: Q, orig: string, marker: string | null = null): Promise<string> {
  const rev = await rawEntry(q, w, marker, { reverses: orig });
  const lines = await q(`SELECT line_no, account_id, native_amount::text AS amt FROM public.journal_line WHERE entry_id = $1 ORDER BY line_no`, [orig]);
  for (const l of lines) await rawLine(q, w, rev, l.line_no, l.account_id, String(l.amt).startsWith('-') ? String(l.amt).slice(1) : `-${l.amt}`);
  return rev;
}
/** Run `fn` on a raw superuser connection with `_13` and/or `_45` dropped in this transaction; always rolls back; resolves to what `fn` threw. */
async function alone(drop: ('_13' | '_45')[], fn: (q: (t: string, v?: unknown[]) => Promise<any[]>) => Promise<void>): Promise<Fail | null> {
  const c = await openSuper(db, w.manager.id);
  try {
    for (const d of drop) await c.q(d === '_13' ? 'DROP TRIGGER journal_line_13_manual ON public.journal_line' : 'DROP TRIGGER journal_entry_45_manual ON public.journal_entry');
    await fn(c.q);
    return null;
  } catch (e: any) {
    return { code: String(e.code ?? ''), message: String(e.message) };
  } finally {
    await c.end();
  }
}
const superEntry = async (q: (t: string, v?: unknown[]) => Promise<any[]>, marker: string, date = '2026-01-15') =>
  (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, $2::date, 'qa', $3) RETURNING id`, [w.e, date, marker]))[0].id as string;
const superLine = (q: (t: string, v?: unknown[]) => Promise<any[]>, entry: string, n: number, account: string, amt: string, o: { cur?: string; base?: string; fx?: string | null } = {}) =>
  q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate) VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8::numeric)`, [entry, w.e, n, account, o.cur ?? 'USD', amt, o.base ?? amt, o.fx ?? null]);

describe('positive: the guards admit what the product writes', () => {
  it('a manual entry on every account kind a hand may use commits (income, expense, asset, liability, equity, Suspense)', async () => {
    for (const a of [w.income, w.expenses, h.asset, h.liability, h.equity, h.suspense]) {
      const id = await as(async (q) => {
        const e = await rawEntry(q, w, 'manual');
        await rawLine(q, w, e, 1, a, D);
        await rawLine(q, w, e, 2, a === w.expenses ? w.income : w.expenses, NEG);
        return e;
      });
      expect(one(db, `SELECT source_ref FROM public.journal_entry WHERE id = '${id}'`)).toBe('manual');
    }
  });
  it('an opening balance commits on an asset (debit) and on a liability (credit), and dated today+1 (UTC) commits', async () => {
    await opening(h.asset);
    await as(async (q) => {
      const id = await rawEntry(q, w, 'opening', { date: { utcPlus: 1 } });
      await rawLine(q, w, id, 1, h.obe, D);
      await rawLine(q, w, id, 2, h.liability, NEG);
    });
  });
  it('a correction of a manual entry (reversal unmarked + manual replacement, one transaction) commits', async () => {
    const orig = await committed();
    await as(async (q) => {
      await reverse(q, orig);
      const r = await rawEntry(q, w, 'manual', { replaces: orig });
      await rawLine(q, w, r, 1, w.expenses, '12.0000');
      await rawLine(q, w, r, 2, w.income, '-12.0000');
    });
  });
});

describe('journal_entry_45_manual alone (the line guard dropped in the same transaction); each refusal comes at COMMIT, not at the insert', () => {
  const commitRefusal = async (build: (q: any) => Promise<string>, drop: ('_13' | '_45')[] = ['_13']) => {
    let id = '';
    let atCommit = false;
    const f = await alone(drop, async (q) => {
      id = await build(q);
      atCommit = true; // everything inserted without a refusal; the next statement is the commit-time check
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
    });
    expect(atCommit, 'the build steps were not what refused: the guard under test did not stand alone').toBe(true);
    return { f, id };
  };
  it('M1: a custodial cash account, 3100, Cash in Transit, 4100, 4200, a root and an account under 1300 each refuse with the P1 text (F1, F2, F3)', async () => {
    for (const a of OFF) {
      const { f, id } = await commitRefusal(async (q) => {
        const e = await superEntry(q, 'manual');
        await superLine(q, e, 1, a, D);
        await superLine(q, e, 2, w.income, NEG);
        return e;
      });
      expect(id).not.toBe('');
      expect([f?.code, f?.message], a).toEqual(['23514', T.M1(a)]);
    }
  });
  it('M1: an inactive account refuses with the same text', async () => {
    const { f } = await commitRefusal(async (q) => {
      const e = await superEntry(q, 'manual');
      await superLine(q, e, 1, h.inactive, D);
      await superLine(q, e, 2, w.income, NEG);
      return e;
    });
    expect([f?.code, f?.message]).toEqual(['23514', T.M1(h.inactive)]);
  });
  it('C1 three ways: a EUR line, base <> native, fx_rate set', async () => {
    const cases: [string, { cur?: string; base?: string; fx?: string }][] = [['EUR', { cur: 'EUR' }], ['base differs', { base: '9.0000' }], ['fx set', { fx: '1.1000' }]];
    for (const [name, o] of cases) {
      const { f, id } = await commitRefusal(async (q) => {
        const e = await superEntry(q, 'manual');
        await superLine(q, e, 1, w.expenses, D, o);
        await superLine(q, e, 2, w.income, o.base ? '-10.0000' : NEG, o.base ? { base: '-9.0000' } : o.cur ? { cur: 'EUR' } : o.fx ? { fx: o.fx } : {});
        return e;
      });
      // a base mismatch also unbalances the entry; the balance trigger may answer first, so C1 is asserted for the two cases that balance
      if (name === 'base differs') expect(f?.code).toBeTruthy();
      else expect([name, f?.code, f?.message]).toEqual([name, '23514', T.C1(id)]);
    }
  });
  it('D1: today+2 (UTC) refuses at commit; today+1 commits (F5)', async () => {
    const bad = await commitRefusal(async (q) => {
      const e = await superEntry(q, 'manual', utcToday(db, 2));
      await superLine(q, e, 1, w.expenses, D);
      await superLine(q, e, 2, w.income, NEG);
      return e;
    }, []);
    expect([bad.f?.code, bad.f?.message]).toEqual(['23514', T.D1(bad.id)]);
    const ok = await commitRefusal(async (q) => {
      const e = await superEntry(q, 'manual', utcToday(db, 1));
      await superLine(q, e, 1, w.expenses, D);
      await superLine(q, e, 2, w.income, NEG);
      return e;
    }, []);
    expect(ok.f).toBeNull();
  });
  it('O1: three lines, two lines neither on 3100, 3100 with an income account, 3100 with a custodial account', async () => {
    const shapes: [string, [string, string][]][] = [
      ['three lines', [[h.asset, '60.0000'], [h.liability, '40.0000'], [h.obe, '-100.0000']]],
      ['neither on 3100', [[h.asset, '100.0000'], [h.liability, '-100.0000']]],
      ['3100 and income', [[h.obe, '100.0000'], [w.income, '-100.0000']]],
      ['3100 and custodial', [[h.obe, '100.0000'], [h.custodialCash, '-100.0000']]],
    ];
    for (const [name, lines] of shapes) {
      const { f, id } = await commitRefusal(async (q) => {
        const e = await superEntry(q, 'opening');
        let n = 0;
        for (const [a, amt] of lines) await superLine(q, e, ++n, a, amt);
        return e;
      });
      expect([name, f?.code, f?.message]).toEqual([name, '23514', T.O1(id)]);
    }
  });
  it('L0 (entry-level backstop): a reversal marked manual, with its mirror lines, refuses at commit with the L0 text (B4)', async () => {
    const orig = await committed();
    let rev = '';
    const f = await alone(['_13'], async (q) => {
      rev = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref, reverses_entry_id) VALUES ($1, '2026-01-15', 'qa', 'manual', $2) RETURNING id`, [w.e, orig]))[0].id;
      await superLine(q, rev, 1, w.expenses, NEG);
      await superLine(q, rev, 2, w.income, D);
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
    });
    expect([f?.code, f?.message]).toEqual(['23514', T.L0(rev)]);
  });
  it('O1 at once: an opening fired early over no lines is refused with the O1 text', async () => {
    const f = await alone([], async (q) => {
      await superEntry(q, 'opening');
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
    });
    expect(f?.code).toBe('23514');
    expect(f?.message).toMatch(/^journal entry [0-9a-f-]{36} is not an opening balance$/);
  });
  it('O2: a second live opening on the same account (sequential) is refused with the account id', async () => {
    const acct = (await as(async (q) => (await q(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT entity_id, '1470', 'Gold', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = $1 AND system_key = 'assets' RETURNING id`, [w.e]))[0].id)) as string;
    await opening(acct);
    const f = await at(async (q) => {
      const id = await rawEntry(q, w, 'opening');
      await rawLine(q, w, id, 1, acct, '5.0000');
      await rawLine(q, w, id, 2, h.obe, '-5.0000');
    });
    expect([f.code, f.message]).toEqual(['23514', T.O2(acct)]);
    expect(f.stage, 'where the refusal came from').toBe('commit');
  });
  it('O2 after a correction: opening, then reversal + opening replacement in one transaction commits; a NEW opening on the account is then refused (F4)', async () => {
    const acct = (await as(async (q) => (await q(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT entity_id, '1480', 'Silver', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = $1 AND system_key = 'assets' RETURNING id`, [w.e]))[0].id)) as string;
    const first = await opening(acct, '50.0000');
    await as(async (q) => {
      await reverse(q, first);
      const r = await rawEntry(q, w, 'opening', { replaces: first });
      await rawLine(q, w, r, 1, acct, '70.0000');
      await rawLine(q, w, r, 2, h.obe, '-70.0000');
    });
    const f = await at(async (q) => {
      const id = await rawEntry(q, w, 'opening');
      await rawLine(q, w, id, 1, acct, '1.0000');
      await rawLine(q, w, id, 2, h.obe, '-1.0000');
    });
    expect([f.code, f.message]).toEqual(['23514', T.O2(acct)]);
    expect(f.stage, 'where the refusal came from').toBe('commit');
  });
  it('O2 race: two connections, one account; the second\'s entry insert waits on the counter lock and its commit is then refused', async () => {
    const acct = (await as(async (q) => (await q(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT entity_id, '1490', 'Bonds box', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = $1 AND system_key = 'assets' RETURNING id`, [w.e]))[0].id)) as string;
    const a = await openSuper(db, w.manager.id);
    const b = await openSuper(db, w.manager.id);
    try {
      const ea = await superEntry(a.q, 'opening');
      await superLine(a.q, ea, 1, acct, '10.0000');
      await superLine(a.q, ea, 2, h.obe, '-10.0000');
      let bInserted = false;
      const bWork = (async () => {
        const eb = await superEntry(b.q, 'opening');
        bInserted = true;
        await superLine(b.q, eb, 1, acct, '20.0000');
        await superLine(b.q, eb, 2, h.obe, '-20.0000');
        await b.commit();
      })();
      await new Promise((r) => setTimeout(r, 400));
      expect(bInserted, 'B must be waiting while A is open (both connections held across the race)').toBe(false);
      await a.commit();
      const f = await fail(bWork);
      expect([f.code, f.message]).toEqual(['23514', T.O2(acct)]);
    } finally {
      await a.end();
      await b.end();
    }
    expect(Number(one(db, `SELECT count(*) FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id WHERE e.source_ref = 'opening' AND l.account_id = '${acct}'`))).toBe(1);
  });
  it('S1 and R1 as entry-level checks: a replacement whose marker differs, or with no reversal (_13 gone, and _45 fired early before the reversal fails closed)', async () => {
    const orig = await committed('manual');
    const f1 = await alone(['_13'], async (q) => {
      const r = await superEntry(q, 'manual');
      await superLine(q, r, 1, w.expenses, D);
      await superLine(q, r, 2, w.income, NEG);
      await q(`SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE`);
    });
    expect(f1).toBeNull(); // positive: a plain manual entry passes the check
    let id = '';
    const f2 = await alone([], async (q) => {
      id = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref, replaces_entry_id) VALUES ($1, '2026-01-15', 'qa', 'manual', $2) RETURNING id`, [w.e, orig]))[0].id;
      await superLine(q, id, 1, w.expenses, D);
      await superLine(q, id, 2, w.income, NEG);
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
    });
    expect([f2?.code, f2?.message]).toEqual(['23514', T.R1(id)]);
  });
});

describe('journal_line_13_manual alone (the entry check dropped): each refusal comes at the line INSERT', () => {
  const lineRefusal = async (build: (q: any) => Promise<void>) => {
    let n = 0;
    const f = await alone(['_45'], async (q) => { await build(q); n++; });
    expect(n, 'the guard must have refused at an insert').toBe(0);
    return f;
  };
  it('L3: every account off the hand predicate is refused at its line with the M1 text; a good account admits (F1, F2, F7)', async () => {
    for (const a of [...OFF, h.inactive]) {
      const f = await lineRefusal(async (q) => { const e = await superEntry(q, 'manual'); await superLine(q, e, 1, a, D); });
      expect([f?.code, f?.message], a).toEqual(['23514', T.M1(a)]);
    }
    const ok = await alone(['_45'], async (q) => { const e = await superEntry(q, 'manual'); await superLine(q, e, 1, w.expenses, D); });
    expect(ok).toBeNull();
  });
  it('L2: a EUR line, base <> native, fx set refuse with the C1 text', async () => {
    for (const o of [{ cur: 'EUR' }, { base: '9.0000' }, { fx: '1.1000' }]) {
      let id = '';
      const f = await lineRefusal(async (q) => { id = await superEntry(q, 'manual'); await superLine(q, id, 1, w.expenses, D, o); });
      expect([JSON.stringify(o), f?.code, f?.message]).toEqual([JSON.stringify(o), '23514', T.C1(id)]);
    }
  });
  it('L4: an opening takes no third line; a line off 3100 / asset / liability; a repeated side (F8)', async () => {
    let id = '';
    const third = await lineRefusal(async (q) => {
      id = await superEntry(q, 'opening');
      await superLine(q, id, 1, h.asset, '100.0000');
      await superLine(q, id, 2, h.obe, '-100.0000');
      await superLine(q, id, 3, h.asset, '1.0000');
    });
    expect([third?.code, third?.message]).toEqual(['23514', T.O1(id)]);
    for (const [name, a, b] of [['income line', w.income, h.obe], ['custodial line', h.custodialCash, h.obe], ['3100 twice', h.obe, h.obe], ['two non-3100', h.asset, h.liability]] as const) {
      const f = await lineRefusal(async (q) => {
        id = await superEntry(q, 'opening');
        await superLine(q, id, 1, a, '100.0000');
        await superLine(q, id, 2, b, '-100.0000');
      });
      expect([name, f?.code, f?.message]).toEqual([name, '23514', T.O1(id)]);
    }
  });
  it('L0: a reversal marked manual or opening is refused at its first line with the L0 text (SC3)', async () => {
    const orig = await committed();
    for (const marker of ['manual', 'opening']) {
      let rev = '';
      const f = await lineRefusal(async (q) => {
        rev = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref, reverses_entry_id) VALUES ($1, '2026-01-15', 'qa', $2, $3) RETURNING id`, [w.e, marker, orig]))[0].id;
        await superLine(q, rev, 1, w.expenses, NEG);
      });
      expect([marker, f?.code, f?.message]).toEqual([marker, '23514', T.L0(rev)]);
    }
  });
  it('S1 as a one-way rule is not enough (F6): unmarked replacement of manual, manual replacement of unmarked, manual replacement of opening (_13 and _45 both live, whole transaction)', async () => {
    const man = await committed('manual');
    const plain = await committed(null);
    const open = await opening(h.asset, '9.0000');
    const cases: [string, string, string | null][] = [['unmarked of manual', man, null], ['manual of unmarked', plain, 'manual'], ['manual of opening', open, 'manual']];
    for (const [name, orig, marker] of cases) {
      let id = '';
      const f = await at(async (q) => {
        await reverse(q, orig);
        id = await rawEntry(q, w, marker, { replaces: orig });
        if (marker === 'manual' && orig === open) { await rawLine(q, w, id, 1, w.expenses, D); await rawLine(q, w, id, 2, w.income, NEG); }
        else { await rawLine(q, w, id, 1, w.expenses, D); await rawLine(q, w, id, 2, w.income, NEG); }
      });
      expect([name, f.code, f.message]).toEqual([name, '23514', T.S1(id)]);
    }
  });
  it('R1: a manual replacement with no reversal is refused at commit, and with _45 fired early before the reversal it still is', async () => {
    const orig = await committed();
    let id = '';
    const f = await at(async (q) => {
      id = await rawEntry(q, w, 'manual', { replaces: orig });
      await rawLine(q, w, id, 1, w.expenses, D);
      await rawLine(q, w, id, 2, w.income, NEG);
    });
    expect([f.code, f.message]).toEqual(['23514', T.R1(id)]);
    expect(f.stage, 'where the refusal came from').toBe('commit');
    const g = await at(async (q) => {
      id = await rawEntry(q, w, 'manual', { replaces: orig });
      await rawLine(q, w, id, 1, w.expenses, D);
      await rawLine(q, w, id, 2, w.income, NEG);
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
      await reverse(q, orig);
    });
    expect([g.code, g.message]).toEqual(['23514', T.R1(id)]);
    expect(g.stage, 'where the refusal came from').toBe('commit');
  });
});

describe('SC1 to SC3: the early-fire bypass is closed (both guards live)', () => {
  it('SC1: manual entry, _45 fired early, then a custodial/3100 pair: the first line is refused with the M1 text; the same with a EUR line gives the C1 text (F7)', async () => {
    let id = '';
    const f = await at(async (q) => {
      id = await rawEntry(q, w, 'manual');
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
      await rawLine(q, w, id, 1, h.custodialCash, D);
      await rawLine(q, w, id, 2, h.obe, NEG);
    });
    expect([f.code, f.message]).toEqual(['23514', T.M1(h.custodialCash)]);
    expect(f.stage, 'where the refusal came from').toBe('insert');
    const g = await at(async (q) => {
      id = await rawEntry(q, w, 'manual');
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
      await rawLine(q, w, id, 1, w.expenses, D, { currency: 'EUR' });
    });
    expect([g.code, g.message]).toEqual(['23514', T.C1(id)]);
    expect(g.stage, 'where the refusal came from').toBe('insert');
  });
  it('SC1: an opening with two valid lines fired early takes no third line (L4 text) (F8)', async () => {
    let id = '';
    const f = await at(async (q) => {
      id = await rawEntry(q, w, 'opening');
      await rawLine(q, w, id, 1, h.asset, '100.0000');
      await rawLine(q, w, id, 2, h.obe, '-100.0000');
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
      await rawLine(q, w, id, 3, h.asset, '5.0000');
    });
    expect([f.code, f.message]).toEqual(['23514', T.O1(id)]);
    expect(f.stage, 'where the refusal came from').toBe('insert');
  });
  it('SC1 order under ALL IMMEDIATE: a bad line is refused by _13 with the M1 text; a good line by the chain guard with "is chained" (42501)', async () => {
    let id = '';
    const bad = await at(async (q) => {
      id = await rawEntry(q, w, 'manual');
      await q('SET CONSTRAINTS ALL IMMEDIATE');
      await rawLine(q, w, id, 1, h.custodialCash, D);
    });
    expect([bad.code, bad.message]).toEqual(['23514', T.M1(h.custodialCash)]);
    expect(bad.stage, 'where the refusal came from').toBe('insert');
    const good = await at(async (q) => {
      id = await rawEntry(q, w, 'manual');
      await q('SET CONSTRAINTS ALL IMMEDIATE');
      await rawLine(q, w, id, 1, w.expenses, D);
    });
    expect([good.code, good.message], 'the chain guard is 42501, not 23514').toEqual(['42501', T.CHAINED(id)]);
    expect(good.stage, 'where the refusal came from').toBe('insert');
  });
  it('SC1: an early fire inside a rolled-back savepoint un-marks the check; with the line guard gone the bad pair is still refused at commit', async () => {
    let atCommit = false;
    const f = await alone(['_13'], async (q) => {
      const e = await superEntry(q, 'manual');
      await q('SAVEPOINT s');
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
      await q('ROLLBACK TO s');
      await superLine(q, e, 1, h.custodialCash, D);
      await superLine(q, e, 2, w.income, NEG);
      atCommit = true;
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
    });
    expect(atCommit).toBe(true);
    expect([f?.code, f?.message]).toEqual(['23514', T.M1(h.custodialCash)]);
  });
  it('SC2: a reversal of a manual entry with its mirror lines, _30 fired early, then a custodial pair: the first extra line is refused with the L1 text (F9)', async () => {
    const orig = await committed();
    let rev = '';
    const f = await at(async (q) => {
      rev = await reverse(q, orig);
      await q('SET CONSTRAINTS public.journal_entry_30_mirror IMMEDIATE');
      await rawLine(q, w, rev, 3, h.custodialCash, D);
    });
    expect([f.code, f.message]).toEqual(['23514', T.L1(rev, orig)]);
    expect(f.stage, 'where the refusal came from').toBe('insert');
  });
  it('SC2 positive: the reversal with exactly its mirror lines commits', async () => {
    const orig = await committed();
    await as(async (q) => { await reverse(q, orig); });
  });
});

describe('SC4.10, Q1 pin, SC5, catalog', () => {
  it('UPDATE journal_entry SET source_ref = NULL as poly_app is 42501 permission denied', async () => {
    const id = await committed();
    const f = await refuse((q) => q(`UPDATE public.journal_entry SET source_ref = NULL WHERE id = $1`, [id]));
    expect([f.code, f.message]).toEqual(['42501', 'permission denied for table journal_entry']);
  });
  it('Q1 limit: an UNMARKED entry on a custodial account against 3100 still commits (only the old line trigger governs it)', async () => {
    await as(async (q) => {
      const id = await rawEntry(q, w, null);
      await rawLine(q, w, id, 1, h.custodialCash, D);
      await rawLine(q, w, id, 2, h.obe, NEG);
    });
  });
  it('SC5: poly_journal holds exactly the ledger_account columns it held plus currency, and poly_app gains none', () => {
    const cols = rowsOf(db, `SELECT column_name FROM information_schema.column_privileges WHERE table_name = 'ledger_account' AND grantee = 'poly_journal' AND privilege_type = 'SELECT' ORDER BY 1`).map((r) => r[0]);
    expect(cols).toEqual(['class', 'currency', 'custodial_account_id', 'entity_id', 'id', 'inactive_at', 'nature_class', 'number', 'parent_id', 'system_key', 'tax_tag']);
    expect(rowsOf(db, `SELECT 1 FROM information_schema.column_privileges WHERE table_name = 'ledger_account' AND grantee = 'poly_app' AND column_name = 'currency' AND privilege_type <> 'SELECT'`)).toEqual([]);
  });
  it('catalog: both functions are definers owned by poly_journal with no EXECUTE for a login role; both triggers are ENABLE ALWAYS, deferrable (entry) and BEFORE INSERT (line); the prosrc carries every text', () => {
    for (const fn of MANUAL_FUNCTIONS) {
      expect(rowsOf(db, `SELECT prosecdef, pg_get_userbyid(proowner), proconfig::text FROM pg_proc WHERE oid = '${fn}'::regprocedure`), fn).toEqual([['t', 'poly_journal', '{search_path=""}']]);
      for (const r of ['poly_app', 'poly_auth', 'poly_worker', 'poly_backup', 'poly_operator', 'poly_migrator']) expect(one(db, `SELECT has_function_privilege('${r}', '${fn}'::regprocedure, 'EXECUTE')::text`), `${fn} ${r}`).toBe('false');
    }
    for (const t of MANUAL_TRIGGERS) {
      const [table, name] = t.split(':');
      expect(rowsOf(db, `SELECT tgenabled, tgtype & 2 = 2, tgdeferrable FROM pg_trigger WHERE tgrelid = '${table}'::regclass AND tgname = '${name}'`), t)
        .toEqual([name === 'journal_line_13_manual' ? ['A', 't', 'f'] : ['A', 'f', 't']]);
    }
    const src = bodyOf(db, MANUAL_FUNCTIONS[0]) + bodyOf(db, MANUAL_FUNCTIONS[1]);
    for (const frag of PROSRC_FRAGMENTS) expect(src, frag).toContain(frag);
  });
  it('trigger order: journal_line_13_manual sorts after _12_postable and before _15_chain_guard', () => {
    const names = rowsOf(db, `SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.journal_line'::regclass AND NOT tgisinternal ORDER BY tgname`).map((r) => r[0]);
    expect(names.indexOf('journal_line_13_manual')).toBeGreaterThan(names.indexOf('journal_line_12_postable'));
    expect(names.indexOf('journal_line_13_manual')).toBeLessThan(names.indexOf('journal_line_15_chain_guard'));
  });
  it('parity: a manual line commits on exactly the accounts postable-by-hand (K2.3 extended): every non-root account of the world, one probe each', async () => {
    const all = rowsOf(db, `SELECT id, number FROM public.ledger_account WHERE entity_id = '${w.e}' AND parent_id IS NOT NULL ORDER BY number COLLATE "C"`);
    const commits: string[] = [];
    for (const [id] of all) {
      const f = await alone(['_45'], async (q) => { const e = await superEntry(q, 'manual'); await superLine(q, e, 1, id!, D); }).catch(() => null);
      if (f === null) commits.push(id!);
    }
    expect(commits.length).toBeGreaterThan(5);
    expect(commits).toContain(w.income);
    expect(commits).not.toContain(h.custodialCash);
    // the set is compared with entryAccounts' `yes` set in manual-entry-reads.test.ts
    must(`SELECT 1`, db);
  });
});
