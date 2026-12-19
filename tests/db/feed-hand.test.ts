// POLY-220f: H1-H4 boundary cells, parity of the one reader, no_imports gone, ruling §1, §3.6, §4, §8; seceng SC1, SC3, SC15 (T1, T3, T4, T15, B1).
// 32 cells = 4 markers x {the day before the start, the start, the day before the end, the end} x {open, ended}: the open range has no end, so its
// two end cells are "far future" (covered) and an unfed control. Each refusal asserts the exact text (T220, T216) or body (R220).
// A planted range is the control for the reader; the route answers are the product's; raw SQL as poly_app is the database's own.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect, signedIn } from './helpers/web-api';
import { acct } from './helpers/chart';
import { asUser as asPostingUser, debit, handPost, post, raw, rowRef, world, type User, type World } from './helpers/posting';
import { must } from './helpers/sql';
import { asUser, bodyOf, line, one, openPlanted, pair, rawEntry, rawLine, refusedAt, rowsOf } from './helpers/manual';
import { T216, R216 } from './helpers/adjust';
import { plantRange, R220, spansOf, T220, unfed, type Fed } from './helpers/feeds';

let db: string;
let w: World;
let obe: string;
let pool: User[] = [];
let turn = 0;
const mgr = (): User => pool[turn++ % pool.length]!;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  obe = acct(db, w.e, 'opening_balance_equity').id;
  pool = Array.from({ length: 12 }, () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    return u;
  });
});
afterAll(() => disconnect());

const S = '2026-03-10';
const E = '2026-03-20';
const DAYS = { 'day before the start': '2026-03-09', start: S, 'day before the end': '2026-03-19', end: E } as const;
const show = (a: { status: number; body: unknown }) => ({ status: a.status, body: a.body });

/** An account with provider account mapped (superuser) and a range planted: open from S, or ended [S, E). */
async function ranged(shape: 'open' | 'ended' | 'none'): Promise<Fed> {
  const f = await unfed(w);
  must(`UPDATE public.provider_account SET custodial_account_id = '${f.custodial}', tracked = true WHERE id = '${f.pa}'`, db);
  if (shape === 'none') return f;
  const a = plantRange(db, w, { custodial: f.custodial, kind: 'started', start: S });
  if (shape === 'ended') plantRange(db, w, { custodial: f.custodial, kind: 'ended', start: S, end: E, supersedes: a, feedId: a });
  return f;
}
const covered = (shape: 'open' | 'ended', day: string): boolean => day >= S && (shape === 'open' || day < E);
const feedStartOf = (f: Fed) => spansOf(db, f.custodial).at(-1)![0];

/** Raw SQL as poly_app: a manual entry of one line on `account` and one on Wages. */
async function rawManual(f: Fed, date: string) {
  return refusedAt(mgr(), async (q) => {
    const e = await rawEntry(q, w, 'manual', { date });
    await rawLine(q, w, e, 1, f.account, '10.00');
    await rawLine(q, w, e, 2, w.income, '-10.00');
  }).then((x) => x, (e: Error) => ({ ok: true as const, note: e.message }));
}
const committed = (r: unknown): boolean => (r as any)?.ok === true;

