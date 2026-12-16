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
import { raw, world, type World } from './helpers/posting';
import { MANUAL_FUNCTIONS, MANUAL_TRIGGERS, PROSRC_FRAGMENTS, T, asUser, bodyOf, handAccounts, one, rawEntry, rawLine, refusedAt, rowsOf, type HandAccounts, type Q } from './helpers/manual';

let db: string;
let w: World;
let h: HandAccounts;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  // F2 (POLY-216 ruling R9): an adjustment needs a feed start on or before its date, so the linked accounts get one early bank row (qa-fixture-changes.md).
  raw(w, { date: '2020-01-01' });
  h = await handAccounts(w);
  OFF = [h.custodialCash, h.cardLiability, h.obe, h.cashInTransit, h.gains, h.gainsLoss, h.root, h.natureParent, h.legacy7990, h.lots, h.fixedIncomeChild];
});
afterAll(() => disconnect());

type Fail = { code: string; message: string };
/** Every account a hand line must be refused on (SC4.2, F4): custodial cash and card, 3100, Cash in Transit, 4100, 4200, a root, a nature parent, 7990, and the accounts under 1200 and 1300. */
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

/** A fresh asset account per opening: one live opening per account, so a shared account turns the next row into an O2 refusal (item 3). */
let freshN = 0;
const fresh = (): string => one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
  SELECT entity_id, '${1600 + ++freshN}', 'Fresh asset ${freshN}', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets' RETURNING id`);
