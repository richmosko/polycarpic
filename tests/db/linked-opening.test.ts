// POLY-216f, ruling R7, §3.7 F1, §10.5, Addendum 1 SC2 and SC12 (the order where the import commits first): an opening balance on a linked
// account's locked (cash) ledger account. Red before 0054: the account is not on the hand predicate, so the route says 422 not_postable and the
// database (raw SQL) admits nothing either. F1, clause 1: the opening's date is strictly before the feed start (the earliest posted_date of
// ANY raw row, any status, of the custodial account's provider accounts). F1, clause 2 (SC2): also strictly before the earliest live
// non-opening line already on the account, so unlinking and relinking a provider account moves nothing.
// POLY-220 re-pin: the feed start is the STORED range start (feedRowOn in helpers/adjust.ts opens or moves it); D7 (no_imports) and D8 (no pre-feed hand lines) are replaced by H2 and H1 below.
// The import dated on or before a live opening (A2) is in import-opening.test.ts.
// Each refusal asserts the code and the exact text; each has a positive case that the guard admits. Edges: equal (refused), the day before (commits).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { acct } from './helpers/chart';
import { handPost, legs, providerAccountOf, world, type World } from './helpers/posting';
import { asUser, correctRoute, one, postEntryRoute, POSTED_201, rawEntry, rawLine, refusedAt, rowsOf } from './helpers/manual';
import { feedRowOn, linkProviderAccount, linked, R216, T216 } from './helpers/adjust';

let db: string;
let w: World;
let obe: string;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  obe = acct(db, w.e, 'opening_balance_equity').id;
});
afterAll(() => disconnect());

const open = (accountId: string, postingDate: string) => postEntryRoute(w, w.manager, { kind: 'opening', accountId, postingDate, amount: '100.00' });
const linesOf = (entryId: string) => rowsOf(db, `SELECT account_id, native_amount::text FROM public.journal_line WHERE entry_id = '${entryId}' ORDER BY line_no`);

describe('F1 clause 1: strictly before the feed start (ruling §10.5)', () => {
  it('the day before the first row commits, as a marked opening: a debit on the locked account against 3100', async () => {
    const a = await linked(w, 'a');
    feedRowOn(w, a.providerAccount, '2026-01-10');
    const r = await open(a.account, '2026-01-09');
    expect(r.status, r.text).toBe(201);
    expect(r.body).toEqual(POSTED_201);
    expect(one(db, `SELECT source_ref FROM public.journal_entry WHERE id = '${r.body.entryId}'`)).toBe('opening');
    expect(linesOf(r.body.entryId)).toEqual([[a.account, '100.0000'], [obe, '-100.0000']]);
  });
  it('a date EQUAL to the feed start is refused 409 before_feed carrying that date', async () => {
    const a = await linked(w, 'b');
    feedRowOn(w, a.providerAccount, '2026-01-10');
    const r = await open(a.account, '2026-01-10');
    expect({ status: r.status, body: r.body }).toEqual(R216.beforeFeed('2026-01-10'));
    expect(rowsOf(db, `SELECT 1 FROM public.journal_line WHERE account_id = '${a.account}'`), 'nothing was written').toEqual([]);
  });
  it('the day after the feed start is refused too', async () => {
    const a = await linked(w, 'c');
    feedRowOn(w, a.providerAccount, '2026-01-10');
    const r = await open(a.account, '2026-01-11');
    expect({ status: r.status, body: r.body }).toEqual(R216.beforeFeed('2026-01-10'));
  });
  it('the stored start is the earliest the fixture opened across the custodial\'s provider accounts (a raw row decides nothing by itself: see feed-hand.test.ts)', async () => {
    const a = await linked(w, 'd');
    const second = providerAccountOf(db, w.e, w.connection, a.custodial, `pa-second-${a.custodial.slice(0, 8)}`);
    feedRowOn(w, a.providerAccount, '2026-03-01');
    feedRowOn(w, second, '2026-02-01');
    expect(rowsOf(db, `SELECT status FROM public.raw_transaction WHERE provider_account_id IN ('${a.providerAccount}', '${second}')`).map((r) => r[0])).toEqual(['unposted', 'unposted']);
    const r = await open(a.account, '2026-02-01');
    expect({ status: r.status, body: r.body }, 'equal to the earlier of the two feeds').toEqual(R216.beforeFeed('2026-02-01'));
    expect((await open(a.account, '2026-01-31')).status).toBe(201);
  });
  it('another custodial account\'s earlier rows do not move this feed start', async () => {
    const a = await linked(w, 'e');
    const other = await linked(w, 'f');
    feedRowOn(w, other.providerAccount, '2025-06-01');
    feedRowOn(w, a.providerAccount, '2026-01-10');
    expect((await open(a.account, '2026-01-09')).status).toBe(201);
  });
  it('a viewer is 403 forbidden and an outsider the one 404; neither writes', async () => {
    const a = await linked(w, 'g');
    feedRowOn(w, a.providerAccount, '2026-01-10');
    const body = { kind: 'opening', accountId: a.account, postingDate: '2026-01-09', amount: '100.00' };
    expect((await postEntryRoute(w, w.viewer, body)).status).toBe(403);
    expect((await postEntryRoute(w, w.outsider, body)).status).toBe(404);
    expect(rowsOf(db, `SELECT 1 FROM public.journal_line WHERE account_id = '${a.account}'`)).toEqual([]);
  });
});

