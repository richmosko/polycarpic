// POLY-194f: linking a persona through the link route. ruling.md e4b0cf99 §3, §7 T3, T4; A2 (c23cca24) N11; conditions @ 7cd4732c N7-N11.
// The id lists come from the registry (LINKABLE_PROVIDERS, PERSONAS), never typed here. Titles end [red if: <wrong build>].
// Red today: packages/import/src/adapters.ts has no registry, linkBody accepts only 'fake', linkFake takes no provider.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, harness, type WebApi, type World } from './helpers/connections';
import { failOf } from './helpers/ledger';
import { must } from './helpers/sql';
import { refusal, refused } from './helpers/web-api';
import { LINKABLE_PROVIDERS, discoveredAccounts } from '../../packages/import/src/adapters.ts';
import { PERSONAS } from '../../packages/import/src/personas/index.ts';
import { adapterFor } from '../../packages/import/src/ingest.ts';

const H = harness();
beforeAll(async () => { await H.init(); });
afterAll(async () => { await H.close(); });
const db = () => H.db;
const one = (sql: string) => must(sql, db()).rows[0]![0]!;
const count = (sql: string) => Number(one(sql));
const link = (w: WebApi, handle: string, e: string, body: unknown) => w.api('POST', base(e), { handle, body });
const written = (e: string) => count(`SELECT count(*) FROM public.provider_connection WHERE entity_id = '${e}'`) + count(`SELECT count(*) FROM app.job_grant WHERE entity_id = '${e}'`);
const IDS = LINKABLE_PROVIDERS.map((p) => p.id);

describe('the registry (N8, N10)', () => {
  it('lists fake first, then one entry per persona, each persona id starting "fake-"; every id is fake or fake-* [red if: the list is typed out, or a persona id escapes the prefix]', () => {
    expect(IDS).toEqual(['fake', ...Object.keys(PERSONAS)]);
    for (const id of Object.keys(PERSONAS)) expect(id, id).toMatch(/^fake-/);
    for (const p of LINKABLE_PROVIDERS) expect(p.name.length, `${p.id} has a display name`).toBeGreaterThan(0);
  });
  it('discoveredAccounts answers every registered id and throws TypeError for an unknown one; adapterFor refuses an unregistered fake-* id [red if: an unknown id falls through]', async () => {
    for (const id of IDS) expect(discoveredAccounts(id).length, id).toBeGreaterThan(0);
    expect(() => discoveredAccounts('fake-persona-999')).toThrow(TypeError);
    expect(() => adapterFor('fake-persona-999', { use: async () => undefined } as any)).toThrow(/no import adapter/);
  });
});

describe('T3: the route accepts every registered id and nothing else', () => {
  it('each registered id links: 201, the row carries that provider, its accounts are the registry\'s accounts exactly [red if: the body is a typed literal list, or the provider is not stored]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    for (const id of IDS) {
      const r = await link(w, t.manager.handle, t.e, { provider: id });
      expect(r.status, `${id}: ${r.text}`).toBe(201);
      expect(r.body.connection.provider).toBe(id);
      expect(one(`SELECT provider FROM public.provider_connection WHERE id = '${r.body.connection.id}'`)).toBe(id);
      const refs = must(`SELECT provider_account_ref FROM public.provider_account WHERE connection_id = '${r.body.connection.id}' ORDER BY provider_account_ref COLLATE "C"`, db()).rows.map((x) => x[0]);
      expect(refs, id).toEqual(discoveredAccounts(id).map((a) => a.ref).sort());
    }
  });
  it('each persona\'s accounts keep the profile\'s four-character masks: in the table, in the 201 and in the list [red if: a step drops or alters the mask]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    for (const [id, profile] of Object.entries(PERSONAS)) {
      const want = profile.accounts.map((a) => [a.ref, a.numberMask] as const).sort((x, y) => (x[0] < y[0] ? -1 : 1));
      const r = await link(w, t.manager.handle, t.e, { provider: id });
      expect(r.status, `${id}: ${r.text}`).toBe(201);
      const stored = must(`SELECT provider_account_ref, number_mask FROM public.provider_account WHERE connection_id = '${r.body.connection.id}' ORDER BY provider_account_ref COLLATE "C"`, db()).rows.map((x) => [x[0]!, x[1]!] as const);
      expect(stored, `${id} stored`).toEqual(want);
      const masks = (accts: { name: string; numberMask: string | null }[]) => accts.map((a) => a.numberMask).sort();
      const wantMasks = profile.accounts.map((a) => a.numberMask).sort();
      expect(masks(r.body.accounts), `${id} in the 201`).toEqual(wantMasks);
      const list = await w.api('GET', base(t.e), { handle: t.manager.handle });
      expect(masks(list.body.connections.find((c: any) => c.id === r.body.connection.id).accounts), `${id} in the list`).toEqual(wantMasks);
    }
  });
  it('Skip for now (ruling b018af35): PATCH {custodialAccountId: null} for every account (tracked ends false: Addendum 5) leaves the connection linked with no tracked account, nothing mapped and every row kept [red if: the PATCH ignores tracked, or untracking drops the account]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const id = 'fake-persona-1';
    const r = await link(w, t.manager.handle, t.e, { provider: id });
    expect(r.status, r.text).toBe(201);
    const c = r.body.connection.id as string;
    const n = r.body.accounts.length;
    expect(n).toBe(PERSONAS[id as keyof typeof PERSONAS].accounts.length);
    // POLY-204: a link now leaves every account untracked, so the fixture tracks them first, or this test would pass on a PATCH that ignores tracked.
    must(`UPDATE public.provider_account SET tracked = true WHERE connection_id = '${c}'`, db());
    for (const a of r.body.accounts) {
      const p = await w.api('PATCH', `/api/v1/entities/${t.e}/provider-accounts/${a.id}`, { handle: t.manager.handle, body: { custodialAccountId: null } });
      expect(p.status, p.text).toBe(200);
    }
    expect(must(`SELECT count(*) FILTER (WHERE tracked), count(*) FILTER (WHERE custodial_account_id IS NOT NULL), count(*) FROM public.provider_account WHERE connection_id = '${c}'`, db()).rows).toEqual([['0', '0', String(n)]]);
    expect(one(`SELECT state FROM public.provider_connection WHERE id = '${c}'`)).toBe('linked');
    const list = await w.api('GET', base(t.e), { handle: t.manager.handle });
    const mine = list.body.connections.find((x: any) => x.id === c);
    expect(mine.accounts.map((a: any) => [a.tracked, a.custodialAccountId])).toEqual(Array(n).fill([false, null]));
  });
  it.each([['fake-persona-999'], ['Fake'], ['FAKE'], ['plaid'], ['fake '], ['']])('N7: provider %j: 400 invalid, nothing written, and the same answer as a missing field [red if: the enum is open]', async (bad) => {
    const w = await H.web();
    const t = await H.world(w);
    const before = written(t.e);
    expect(refusal(await link(w, t.manager.handle, t.e, { provider: bad }))).toEqual(refused(400, 'invalid'));
    expect(written(t.e)).toBe(before);
  });
  it('N8: the sealed grant opens under the binding that carries the persona\'s provider, and not under provider "fake" (OpenFailed, as a wrong purpose is) [red if: the binding is hard-coded to fake]', async () => {
    const persona = Object.keys(PERSONAS)[0]!;
    const w = await H.web();
    const t = await H.world(w);
    const r = await link(w, t.manager.handle, t.e, { provider: persona });
    expect(r.status, r.text).toBe(201);
    const id = r.body.connection.id as string;
    const hex = (col: string) => one(`SELECT encode(${col}, 'hex') FROM app.job_grant WHERE connection_id = '${id}'`);
    const sealed = { enc: Buffer.from(hex('enc'), 'hex'), ciphertext: Buffer.from(hex('ciphertext'), 'hex'), key_id: 'k1', alg_version: 1 as const };
    const { createOpener } = await import('../../packages/secrets/src/open.ts');
    const ring = H.ring();
    const right = await createOpener({ connection_id: id, entity_id: t.e, provider: persona, purpose: 'job_grant' }, ring);
    expect(await right.use(sealed, (g) => g.length)).toBe(32);
    const wrong = await createOpener({ connection_id: id, entity_id: t.e, provider: 'fake', purpose: 'job_grant' }, ring);
    await expect(wrong.use(sealed, () => 1)).rejects.toMatchObject({ name: 'OpenFailed' });
  });
});

