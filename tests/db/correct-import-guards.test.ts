// POLY-219: what the database refuses on its own around an import correction, every application gate skipped (ruling §2.2–§2.4;
// seceng preconditions T1–T10, T15 (X5a); conditions SC2, and §1's T2 form). Raw SQL as poly_app (withSession), or as poly_journal by
// SET ROLE inside a superuser transaction that never commits (openPlanted). Texts: ruling @ 739064d4, verbatim.
// Where two guards cover the same row, one test isolates each: the X5 trigger (journal_entry_41_import_repoint) is disabled inside the
// rolled-back planted transaction when the test is about D14's exception (§2.3), so the exception is the only thing that can refuse.
// Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { asUser, draftOf, rowsOf, type Q, type World } from './helpers/posting';
import { openPlanted, posted, pair, refusedAt } from './helpers/manual';
import { X, draftsOf, postedImport, reversalOf } from './helpers/import-correct';
import { correctEntry } from '../../packages/ledger/src/index.ts';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => {
  try {
    expect(rowsOf(db, `SELECT tgname, tgenabled FROM pg_trigger WHERE tgname IN ('journal_entry_41_import_repoint', 'journal_entry_49_reversed_drafts', 'draft_49_entry_live', 'draft_90_frozen') ORDER BY 1`),
      'the guards are armed again (ENABLE ALWAYS)').toEqual([['draft_49_entry_live', 'A'], ['draft_90_frozen', 'A'], ['journal_entry_41_import_repoint', 'A'], ['journal_entry_49_reversed_drafts', 'A']]);
  } finally { await disconnect(); }
});

const UUID = '[0-9a-f-]{36}';
const liveOf = (entry: string, drafts: string[]) => new RegExp(`^journal entry ${entry} is reversed but draft (${drafts.join('|')}) still links it$`);