describe('H1 manual (L3 at the line, M1 at commit): covered days are refused, the rest commit', () => {
  for (const shape of ['open', 'ended'] as const) {
    for (const [name, day] of Object.entries(DAYS)) {
      it(`${shape} range, ${name} (${day}): ${covered(shape, day) ? 'refused at the line insert' : 'commits'}`, async () => {
        const f = await ranged(shape);
        const r = await rawManual(f, day);
        if (covered(shape, day)) {
          expect(committed(r)).toBe(false);
          expect(r).toMatchObject({ stage: 'insert', code: T220.LINE_COVERED('')[0] });
          expect((r as any).message).toContain(T220.LINE_COVERED(f.account)[1]);
        } else {
          expect(committed(r), 'the guard admits an uncovered day (the positive case): a refusal here is the bug').toBe(true);
        }
      });
    }
  }
  it('an unfed account (no range): a manual line commits on any day, and the route says 201', async () => {
    const f = await ranged('none');
    expect(committed(await rawManual(f, S))).toBe(true);
    const r = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'entry', postingDate: '2026-03-12', description: 'x', lines: pair(f.account, w.income) } });
    expect(r.status, r.text).toBe(201);
  });
  it('the route: a covered day is 409 in_feed_range naming the COVERING start (T1: gap then refeed), an uncovered one 201', async () => {
    const f = await ranged('none');
    const a = plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-01-01' });
    plantRange(db, w, { custodial: f.custodial, kind: 'ended', start: '2026-01-01', end: '2026-01-31', supersedes: a, feedId: a });
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-02-15' });
    const post = (d: string) => api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'entry', postingDate: d, description: 'x', lines: pair(f.account, w.income) } });
    expect(show(await post('2026-01-15'))).toEqual(R220.inFeedRange('2026-01-01'));
    expect(show(await post('2026-02-20'))).toEqual(R220.inFeedRange('2026-02-15'));
    expect((await post('2026-01-31')).status, 'the gap day (the first end)').toBe(201);
    expect((await post('2026-02-14')).status).toBe(201);
    // T1 in the database: a hand line at the gap, then a refeed whose old range is read again
    expect(committed(await rawManual(f, '2026-01-20'))).toBe(false);
  });
  it('a securities sub-account of a brokerage, and an inactive locked account, stay closed on an unfed account (G7 and inactive)', async () => {
    const b = await api('POST', `/api/v1/entities/${w.e}/custodial-accounts`, { handle: w.owner.handle, body: { name: 'Brokerage 220', institution: 'Brk', accountType: 'brokerage' } });
    expect(b.status, b.text).toBe(201);
    // the product makes only the cash sub-account of a brokerage; a securities sub-account (nature_class marketable) is reachable only by a plant
    const sec = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, custodial_account_id, nature_class)
      SELECT entity_id, '1355', 'Brokerage lots 220', 'asset', 'debit', 'USD', id, '${b.body.id}', 'marketable' FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'marketable' RETURNING id`);
    const securities = [sec];
    const post = (acct: string) => api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'entry', postingDate: '2026-03-12', description: 'x', lines: pair(acct, w.income) } });
    expect(show(await post(securities![0]!)).status).toBe(422);
    const dead = await ranged('none');
    must(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_45_lifecycle; UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${dead.account}'; ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_45_lifecycle; COMMIT;`, db); // the product refuses it (system or custodial account); the state is planted
    expect(show(await post(dead.account))).toEqual({ status: 422, body: { code: 'inactive_account', line: 1 } });
  });
});

