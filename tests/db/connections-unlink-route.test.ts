// POLY-194f: DELETE /api/v1/entities/{id}/connections/{cid}. ruling.md e4b0cf99 §4, §7 T14; conditions @ 7cd4732c N2, N3, N6, N31.
// Order: limit, then definer (step-up first inside it). Every refusal asserts status and body; the six 404 causes answer one body. Titles end [red if: <wrong build>].
// Red today: the route does not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, harness, type WebApi, type World } from './helpers/connections';
import { must } from './helpers/sql';
import { sessionWithHandle } from './helpers/handle';
import { refusal, refused } from './helpers/web-api';

const H = harness();
beforeAll(async () => { await H.init(); });
afterAll(async () => { await H.close(); });
const NF = refused(404, 'not_found');
const ZERO = '00000000-0000-4000-8000-000000000000';
const del = (w: WebApi, handle: string, e: string, c: string) => w.api('DELETE', `${base(e)}/${c}`, { handle });
const stale = (userId: string) => sessionWithHandle(H.db, userId).handle; // a live session with no step-up
const linkAs = async (w: WebApi, who: { handle: string }, t: World) => {
  const r = await w.api('POST', base(t.e), { handle: who.handle, body: { provider: 'fake' } });
  expect(r.status, r.text).toBe(201);
  return r.body.connection.id as string;
};
const state = (c: string) => must(`SELECT state FROM public.provider_connection WHERE id = '${c}'`, H.db).rows[0]![0]!;

describe('T14: the unlink route', () => {
  it('an owner with a fresh step-up: 202 {id, state: "unlinking"}, no-store, the row is unlinking [red if: the status, the body or the effect differ]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const r = await del(w, t.owner.handle, t.e, c);
    expect(r.status, r.text).toBe(202);
    expect(r.body).toEqual({ id: c, state: 'unlinking' });
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(state(c)).toBe('unlinking');
  });
  it('a manager on their own link: 202, on another manager\'s: 404 not_found, and the row is untouched [red if: the own-link rule is missing]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const mine = await linkAs(w, t.manager, t);
    const theirs = await linkAs(w, t.manager2, t);
    expect(refusal(await del(w, t.manager.handle, t.e, theirs))).toEqual(NF);
    expect(state(theirs)).toBe('linked');
    expect((await del(w, t.manager.handle, t.e, mine)).status).toBe(202);
  });
  it('a stale step-up: 403 step_up_required for a real connection, an unknown one and a non-uuid, before any 404; the row stays linked [red if: step-up is checked after the lookup]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const h = stale(t.owner.id);
    const want = refused(403, 'step_up_required');
    expect(refusal(await del(w, h, t.e, c))).toEqual(want);
    expect(refusal(await del(w, h, t.e, ZERO))).toEqual(want);
    expect(refusal(await del(w, h, t.e, 'not-a-uuid'))).toEqual(want);
    expect(state(c)).toBe('linked');
  });
  it('N3: a viewer, an outsider, an unknown id, a non-uuid id, a non-uuid entity and an unlinked connection all answer 404 not_found with one body, and change nothing [red if: any cause answers differently]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const gone = await linkAs(w, t.manager, t);
    must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${gone}'`, H.db);
    must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${gone}'`, H.db);
    const answers = [
      await del(w, t.viewer.handle, t.e, c),
      await del(w, t.outsider.handle, t.e, c),
      await del(w, t.owner.handle, t.e, ZERO),
      await del(w, t.owner.handle, t.e, 'not-a-uuid'),
      await del(w, t.owner.handle, 'not-a-uuid', c),
      await del(w, t.owner.handle, t.e, gone),
    ];
    for (const a of answers) expect(refusal(a)).toEqual(NF);
    expect(new Set(answers.map((a) => a.text)).size, 'byte-identical bodies').toBe(1);
    expect(state(c)).toBe('linked');
  });
  it('a second DELETE on an unlinking connection answers 202 again (the re-stamp) [red if: the repeat is refused]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect((await del(w, t.manager.handle, t.e, c)).status).toBe(202);
    expect((await del(w, t.owner.handle, t.e, c)).status).toBe(202);
    expect(must(`SELECT count(*) FROM app.connection_request WHERE connection_id = '${c}'`, H.db).rows[0]![0]).toBe('1');
  });
  it('N31: ten requests in a minute are answered, the eleventh is 429 too_many, even from a session with no step-up (the limit comes first) [red if: no limit, or step-up is checked before it]', async () => {
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((r) => setTimeout(r, left + 200));
    const w = await H.web();
    const t = await H.world(w);
    for (let i = 0; i < 10; i++) expect((await del(w, t.owner.handle, t.e, ZERO)).status, `request ${i + 1}`).toBe(404);
    expect(refusal(await del(w, stale(t.owner.id), t.e, ZERO))).toEqual(refused(429, 'too_many'));
  });
});

