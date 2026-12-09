// POLY-194 (seceng A3): the link answer's accounts are checked like the list: a wrong part is no link the dialog can draw. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { linkConnection, mapProviderAccount } from './api';

const ID = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const good = { id: ID, name: 'Checking', numberMask: '0001', tracked: true, custodialAccountId: null };
const fetcher = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
const link = (accounts: unknown, status = 201) => linkConnection('e', 'fake', fetcher(status, { connection: { id: ID }, accounts }));

describe('the link answer', () => {
  it('gives the connection and its accounts when every account is the shape [red if: a good answer is refused]', async () => {
    const r = await link([good]);
    expect(r.body).toEqual({ connectionId: ID, accounts: [good] });
  });
  it('an empty account list is a link with nothing to map [red if: none-found reads as a failure]', async () => {
    expect((await link([])).body).toEqual({ connectionId: ID, accounts: [] });
  });
  it.each([
    ['a wrong type', [{ ...good, tracked: 'yes' }]],
    ['a missing key', [{ id: ID, name: 'x' }]],
    ['a bad id', [{ ...good, id: 'x' }]],
    ['not a list', { 0: good }],
  ])('%s gives no body, so the dialog shows its error [red if: a malformed account is cast and drawn]', async (_n, accounts) => {
    expect((await link(accounts)).body).toBeNull();
  });
  it('a refusal carries its status and no body [red if: a 403 is read as a link]', async () => {
    const r = await link([good], 403);
    expect(r.status).toBe(403);
    expect(r.body).toBeNull();
  });
});

describe('Skip for now’s request', () => {
  it('is one PATCH per account with exactly {custodialAccountId:null, tracked:false} [red if: Skip leaves an account tracked or adds a key]', async () => {
    const sent: { url: string; method: string; body: unknown }[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), method: init?.method ?? 'GET', body: JSON.parse(String(init?.body)) });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    await mapProviderAccount('e', 'a1', null, f);
    await mapProviderAccount('e', 'a2', null, f);
    expect(sent.map((s) => [s.method, s.url])).toEqual([
      ['PATCH', '/api/v1/entities/e/provider-accounts/a1'],
      ['PATCH', '/api/v1/entities/e/provider-accounts/a2'],
    ]);
    expect(sent.every((s) => JSON.stringify(s.body) === JSON.stringify({ custodialAccountId: null, tracked: false }))).toBe(true);
  });
});