// ------------------------------------------------------------------ raw writers (each one statement per table, as the ledger writes)
/** V: the reversal of E, its lines negated (writeReversal's form). */
async function reverse(q: Q, E: string): Promise<string> {
  const v = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id, source_ref)
    SELECT entity_id, posting_date, 'qa reversal', id, NULL FROM public.journal_entry WHERE id = $1 RETURNING id`, [E]))[0].id as string;
  await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo)
    SELECT $2::uuid, entity_id, line_no, account_id, currency, -native_amount, -base_amount, fx_rate, memo FROM public.journal_line WHERE entry_id = $1`, [E, v]);
  return v;
}
/** R: a replacement of E (or, with replaces null, an unrelated entry) with E's lines, or `lines` as [account, amount]. */
async function replace(q: Q, E: string, o: { marker?: string; replaces?: string | null; date?: string; lines?: [string, string][] } = {}): Promise<string> {
  const r = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, replaces_entry_id, source_ref)
    SELECT entity_id, COALESCE($3::date, posting_date), 'qa replacement', $2::uuid, $4 FROM public.journal_entry WHERE id = $1 RETURNING id`,
    [E, o.replaces === undefined ? E : o.replaces, o.date ?? null, o.marker ?? 'import']))[0].id as string;
  if (o.lines) {
    for (const [i, [account, amount]] of o.lines.entries())
      await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5::numeric, $5::numeric)`, [r, w.e, i + 1, account, amount]);
  } else {
    await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo)
      SELECT $2::uuid, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo FROM public.journal_line WHERE entry_id = $1`, [E, r]);
  }
  return r;
}
/** POLY-222 (ruling §2.2, §3.3): R, then every draft of E routed to it by app.route_import_drafts, as correctImportEntry does. */
async function replaceRouted(q: Q, E: { entry: string; drafts: string[] }, o: Parameters<typeof replace>[2] = {}): Promise<string> {
  const r = await replace(q, E.entry, o);
  await q(`SELECT app.route_import_drafts($1::uuid, $2::uuid[])`, [r, E.drafts]);
  return r;
}
/** A planted superuser transaction (rolled back); `fn` gets its q. The manager is the stamped actor. */
async function planted<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  const p = await openPlanted(db, w.manager.id);
  try { return await fn(p.q); } finally { await p.end(); }
}
/** The refusal of `p` as {code, message} (fails if it resolves). */
async function refusal(p: Promise<unknown>): Promise<{ code: string; message: string }> {
  try { await p; } catch (e: any) { const x = e?.code ? e : (e?.cause ?? e); return { code: String(x.code ?? ''), message: String(x.message ?? e) }; }
  throw new Error('expected a refusal, but the statement succeeded');
}
const asJournal = (q: Q) => q(`SET LOCAL ROLE poly_journal`);

// ------------------------------------------------------------------ the positive case (everything below refuses a variant of it)
describe('the raw correction as poly_app commits: V, R, then the drafts routed by app.route_import_drafts (POLY-222 §2.2, §3.3)', () => {
  it('V, R and the route written by raw SQL as poly_app commit; every draft of a grouped E is on R and none on E  [red if: the mover is absent or moves one draft]', async () => {
    const E = await postedImport(w, 2);
    const R = await asUser(w.manager, async (q) => { await reverse(q, E.entry); return replaceRouted(q, E); });
    expect(draftsOf(db, R)).toEqual([...E.drafts].sort());
    expect(draftsOf(db, E.entry)).toEqual([]);
  });
});

// ------------------------------------------------------------------ X5 (§2.2): the trigger's own refusals, immediate, at R's insert
describe('X5a / M1: an import replacement of an import entry needs a reversal written in this transaction (T7, T15)', () => {
  it('as raw poly_app SQL, R with no reversal of E is 23514 with the ruled text at R\'s insert  [red if: step 2 of the X5 trigger removed, R1 left at hand markers]', async () => {
    const E = await postedImport(w, 1);
    let R = '';
    const f = await refusedAt(w.manager, async (q) => { R = await (async () => {
      const id = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, replaces_entry_id, source_ref)
        SELECT entity_id, posting_date, 'qa', id, 'import' FROM public.journal_entry WHERE id = $1 RETURNING id`, [E.entry]))[0]?.id; return id; })(); });
    expect(f.stage, 'refused at the insert (immediate trigger), not at commit').toBe('insert');
    expect(f.code).toBe('23514');
    expect(f.message).toMatch(new RegExp(`^${X.NOT_REVERSED_HERE(UUID).replace(/[()]/g, '\\$&')}$`));
    expect(R).toBe('');
    expect(draftOf(db, E.rows[0]!.id)!.entryId).toBe(E.entry);
  });
  it('R inserted before V (the reversal written second) is refused with the same exact text  [red if: the check moved to commit time]', async () => {
    const E = await postedImport(w, 1);
    const f = await refusedAt(w.manager, async (q) => { await replace(q, E.entry); await reverse(q, E.entry); });
    expect([f.stage, f.code]).toEqual(['insert', '23514']);
    expect(f.message).toMatch(new RegExp(`^journal entry ${UUID} replaces an entry that is not reversed in this transaction$`));
  });
  it('a reversal from an EARLIER transaction does not count (X3 in the trigger): planted committed V, then R alone is refused  [red if: step 2 reads "reversed at any time"]', async () => {
    const E = await postedImport(w, 1);
    // planted: V committed in its own transaction with X4's reversal trigger off for that transaction only (re-armed before COMMIT), so E's drafts stay on E
    const p = await openPlanted(db, w.manager.id);
    try {
      await p.q(`ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_49_reversed_drafts`);
      await reverse(p.q, E.entry);
      await p.q(`SET CONSTRAINTS ALL IMMEDIATE`); // run V's own deferred checks now: an ALTER refuses while events are pending
      await p.q(`ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_49_reversed_drafts`);
      await p.q('COMMIT');
    } finally { await p.end(); }
    expect(reversalOf(db, E.entry), 'the planted V committed').not.toBeNull();
    const f = await refusedAt(w.manager, (q) => replace(q, E.entry));
    expect([f.stage, f.code]).toEqual(['insert', '23514']);
    expect(f.message).toMatch(new RegExp(`^journal entry ${UUID} replaces an entry that is not reversed in this transaction$`));
  });
});

describe('X5 step 1 / S1: the marker is kept both ways (T8)', () => {
  it('an import replacement of a hand (manual) entry is 23514 with S1\'s text at R\'s insert  [red if: S1 narrowed, step 1 removed]', async () => {
    const m = await posted(w, pair(w.expenses, w.suspense));
    const f = await refusedAt(w.manager, async (q) => { await reverse(q, m.entryId); await replace(q, m.entryId, { marker: 'import' }); });
    expect([f.code]).toEqual(['23514']);
    expect(f.message).toMatch(new RegExp(`^journal entry ${UUID} does not keep the source of the entry it replaces$`));
  });
  it('a manual replacement of an import entry is 23514 with S1\'s text (check_manual_entry, unchanged)  [red if: S1 narrowed]', async () => {
    const E = await postedImport(w, 1);
    const f = await refusedAt(w.manager, async (q) => {
      await q(`SET CONSTRAINTS journal_entry_45_manual IMMEDIATE`); // isolate S1 from X4, which would also refuse this commit
      // the manual replacement's lines avoid the locked account (a hand line there on a covered day is refused first, POLY-220 H1)
      await reverse(q, E.entry); await replace(q, E.entry, { marker: 'manual', lines: [[w.expenses, '5.00'], [w.suspense, '-5.00']] });
    });
    expect(f.code).toBe('23514');
    expect(f.message).toMatch(new RegExp(`^journal entry ${UUID} does not keep the source of the entry it replaces$`));
  });
});

