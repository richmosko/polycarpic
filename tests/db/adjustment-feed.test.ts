// POLY-216f, F2 (architect-points.md §5 @ b3aca92e, picked at POLY-216.md @ c99d9132): the adjustment twin of F1. An adjustment on a linked account is refused when its
// custodial has no raw row, or when posting_date is before the feed start (the earliest posted_date of ANY raw row, any status, of the custodial's provider accounts).
// Database (app.check_manual_entry, the adjustment branch): 23514 "journal entry % is dated before its account's feed", at commit. Ledger and route: 422 no_imports,
// 409 before_feed + feedStart, for the post and for Correct entry on an adjustment. Red before F2: today an adjustment has no lower bound.
// Each refusal asserts the code and the exact text; the edge (feed start itself) commits.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { world, type World } from './helpers/posting';
import { asUser, bodyOf, correctRoute, postEntryRoute, rawEntry, rawLine, refusedAt, rowsOf } from './helpers/manual';
import { R216, feedRowOn, linkProviderAccount, linked, reconAccount } from './helpers/adjust';

let db: string;
let w: World;
let r3200: string;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  r3200 = reconAccount(db, w.e) ?? '';
}, 120_000);
afterAll(() => disconnect());

const F2 = (entry: string) => `journal entry ${entry} is dated before its account's feed`;
/** An adjustment of +25.00 on `account` against 3200, as raw SQL by the manager (past the package); resolves to the refusal, or null when it committed. */
async function rawAdjustment(account: string, date: string): Promise<{ stage: string; code: string; message: string; entry?: string } | null> {
  let entry = '';
  try {
    await asUser(w.manager, async (q) => {
      entry = await rawEntry(q, w, 'adjustment', { date });
      await rawLine(q, w, entry, 1, account, '25.0000');
      await rawLine(q, w, entry, 2, r3200, '-25.0000');
    });
    return null;
  } catch (e: any) {
    const x = e?.code ? e : (e?.cause ?? e);
    return { stage: 'commit', code: String(x.code), message: String(x.message), entry };
  }
}
const body = (a: { custodial: string }, date: string) => ({ kind: 'adjustment', custodialAccountId: a.custodial, direction: 'increase', amount: '25.00', postingDate: date, reason: 'F2 check', offsetAccountId: null });
const fields = (date: string) => ({ kind: 'adjustment', direction: 'increase', amount: '30.00', postingDate: date, reason: 'F2 correction', offsetAccountId: null });

describe('F2 in the database (raw SQL as poly_app): dated before the feed is refused at commit', () => {
  // Mutants: `<=` instead of `<`; the bound read from posted rows only; the check missing on the adjustment branch.
  it('the day before the feed start: 23514 with the F2 text', async () => {
    const a = await linked(w, 'f2-before');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    const x = await rawAdjustment(a.account, '2026-02-09');
    expect(x).toMatchObject({ stage: 'commit', code: '23514' });
    expect(x!.message).toBe(F2(x!.entry!));
    expect(rowsOf(db, `SELECT 1 FROM public.journal_line WHERE account_id = '${a.account}'`)).toEqual([]);
  });
  it('ON the feed start it commits (the positive case of the same guard), and so does a later day', async () => {
    const a = await linked(w, 'f2-on');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    expect(await rawAdjustment(a.account, '2026-02-10')).toBeNull();
    expect(await rawAdjustment(a.account, '2026-03-01')).toBeNull();
  });
  it('no raw row at all: refused with the same text, whatever the date', async () => {
    const a = await linked(w, 'f2-none');
    for (const d of ['2020-01-01', '2026-02-10']) {
      const x = await rawAdjustment(a.account, d);
      expect(x, d).toMatchObject({ code: '23514' });
      expect(x!.message, d).toBe(F2(x!.entry!));
    }
  });
  // The row is unposted (the column's default): it still sets the bound.
  it('a raw row that is only unposted sets the bound: the day before it is refused', async () => {
    const a = await linked(w, 'f2-unposted');
    const r = feedRowOn(w, a.providerAccount, '2026-02-10');
    expect(rowsOf(db, `SELECT status FROM public.raw_transaction WHERE id = '${r.id}'`)).toEqual([['unposted']]);
    const x = await rawAdjustment(a.account, '2026-02-09');
    expect(x).toMatchObject({ code: '23514' });
    expect(x!.message).toBe(F2(x!.entry!));
  });
  // Mutant: another custodial's earlier rows move this feed start (F1's own rule, applied to the adjustment).
  it("another custodial account's earlier rows do not move this feed start", async () => {
    const a = await linked(w, 'f2-a');
    const other = await linked(w, 'f2-b');
    feedRowOn(w, other.providerAccount, '2025-06-01');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    const x = await rawAdjustment(a.account, '2026-01-01');
    expect(x).toMatchObject({ code: '23514' });
  });
});

