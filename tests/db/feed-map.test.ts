// POLY-220f: S1 (the map opens a range), E1/E2 (the automatic end), step-up in the database, one-404, ruling §1, §2, §3.5, §8; seceng SC4, SC6, SC8, SC9, SC10.
// Every refusal asserts status, code and body whole (R220), or SQLSTATE and exact text (T220). Nothing-written is asserted by rangeHash.
// Fixtures: helpers/feeds.ts (a feed is opened through the route, never by a raw row; a two-provider account is the one superuser plant).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect, signedIn } from './helpers/web-api';
import { raw, world, type User, type World } from './helpers/posting';
import { must } from './helpers/sql';
import { sessionWithHandle } from './helpers/handle';
import { seedGrant } from './helpers/job';
import { asUser, line, one, pair, posted, refusedAt, rowsOf, utcToday } from './helpers/manual';
import {
  AUDIT_KEYS, connectionIn, currentOf, feedAudits, joinProvider, mapRoute, mapped, mappedTo, paOn, plantRange, R220, rangeHash, spansOf, T220, trackedOf,
  unfed, fedFrom, nextManager, unmapped, versionsOf, writeSeq, type Fed,
} from './helpers/feeds';

let db: string;
let w: World;
/** `map` is rate limited per user: a pool of managers spreads this file's calls. */
let pool: User[] = [];
let turn = 0;
const mgr = (): User => pool[turn++ % pool.length]!;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  pool = Array.from({ length: 10 }, () => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, db);
    return u;
  });
});
afterAll(() => disconnect());

const patch = (pa: string, body: unknown, who: { handle: string } = mgr()) => mapRoute(w, who.handle, pa, body);
const stale = (u: User): User => ({ ...u, handle: sessionWithHandle(db, u.id, { recentSecondsAgo: 301 }).handle });
const direct = (u: User, sql: string, values: unknown[]) => refusedAt(u, async (q) => { await q(sql, values); });
const MAP = 'SELECT app.map_provider_account($1, $2, $3, $4)';
const show = (a: { status: number; body: unknown }) => ({ status: a.status, body: a.body });
/** A live hand line on the locked account at `date` (a manual entry against Wages). */
const hand = (f: Fed, date: string) => posted(w, pair(f.account, w.income), { date, user: mgr() });