describe('X5 step 4 removed (POLY-222 §2.2, A3): a replacement routed no draft is refused by G4 at commit, not at its insert', () => {
  it('planted: E reversed and replaced with no route call; R\'s insert passes and moves nothing; the import check (journal_entry_40_import) fired then refuses with "journal entry R is linked to no draft"  [red if: X5 steps 3–4 kept, so R\'s insert moves the drafts]', async () => {
    const E = await postedImport(w, 2);
    await planted(async (q) => {
      await reverse(q, E.entry);
      const R = await replace(q, E.entry);
      expect((await q(`SELECT count(*)::int AS n FROM public.draft WHERE entry_id = $1`, [R]))[0].n, 'R\'s insert moved no draft').toBe(0);
      const f = await refusal(q(`SET CONSTRAINTS journal_entry_40_import IMMEDIATE`));
      expect(f).toEqual({ code: '23514', message: `journal entry ${R} is linked to no draft` });
    });
  });
});

// ------------------------------------------------------------------ D14's exception (§2.3), isolated: the X5 trigger off in the planted transaction
describe('D14: a posted draft is frozen except for the database\'s own move (T1, T3–T6, SC2)', () => {
  /** In one planted transaction: E's reversal V (or none), a replacement-shaped entry (or none), the X5 trigger off; then `fn` as given. */
  const exception = async (E: string, o: { reverse: boolean; replaces: string | null; marker?: string }, fn: (q: Q, R: string) => Promise<void>) =>
    planted(async (q) => {
      await q(`ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_41_import_repoint`);
      if (o.reverse) await reverse(q, E);
      // a manual replacement takes no line on the locked account (POLY-220 H1 refuses a hand line there on a covered day before D14 is reached)
      const R = await replace(q, E, { replaces: o.replaces, marker: o.marker, ...(o.marker === 'manual' ? { lines: [[w.expenses, '5.00'], [w.suspense, '-5.00']] as [string, string][] } : {}) });
      await fn(q, R);
    });

  it('positive: as poly_journal, moving a draft of E to R (replaces E, import, this transaction) with V this transaction is admitted  [red if: the exception is absent]', async () => {
    const E = await postedImport(w, 1);
    await exception(E.entry, { reverse: true, replaces: E.entry }, async (q, R) => {
      await asJournal(q);
      await q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [R, E.drafts[0]]);
      await q(`RESET ROLE`);
      expect((await q(`SELECT entry_id FROM public.draft WHERE id = $1`, [E.drafts[0]]))[0].entry_id).toBe(R);
    });
  });
  it('T3: to an entry that does not replace OLD (an unrelated new import entry with matching amounts) is 42501 "a posted draft is frozen"  [red if: X2\'s replaces_entry_id test removed]', async () => {
    const E = await postedImport(w, 1);
    await exception(E.entry, { reverse: true, replaces: null }, async (q, U) => {
      await asJournal(q);
      const f = await refusal(q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [U, E.drafts[0]]));
      expect(f).toEqual({ code: '42501', message: X.FROZEN });
    });
  });
  it('T4: off an entry reversed in an EARLIER transaction is 42501 frozen  [red if: X3\'s same-transaction test dropped]', async () => {
    const E = await postedImport(w, 1);
    const p = await openPlanted(db, w.manager.id);
    try {
      await p.q(`ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_49_reversed_drafts`);
      await reverse(p.q, E.entry);
      await p.q(`SET CONSTRAINTS ALL IMMEDIATE`); // run V's own deferred checks now: an ALTER refuses while events are pending
      await p.q(`ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_49_reversed_drafts`);
      await p.q('COMMIT');
    } finally { await p.end(); }
    await exception(E.entry, { reverse: false, replaces: E.entry }, async (q, R) => {
      await asJournal(q);
      const f = await refusal(q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [R, E.drafts[0]]));
      expect(f).toEqual({ code: '42501', message: X.FROZEN });
    });
  });
  it('a replacement marked other than import (manual) is 42501 frozen  [red if: X2\'s source_ref test removed]', async () => {
    const E = await postedImport(w, 1);
    await exception(E.entry, { reverse: true, replaces: E.entry, marker: 'manual' }, async (q, R) => {
      await asJournal(q);
      expect(await refusal(q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [R, E.drafts[0]]))).toEqual({ code: '42501', message: X.FROZEN });
    });
  });
  it('T5: a move that also changes memo is 42501 frozen (poly_journal\'s memo grant planted in the rolled-back transaction, so only X1 can refuse)  [red if: X1 narrowed to "entry_id changed"]', async () => {
    const E = await postedImport(w, 1);
    await exception(E.entry, { reverse: true, replaces: E.entry }, async (q, R) => {
      await q(`GRANT UPDATE (memo) ON public.draft TO poly_journal`);
      await asJournal(q);
      expect(await refusal(q(`UPDATE public.draft SET entry_id = $1, memo = 'rewritten' WHERE id = $2`, [R, E.drafts[0]]))).toEqual({ code: '42501', message: X.FROZEN });
    });
  });
  it('T6: re-point to NULL is frozen as poly_journal and as poly_app; DELETE of a posted draft is frozen even as the superuser  [red if: the exception extended to NULL or DELETE]', async () => {
    const E = await postedImport(w, 1);
    await exception(E.entry, { reverse: true, replaces: E.entry }, async (q) => {
      await q(`SAVEPOINT a`);
      await asJournal(q);
      expect(await refusal(q(`UPDATE public.draft SET entry_id = NULL WHERE id = $1`, [E.drafts[0]]))).toEqual({ code: '42501', message: X.FROZEN });
      await q(`ROLLBACK TO SAVEPOINT a`);
      expect(await refusal(q(`DELETE FROM public.draft WHERE id = $1`, [E.drafts[0]]))).toEqual({ code: '42501', message: X.FROZEN });
    });
    expect(await refusal(asUser(w.manager, (q) => q(`UPDATE public.draft SET entry_id = NULL WHERE id = $1`, [E.drafts[0]])))).toEqual({ code: '42501', message: X.FROZEN });
  });
  it('T1 / X5c: as poly_app, re-pointing one of two drafts of a grouped E to its genuine R is 42501 frozen (poly_app never moves a posted draft)  [red if: the exception keyed on the replacement alone, not the role]', async () => {
    const E = await postedImport(w, 2);
    await exception(E.entry, { reverse: true, replaces: E.entry }, async (q, R) => {
      await q(`SET LOCAL ROLE poly_app`);
      expect(await refusal(q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [R, E.drafts[0]]))).toEqual({ code: '42501', message: X.FROZEN });
    });
  });
  it('SC2: a genuine move (the full correction) leaves version, actor, memo and updated_at of every draft equal  [red if: the jsonb equality removed and a stamp rewrites the row]', async () => {
    const E = await postedImport(w, 2, { draftMemo: 'kept memo' });
    expect(rowsOf(db, `SELECT count(*) FROM public.draft WHERE memo = 'kept memo' AND id IN ('${E.drafts.join("','")}')`)).toEqual([['2']]);
    const before = rowsOf(db, `SELECT id, version, actor_kind, actor_id, coalesce(memo, ''), updated_at::text FROM public.draft WHERE id IN ('${E.drafts.join("','")}') ORDER BY id`);
    const R = await asUser(w.manager, async (q) => { await reverse(q, E.entry); return replaceRouted(q, E); });
    expect(draftsOf(db, R)).toHaveLength(2);
    expect(rowsOf(db, `SELECT id, version, actor_kind, actor_id, coalesce(memo, ''), updated_at::text FROM public.draft WHERE id IN ('${E.drafts.join("','")}') ORDER BY id`)).toEqual(before);
  });
});

