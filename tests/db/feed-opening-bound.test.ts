// POLY-220 Addendum 3, correction @ 824a3416: a 409 before_feed body carries `bound: 'feed' | 'entry'` beside `feedStart`. 'entry' when feedStart is the account's first live
// non-opening line, strictly earlier than every current start; 'feed' otherwise (a tie, a start moved earlier after the form loaded, and every adjustment's before_feed).
// A tie cannot be built through the product (a hand line on a start day is refused), so it is not planted here.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect } from './helpers/web-api';
import { world, type World } from './helpers/posting';
import { line, postEntryRoute, posted, rowsOf } from './helpers/manual';
import { fedFrom, moveRoute, nextManager, plantRange, unfed } from './helpers/feeds';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); }, 120_000);
afterAll(() => disconnect());

const opening = (account: string, date: string) => postEntryRoute(w, w.manager, { kind: 'opening', accountId: account, postingDate: date, amount: '100.00' });
const refusedBody = (r: { status: number; body: unknown }) => ({ status: r.status, body: r.body });

describe('the before_feed body names its bound', () => {
  it("a hand entry strictly earlier than every feed start: bound 'entry', feedStart is that entry's day; the day before commits", async () => {
    const f = await unfed(w);
    await posted(w, [line(f.account, 'debit', '10.00'), line(w.income, 'credit', '10.00')], { date: '2026-03-05' });
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-03-20' });
    const r = await opening(f.account, '2026-03-05');
    expect(refusedBody(r), r.text).toEqual({ status: 409, body: { code: 'before_feed', feedStart: '2026-03-05', bound: 'entry' } });
    expect(rowsOf(db, `SELECT 1 FROM public.journal_entry e JOIN public.journal_line l ON l.entry_id = e.id WHERE e.source_ref = 'opening' AND l.account_id = '${f.account}'`), 'nothing was written').toEqual([]);
    expect((await opening(f.account, '2026-03-04')).status).toBe(201);
  });
  it("the feed start with no hand line: bound 'feed'", async () => {
    const f = await unfed(w);
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-03-20' });
    const r = await opening(f.account, '2026-03-20');
    expect(refusedBody(r), r.text).toEqual({ status: 409, body: { code: 'before_feed', feedStart: '2026-03-20', bound: 'feed' } });
  });
  it("a start moved earlier after the form loaded: the bound is still the feed ('feed'), not an entry", async () => {
    const f = await fedFrom(w, '2026-04-20');
    expect((await moveRoute(w, nextManager(w).handle, f.custodial, { date: '2026-04-01', reason: 'Statement starts earlier' })).status).toBe(200);
    // the page loaded with 2026-04-20; the server now holds 2026-04-01, which is no entry
    const r = await opening(f.account, '2026-04-02');
    expect(refusedBody(r), r.text).toEqual({ status: 409, body: { code: 'before_feed', feedStart: '2026-04-01', bound: 'feed' } });
  });
  it("an adjustment's before_feed is always 'feed'", async () => {
    const f = await fedFrom(w, '2026-05-20');
    const r = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: w.manager.handle, body: { kind: 'adjustment', custodialAccountId: f.custodial, direction: 'increase', amount: '2.00', postingDate: '2026-05-10', reason: 'qa', offsetAccountId: null } });
    expect(refusedBody(r), r.text).toEqual({ status: 409, body: { code: 'before_feed', feedStart: '2026-05-20', bound: 'feed' } });
  });
});
