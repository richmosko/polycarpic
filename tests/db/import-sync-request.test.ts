// POLY-204: POST /api/v1/entities/{id}/connections/{cid}/sync (Sync now) and the GET list's sync fields, on a real database through the real hooks.
// Source: process/cairn/reviews/POLY-204/ruling.md @ a7ce38417 §2 R1–R3, §3 (app.request_sync, routes, page data, grant G5); the lead's decisions 3–4.
// Order: limit, then standing, then body. Refusals assert status and exact body. Allowance for the fake family: 24 a day, 600 s gap.
// Titles end [red if: <wrong build>]. Red today: the route, app.request_sync and the page fields do not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, harness, type WebApi, type World } from './helpers/connections';
import { sessionWithHandle } from './helpers/handle';
import { expectRefusal, lockOnly, rowsAs, tryAs } from './helpers/locked';
import { must } from './helpers/sql';
import { refusal, refused } from './helpers/web-api';

const H = harness();
beforeAll(async () => { await H.init(); });
afterAll(async () => { await H.close(); });
const NF = refused(404, 'not_found');
const ZERO = '00000000-0000-4000-8000-000000000000';
const GAP = 600;
const sync = (w: WebApi, handle: string, e: string, c: string) => w.api('POST', `${base(e)}/${c}/sync`, { handle });
const one = (sql: string) => must(sql, H.db).rows[0]?.[0] ?? null;
const linkAs = async (w: WebApi, who: { handle: string }, t: World, provider = 'fake') => {
  const r = await w.api('POST', base(t.e), { handle: who.handle, body: { provider } });
  expect(r.status, r.text).toBe(201);
  return r.body.connection.id as string;
};
const requests = (c: string) => must(`SELECT kind, requested_by_user_id::text, requested_at, done_at FROM app.connection_request WHERE connection_id = '${c}' AND kind = 'sync'`, H.db).rows;
/** Superuser: a batch of `c` that started `secsAgo` seconds ago (status done unless named). */
const batch = (t: World, c: string, secsAgo: number, status = 'done') =>
  must(`INSERT INTO public.import_batch (entity_id, connection_id, status, started_at, finished_at, range_from, range_to)
    VALUES ('${t.e}', '${c}', '${status}', now() - make_interval(secs => ${secsAgo}), now() - make_interval(secs => ${secsAgo}), DATE '2026-01-01', DATE '2026-01-31')`, H.db);
const isoAt = (sql: string) => new Date(one(sql)!).toISOString();
const listed = async (w: WebApi, handle: string, t: World, c: string) => {
  const r = await w.api('GET', base(t.e), { handle });
  expect(r.status, r.text).toBe(200);
  return r.body.connections.find((x: any) => x.id === c);
};

describe('Sync now: who may ask (R2)', () => {
  it('a manager who did not link it: 202 { id, state: "queued", requestedAt }, no-store, one open sync row requested by them  [red if: the status, the body or the row differ]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager2, t);
    const r = await sync(w, t.manager.handle, t.e, c);
    expect(r.status, r.text).toBe(202);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(r.body).sort()).toEqual(['id', 'requestedAt', 'state']);
    expect(r.body).toMatchObject({ id: c, state: 'queued' });
    const rows = requests(c);
    expect(rows).toHaveLength(1);
    expect(rows[0]![0]).toBe('sync');
    expect(rows[0]![1]).toBe(t.manager.id);
    expect(rows[0]![3], 'done_at stays NULL for sync (R1)').toBeNull();
    expect(new Date(r.body.requestedAt).toISOString()).toBe(new Date(rows[0]![2]!).toISOString());
  });

  it('an owner on a manager\'s link: 202  [red if: an own-link rule is applied to Sync now]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect((await sync(w, t.owner.handle, t.e, c)).status).toBe(202);
  });

  it('no second-step check (lead 4): a manager on a session with no step-up gets 202  [red if: the route or the definer asks for step_up_required]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const r = await sync(w, sessionWithHandle(H.db, t.manager.id).handle, t.e, c);
    expect(r.status, r.text).toBe(202);
  });

  it('a viewer, an outsider, a locked seat, an unknown id, a non-uuid id, a non-uuid entity, an unlinking and an unlinked connection all answer 404 not_found with one body, and write nothing  [red if: any cause answers differently, or a row is written]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const leaving = await linkAs(w, t.manager, t);
    must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${leaving}'`, H.db);
    const gone = await linkAs(w, t.manager, t);
    must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${gone}'`, H.db);
    must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${gone}'`, H.db);
    const locked = await w.signedIn(H.db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${t.e}', '${locked.id}', 'manager')`, H.db);
    lockOnly(H.db, locked.id);
    const answers = [
      await sync(w, t.viewer.handle, t.e, c),
      await sync(w, t.outsider.handle, t.e, c),
      await sync(w, locked.handle, t.e, c),
      await sync(w, t.owner.handle, t.e, ZERO),
      await sync(w, t.owner.handle, t.e, 'not-a-uuid'),
      await sync(w, t.owner.handle, 'not-a-uuid', c),
      await sync(w, t.owner.handle, t.e, leaving),
      await sync(w, t.owner.handle, t.e, gone),
    ];
    answers.forEach((a, i) => expect(refusal(a), `cause ${i}`).toEqual(NF));
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    expect(one(`SELECT count(*) FROM app.connection_request WHERE entity_id = '${t.e}' AND kind = 'sync'`)).toBe('0');
    expect((await sync(w, t.manager.handle, t.e, c)).status, 'positive control: the same connection admits a manager').toBe(202);
  });

  it('a connection whose link_health is not ok: 409 link_unhealthy, no row  [red if: an unhealthy link is queued, or answered 404]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    must(`UPDATE public.provider_connection SET link_health = 'token_expired' WHERE id = '${c}'`, H.db);
    expect(refusal(await sync(w, t.manager.handle, t.e, c))).toEqual(refused(409, 'link_unhealthy'));
    expect(requests(c)).toEqual([]);
  });
});