describe('seceng §15 conditions 1 to 3', () => {
  // 2: the replacement is bound too, from raw SQL: an in-window adjustment replaced by one dated before the feed start.
  it('raw SQL: a replacement adjustment (replaces_entry_id) dated before the feed start is refused 23514 with the F2 text', async () => {
    const a = await linked(w, 'f2-repl');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    const orig = await postEntryRoute(w, w.manager, body(a, '2026-02-10'));
    expect(orig.status, orig.text).toBe(201);
    let entry = '';
    const x = await asUser(w.manager, async (q) => {
      // the replacement's reversal comes first (R1): the original's lines negated, no marker
      const rev = await rawEntry(q, w, null, { date: '2026-02-09', reverses: orig.body.entryId });
      const ls = await q(`SELECT line_no, account_id, native_amount::text AS amt FROM public.journal_line WHERE entry_id = $1 ORDER BY line_no`, [orig.body.entryId]);
      for (const l of ls) await rawLine(q, w, rev, l.line_no, l.account_id, String(l.amt).startsWith('-') ? String(l.amt).slice(1) : `-${l.amt}`);
      entry = await rawEntry(q, w, 'adjustment', { date: '2026-02-09', replaces: orig.body.entryId });
      await rawLine(q, w, entry, 1, a.account, '25.0000');
      await rawLine(q, w, entry, 2, r3200, '-25.0000');
    }).then(() => null, (e: any) => ({ code: (e?.code ? e : e?.cause ?? e).code, message: (e?.code ? e : e?.cause ?? e).message }));
    expect(x).toEqual({ code: '23514', message: F2(entry) });
  });
  // 3: fail closed. The only provider account unlinked: no raw row is found, so F2 refuses; a NULL minimum is never "no bound".
  it('raw SQL: the only provider account unlinked, an adjustment is refused with the F2 text', async () => {
    const a = await linked(w, 'f2-unlinked');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    linkProviderAccount(db, a.providerAccount, null);
    const x = await rawAdjustment(a.account, '2026-03-01');
    expect(x).toMatchObject({ code: '23514' });
    expect(x!.message).toBe(F2(x!.entry!));
  });
  // 1: one feed-start read for F1 and F2: the guard's source names the any-status minimum for both branches (the text is pinned, the behaviour above).
  it('the guard source carries the F2 text and reads the feed start in both the opening and the adjustment branch', () => {
    const src = bodyOf(db, 'app.check_manual_entry()');
    expect(src).toContain("is dated before its account's feed");
    expect(src).toContain('is not before its feed');
    expect((src.match(/min\(\s*\w*\.?posted_date\s*\)/gi) ?? []).length + (src.match(/feed_start|feedStart|app\.\w*feed\w*\(/gi) ?? []).length, 'both branches read the feed start').toBeGreaterThanOrEqual(2);
  });
});

describe('F2 on the route: 409 before_feed with feedStart, 422 no_imports', () => {
  it('the post: the day before the feed start is 409 before_feed carrying that date, and nothing is written', async () => {
    const a = await linked(w, 'f2r-before');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    const r = await postEntryRoute(w, w.manager, body(a, '2026-02-09'));
    expect({ status: r.status, body: r.body }).toEqual(R216.beforeFeed('2026-02-10'));
    expect(rowsOf(db, `SELECT 1 FROM public.journal_line WHERE account_id = '${a.account}'`)).toEqual([]);
  });
  it('the post: on the feed start is 201', async () => {
    const a = await linked(w, 'f2r-on');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    const r = await postEntryRoute(w, w.manager, body(a, '2026-02-10'));
    expect(r.status, r.text).toBe(201);
  });
  it('the post: no raw row is 422 no_imports', async () => {
    const a = await linked(w, 'f2r-none');
    const r = await postEntryRoute(w, w.manager, body(a, '2026-02-10'));
    expect({ status: r.status, body: r.body }).toEqual(R216.noImports);
    expect(rowsOf(db, `SELECT 1 FROM public.journal_line WHERE account_id = '${a.account}'`)).toEqual([]);
  });
  // Correct entry on an adjustment is the same rule on its replacement's date.
  it('the correction: a replacement dated before the feed start is 409 before_feed; on it, 201', async () => {
    const a = await linked(w, 'f2c-before');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    const orig = await postEntryRoute(w, w.manager, body(a, '2026-02-10'));
    expect(orig.status, orig.text).toBe(201);
    const bad = await correctRoute(w, w.manager, orig.body.entryId, fields('2026-02-09'));
    expect({ status: bad.status, body: bad.body }).toEqual(R216.beforeFeed('2026-02-10'));
    const ok = await correctRoute(w, w.manager, orig.body.entryId, fields('2026-02-10'));
    expect(ok.status, ok.text).toBe(201);
  });
  it('the correction: once the account has no raw row (unlinked) the answer is 422 no_imports', async () => {
    const a = await linked(w, 'f2c-none');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    const orig = await postEntryRoute(w, w.manager, body(a, '2026-02-10'));
    expect(orig.status, orig.text).toBe(201);
    linkProviderAccount(db, a.providerAccount, null);
    const r = await correctRoute(w, w.manager, orig.body.entryId, fields('2026-02-10'));
    expect({ status: r.status, body: r.body }).toEqual(R216.noImports);
  });
});

describe('the bound is read live, and the refusal asserts a refusal (not a guard that always fires)', () => {
  it('the same account refuses before its first row and admits the day of it', async () => {
    const a = await linked(w, 'f2-live');
    const x = await refusedAt(w.manager, async (q) => {
      const e = await rawEntry(q, w, 'adjustment', { date: '2026-02-10' });
      await rawLine(q, w, e, 1, a.account, '25.0000');
      await rawLine(q, w, e, 2, r3200, '-25.0000');
    });
    expect(x.code).toBe('23514');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    expect(await rawAdjustment(a.account, '2026-02-10')).toBeNull();
  });
});
