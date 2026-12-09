// POLY-194f: GET /api/v1/entities/{id}/connections. ruling.md e4b0cf99 §4, §7 T13; A2 N11 (providers empty in production, canLink unchanged);
// conditions @ 7cd4732c N5, N6. Key sets are the ruling's fixed shape; the provider list is read from the registry. Titles end [red if: <wrong build>].
// Red today: the route has no GET.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, harness, type WebApi, type World } from './helpers/connections';
import { must } from './helpers/sql';
import { seedAccount, seedBatch, seedRaw } from './helpers/import';
import { refusal, refused } from './helpers/web-api';
import { LINKABLE_PROVIDERS } from '../../packages/import/src/adapters.ts';

const H = harness();
beforeAll(async () => { await H.init(); });
afterAll(async () => { await H.close(); });
const NF = refused(404, 'not_found');
const TOP = ['canLink', 'canMap', 'connections', 'providers'];
const CONN = ['accounts', 'canUnlink', 'forReview', 'id', 'lastBatch', 'linkHealth', 'linkedAt', 'linkedByMe', 'provider', 'providerName', 'running', 'sourceType', 'state', 'unlinkedAt'];
const ACCT = ['custodialAccountId', 'id', 'name', 'numberMask', 'tracked'];
const BATCH = ['duplicate', 'finishedAt', 'inserted', 'startedAt', 'status'];
const FORBIDDEN = ['linkedByUserId', 'linked_by_user_id', 'enc', 'ciphertext', 'keyId', 'key_id', 'algVersion', 'alg_version', 'createdXid', 'created_xid', 'grantHash', 'grant_hash', 'requestedByUserId'];
const keysDeep = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); keysDeep(x, out); }
  return out;
};
const list = (w: WebApi, who: { handle: string }, e: string) => w.api('GET', base(e), { handle: who.handle });
const linkAs = async (w: WebApi, who: { handle: string }, t: World, provider = 'fake') => {
  const r = await w.api('POST', base(t.e), { handle: who.handle, body: { provider } });
  expect(r.status, r.text).toBe(201);
  return r.body.connection.id as string;
};

describe('T13: the list', () => {
  it('a viewer: 200, every field of the ruled shape, canLink and canUnlink false, no key of the secret set at any depth [red if: a field is missing or extra, or a sealed or linker value leaks]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const r = await list(w, t.viewer, t.e);
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(r.body).sort()).toEqual(TOP);
    expect(r.body.canLink).toBe(false);
    expect(r.body.canMap).toBe(false);
    expect(r.body.providers).toEqual(LINKABLE_PROVIDERS);
    expect(r.body.connections).toHaveLength(1);
    const x = r.body.connections[0];
    expect(Object.keys(x).sort()).toEqual(CONN);
    expect(x).toMatchObject({ id: c, provider: 'fake', state: 'linked', canUnlink: false, linkedByMe: false, running: false, forReview: 0, unlinkedAt: null });
    expect(x.accounts.length, 'positive control: accounts are listed').toBeGreaterThan(0);
    for (const a of x.accounts) expect(Object.keys(a).sort()).toEqual(ACCT);
    const keys = keysDeep(r.body);
    for (const k of FORBIDDEN) expect(keys, k).not.toContain(k);
    expect(r.text).not.toMatch(/grant_hash|ciphertext|key_id|alg_version|created_xid/);
  });
  it('as a manager: canLink true, canUnlink and linkedByMe true only on their own link; the owner sees canUnlink true on both [red if: canUnlink ignores who linked, or the user id is returned]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const mine = await linkAs(w, t.manager, t);
    const theirs = await linkAs(w, t.manager2, t);
    const m = await list(w, t.manager, t.e);
    expect(m.body.canLink).toBe(true);
    expect(m.body.canMap).toBe(true);
    const by = (body: any, id: string) => body.connections.find((c: any) => c.id === id);
    expect(by(m.body, mine)).toMatchObject({ canUnlink: true, linkedByMe: true });
    expect(by(m.body, theirs)).toMatchObject({ canUnlink: false, linkedByMe: false });
    const o = await list(w, t.owner, t.e);
    expect(by(o.body, mine)).toMatchObject({ canUnlink: true, linkedByMe: false });
    expect(by(o.body, theirs)).toMatchObject({ canUnlink: true, linkedByMe: false });
    expect(JSON.stringify(o.body)).not.toContain(t.manager.id);
  });
  it('N11: in production providers is empty and canLink keeps the caller\'s role; in staging it lists the registry [red if: production lists fakes, or canLink changes with the mode]', async () => {
    const wp = await H.web('production');
    const tp = await H.world(wp);
    const p = await list(wp, tp.manager, tp.e);
    expect(p.status, p.text).toBe(200);
    expect(p.body.providers).toEqual([]);
    expect(p.body.canLink).toBe(true);
    expect((await list(wp, tp.viewer, tp.e)).body.canLink).toBe(false);
    const ws = await H.web('staging');
    const ts = await H.world(ws);
    expect((await list(ws, ts.manager, ts.e)).body.providers).toEqual(LINKABLE_PROVIDERS);
  });
  it('a pending and a finished unlink show as unlinking and unlinked with canUnlink false, and the rows still count for review; running and lastBatch follow the batches [red if: state, forReview or the batch summary are not read]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const acct = must(`SELECT id FROM public.provider_account WHERE connection_id = '${c}' LIMIT 1`, H.db).rows[0]![0]!;
    const done = seedBatch(H.db, t.e, c, 'done');
    seedRaw(H.db, t.e, c, done, acct, 1);
    seedRaw(H.db, t.e, c, done, acct, 2);
    seedBatch(H.db, t.e, c, 'running');
    let x = (await list(w, t.viewer, t.e)).body.connections[0];
    expect(x).toMatchObject({ forReview: 2, running: true });
    expect(Object.keys(x.lastBatch).sort()).toEqual(BATCH);
    const del = await w.api('DELETE', `${base(t.e)}/${c}`, { handle: t.owner.handle });
    expect(del.status, del.text).toBe(202);
    x = (await list(w, t.owner, t.e)).body.connections[0];
    expect(x).toMatchObject({ state: 'unlinking', canUnlink: false, forReview: 2 });
    must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${c}'`, H.db);
    x = (await list(w, t.owner, t.e)).body.connections[0];
    expect(x).toMatchObject({ state: 'unlinked', canUnlink: false, forReview: 2 });
    expect(x.unlinkedAt).not.toBeNull();
    expect(x.accounts.length).toBeGreaterThan(0);
  });
  it('an outsider, an unknown entity and a non-uuid id: 404 not_found, one body; signed out is refused before any of it [red if: the answer tells members from strangers]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const zero = '00000000-0000-4000-8000-000000000000';
    const a = await list(w, t.outsider, t.e);
    expect(refusal(a)).toEqual(NF);
    expect(refusal(await list(w, t.owner, zero))).toEqual(NF);
    expect(refusal(await list(w, t.owner, 'not-a-uuid'))).toEqual(NF);
    expect((await w.api('GET', base(t.e))).status, 'signed out').toBe(401);
  });
});