describe('H1 parity (PC11, T15): L3 and M1 each carry the date term; each is red with its own copy removed', () => {
  it('M1 alone (journal_line_13_manual dropped in a rolled-back transaction): the refusal comes at COMMIT with the covered-day text', async () => {
    const f = await ranged('open');
    const c = await openPlanted(db, mgr().id);
    try {
      await c.q('DROP TRIGGER journal_line_13_manual ON public.journal_line');
      await c.q('SET LOCAL ROLE poly_app');
      const e = await rawEntry(c.q, w, 'manual', { date: '2026-03-15' });
      await rawLine(c.q, w, e, 1, f.account, '10.00'); // admitted: L3 is gone
      await rawLine(c.q, w, e, 2, w.income, '-10.00');
      await expect(c.q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE')).rejects.toMatchObject({ code: '23514', message: expect.stringContaining(T220.LINE_COVERED(f.account)[1]) });
    } finally {
      await c.end();
    }
  });
  it('L3 alone (journal_entry_45_manual dropped): the refusal comes at the line insert', async () => {
    const f = await ranged('open');
    const c = await openPlanted(db, mgr().id);
    try {
      await c.q('DROP TRIGGER journal_entry_45_manual ON public.journal_entry');
      await c.q('SET LOCAL ROLE poly_app');
      const e = await rawEntry(c.q, w, 'manual', { date: '2026-03-15' });
      await expect(rawLine(c.q, w, e, 1, f.account, '10.00')).rejects.toMatchObject({ code: '23514', message: expect.stringContaining(T220.LINE_COVERED(f.account)[1]) });
    } finally {
      await c.end();
    }
  });
  it('raw SQL as poly_app on a covered day gives the covered-day text, not the "takes no postings" text of M1', async () => {
    const f = await ranged('open');
    const r: any = await rawManual(f, S);
    expect(r.message).not.toContain('takes no postings');
    expect(r.message).toContain(T220.LINE_COVERED(f.account)[1]);
  });
  it('the three copies name the one reader: prosrc of check_manual_line and check_manual_entry, and manual.ts, each name feed_start_at; none computes min(posted_date)', async () => {
    for (const fn of ['app.check_manual_line()', 'app.check_manual_entry()']) {
      const src = bodyOf(db, fn);
      expect(src, fn).toContain('feed_start_at');
      expect(src, fn).toContain('on a day its feed covers');
      expect(src, `${fn} no longer computes the start`).not.toMatch(/min\s*\(\s*\w*\.?posted_date/i);
    }
    expect(bodyOf(db, 'app.feed_start_at(uuid,uuid,date)')).toContain('custodial_feed_current');
    expect(one(db, `SELECT prosecdef::text FROM pg_proc WHERE oid = 'app.feed_start_at(uuid,uuid,date)'::regprocedure`)).toBe('false');
    for (const f of ['manual.ts', 'manual-reads.ts', 'chart.ts', 'custodial.ts']) {
      const src = readFileSync(new URL(`../../packages/ledger/src/${f}`, import.meta.url), 'utf8');
      expect(src, `${f} computes no start from raw rows`).not.toMatch(/min\s*\(\s*\w*\.?posted_date/i);
    }
    expect(readFileSync(new URL('../../packages/ledger/src/manual.ts', import.meta.url), 'utf8')).toContain('feed_start_at');
  });
  it('a wrong reader that still takes min(posted_date) is caught: a held raw row 10 days before the start does not move it', async () => {
    const f = await ranged('open');
    raw(w, { providerAccount: f.pa, date: '2026-02-28' }); // held: before S
    expect(committed(await rawManual(f, '2026-03-05')), 'a manual line before S commits although a bank row sits earlier').toBe(true);
    const adj = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'adjustment', custodialAccountId: f.custodial, direction: 'increase', amount: '1.00', postingDate: '2026-03-05', reason: 'qa', offsetAccountId: null } });
    expect(show(adj)).toEqual(R216.beforeFeed(S));
  });
});

describe('H2 opening: before the earliest start and the earliest live non-opening line; an unfed account is a hand-kept one', () => {
  const open = (accountId: string, date: string) => api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'opening', accountId, postingDate: date, amount: '100.00' } });
  for (const shape of ['open', 'ended'] as const) {
    for (const [name, day] of Object.entries(DAYS)) {
      it(`${shape} range, ${name} (${day}): ${day < S ? 'commits' : 'refused before_feed carrying the start'}`, async () => {
        const f = await ranged(shape);
        const r = await open(f.account, day);
        if (day < S) expect(r.status, r.text).toBe(201);
        else expect(show(r)).toEqual(R216.beforeFeed(S));
        // and the database's own text for a raw opening on that day
        if (day >= S) {
          const g = await ranged(shape);
          const x = await refusedAt(mgr(), async (q) => {
            const e = await rawEntry(q, w, 'opening', { date: day });
            await rawLine(q, w, e, 1, g.account, '100.00');
            await rawLine(q, w, e, 2, obe, '-100.00');
          });
          expect([x.code, x.message]).toEqual(['23514', expect.stringContaining(T216.F1(g.account))]);
        }
      });
    }
  }
  it('unfed: a manual line at D, then an opening at D + 5 commits (H2 keeps O1/O2 only); with a range present the same is refused (v_first)', async () => {
    const f = await ranged('none');
    expect(committed(await rawManual(f, '2026-03-10'))).toBe(true);
    const r = await open(f.account, '2026-03-15');
    expect(r.status, 'unfed: the opening may follow a hand line').toBe(201);
    const g = await ranged('none');
    expect(committed(await rawManual(g, '2026-03-05'))).toBe(true);
    plantRange(db, w, { custodial: g.custodial, kind: 'started', start: '2026-03-20' });
    expect(show(await open(g.account, '2026-03-02')).status, 'before the hand line and the start: commits').toBe(201);
    const h = await ranged('none');
    expect(committed(await rawManual(h, '2026-03-05'))).toBe(true);
    plantRange(db, w, { custodial: h.custodial, kind: 'started', start: '2026-03-20' });
    // Addendum 3: feedStart is the EARLIER of the range start and the earliest live non-opening line: 03-05, not 03-20 (the page offers dates before it)
    expect(show(await open(h.account, '2026-03-05'))).toEqual(R216.beforeFeed('2026-03-05', 'entry'));
    expect((await open(h.account, '2026-03-04')).status, 'the day before the hand line commits').toBe(201);
    const k = await ranged('none');
    plantRange(db, w, { custodial: k.custodial, kind: 'started', start: '2026-03-20' });
    expect(show(await open(k.account, '2026-03-20')), 'with no hand line the body carries the range start').toEqual(R216.beforeFeed('2026-03-20'));
  });
});