// POLY-204 scope 5 (ruling.md @ a7ce38417 §3 page data; lead decision 6): Retry unlink. The list's canAskAgain is true when the connection is
// unlinking, its revoke request is at least ASK_AGAIN_AFTER_MS (120 s) old, and the caller may unlink it (an owner, or the manager who linked it).
// The retry is the same DELETE, with unlink's second-step check. Red today: canAskAgain does not exist.
describe('POLY-204: Retry unlink on a stuck connection', () => {
  const ageRequest = (c: string, secs: number) => must(`UPDATE app.connection_request SET requested_at = now() - make_interval(secs => ${secs}) WHERE connection_id = '${c}' AND kind = 'revoke' AND done_at IS NULL`, H.db);
  const askAgain = async (w: WebApi, who: { handle: string }, e: string, c: string) => {
    const r = await w.api('GET', base(e), { handle: who.handle });
    expect(r.status, r.text).toBe(200);
    return r.body.connections.find((x: any) => x.id === c)?.canAskAgain;
  };
  it('owner and the linking manager: true at 121 s, false at 60 s; another manager and a viewer: false  [red if: the age or the who-rule is missing]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect((await del(w, t.manager.handle, t.e, c)).status).toBe(202);
    ageRequest(c, 60);
    expect(await askAgain(w, t.owner, t.e, c), 'inside the window').toBe(false);
    ageRequest(c, 121);
    expect([await askAgain(w, t.owner, t.e, c), await askAgain(w, t.manager, t.e, c), await askAgain(w, t.manager2, t.e, c), await askAgain(w, t.viewer, t.e, c)]).toEqual([true, true, false, false]);
  });
  it('SC11: a manager who did not link it gets 404 on the retry; the row keeps its requester  [red if: the retry widens the who-rule]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect((await del(w, t.manager.handle, t.e, c)).status).toBe(202);
    ageRequest(c, 300);
    expect(refusal(await del(w, t.manager2.handle, t.e, c))).toEqual(NF);
    expect(must(`SELECT requested_by_user_id::text FROM app.connection_request WHERE connection_id = '${c}' AND kind = 'revoke' AND done_at IS NULL`, H.db).rows).toEqual([[t.manager.id]]);
  });
  it('a linked connection never offers it  [red if: canAskAgain ignores the state]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect(await askAgain(w, t.owner, t.e, c)).toBe(false);
  });
  it('the retry: the requester lost the role; the owner with a stale step-up is 403 step_up_required, with a fresh one 202 and the request re-stamped to the owner; canAskAgain is false again  [red if: the retry skips the second step, or does not re-stamp]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    expect((await del(w, t.manager.handle, t.e, c)).status).toBe(202);
    must(`DELETE FROM public.membership WHERE entity_id = '${t.e}' AND user_id = '${t.manager.id}'`, H.db);
    ageRequest(c, 300);
    expect(await askAgain(w, t.owner, t.e, c)).toBe(true);
    expect(refusal(await del(w, stale(t.owner.id), t.e, c))).toEqual(refused(403, 'step_up_required'));
    expect((await del(w, t.owner.handle, t.e, c)).status).toBe(202);
    expect(must(`SELECT requested_by_user_id::text, now() - requested_at < interval '1 minute' FROM app.connection_request WHERE connection_id = '${c}' AND kind = 'revoke' AND done_at IS NULL`, H.db).rows).toEqual([[t.owner.id, 't']]);
    expect(await askAgain(w, t.owner, t.e, c)).toBe(false);
  });
});
