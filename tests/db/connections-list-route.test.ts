// POLY-194f: GET /api/v1/entities/{id}/connections. ruling.md e4b0cf99 §4, §7 T13; A2 N11 (providers empty in production, canLink unchanged);
// conditions @ 7cd4732c N5, N6. Key sets are the ruling's fixed shape; the provider list is read from the registry. Titles end [red if: <wrong build>].
// Red today: the route has no GET.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, harness, type WebApi, type World } from './helpers/connections';
import { must } from './helpers/sql';
import { publishKeys } from './helpers/credential-keys';
import { seedAccount, seedBatch, seedRaw } from './helpers/import';
import { refusal, refused } from './helpers/web-api';
import { LINKABLE_PROVIDERS } from '../../packages/import/src/adapters.ts';

const H = harness();
beforeAll(async () => { await H.init(); });
afterAll(async () => { await H.close(); });
const NF = refused(404, 'not_found');
const TOP = ['canLink', 'canMap', 'canSchedule', 'connections', 'importSchedule', 'linkOn', 'providers']; // POLY-205 §6.3 adds linkOn; POLY-204 adds canSchedule and importSchedule
// POLY-204 ruling §3: `running` is gone (never true); canAskAgain, canSync, syncFreeAt and syncRequestedAt are added.
const CONN = ['accounts', 'canAskAgain', 'canSync', 'canUnlink', 'forReview', 'historyDays', 'id', 'lastBatch', 'lastSyncedAt', 'linkHealth', 'linkedAt', 'linkedByMe', 'provider', 'providerName', 'sourceType', 'state', 'syncFreeAt', 'syncRequestedAt', 'unlinkedAt'];
const ACCT = ['accountType', 'custodialAccountId', 'historyFrom', 'id', 'institutionName', 'lastRow', 'name', 'numberMask', 'tracked']; // POLY-253 adds accountType, historyFrom, institutionName and the connection's historyDays
const BATCH = ['duplicate', 'failureCode', 'failureRows', 'finishedAt', 'inserted', 'startedAt', 'status']; // POLY-196f: a failed batch's reason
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
    expect(x).toMatchObject({ id: c, provider: 'fake', state: 'linked', canUnlink: false, linkedByMe: false, syncRequestedAt: null, syncFreeAt: null, canAskAgain: false, forReview: 0, unlinkedAt: null, lastSyncedAt: null });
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
  it('a pending and a finished unlink show as unlinking and unlinked with canUnlink false, and the rows still count for review; lastBatch follows the batches [red if: state, forReview or the batch summary are not read]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const acct = must(`SELECT id FROM public.provider_account WHERE connection_id = '${c}' LIMIT 1`, H.db).rows[0]![0]!;
    const done = seedBatch(H.db, t.e, c, 'done');
    seedRaw(H.db, t.e, c, done, acct, 1);
    seedRaw(H.db, t.e, c, done, acct, 2);
    seedBatch(H.db, t.e, c, 'running');
    let x = (await list(w, t.viewer, t.e)).body.connections[0];
    expect(x).toMatchObject({ forReview: 2 });
    expect(x).not.toHaveProperty('running');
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

// POLY-205 §6.3, §9, KP17: `linkOn` is one boolean on every answer the GET gives, for every role: true only when the file's key is the worker's published, unretired key.
// The reason is never in the answer. A non-member still gets 404 and no linkOn. A flagged connection shows the §9 link_health value.
describe('POLY-205: linkOn and key_unavailable', () => {
  const states: [string, (w0: typeof H) => Promise<void>, string | null | undefined, boolean][] = [
    ['ok', async () => {}, undefined, true],
    ['unset', async () => {}, null, false],
    ['none', async () => {}, 'none\n', false],
    ['unpublished', async () => {}, `k7 ${'A'.repeat(42)}Q\n`, false],
    ['mismatch', async () => {}, `k1 ${Buffer.alloc(32, 5).toString('base64url')}\n`, false],
    ['retired', async () => { await publishKeys(H.db, [], []); }, undefined, false],
  ];
  it.each(states)('%s: linkOn is %s for the owner, a manager and a viewer alike, the body has no reason [red if: linkOn is missing, role-dependent, or true on a bad key]', async (name, prep, line, want) => {
    const w0 = await H.web();
    const t = await H.world(w0);
    try {
      await prep(H);
      const w = await H.web('development', { line });
      for (const who of [t.owner, t.manager, t.viewer] as const) {
        const r = await list(w, who, t.e);
        expect(r.status, r.text).toBe(200);
        expect(r.body.linkOn, `${name}: ${who === t.owner ? 'owner' : who === t.manager ? 'manager' : 'viewer'}`).toBe(want);
        expect(typeof r.body.linkOn).toBe('boolean');
        expect(r.text).not.toMatch(/unpublished|mismatch|retired|unset|key_state|"state":"/);
      }
    } finally { await H.republish(); }
  });
  it('a non-member still gets 404 not_found and no linkOn, with the key on or off [red if: linkOn reaches a caller the GET refuses]', async () => {
    for (const line of [undefined, null] as const) {
      const w = await H.web('development', { line });
      const t = await H.world(w);
      const r = await list(w, t.outsider, t.e);
      expect(refusal(r)).toEqual(NF);
      expect(r.text).not.toContain('linkOn');
    }
  });
  it('with the key off the owner still sees connections, accounts and canMap (only linking is off), and linkOn follows a publish without a restart [red if: linkOn hides the list, or is cached]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    await publishKeys(H.db, [], []);
    try {
      const r = await list(w, t.owner, t.e);
      expect(r.body.linkOn).toBe(false);
      expect(r.body.connections.map((x: any) => x.id)).toEqual([c]);
      expect(r.body.canMap).toBe(true);
    } finally { await H.republish(); }
    expect((await list(w, t.owner, t.e)).body.linkOn, 'no restart').toBe(true);
  });
  it('a connection the publish flagged answers linkHealth key_unavailable; the same connection shows ok again once the key returns [red if: the value is not carried, or a replace is restored]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const c = await linkAs(w, t.manager, t);
    const grantKey = must(`SELECT key_id FROM app.job_grant WHERE connection_id = '${c}'`, H.db).rows[0]![0]!;
    expect(grantKey).toBe('k1');
    await publishKeys(H.db, [], []);
    try {
      expect((await list(w, t.owner, t.e)).body.connections[0].linkHealth).toBe('key_unavailable');
    } finally { await H.republish(); }
    expect((await list(w, t.owner, t.e)).body.connections[0].linkHealth, 'un-retired with the same bytes').toBe('ok');
  });
});