describe('Sync now: one request per connection (R1)', () => {
  it('a second Sync now while the first is pending: 202 with the same requestedAt, no write  [red if: the repeat re-stamps, adds a row or fails on the open key]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const first = await sync(w, t.manager.handle, t.e, c);
    const before = JSON.stringify(requests(c));
    const second = await sync(w, t.owner.handle, t.e, c);
    expect(second.status, second.text).toBe(202);
    expect(second.body).toEqual(first.body);
    expect(JSON.stringify(requests(c)), 'the pending row is untouched, requester included').toBe(before);
  });

  it('a request answered by a batch (started_at >= requested_at, done or failed) is re-stamped by the next Sync now: one row, new time, new requester, done_at NULL  [red if: a second row, or the satisfied row is read as pending]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect((await sync(w, t.manager.handle, t.e, c)).status).toBe(202);
    must(`UPDATE app.connection_request SET requested_at = now() - interval '30 minutes' WHERE connection_id = '${c}' AND kind = 'sync'`, H.db);
    batch(t, c, 20 * 60, 'failed'); // a failed batch answers it (it spent a call), outside the 600 s gap
    const r = await sync(w, t.owner.handle, t.e, c);
    expect(r.status, r.text).toBe(202);
    const rows = requests(c);
    expect(rows).toHaveLength(1);
    expect(rows[0]![1]).toBe(t.owner.id);
    expect(rows[0]![3]).toBeNull();
    expect(Date.now() - new Date(rows[0]![2]!).getTime(), 're-stamped to now').toBeLessThan(60_000);
  });
});

describe('Sync now: the provider allowance (R3)', () => {
  it('a batch 5 min ago: 429 { code: "provider_limit", retryAt } with retryAt = that start + 600 s, no row  [red if: the gap is not checked, or the answer is too_many or has no time]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    batch(t, c, 300);
    const r = await sync(w, t.manager.handle, t.e, c);
    expect(r.status, r.text).toBe(429);
    expect(Object.keys(r.body).sort()).toEqual(['code', 'retryAt']);
    expect(r.body.code).toBe('provider_limit');
    expect(r.body.retryAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    expect(new Date(r.body.retryAt).toISOString()).toBe(isoAt(`SELECT max(started_at) + make_interval(secs => ${GAP}) FROM public.import_batch WHERE connection_id = '${c}'`));
    expect(requests(c)).toEqual([]);
  });

  it('a batch 600 s ago is outside the gap: 202  [red if: the boundary is off by one way]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    batch(t, c, GAP + 2);
    expect((await sync(w, t.manager.handle, t.e, c)).status).toBe(202);
  });

  it('24 batches in the last 24 h, the latest 1 h ago: 429 provider_limit, retryAt = the 24th latest start + 24 h; failed and scheduled batches count  [red if: only done or only asked runs are counted]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    for (let i = 0; i < 24; i++) batch(t, c, 3600 + i * 2400, i % 3 === 0 ? 'failed' : 'done'); // 1 h … ~16.3 h ago
    const r = await sync(w, t.manager.handle, t.e, c);
    expect(r.status, r.text).toBe(429);
    expect(r.body.code).toBe('provider_limit');
    expect(new Date(r.body.retryAt).toISOString()).toBe(isoAt(`SELECT started_at + interval '24 hours' FROM public.import_batch WHERE connection_id = '${c}' ORDER BY started_at DESC OFFSET 23 LIMIT 1`));
  });

  it('23 batches in the last 24 h and a 24th 25 h ago: 202  [red if: the window is wider than 24 h]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    for (let i = 0; i < 23; i++) batch(t, c, 3600 + i * 2400);
    batch(t, c, 25 * 3600);
    expect((await sync(w, t.manager.handle, t.e, c)).status).toBe(202);
  });

  it('the allowance is per connection: a spent connection does not refuse its sibling on the same entity  [red if: the count is per entity]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const spent = await linkAs(w, t.manager, t);
    const other = await linkAs(w, t.manager, t);
    batch(t, spent, 60);
    expect(refusal(await sync(w, t.manager.handle, t.e, spent)).status).toBe(429);
    expect((await sync(w, t.manager.handle, t.e, other)).status).toBe(202);
  });
});