describe('H2 (POLY-220; replaces D7): an account with no feed range is a hand-kept account and takes an opening on any day', () => {
  // Mutants: the F1 no-raw-row branch kept (no_imports / the F1 text for an unfed account); the opening refused before any range exists.
  it('route: 201 on any date with no range, and the entry is a marked opening', async () => {
    const a = await linked(w, 'noimp');
    for (const d of ['2020-01-01', '2026-01-09']) {
      const b = await linked(w, `noimp-${d}`);
      const r = await open(b.account, d);
      expect(r.status, `${d}: ${r.text}`).toBe(201);
      expect(one(db, `SELECT source_ref FROM public.journal_entry WHERE id = '${r.body.entryId}'`)).toBe('opening');
    }
    expect(rowsOf(db, `SELECT 1 FROM public.journal_line WHERE account_id = '${a.account}'`)).toEqual([]);
  });
  it('database: the same opening as raw SQL commits with no range (the positive case of the same guard)', async () => {
    const a = await linked(w, 'noimp-db');
    await asUser(w.manager, async (q) => {
      const id = await rawEntry(q, w, 'opening', { date: '2020-01-01' });
      await rawLine(q, w, id, 1, a.account, '100.0000');
      await rawLine(q, w, id, 2, obe, '-100.0000');
    });
    expect(Number(one(db, `SELECT count(*) FROM public.journal_line WHERE account_id = '${a.account}'`))).toBe(1);
  });
  it('the first range makes the rule bite: before it the opening commits, on or after its start it is 409 before_feed', async () => {
    const a = await linked(w, 'noimp-lift');
    feedRowOn(w, a.providerAccount, '2026-01-10'); // opens a range from 2026-01-10 (helpers/adjust.ts openOrExtend)
    expect((await open(a.account, '2026-01-09')).status).toBe(201);
    const b = await linked(w, 'noimp-lift2');
    feedRowOn(w, b.providerAccount, '2026-01-10');
    expect({ status: (await open(b.account, '2026-01-10')).status, body: (await open(b.account, '2026-01-10')).body }).toEqual(R216.beforeFeed('2026-01-10'));
  });
});

describe('H1 (POLY-220; replaces D8): a hand line on the locked account commits before the feed start and is refused from it', () => {
  it('a manual entry dated before the feed start commits; one on the start is refused with the covered-day text, at the line insert', async () => {
    const a = await linked(w, 'hist');
    feedRowOn(w, a.providerAccount, '2026-01-10');
    await asUser(w.manager, async (q) => {
      const id = await rawEntry(q, w, 'manual', { date: '2025-12-01' });
      await rawLine(q, w, id, 1, a.account, '40.0000');
      await rawLine(q, w, id, 2, w.expenses, '-40.0000');
    });
    const x = await refusedAt(w.manager, async (q) => {
      const id = await rawEntry(q, w, 'manual', { date: '2026-01-10' });
      await rawLine(q, w, id, 1, a.account, '40.0000');
      await rawLine(q, w, id, 2, w.expenses, '-40.0000');
    });
    expect([x.stage, x.code, x.message]).toEqual(['insert', '23514', `journal line posts to account ${a.account} on a day its feed covers`]);
  });
});