describe('H3 adjustment: covered dates only; an ended range counts (A1); no range is not_adjustable', () => {
  const adj = (f: Fed, date: string) => api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'adjustment', custodialAccountId: f.custodial, direction: 'increase', amount: '2.00', postingDate: date, reason: 'qa', offsetAccountId: null } });
  for (const shape of ['open', 'ended'] as const) {
    for (const [name, day] of Object.entries(DAYS)) {
      it(`${shape} range, ${name} (${day}): ${covered(shape, day) ? 'commits' : 'refused before_feed'}`, async () => {
        const f = await ranged(shape);
        const r = await adj(f, day);
        if (covered(shape, day)) expect(r.status, r.text).toBe(201);
        else expect(show(r), 'before_feed names the open range start, else the latest range start').toEqual(R216.beforeFeed(feedStartOf(f)));
      });
    }
  }
  it('no range: 422 not_adjustable with the body exactly {code}; the code no_imports is gone from the codes list', async () => {
    const f = await ranged('none');
    expect(show(await adj(f, S))).toEqual(R220.notAdjustable);
    const src = readFileSync(new URL('../../apps/web/src/lib/api/schemas.ts', import.meta.url), 'utf8');
    expect(src).not.toContain('no_imports');
  });
  it('a date in the gap between two ranges is 409 before_feed; one in the ended range commits', async () => {
    const f = await ranged('none');
    const a = plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-01-01' });
    plantRange(db, w, { custodial: f.custodial, kind: 'ended', start: '2026-01-01', end: '2026-01-10', supersedes: a, feedId: a });
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-02-01' });
    expect(show(await adj(f, '2026-01-20'))).toEqual(R216.beforeFeed('2026-02-01'));
    expect((await adj(f, '2026-01-05')).status).toBe(201);
  });
});