describe('N11: fake-family links in production (the lead\'s pick, A2)', () => {
  it('production: fake and every persona id answer 400 invalid, byte-identical to an unknown id, nothing written, and eleven of them stay 400 (the limit is not counted) [red if: production links a fake, or the answer differs]', async () => {
    const w = await H.web('production');
    const t = await H.world(w);
    const unknown = await link(w, t.manager.handle, t.e, { provider: 'plaid' });
    expect(refusal(unknown)).toEqual(refused(400, 'invalid'));
    for (const id of IDS) {
      const r = await link(w, t.manager.handle, t.e, { provider: id });
      expect(refusal(r), id).toEqual(refused(400, 'invalid'));
      expect(r.text, `${id} byte-identical to an unknown id`).toBe(unknown.text);
    }
    for (let i = 0; i < 11; i++) expect((await link(w, t.manager.handle, t.e, { provider: 'fake' })).status, `refusal ${i}`).toBe(400);
    expect(written(t.e)).toBe(0);
  });
  it('staging: the same POST answers 201 [red if: the production refusal is unconditional]', async () => {
    const w = await H.web('staging');
    const t = await H.world(w);
    expect((await link(w, t.manager.handle, t.e, { provider: 'fake' })).status).toBe(201);
    expect((await link(w, t.manager.handle, t.e, { provider: Object.keys(PERSONAS)[0] })).status).toBe(201);
  });
});

describe('T4 and N9: no credential on any fake-family connection', () => {
  const sealed = `'\\x01'::bytea, '\\x02'::bytea, 'k1', 1`;
  async function insert(provider: string, withCredential: boolean) {
    const { openSuper } = await import('./helpers/ledger');
    const entity = one(`SELECT id FROM public.entity LIMIT 1`);
    const linker = one(`SELECT id FROM public."user" LIMIT 1`);
    const c = await openSuper(db(), null, null);
    try {
      return await failOf(c.q(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id${withCredential ? ', enc, ciphertext, key_id, alg_version' : ''})
        VALUES ($1, $2, 'aggregator', $3${withCredential ? `, ${sealed}` : ''})`, [entity, provider, linker]));
    } finally { await c.end(); }
  }
  it.each([['fake'], ...Object.keys(PERSONAS).map((p) => [p]), ['fake-unregistered']])('%s with the four sealed columns set: 23514 provider_connection_no_credential_check; with them NULL it inserts [red if: the CHECK names fake alone]', async (provider) => {
    await H.world(await H.web());
    expect(await insert(provider!, true)).toMatchObject({ code: '23514', constraint: 'provider_connection_no_credential_check' });
    expect(await insert(provider!, false)).toBeNull();
  });
});
