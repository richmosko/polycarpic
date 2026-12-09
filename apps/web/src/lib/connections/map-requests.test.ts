// POLY-194 ruling §6 (b018af35): what the map step sends. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { saveChoices, skipAll } from './map-requests';

const recorder = (status = 200) => {
  const sent: { url: string; method: string; body: unknown }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    sent.push({ url: String(url), method: init?.method ?? 'GET', body: JSON.parse(String(init?.body)) });
    return new Response('{}', { status });
  }) as typeof fetch;
  return { sent, f };
};
const base = '/api/v1/entities/e/provider-accounts';

describe('the map step’s requests', () => {
  it('Skip for now sends one PATCH per account, each exactly {custodialAccountId:null, tracked:false} [red if: Skip leaves an account tracked, skips one, or adds a key]', async () => {
    const r = recorder();
    expect(await skipAll('e', ['a1', 'a2', 'a3'], r.f)).toBe(true);
    expect(r.sent.map((s) => [s.method, s.url])).toEqual(['a1', 'a2', 'a3'].map((a) => ['PATCH', `${base}/${a}`]));
    for (const s of r.sent) expect(s.body).toEqual({ custodialAccountId: null, tracked: false });
  });
  it('Save sends every account: the chosen custodial account tracked, the rest Not tracked [red if: an unchosen account is left out]', async () => {
    const r = recorder();
    await saveChoices('e', ['a1', 'a2'], { a1: 'c1', a2: '' }, r.f);
    expect(r.sent.map((s) => s.body)).toEqual([{ custodialAccountId: 'c1', tracked: true }, { custodialAccountId: null, tracked: false }]);
  });
  it('a refused request is reported so the dialog stays open [red if: a failure reads as saved]', async () => {
    expect(await skipAll('e', ['a1'], recorder(403).f)).toBe(false);
    expect(await saveChoices('e', ['a1'], {}, recorder(500).f)).toBe(false);
  });
  it('an empty list sends nothing [red if: a request goes out with no account]', async () => {
    const r = recorder();
    await skipAll('e', [], r.f);
    expect(r.sent).toEqual([]);
  });
});