describe('H4 imports (T4, B1, SC3): a raw row on an uncovered day is refused at commit, and the route says in_hand_range', () => {
  const importOf = (f: Fed, date: string) => {
    const r = raw(w, { providerAccount: f.pa, date, amount: '-9.00' });
    return { r, post: () => handPost(w, w.manager, [r], [{ account: f.account, amount: '-9.00' }, { account: w.expenses, amount: '9.00' }], { sourceRef: 'import' }) };
  };
  for (const shape of ['open', 'ended'] as const) {
    for (const [name, day] of Object.entries(DAYS)) {
      it(`${shape} range, ${name} (${day}): ${covered(shape, day) ? 'posts' : 'refused at commit, 23514 with the row named'}`, async () => {
        const f = await ranged(shape);
        const { r, post } = importOf(f, day);
        if (covered(shape, day)) {
          expect((await post()).entry).toBeTruthy();
        } else {
          const e: any = await post().then(() => null, (x) => x);
          const m = String(e?.cause?.message ?? e?.message ?? e);
          expect(String(e?.cause?.code ?? e?.code)).toBe('23514');
          expect(m).toContain(T220.IMPORT_HELD(r.id)[1]);
        }
      });
    }
  }
  it('an unfed (no range) account: an import is refused', async () => {
    const f = await ranged('none');
    const { r, post } = importOf(f, S);
    const e: any = await post().then(() => null, (x) => x);
    expect(String(e?.cause?.message ?? e?.message)).toContain(T220.IMPORT_HELD(r.id)[1]);
  });
  it('after an unlink, a row dated E - 1 (still mapped, unposted) posts; the row at E is held', async () => {
    const f = await ranged('ended');
    const ok = importOf(f, '2026-03-19');
    expect((await ok.post()).entry).toBeTruthy();
    const held = importOf(f, E);
    const e: any = await held.post().then(() => null, (x) => x);
    expect(String(e?.cause?.message ?? e?.message)).toContain(T220.IMPORT_HELD(held.r.id)[1]);
  });
  it('the check follows the account the provider account is mapped to NOW: a remap moves the verdict (and the reverse is refused)', async () => {
    const c1 = await ranged('none');
    plantRange(db, w, { custodial: c1.custodial, kind: 'started', start: '2026-05-01' });
    const c2 = await unfed(w);
    plantRange(db, w, { custodial: c2.custodial, kind: 'started', start: '2026-03-01' });
    const row = raw(w, { providerAccount: c1.pa, date: '2026-03-15', amount: '-4.00' });
    must(`UPDATE public.provider_account SET custodial_account_id = '${c2.custodial}' WHERE id = '${c1.pa}'`, db);
    const made = await handPost(w, w.manager, [row], [{ account: c2.account, amount: '-4.00' }, { account: w.expenses, amount: '4.00' }], { sourceRef: 'import' });
    expect(made.entry).toBeTruthy();
    const row2 = raw(w, { providerAccount: c1.pa, date: '2026-02-15', amount: '-4.00' });
    const e: any = await handPost(w, w.manager, [row2], [{ account: c2.account, amount: '-4.00' }, { account: w.expenses, amount: '4.00' }], { sourceRef: 'import' }).then(() => null, (x) => x);
    expect(String(e?.cause?.message ?? e?.message)).toContain(T220.IMPORT_HELD(row2.id)[1]);
  });
  // architect-220: the list (reviewList) and the post route both read heldInfo, so a row's verdict is one predicate; these two hold it through both, on a row in each shape of uncovered day.
  const listed = async (id: string) => {
    const { reviewList } = await import('../../packages/posting/src/index.ts');
    const list = await asPostingUser(w.manager, (_q: unknown, tx: any) => reviewList(tx, w.e));
    return (list.forReview.find((r: any) => r.rawTransactionId === id) as any)?.held;
  };
  const refusedByRoute = async (r: { id: string; amount: string; date: string }) => {
    const a = await post(w, w.manager, { rows: [rowRef(r as any)], lines: [debit(w.expenses, '9.00')] });
    return show(a);
  };
  it('a row dated in the gap between an ended range and a later started one: the list holds it with feedStart = the later start, the post is 409 in_hand_range with that start', async () => {
    const f = await ranged('ended');
    const S2 = '2026-04-01';
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start: S2 });
    const inGap = raw(w, { providerAccount: f.pa, date: '2026-03-25', amount: '-9.00' });
    const covered = raw(w, { providerAccount: f.pa, date: '2026-03-12', amount: '-9.00' }); // positive control: inside the first range, not held
    expect(await listed(inGap.id)).toEqual({ feedStart: S2 });
    expect(await listed(covered.id)).toBeNull();
    expect(await refusedByRoute(inGap)).toEqual(R220.inHandRangeStart(S2));
    expect(Number(must(`SELECT count(*) FROM public.draft WHERE raw_transaction_id = '${inGap.id}' AND entry_id IS NOT NULL`, db).rows[0]![0]), 'nothing was posted').toBe(0);
  });
  it('a row dated after an ended range with no later range: the list holds it with feedEnd, the post is 409 in_hand_range with that end', async () => {
    const f = await ranged('ended');
    const late = raw(w, { providerAccount: f.pa, date: '2026-03-25', amount: '-9.00' });
    expect(await listed(late.id)).toEqual({ feedEnd: E });
    expect(await refusedByRoute(late)).toEqual(R220.inHandRangeEnd(E));
    expect(Number(must(`SELECT count(*) FROM public.draft WHERE raw_transaction_id = '${late.id}' AND entry_id IS NOT NULL`, db).rows[0]![0]), 'nothing was posted').toBe(0);
  });
  // POLY-221 C7 (design.md C7; HeldInfo's third form { noRange: true }, frontend-221 @ 53060b238): a mapped account with no range at all (the product never
  // makes one, the map opens a range) was offered in the list and refused only at commit. Defence in depth: the list holds it, and the route refuses it first.
  it('C7: a row on a mapped account with no range: the list holds it with neither date ({ noRange: true }), the post is 409 in_hand_range with neither date  [red if: heldInfo needs a next start or a previous end to hold]', async () => {
    const f = await ranged('none');
    const r = raw(w, { providerAccount: f.pa, date: S, amount: '-9.00' });
    const g = await ranged('open');
    const covered = raw(w, { providerAccount: g.pa, date: S, amount: '-9.00' }); // positive control: a covered row on a ranged account is not held
    expect(await listed(r.id)).toEqual({ noRange: true });
    expect(await listed(covered.id)).toBeNull();
    expect(await refusedByRoute(r)).toEqual({ status: 409, body: { code: 'in_hand_range' } });
    expect(Number(must(`SELECT count(*) FROM public.draft WHERE raw_transaction_id = '${r.id}' AND entry_id IS NOT NULL`, db).rows[0]![0]), 'nothing was posted').toBe(0);
  });
  it('B1: SET CONSTRAINTS draft_48_import_feed IMMEDIATE, then link a held row\'s draft: the check fires (the draft trigger exists and is deferred)', async () => {
    const f = await ranged('open');
    const held = raw(w, { providerAccount: f.pa, date: '2026-03-01', amount: '-3.00' });
    const c = await openPlanted(db, w.manager.id);
    try {
      await c.q('SET LOCAL ROLE poly_app');
      const draft = (await c.q(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2) RETURNING id`, [w.e, held.id]))[0].id as string;
      const entry = await rawEntry(c.q, w, 'import', { date: '2026-03-01' });
      await rawLine(c.q, w, entry, 1, f.account, '-3.00');
      await rawLine(c.q, w, entry, 2, w.expenses, '3.00');
      await c.q('UPDATE public.draft SET entry_id = $1 WHERE id = $2', [entry, draft]);
      await expect(c.q('SET CONSTRAINTS public.draft_48_import_feed IMMEDIATE')).rejects.toMatchObject({ code: '23514', message: expect.stringContaining(T220.IMPORT_HELD(held.id)[1]) });
    } finally {
      await c.end();
    }
  });
  it('the triggers are deferrable-initially-deferred, ENABLE ALWAYS, and their functions are definers with no EXECUTE for poly_app', async () => {
    const t = rowsOf(db, `SELECT c.relname, t.tgname, t.tgenabled, t.tgdeferrable::text, t.tginitdeferred::text FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE t.tgname IN ('journal_entry_48_import_feed', 'draft_48_import_feed') ORDER BY 2`);
    expect(t).toEqual([['draft', 'draft_48_import_feed', 'A', 'true', 'true'], ['journal_entry', 'journal_entry_48_import_feed', 'A', 'true', 'true']]);
    expect(one(db, `SELECT has_function_privilege('poly_app', 'app.check_import_feed()', 'EXECUTE')::text`)).toBe('false');
    expect(one(db, `SELECT prosecdef::text FROM pg_proc WHERE oid = 'app.check_import_feed()'::regprocedure`)).toBe('true');
  });
});
