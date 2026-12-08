// POLY-89 build review N5 (seceng), retargeted by POLY-152 R7 and POLY-153 R7.2 (the gate runs in the handle's session transaction): the sign-in gate's 303 to /settings/second-step. Web relays no cookie any
// more (the service re-sets nothing on a page load; the row is the idle bound), so neither the redirect nor the page carries a Set-Cookie.
// Titles end with [red if: <mutation>].
import { describe, expect, it, vi } from 'vitest';

let required = true;
let lockedSeats = 0;
const asked: string[] = [];
const textOf = (q: any): string => (Array.isArray(q?.queryChunks) ? q.queryChunks.map(textOf).join('') : Array.isArray(q?.value) ? q.value.join('') : '$');
const HANDLE = 'g'.repeat(43);
vi.mock('@poly/db', async (orig) => ({
  ...((await orig()) as object),
  withSession: async (_h: string, fn: (tx: unknown, shell: unknown) => unknown) =>
    fn({ execute: async (q: unknown) => { const text = textOf(q).trim(); asked.push(text); return { rows: [text.includes('my_locked_count') ? { my_locked_count: lockedSeats } : { r: required }] }; } }, { userId: 'u', sessionId: 's', name: 'Gated', image: null, expiresAt: '2030-01-01T00:00:00Z' }),
  NoLiveSession: class extends Error {},
}));
vi.mock('@poly/tenancy', async (orig) => ({ ...((await orig()) as object), provisionPerson: async () => undefined }));

const { handle } = await import('./hooks.server.ts');

let locals: Record<string, unknown> = {};
async function request(path: string): Promise<Response> {
  const url = new URL(`https://app.qa.test${path}`);
  locals = {};
  asked.length = 0;
  const event = { url, request: new Request(url), locals, cookies: { get: (n: string) => (n === '__Host-poly_handle' ? HANDLE : undefined), set: () => {}, delete: () => {} } };
  const resolve = async () => new Response('page');
  return (handle as (a: unknown) => Promise<Response>)({ event, resolve });
}

describe('the sign-in gate (R5)', () => {
  it('a gated user is redirected 303 to /settings/second-step, and the redirect sets no cookie [red if: the gate is gone, or web relays a cookie]', async () => {
    required = true;
    const res = await request('/dashboard');
    expect(res.status).toBe(303);
    const u = new URL(res.headers.get('location') ?? '', 'http://x');
    expect(u.pathname).toBe('/settings/second-step');
    expect(u.searchParams.get('setup')).toBe('1');
    expect(u.searchParams.get('next'), 'the gate carries where the user was going (P2)').toBe('/dashboard');
    expect(res.headers.getSetCookie()).toEqual([]);
  });
  it('P2: a gate redirect for an off-origin path carries next=/ (through safe-next) [red if: next is passed through unchecked]', async () => {
    required = true;
    for (const p of ['//evil.example/x', '/\\evil.example']) {
      const res = await request(p);
      expect([303, 400, 404], `${p} answered ${res.status}`).toContain(res.status);
      if (res.status !== 303) continue;
      expect(new URL(res.headers.get('location') ?? '', 'http://x').origin, 'never a redirect to another host').toBe('http://x');
      expect(new URL(res.headers.get('location') ?? '', 'http://x').searchParams.get('next'), p).toBe('/');
    }
    const ok = await request('/dashboard');
    expect(ok.status).toBe(303);
  });
  it('R1.3: while held, exactly two paths are exempt; the rest of /settings, /entities and a POST elsewhere answer 303 to /settings/second-step?setup=1 [red if: the exemption is a prefix, or the redirect lacks setup=1]', async () => {
    required = true;
    for (const p of ['/settings/second-step', '/settings/second-step/__data.json']) expect((await request(p)).status, p).toBe(200);
    for (const p of ['/settings', '/settings/sessions', '/settings/sessions/__data.json', '/settings/second-step/x', '/settings/second-step/y/z', '/settings/second-stepper', '/entities', '/entities/__data.json', '/settings/second-step/__data.jsonx']) {
      const res = await request(p);
      expect(res.status, p).toBe(303);
      const u = new URL(res.headers.get('location') ?? '', 'http://x');
      expect([u.pathname, u.searchParams.get('setup'), u.searchParams.get('next')], p).toEqual(['/settings/second-step', '1', p]);
    }
  });
  it('the placeholder itself is not redirected while gated, an ungated user reaches any page, and neither answer sets a cookie [red if: the gate loops or relays a cookie]', async () => {
    required = true;
    const placeholder = await request('/settings/second-step');
    expect(placeholder.status).toBe(200);
    expect(placeholder.headers.getSetCookie()).toEqual([]);
    required = false;
    const dash = await request('/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.headers.getSetCookie()).toEqual([]);
  });
});

// POLY-166 (ruling §2): a locked user is not redirected; web reads the count and decides nothing about the lock itself.
describe('the locked count (POLY-166)', () => {
  const COUNT = 'SELECT app.my_locked_count()';
  it('a user who is only locked reaches the page, with the count in locals.lockedCount read by its exact statement [red if: a locked user is redirected, the count is not read, or the statement has an alias]', async () => {
    required = false;
    lockedSeats = 3;
    const res = await request('/dashboard');
    expect(res.status).toBe(200);
    expect(locals.lockedCount).toBe(3);
    expect(asked.filter((t) => t.includes('my_locked_count'))).toEqual([COUNT]);
  });
  it('a held user (pending reset) is redirected and the count is not read [red if: the count is read before the gate answer]', async () => {
    required = true;
    expect((await request('/dashboard')).status).toBe(303);
    expect(asked.some((t) => t.includes('my_locked_count'))).toBe(false);
  });
});