// ------------------------------------------------------------------ X4 (§2.4)
describe('X4: no draft stays linked to a reversed entry (T2, T10)', () => {
  it('T10: a reverse-only of an import entry (raw poly_app SQL) is refused at commit with the X4 text, naming E and one of its drafts  [red if: X4 not fired on the reversal\'s insert]', async () => {
    const E = await postedImport(w, 2);
    const f = await refusedAt(w.manager, (q) => reverse(q, E.entry));
    expect([f.stage, f.code]).toEqual(['commit', '23514']);
    expect(f.message).toMatch(liveOf(E.entry, E.drafts));
    expect(reversalOf(db, E.entry)).toBeNull();
  });
  it('T10: the ledger\'s reverse-only writer (correctEntry, no replacement) is refused the same way  [red if: X4 bypassed through the package]', async () => {
    const E = await postedImport(w, 1);
    const f = await refusal(asUser(w.manager, (_q, tx) => correctEntry(tx, E.entry, null)));
    expect(f.code).toBe('23514');
    expect(f.message).toMatch(liveOf(E.entry, E.drafts));
  });
  it('T2 point 1: SET CONSTRAINTS on X4 immediate before V\'s insert refuses at V with the X4 text  [red if: journal_entry_49_reversed_drafts dropped]', async () => {
    const E = await postedImport(w, 2);
    // ALL IMMEDIATE before V's header fires journal_entry_20_lines first (a header has no lines yet); the X4 trigger is named so its own row is isolated.
    const f = await refusedAt(w.manager, async (q) => { await q(`SET CONSTRAINTS journal_entry_49_reversed_drafts IMMEDIATE`); await reverse(q, E.entry); });
    expect([f.stage, f.code]).toEqual(['insert', '23514']);
    expect(f.message).toMatch(liveOf(E.entry, E.drafts));
  });
  it('T2 point 2: SET CONSTRAINTS ALL IMMEDIATE between V and R refuses there with the X4 text  [red if: journal_entry_49_reversed_drafts dropped]', async () => {
    const E = await postedImport(w, 2);
    const f = await refusedAt(w.manager, async (q) => { await reverse(q, E.entry); await q(`SET CONSTRAINTS ALL IMMEDIATE`); await replace(q, E.entry); });
    expect([f.stage, f.code]).toEqual(['insert', '23514']);
    expect(f.message).toMatch(liveOf(E.entry, E.drafts));
  });
  it('T2 positive: the same V then R with constraints left deferred commits  [the passing case beside both points]', async () => {
    const E = await postedImport(w, 2);
    const R = await asUser(w.manager, async (q) => { await reverse(q, E.entry); return replaceRouted(q, E); });
    expect(draftsOf(db, R)).toHaveLength(2);
  });
});