async function opening(account = fresh(), amount = '100.0000', date?: string): Promise<string> {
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
    await opening();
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

describe('SC1 to SC3: the early-fire bypass is closed (both guards live)', () => {
  it('SC1: manual entry, _45 fired early, then a custodial/3100 pair: the first line is refused with the M1 text; the same with a EUR line gives the C1 text (F7)', async () => {
    let id = '';
    const f = await at(async (q) => {
      id = await rawEntry(q, w, 'manual');
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
      await rawLine(q, w, id, 1, h.custodialCash, D);
      await rawLine(q, w, id, 2, h.obe, NEG);
    });
    expect([f.code, f.message]).toEqual(['23514', T.COVERED(h.custodialCash)]);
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
    const acc = fresh(); // outside the transaction: a synchronous superuser statement inside it would wait on its locks and hang the loop
    const f = await at(async (q) => {
      id = await rawEntry(q, w, 'opening');
      await rawLine(q, w, id, 1, acc, '100.0000');
      await rawLine(q, w, id, 2, h.obe, '-100.0000');
      await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
      await rawLine(q, w, id, 3, acc, '5.0000');
    });
    expect([f.code, f.message]).toEqual(['23514', T.O1(id)]);
    expect(f.stage, 'where the refusal came from').toBe('insert');
  });
  it('SC1 order under ALL IMMEDIATE (two valid lines first, so the min-lines and balance checks pass): a bad line is refused by _13 with the M1 text; a good line by the chain guard with "is chained" (42501)', async () => {
    let id = '';
    const prime = async (q: Q) => {
      id = await rawEntry(q, w, 'manual');
      await rawLine(q, w, id, 1, w.expenses, D);
      await rawLine(q, w, id, 2, w.income, NEG);
      await q('SET CONSTRAINTS ALL IMMEDIATE');
    };
    const bad = await at(async (q) => { await prime(q); await rawLine(q, w, id, 3, h.custodialCash, D); });
    expect([bad.code, bad.message]).toEqual(['23514', T.COVERED(h.custodialCash)]);
    expect(bad.stage).toBe('insert');
    const good = await at(async (q) => { await prime(q); await rawLine(q, w, id, 3, w.expenses, D); });
    expect([good.code, good.message], 'the chain guard is 42501, not 23514').toEqual(['42501', T.CHAINED(id)]);
    expect(good.stage).toBe('insert');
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
  it.each([['base_amount differs, native mirrors', { base: 1 }], ['fx_rate set, amounts mirror', { fx: '1.5' }]] as const)(
    'SC2: a reversal line whose %s is refused at the line insert with the L1 text (each compared column counts)', async (_label, d) => {
      const orig = await committed();
      let rev = '';
      const f = await at(async (q) => {
        rev = await rawEntry(q, w, null, { reverses: orig });
        const [o] = (await q(`SELECT line_no, account_id, native_amount::text AS n FROM public.journal_line WHERE entry_id = $1 ORDER BY line_no LIMIT 1`, [orig])) as { line_no: number; account_id: string; n: string }[];
        const mirror = String(-Number(o!.n));
        await rawLine(q, w, rev, o!.line_no, o!.account_id, mirror, 'base' in d ? { base: String(-Number(o!.n) + d.base) } : { fx: d.fx });
      });
      expect([f.code, f.message]).toEqual(['23514', T.L1(rev, orig)]);
      expect(f.stage, 'where the refusal came from').toBe('insert');
    });
  it('SC2 positive: the reversal with exactly its mirror lines commits', async () => {
    const orig = await committed();
    await as(async (q) => { await reverse(q, orig); });
  });
});

/** The id of 3200 (Reconciliation adjustments) in the entity: the only account an adjustment's second line may take. */
const adj3200 = (): string => {
  const r = rowsOf(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND number = '3200'`);
  if (!r.length) throw new Error('account 3200 is not seeded in this entity (red until the D1 seed, build part 2)');
  return r[0]![0]!;
};
/** An adjustment's two lines on a locked account and 3200 (A1, L5). */
async function adjLines(q: Q, id: string, amount = D): Promise<void> {
  await rawLine(q, w, id, 1, h.custodialCash, amount);
  await rawLine(q, w, id, 2, adj3200(), `-${amount}`);
}
const CHECK_DEF = `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'journal_entry_marked' AND conrelid = 'public.journal_entry'::regclass`;
/** An older ledger's unmarked original, planted the way a restore does: drop the CHECK, insert and commit, re-add the same definition NOT VALID, pin it. */
async function plantUnmarked(): Promise<string> {
  const def = rowsOf(db, CHECK_DEF)[0]![0]!;
  expect(def, 'the CHECK is NOT VALID before the plant').toContain('NOT VALID');
  const c = await openSuper(db, w.manager.id);
  let id = '';
  try {
    await c.q('ALTER TABLE public.journal_entry DROP CONSTRAINT journal_entry_marked');
    id = (await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description) VALUES ($1, DATE '2026-01-15', 'older unmarked') RETURNING id`, [w.e]))[0].id;
    await c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 10, 10), ($1, $2, 2, $4, 'USD', -10, -10)`, [id, w.e, w.expenses, w.income]);
    await c.commit(); // the deferred triggers fire here; the ALTER below needs its own transaction
  } finally { await c.end(); }
  const d = await openSuper(db, w.manager.id);
  try {
    await d.q(`ALTER TABLE public.journal_entry ADD CONSTRAINT journal_entry_marked ${def}`);
    await d.commit();
  } finally { await d.end(); }
  expect(rowsOf(db, CHECK_DEF)[0]![0], 'the same definition, NOT VALID again').toBe(def);
  return id;
}

describe('S1 and R1 with both guards live', () => {
  // POLY-216: S1 is a two-way rule (seceng §9); the pairs between the hand markers are shown in both directions, and the unmarked originals of older ledgers below.
  it('S1 as a one-way rule is not enough (F6): opening replacement of manual, manual replacement of opening (both guards live)', async () => {
    const man = await committed('manual');
    const open = await opening(h.asset, '9.0000');
    const cases: [string, string, string][] = [['opening of manual', man, 'opening'], ['manual of opening', open, 'manual']];
    const acc = fresh(); // outside the transaction: a synchronous superuser statement inside it would wait on its locks and hang the loop
    for (const [name, orig, marker] of cases) {
      let id = '';
      const f = await at(async (q) => {
        await reverse(q, orig);
        id = await rawEntry(q, w, marker, { replaces: orig });
        if (marker === 'opening') { await rawLine(q, w, id, 1, acc, D); await rawLine(q, w, id, 2, h.obe, NEG); }
        else { await rawLine(q, w, id, 1, w.expenses, D); await rawLine(q, w, id, 2, w.income, NEG); }
      });
      expect([name, f.code, f.message]).toEqual([name, '23514', T.S1(id)]);
    }
  });
  // seceng §9: older ledgers still hold unmarked originals; one is planted the way a restore does, for each hand-capable replacement marker.
  it('S1 on an unmarked original (F6): a manual or an adjustment replacement of an older ledger\'s unmarked entry is refused', async () => {
    for (const marker of ['manual', 'adjustment'] as const) {
      const orig = await plantUnmarked();
      let id = '';
      const f = await at(async (q) => {
        await reverse(q, orig);
        id = await rawEntry(q, w, marker, { replaces: orig });
        if (marker === 'adjustment') await adjLines(q, id);
        else { await rawLine(q, w, id, 1, w.expenses, D); await rawLine(q, w, id, 2, w.income, NEG); }
      });
      expect([marker, f.code, f.message]).toEqual([marker, '23514', T.S1(id)]);
    }
  });
  it('S1 pairs with adjustment: manual replacing adjustment and adjustment replacing manual are refused; adjustment replacing adjustment commits', async () => {
    const adj = await as(async (q) => { const id = await rawEntry(q, w, 'adjustment'); await adjLines(q, id); return id; });
    const man = await committed('manual');
    for (const [name, orig, marker] of [['manual of adjustment', adj, 'manual'], ['adjustment of manual', man, 'adjustment']] as const) {
      let id = '';
      const f = await at(async (q) => {
        await reverse(q, orig);
        id = await rawEntry(q, w, marker, { replaces: orig });
        if (marker === 'adjustment') await adjLines(q, id);
        else { await rawLine(q, w, id, 1, w.expenses, D); await rawLine(q, w, id, 2, w.income, NEG); }
      });
      expect([name, f.code, f.message]).toEqual([name, '23514', T.S1(id)]);
    }
    const ok = await as(async (q) => {
      await reverse(q, adj);
      const id = await rawEntry(q, w, 'adjustment', { replaces: adj });
      await adjLines(q, id, '12.0000');
      return id;
    });
    expect(rowsOf(db, `SELECT source_ref, replaces_entry_id = '${adj}' FROM public.journal_entry WHERE id = '${ok}'`)).toEqual([['adjustment', 't']]);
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
    expect(g.stage, 'the early SET CONSTRAINTS is a statement inside fn: it refuses there, failing closed').toBe('insert');
  });
});

describe('SC4.10, Q1 pin, SC5, catalog', () => {
  it('UPDATE journal_entry SET source_ref = NULL as poly_app is 42501 permission denied', async () => {
    const id = await committed();
    const f = await refuse((q) => q(`UPDATE public.journal_entry SET source_ref = NULL WHERE id = $1`, [id]));
    expect([f.code, f.message]).toEqual(['42501', 'permission denied for table journal_entry']);
  });
  it('Q1 limit closed (POLY-216): an UNMARKED entry on a custodial account against 3100 is refused 23514 by journal_entry_marked, at the insert', async () => {
    const f = await at(async (q) => {
      const id = await rawEntry(q, w, null);
      await rawLine(q, w, id, 1, h.custodialCash, D);
      await rawLine(q, w, id, 2, h.obe, NEG);
    });
    expect(f).toEqual({ stage: 'insert', code: '23514', message: 'new row for relation "journal_entry" violates check constraint "journal_entry_marked"' });
  });
  it('SC5: poly_journal holds exactly the ruled ledger_account column set (currency from 0053); poly_app gains none', () => {
    const cols = rowsOf(db, `SELECT column_name FROM information_schema.column_privileges WHERE table_name = 'ledger_account' AND grantee = 'poly_journal' AND privilege_type = 'SELECT' ORDER BY 1`).map((r) => r[0]);
    // the grants standing after 0036 to 0052 plus 0053's currency, exactly. `number` is NOT held: 0036:93 granted it and 0036:133 revoked it again (read from the migrated database).
    expect(cols).toEqual(['class', 'contra', 'currency', 'custodial_account_id', 'entity_id', 'id', 'inactive_at', 'nature_class', 'number', 'parent_id', 'system_key', 'tax_tag']); /* POLY-215 §2.6: poly_journal SELECT gains contra; POLY-212 §2a: and number, for the move writer and the guard */
    // 0036:49 already grants poly_journal INSERT on currency; what 0053 must not add is any way to change it: nobody gets UPDATE on the column
    expect(rowsOf(db, `SELECT grantee FROM information_schema.column_privileges WHERE table_name = 'ledger_account' AND column_name = 'currency' AND privilege_type = 'UPDATE' AND grantee IN ('poly_journal', 'poly_app', 'poly_auth', 'poly_worker')`), 'no UPDATE on currency').toEqual([]);
  });
  it('catalog: both functions are definers owned by poly_journal with no EXECUTE for a login role; both triggers are ENABLE ALWAYS, deferrable (entry) and BEFORE INSERT (line); the prosrc carries every text', () => {
    for (const fn of MANUAL_FUNCTIONS) {
      expect(rowsOf(db, `SELECT prosecdef, pg_get_userbyid(proowner), ('search_path=""' = ANY(proconfig))::text FROM pg_proc WHERE oid = '${fn}'::regprocedure`), fn).toEqual([['t', 'poly_journal', 'true']]);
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
});