describe('F1 in the database itself (raw SQL as poly_app, past the package): the same rule, SQLSTATE 23514 and the exact text, refused at commit', () => {
  /** An opening entry of 100 on `account` against 3100, as the manager; the refusal (if any) comes at commit (the entry trigger is deferred). */
  const rawOpening = (account: string, date: string) =>
    refusedAt(w.manager, async (q) => {
      const id = await rawEntry(q, w, 'opening', { date });
      await rawLine(q, w, id, 1, account, '100.0000');
      await rawLine(q, w, id, 2, obe, '-100.0000');
    });
  it('equal to the feed start: 23514 with the F1 text, at commit', async () => {
    const a = await linked(w, 'h');
    feedRowOn(w, a.providerAccount, '2026-01-10');
    const x = await rawOpening(a.account, '2026-01-10');
    expect(x).toEqual({ stage: 'commit', code: '23514', message: T216.F1(a.account) });
  });
  it('the day before commits (positive case of the same guard)', async () => {
    const a = await linked(w, 'i');
    feedRowOn(w, a.providerAccount, '2026-01-10');
    await asUser(w.manager, async (q) => {
      const id = await rawEntry(q, w, 'opening', { date: '2026-01-09' });
      await rawLine(q, w, id, 1, a.account, '100.0000');
      await rawLine(q, w, id, 2, obe, '-100.0000');
    });
    expect(Number(one(db, `SELECT count(*) FROM public.journal_line WHERE account_id = '${a.account}'`))).toBe(1);
  });
});

describe('F1 clause 2 (SC2): not on or after a live line already on the account, whatever the provider links say now', () => {
  // The account has two provider accounts: P1 holds the posted import (dated D) and gets unlinked; P2 stays linked with one row dated well
  // after D. Feed start by links alone is then P2's row (clause 1 would admit D+1); only clause 2 refuses it.
  const D = '2026-02-10';
  async function postedThenUnlinked(tag: string) {
    const a = await linked(w, tag);
    const p2 = providerAccountOf(db, w.e, w.connection, a.custodial, `pa-p2-${a.custodial.slice(0, 8)}`);
    const r1 = feedRowOn(w, a.providerAccount, D);
    feedRowOn(w, p2, '2026-03-15');
    // handPost writes an `import` entry on the locked account; the cash leg's account is this custodial's, not w.cash
    const posted = await handPost(w, w.manager, [r1], legs(w, r1).map((l, i) => (i === 0 ? { ...l, account: a.account } : l)));
    expect(one(db, `SELECT source_ref FROM public.journal_entry WHERE id = '${posted.entry}'`)).toBe('import');
    linkProviderAccount(db, a.providerAccount, null);
    expect(one(db, `SELECT min(posted_date)::text FROM public.raw_transaction r JOIN public.provider_account p ON p.id = r.provider_account_id WHERE p.custodial_account_id = '${a.custodial}'`), 'the fixture: links alone say the feed starts later').toBe('2026-03-15');
    return a;
  }
  it('the day after the posted import is refused though the links alone would admit it (route: 409 before_feed)', async () => {
    const a = await postedThenUnlinked('s1');
    const r = await open(a.account, '2026-02-11');
    expect(r.status, r.text).toBe(409);
    expect(r.body.code).toBe('before_feed');
  });
  it('a date EQUAL to the posted import is refused too, in the database with the F1 text at commit', async () => {
    const a = await postedThenUnlinked('s2');
    const x = await refusedAt(w.manager, async (q) => {
      const id = await rawEntry(q, w, 'opening', { date: D });
      await rawLine(q, w, id, 1, a.account, '100.0000');
      await rawLine(q, w, id, 2, obe, '-100.0000');
    });
    expect(x).toEqual({ stage: 'commit', code: '23514', message: T216.F1(a.account) });
  });
  it('the day BEFORE the posted import commits (positive)', async () => {
    const a = await postedThenUnlinked('s3');
    const r = await open(a.account, '2026-02-09');
    expect(r.status, r.text).toBe(201);
  });
  it('an opening line already on the account does not count as the earliest line: Correct entry moving it earlier commits (its original is reversed, the replacement is the entry checked)', async () => {
    const a = await linked(w, 's5');
    feedRowOn(w, a.providerAccount, '2026-02-10');
    const first = await open(a.account, '2026-02-01');
    expect(first.status, first.text).toBe(201);
    const fix = await correctRoute(w, w.manager, first.body.entryId, { kind: 'opening', postingDate: '2026-02-02', amount: '100.00' });
    expect(fix.status, fix.text).toBe(201);
    const late = await correctRoute(w, w.manager, fix.body.replacement.entryId, { kind: 'opening', postingDate: '2026-02-10', amount: '100.00' });
    expect({ status: late.status, body: late.body }, 'moved onto the feed start: refused').toEqual(R216.beforeFeed('2026-02-10'));
  });
});