// ------------------------------------------------------------------ X7 / M3: R passes every import check (T9)
describe('the replacement passes the import checks on the bank rows, never on the request (T9, M3)', () => {
  const MISMATCH = new RegExp(`^journal entry ${UUID} custodial leg does not match its raw transactions$`);
  it('R with the bank amount changed (and the manager line to balance) is refused at commit (G5)  [red if: draft_40_import / journal_entry_40_import skipped for a replacement]', async () => {
    const E = await postedImport(w, 1, { amounts: ['-20.00'] });
    const f = await refusedAt(w.manager, async (q) => { await reverse(q, E.entry); await replaceRouted(q, E, { lines: [[w.cash, '-21.00'], [w.expenses, '21.00']] }); });
    expect([f.stage, f.code]).toEqual(['commit', '23514']);
    expect(f.message).toMatch(MISMATCH);
  });
  it('R with a ±X pair added on the bank account is refused at commit (the multiset, L4)  [red if: the bank leg compared by sum]', async () => {
    const E = await postedImport(w, 1, { amounts: ['-20.00'] });
    const f = await refusedAt(w.manager, async (q) => { await reverse(q, E.entry); await replaceRouted(q, E, { lines: [[w.cash, '-20.00'], [w.cash, '5.00'], [w.cash, '-5.00'], [w.expenses, '20.00']] }); });
    expect([f.stage, f.code]).toEqual(['commit', '23514']);
    expect(f.message).toMatch(MISMATCH);
  });
  it('R dated a day off is refused at commit (G3)  [red if: the date check skipped for a replacement]', async () => {
    const E = await postedImport(w, 1);
    const f = await refusedAt(w.manager, async (q) => { await reverse(q, E.entry); await replaceRouted(q, E, { date: '2026-01-13' }); });
    expect([f.stage, f.code]).toEqual(['commit', '23514']);
    expect(f.message).toMatch(new RegExp(`^journal entry ${UUID} date differs from its raw transactions$`));
  });
  it('R with the bank line moved to Suspense is refused at commit  [red if: the custodial leg not required]', async () => {
    const E = await postedImport(w, 1, { amounts: ['-20.00'] });
    const f = await refusedAt(w.manager, async (q) => { await reverse(q, E.entry); await replaceRouted(q, E, { lines: [[w.suspense, '-20.00'], [w.expenses, '20.00']] }); });
    expect([f.stage, f.code]).toEqual(['commit', '23514']);
    expect(f.message).toMatch(MISMATCH);
  });
});