describe('Sync now: the route limit comes first', () => {
  it('ten requests in a minute are answered, the eleventh is 429 too_many, also for a viewer (limit before standing)  [red if: no limit, or standing is checked first]', async () => {
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((r) => setTimeout(r, left + 200));
    const w = await H.web();
    const t = await H.world(w);
    for (let i = 0; i < 10; i++) expect((await sync(w, t.viewer.handle, t.e, ZERO)).status, `request ${i + 1}`).toBe(404);
    expect(refusal(await sync(w, t.viewer.handle, t.e, ZERO))).toEqual(refused(429, 'too_many'));
  });
});

describe('the list carries the sync fields (ruling §3 page data)', () => {
  it('a manager on a linked, healthy connection: canSync true, syncRequestedAt null, syncFreeAt null; `running` is gone  [red if: a field is missing, or running stays]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const v = await listed(w, t.manager.handle, t, c);
    expect(v).toMatchObject({ canSync: true, syncRequestedAt: null, syncFreeAt: null });
    expect(v).not.toHaveProperty('running');
  });

  it('a viewer: canSync false; an unhealthy link: canSync false for the owner  [red if: canSync ignores the role or the health]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect((await listed(w, t.viewer.handle, t, c)).canSync).toBe(false);
    must(`UPDATE public.provider_connection SET link_health = 'token_expired' WHERE id = '${c}'`, H.db);
    expect((await listed(w, t.owner.handle, t, c)).canSync).toBe(false);
  });

  it('a pending request shows its requestedAt to every member, the viewer included; once a batch answers it, null  [red if: a satisfied row still reads as pending]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const r = await sync(w, t.manager.handle, t.e, c);
    for (const who of [t.manager, t.viewer]) expect(new Date((await listed(w, who.handle, t, c)).syncRequestedAt).toISOString()).toBe(new Date(r.body.requestedAt).toISOString());
    must(`INSERT INTO public.import_batch (entity_id, connection_id, status, started_at, range_from, range_to) VALUES ('${t.e}', '${c}', 'done', now(), DATE '2026-01-01', DATE '2026-01-31')`, H.db);
    expect((await listed(w, t.manager.handle, t, c)).syncRequestedAt).toBeNull();
  });

  it('a pending request on a connection that left linked is not shown (inert, R2)  [red if: the page shows Syncing on an unlinking card]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect((await sync(w, t.manager.handle, t.e, c)).status).toBe(202);
    must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${c}'`, H.db);
    expect((await listed(w, t.owner.handle, t, c)).syncRequestedAt).toBeNull();
  });

  it('syncFreeAt after a batch 5 min ago equals the 429\'s retryAt  [red if: the page and the definer compute the time differently]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    batch(t, c, 300);
    const refusedNow = await sync(w, t.manager.handle, t.e, c);
    expect(refusedNow.status).toBe(429);
    expect(new Date((await listed(w, t.manager.handle, t, c)).syncFreeAt).toISOString()).toBe(new Date(refusedNow.body.retryAt).toISOString());
  });
});

describe('G5: poly_app reads the request channel without the requester', () => {
  it('as a manager\'s session: requested_at is readable, requested_by_user_id is 42501 "permission denied for table connection_request"  [red if: the grant names the requester column, or no read]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect((await sync(w, t.manager.handle, t.e, c)).status).toBe(202);
    const ok = await rowsAs(H.db, t.viewer.id, `SELECT requested_at FROM app.connection_request WHERE connection_id = $1 AND kind = 'sync'`, [c]);
    expect(ok, 'the viewer sees the pending row (policy has_role viewer)').toHaveLength(1);
    const outsider = await rowsAs(H.db, t.outsider.id, `SELECT requested_at FROM app.connection_request WHERE connection_id = $1`, [c]);
    expect(outsider, 'an outsider sees none').toHaveLength(0);
    await expectRefusal(tryAs(H.db, t.manager.id, `SELECT requested_by_user_id FROM app.connection_request WHERE connection_id = $1`, [c]), { code: '42501', message: 'permission denied for table connection_request' });
  });
});
