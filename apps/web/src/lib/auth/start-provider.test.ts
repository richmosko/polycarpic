import { afterEach, describe, expect, it, vi } from 'vitest';
import { startProvider } from './start-provider.ts';

const CODE = 'kq3V0x9dLm2Tz8pYwR4uNc7aHf1sJbE6oGiXyQ5-_tA';
const answer = (status: number, body: unknown) => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
afterEach(() => vi.unstubAllGlobals());

describe('startProvider', () => {
  it('sends only the provider, or the provider and the code, in the body and never in the URL', async () => {
    const f = answer(200, { url: 'https://idp.example/authorize', redirect: true });
    await startProvider('google');
    await startProvider('github', CODE);
    expect(f.mock.calls.map((c) => [c[0], JSON.parse(String(c[1]!.body))])).toEqual([
      ['/api/auth/sign-in/social', { provider: 'google' }],
      ['/api/auth/sign-in/social', { provider: 'github', invitationToken: CODE }],
    ]);
  });
  it('follows the address the service gave', async () => {
    answer(200, { url: 'https://idp.example/authorize' });
    expect(await startProvider('google')).toEqual({ kind: 'go', url: 'https://idp.example/authorize' });
  });
  it('tells the rate limit apart', async () => {
    answer(429, {});
    expect(await startProvider('google')).toEqual({ kind: 'limited' });
  });
  it('tells the new-account cap apart [red if: the cap reads as a fault or a wrong code]', async () => {
    answer(403, { code: 'new_account_cap' });
    expect(await startProvider('google', CODE)).toEqual({ kind: 'cap' });
  });
  it('tells a refused code from every other refusal', async () => {
    answer(403, { code: 'invitation_required' });
    expect(await startProvider('google', CODE)).toEqual({ kind: 'wrong-code' });
    for (const [status, body] of [[403, { code: 'other' }], [404, {}], [400, { code: 'body_refused' }], [500, {}], [200, {}]] as const) {
      answer(status, body);
      expect(await startProvider('google'), String(status)).toEqual({ kind: 'failed' });
    }
  });
});