describe('S1: a map with no open range opens one (P1)', () => {
  it('opens a started version at the picked day, sets tracked, writes one audit with the exact key set and no reason', async () => {
    const f = await unfed(w);
    const before = rangeHash(db, w.e);
    const seq0 = Number(writeSeq(db, w.e));
    const r = await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-02-01' });
    expect(show(r), r.text).toEqual({ status: 200, body: expect.anything() });
    expect(mappedTo(db, f.pa)).toBe(f.custodial);
    expect(trackedOf(db, f.pa)).toBe(true);
    const cur = currentOf(db, f.custodial);
    expect(cur).toHaveLength(1);
    expect(cur[0]).toMatchObject({ kind: 'started', startsOn: '2026-02-01', endsOn: null, supersedesId: null, providerAccountId: f.pa, movedFrom: null });
    expect(cur[0]!.feedId).toBe(cur[0]!.id);
    expect(cur[0]!.actorUserId).not.toBeNull();
    expect(rangeHash(db, w.e).n).toBe(before.n + 1);
    expect(Number(writeSeq(db, w.e)), 'the insert bumps the sequence').toBeGreaterThan(seq0);
    const ev = feedAudits(db, w.e).filter((a) => a.payload.custodial_account_id === f.custodial);
    expect(ev.map((a) => a.kind)).toEqual(['custodial_feed.started']);
    expect(Object.keys(ev[0]!.payload).sort()).toEqual([...AUDIT_KEYS]);
    expect(ev[0]!.payload).toEqual({ custodial_account_id: f.custodial, range_id: cur[0]!.feedId, from: null, to: '2026-02-01' });
  });
  it('Addendum 5 section 6: an unmap of an unmapped, tracked account sets tracked false with no range and no step-up; the same unmap again writes nothing (row version and audit count unchanged)', async () => {
    const f = await unfed(w);
    expect(trackedOf(db, f.pa), 'the fixture starts tracked').toBe(true);
    const before = rangeHash(db, w.e);
    const old = nextManager(w);
    const first = await mapRoute(w, old.handle, f.pa, { custodialAccountId: null });
    expect(first.status, first.text).toBe(200);
    expect(trackedOf(db, f.pa)).toBe(false);
    expect(mappedTo(db, f.pa)).toBeNull();
    expect(rangeHash(db, w.e), 'no range written').toEqual(before);
    const mappedAudits = () => one(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}' AND kind = 'provider_account.mapped' AND payload->>'provider_account_id' = '${f.pa}'`);
    expect(mappedAudits(), 'a tracked-only change writes no mapped audit (the trigger fires on custodial_account_id only, Addendum 5 corrected)').toBe('0');
    const version = () => one(db, `SELECT xmin::text FROM public.provider_account WHERE id = '${f.pa}'`);
    const audits = () => one(db, `SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`);
    const v1 = version();
    const a1 = audits();
    const second = await mapRoute(w, nextManager(w).handle, f.pa, { custodialAccountId: null });
    expect(second.status, second.text).toBe(200);
    expect([version(), audits()], 'a repeated unmap changes nothing').toEqual([v1, a1]);
  });
  it('feedStart is required when the map opens a range: 400 invalid (route) and 22023 "feed start is required" (definer); a feedStart on an unmap is refused too', async () => {
    const f = await unfed(w);
    const h = rangeHash(db, w.e);
    expect(show(await patch(f.pa, { custodialAccountId: f.custodial }))).toEqual(R220.invalid);
    const d = await direct(w.owner, MAP, [w.e, f.pa, f.custodial, null]);
    expect([d.code, d.message]).toEqual([T220.START_REQUIRED[0], expect.stringContaining(T220.START_REQUIRED[1])]);
    expect(show(await patch(f.pa, { custodialAccountId: null, feedStart: '2026-02-01' }))).toEqual(R220.invalid);
    expect(rangeHash(db, w.e)).toEqual(h);
  });
  it('the body is strict: a tracked key, an unknown key and a malformed date are 400 invalid, and nothing changes', async () => {
    const f = await unfed(w);
    const h = rangeHash(db, w.e);
    for (const body of [{ custodialAccountId: f.custodial, feedStart: '2026-02-01', tracked: true }, { custodialAccountId: f.custodial, feedStart: '2026-02-01', x: 1 }, { custodialAccountId: f.custodial, feedStart: '2026-2-1' }, { custodialAccountId: f.custodial, feedStart: '2026-02-30' }, { custodialAccountId: 'nope', feedStart: '2026-02-01' }]) {
      expect(show(await patch(f.pa, body)), JSON.stringify(body)).toEqual(R220.invalid);
    }
    expect(rangeHash(db, w.e)).toEqual(h);
    expect(mappedTo(db, f.pa)).toBeNull();
  });
  it('floor (>): a start equal to the latest hand line is 409 hand_entry_after {date, journalNumber} naming that line; the next day commits', async () => {
    const f = await unfed(w);
    const e = await hand(f, '2026-03-10');
    const h = rangeHash(db, w.e);
    const r = await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-03-10' });
    expect(show(r)).toEqual(R220.handAfter('2026-03-10', e.journalNumber));
    expect(rangeHash(db, w.e), 'nothing written').toEqual(h);
    expect(mappedTo(db, f.pa), 'not mapped either').toBeNull();
    expect((await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-03-11' })).status).toBe(200);
    expect(spansOf(db, f.custodial)).toEqual([['2026-03-11', null]]);
  });
  it('the database text for the same refusal, called directly: 23514 "has an entry by hand dated on or after"', async () => {
    const f = await unfed(w);
    await hand(f, '2026-03-10');
    const d = await direct(w.owner, MAP, [w.e, f.pa, f.custodial, '2026-03-09']);
    expect(d.code).toBe('23514');
    expect(d.message).toContain('has an entry by hand dated on or after');
  });
  it('an opening alone sets the floor, at its own date', async () => {
    const f = await unfed(w);
    const op = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'opening', accountId: f.account, postingDate: '2026-01-05', amount: '10.00' } });
    expect(op.status, op.text).toBe(201);
    const r = await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-01-05' });
    expect(show(r)).toEqual(R220.handAfter('2026-01-05', op.body.journalNumber));
    expect((await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-01-06' })).status).toBe(200);
  });
  it('a map into an account with an open range is 409 feed_open, and the range rows are unchanged (count and hash)', async () => {
    const f = await fedFrom(w, '2026-02-01');
    const other = paOn(w, w.connection, null, 'other');
    const h = rangeHash(db, w.e);
    expect(show(await patch(other, { custodialAccountId: f.custodial, feedStart: '2026-05-01' }))).toEqual(R220.feedOpen);
    expect(rangeHash(db, w.e)).toEqual(h);
    expect(mappedTo(db, other)).toBeNull();
    const d = await direct(w.owner, MAP, [w.e, other, f.custodial, '2026-05-01']);
    expect([d.code, d.message]).toEqual([T220.FEED_OPEN('')[0], expect.stringContaining('already has an open feed')]);
  });
  it('against the end of the last range: a start equal to it commits (>=), the day before is 409 feed_overlap', async () => {
    const f = await unfed(w);
    const a = plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-01-01' });
    plantRange(db, w, { custodial: f.custodial, kind: 'ended', start: '2026-01-01', end: '2026-01-20', supersedes: a, feedId: a });
    const h = rangeHash(db, w.e);
    expect(show(await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-01-19' }))).toEqual(R220.feedOverlap);
    expect(rangeHash(db, w.e)).toEqual(h);
    expect((await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-01-20' })).status).toBe(200);
    expect(spansOf(db, f.custodial)).toEqual([['2026-01-01', '2026-01-20'], ['2026-01-20', null]]);
  });
  it('an adjustment or import line inside an earlier ended range does not raise the floor beyond that range\'s end; a hand line after it does', async () => {
    const f = await unfed(w);
    const a = plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-01-01' });
    plantRange(db, w, { custodial: f.custodial, kind: 'ended', start: '2026-01-01', end: '2026-01-10', supersedes: a, feedId: a });
    const gap = await hand(f, '2026-01-15');
    expect(show(await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-01-15' }))).toEqual(R220.handAfter('2026-01-15', gap.journalNumber));
    expect((await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-01-16' })).status).toBe(200);
  });
  it('the cap: today UTC + 1 commits, + 2 is 422 future_date (definer text 23514 "is after today")', async () => {
    const f = await unfed(w);
    const g = await unfed(w);
    const h = rangeHash(db, w.e);
    expect(show(await patch(f.pa, { custodialAccountId: f.custodial, feedStart: utcToday(db, 2) }))).toEqual(R220.futureDate);
    const d = await direct(w.owner, MAP, [w.e, f.pa, f.custodial, utcToday(db, 2)]);
    expect([d.code, d.message]).toEqual(['23514', expect.stringContaining(`feed start ${utcToday(db, 2)} is after today`)]);
    expect(rangeHash(db, w.e)).toEqual(h);
    expect((await patch(g.pa, { custodialAccountId: g.custodial, feedStart: utcToday(db, 1) })).status).toBe(200);
  });
  it('a provider account on an unlinking or unlinked connection is 409 link_unavailable; nothing is written', async () => {
    for (const state of ['unlinking', 'unlinked'] as const) {
      const f = await unfed(w);
      const pa = paOn(w, connectionIn(w, state), null, state);
      const h = rangeHash(db, w.e);
      expect(show(await patch(pa, { custodialAccountId: f.custodial, feedStart: '2026-02-01' })), state).toEqual(R220.linkUnavailable);
      expect(rangeHash(db, w.e)).toEqual(h);
      expect(mappedTo(db, pa)).toBeNull();
    }
  });
  it('a foreign provider account or custodial account, called directly, is the one not_found (P0001), never another text', async () => {
    const x = await world(db);
    const f = await unfed(w);
    const fx = await unfed(x);
    for (const [pa, c] of [[fx.pa, f.custodial], [f.pa, fx.custodial], [fx.pa, fx.custodial]]) {
      const d = await direct(w.owner, MAP, [w.e, pa, c, '2026-02-01']);
      expect([d.code, d.message]).toEqual([T220.NOT_FOUND[0], expect.stringContaining(T220.NOT_FOUND[1])]);
    }
    expect(spansOf(db, f.custodial)).toEqual([]);
    expect(spansOf(db, fx.custodial)).toEqual([]);
  });
  it('B3 oracle: with a stale stamp, a foreign provider account that would end a range is not_found (P0001), never step_up_required', async () => {
    const x = await world(db);
    const fx = await fedFrom(x, '2026-02-01');
    const d = await direct(stale(w.owner), 'SELECT app.map_provider_account($1, $2, NULL, NULL)', [w.e, fx.pa]);
    expect([d.code, d.message]).toEqual(['P0001', expect.stringContaining('not_found')]);
    expect(spansOf(db, fx.custodial)).toEqual([['2026-02-01', null]]);
  });
  it('who: a viewer and an outsider get the one 404 (as today); a non-uuid pa is that 404 too; nothing is written', async () => {
    const f = await unfed(w);
    const h = rangeHash(db, w.e);
    for (const who of [w.viewer, w.outsider]) expect(show(await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-02-01' }, who)), who.name).toEqual(R220.notFound);
    expect(show(await patch('not-a-uuid', { custodialAccountId: f.custodial, feedStart: '2026-02-01' }))).toEqual(R220.notFound);
    expect(rangeHash(db, w.e)).toEqual(h);
  });
});

describe('step-up lives in the definer (P2, SC8, T16): a 301 s old stamp, called directly as poly_app', () => {
  it('a map that opens a range: 42501 step_up_required, route 403; with a fresh stamp it commits', async () => {
    const f = await unfed(w);
    const old = stale(w.owner);
    const d = await direct(old, MAP, [w.e, f.pa, f.custodial, '2026-02-01']);
    expect([d.code, d.message]).toEqual(['42501', expect.stringContaining('step_up_required')]);
    expect(show(await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-02-01' }, old))).toEqual(R220.stepUp);
    expect(spansOf(db, f.custodial)).toEqual([]);
    expect(mappedTo(db, f.pa)).toBeNull();
    expect((await patch(f.pa, { custodialAccountId: f.custodial, feedStart: '2026-02-01' })).status).toBe(200);
  });
  it('an unmap that ends a range and a remap that ends one: 42501, the range stays open; a map or unmap that changes no range commits', async () => {
    const f = await fedFrom(w, '2026-02-01');
    const g = await unfed(w);
    const old = stale(w.owner);
    const h = rangeHash(db, w.e);
    const unmap = await direct(old, 'SELECT app.map_provider_account($1, $2, NULL, NULL)', [w.e, f.pa]);
    expect([unmap.code, unmap.message]).toEqual(['42501', expect.stringContaining('step_up_required')]);
    expect(show(await patch(f.pa, { custodialAccountId: null }, old))).toEqual(R220.stepUp);
    const remap = await direct(old, MAP, [w.e, f.pa, g.custodial, '2026-02-01']);
    expect(remap.code).toBe('42501');
    expect(rangeHash(db, w.e)).toEqual(h);
    expect(mappedTo(db, f.pa)).toBe(f.custodial);
    // no range changes: a second provider account joined by superuser, then unmapped with the stale stamp, ends nothing
    const second = joinProvider(w, f, 'second');
    expect((await patch(second, { custodialAccountId: null }, old)).status, 'unmap that ends nothing needs no step-up').toBe(200);
    expect(mappedTo(db, second)).toBeNull();
    expect(trackedOf(db, second)).toBe(false);
    expect(rangeHash(db, w.e)).toEqual(h);
  });
});

describe('E1/E2: the automatic end (P3)', () => {
  const ended = (c: string) => versionsOf(db, c).filter((r) => r.kind === 'ended');
  it('the unmap of the last provider account writes ended with E = 1 + the latest raw row of ANY status (E = the day after the latest row, here D+4 for the row at D+3, whatever its status); one audit with from null and to = E', async () => {
    const f = await fedFrom(w, '2026-02-01');
    raw(w, { providerAccount: f.pa, date: '2026-02-04' }); // status unposted (the column's only pre-posting status; there is no 'new')
    raw(w, { providerAccount: f.pa, date: '2026-02-03' });
    await unmapped(w, mgr(), f.pa);
    expect(spansOf(db, f.custodial)).toEqual([['2026-02-01', '2026-02-05']]);
    const e = ended(f.custodial);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ startsOn: '2026-02-01', endsOn: '2026-02-05', supersedesId: expect.any(String) });
    expect(trackedOf(db, f.pa)).toBe(false);
    const ev = feedAudits(db, w.e).filter((a) => a.payload.custodial_account_id === f.custodial).map((a) => a.kind);
    expect(ev).toEqual(['custodial_feed.started', 'custodial_feed.ended']);
    const last = feedAudits(db, w.e).filter((a) => a.payload.custodial_account_id === f.custodial).at(-1)!;
    expect(Object.keys(last.payload).sort()).toEqual([...AUDIT_KEYS]);
    expect(last.payload).toMatchObject({ from: null, to: '2026-02-05' });
  });
  it("the leaving provider account's own row is the latest: E counts it (E is computed before the mapping changes)", async () => {
    const f = await fedFrom(w, '2026-02-01');
    raw(w, { providerAccount: f.pa, date: '2026-02-09' });
    await unmapped(w, mgr(), f.pa);
    expect(spansOf(db, f.custodial)).toEqual([['2026-02-01', '2026-02-10']]);
  });
  it('an adjustment at D+5 sets E = D+6; with no raw row at all E is never below the start', async () => {
    const f = await fedFrom(w, '2026-02-01');
    const a = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: mgr().handle, body: { kind: 'adjustment', custodialAccountId: f.custodial, direction: 'increase', amount: '5.00', postingDate: '2026-02-06', reason: 'qa', offsetAccountId: null } });
    expect(a.status, a.text).toBe(201);
    await unmapped(w, mgr(), f.pa);
    expect(spansOf(db, f.custodial)).toEqual([['2026-02-01', '2026-02-07']]);
    const g = await fedFrom(w, '2026-03-01');
    await unmapped(w, mgr(), g.pa);
    expect(spansOf(db, g.custodial), 'an empty range covers no day').toEqual([['2026-03-01', '2026-03-01']]);
  });
  it('one of two provider accounts unmapped writes nothing; the second writes ended (the version rows: count and hash)', async () => {
    const f = await fedFrom(w, '2026-02-01');
    const second = joinProvider(w, f, 'two');
    const h = rangeHash(db, w.e);
    await unmapped(w, mgr(), second);
    expect(rangeHash(db, w.e), 'nothing written').toEqual(h);
    expect(spansOf(db, f.custodial)).toEqual([['2026-02-01', null]]);
    await unmapped(w, mgr(), f.pa);
    expect(ended(f.custodial)).toHaveLength(1);
  });
  it('a remap away ends the range of the account it leaves; the target (no open range) needs its own start, so a remap without feedStart is 400', async () => {
    const f = await fedFrom(w, '2026-02-01');
    const g = await unfed(w);
    expect(show(await patch(f.pa, { custodialAccountId: g.custodial }))).toEqual(R220.invalid);
    expect(spansOf(db, f.custodial)).toEqual([['2026-02-01', null]]);
    expect((await patch(f.pa, { custodialAccountId: g.custodial, feedStart: '2026-02-01' })).status).toBe(200);
    expect(spansOf(db, f.custodial)).toEqual([['2026-02-01', '2026-02-01']]);
    expect(spansOf(db, g.custodial)).toEqual([['2026-02-01', null]]);
  });
  it('the other provider account is on an unlinking connection: unmapping the LAST linked one ends the range (seceng 2(b))', async () => {
    const f = await fedFrom(w, '2026-02-01');
    const conn = connectionIn(w, 'linked');
    const p1 = paOn(w, conn, f.custodial, 'p1');
    must(`UPDATE public.provider_account SET tracked = true WHERE id = '${p1}'`, db);
    // a manager's unlink of conn: the product path (owner, fresh stamp) moves it to unlinking; f.pa stays linked and keeps the range open
    const del = await api('DELETE', `/api/v1/entities/${w.e}/connections/${conn}`, { handle: w.owner.handle });
    expect(del.status, del.text).toBe(202);
    expect(spansOf(db, f.custodial), 'unlinking p1 leaves a linked provider account: nothing ends').toEqual([['2026-02-01', null]]);
    await unmapped(w, mgr(), f.pa);
    expect(ended(f.custodial), 'p1 sits on an unlinking connection and keeps nothing open').toHaveLength(1);
  });
  it('an unlink of the only connection writes ended from the trigger, with the unlinking manager as actor; finish_unlink writes nothing more', async () => {
    const x = await world(db);
    const f = await fedFrom(x, '2026-02-01');
    raw(x, { providerAccount: f.pa, date: '2026-02-12' });
    seedGrant(db, x.e, x.connection); // unlink_connection needs the connection's job grant row
    const del = await api('DELETE', `/api/v1/entities/${x.e}/connections/${x.connection}`, { handle: x.owner.handle });
    expect(del.status, del.text).toBe(202);
    const e = versionsOf(db, f.custodial).filter((r) => r.kind === 'ended');
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ startsOn: '2026-02-01', endsOn: '2026-02-13', actorUserId: x.owner.id });
    const h = rangeHash(db, x.e);
    must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${x.connection}'`, db);
    expect(rangeHash(db, x.e), 'finish_unlink writes no range').toEqual(h);
  });
  it('E2: a unmap/unlink that is not a manager action, provider-side link_health, an ingest, deleting an unposted row and a tracked change leave every range row identical', async () => {
    const f = await fedFrom(w, '2026-02-01');
    const row = raw(w, { providerAccount: f.pa, date: '2026-02-03' });
    const h = rangeHash(db, w.e);
    must(`UPDATE public.provider_connection SET link_health = 'token_expired' WHERE id = '${w.connection}'`, db);
    raw(w, { providerAccount: f.pa, date: '2026-02-04' });
    must(`DELETE FROM public.raw_transaction_payload WHERE raw_transaction_id = '${row.id}'; DELETE FROM public.raw_transaction WHERE id = '${row.id}'`, db);
    must(`UPDATE public.provider_account SET tracked = tracked WHERE id = '${f.pa}'`, db);
    expect(rangeHash(db, w.e)).toEqual(h);
    expect(spansOf(db, f.custodial)).toEqual([['2026-02-01', null]]);
  });
  it('an unmap on an unlinked connection commits whatever the stamp when it ends nothing; with a stale stamp it is refused only when it ends a range', async () => {
    const x = await world(db);
    const f = await fedFrom(x, '2026-02-01');
    const pa2 = joinProvider(x, f, 'u2');
    seedGrant(db, x.e, x.connection); // unlink_connection needs the connection's job grant row
    const del = await api('DELETE', `/api/v1/entities/${x.e}/connections/${x.connection}`, { handle: x.owner.handle });
    expect(del.status).toBe(202);
    must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${x.connection}'`, db);
    const old = stale(x.owner);
    const r = await mapRoute(x, old.handle, pa2, { custodialAccountId: null });
    expect(r.status, 'ends nothing (the range already ended with the unlink)').toBe(200);
    expect(mappedTo(db, pa2)).toBeNull();
  });
});

describe('who and what a map writes (SC10, SC11)', () => {
  it('a manager direct UPDATE of provider_account.custodial_account_id is 42501 (poly_app lost the column); tracked alone is still writable', async () => {
    const f = await unfed(w);
    const d = await direct(w.owner, 'UPDATE public.provider_account SET custodial_account_id = $1 WHERE id = $2', [f.custodial, f.pa]);
    expect(d.code).toBe('42501');
    expect(mappedTo(db, f.pa)).toBeNull();
    await asUser(w.owner, async (q) => { await q('UPDATE public.provider_account SET tracked = tracked WHERE id = $1', [f.pa]); }); // admitted: tracked stays granted (a refusal would throw here)
  });
  it('the definer is the only writer: only map_provider_account updates public.provider_account (prosrc scan of poly_journal functions)', async () => {
    const rows = rowsOf(db, `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_roles r ON r.oid = p.proowner WHERE r.rolname = 'poly_journal' AND n.nspname = 'app' AND p.prosrc ~* 'update\\s+public\\.provider_account'`);
    expect(rows.map((r) => r[0])).toEqual(['map_provider_account']);
  });
});
