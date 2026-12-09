// POLY-185 D28: a page's data request (`<page>/__data.json`) as the hook really sees it. SvelteKit's internal_respond (runtime/server/respond.js:
// `has_data_suffix` → `strip_data_suffix`) removes the suffix, and `x-sveltekit-trailing-slash=1` adds the slash back, BEFORE the handle runs, so
// `event.url.pathname` never ends in `/__data.json` and `event.isDataRequest` is the signal (`event.request.url` keeps the suffix). The older
// tests hand the hook a raw suffixed pathname, which no real request produces; these pins use Kit's shape and must hold whichever way the hook's
// dead `__data.json` branches are removed. withSession is mocked (the built server's crawl, tests/db/web-server.test.ts, is the full proof).
// Titles end [red if: <mutation>].
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONAL_SESSION_ROUTES, PUBLIC_ROUTES } from './lib/public-routes';

const m = vi.hoisted(() => {
  class NoLiveSession extends Error {}
  return { NoLiveSession, withSession: vi.fn(), required: false };
});
vi.mock('@poly/db', async (orig) => ({ ...((await orig()) as object), withSession: m.withSession, NoLiveSession: m.NoLiveSession }));
vi.mock('@poly/tenancy', async (orig) => ({ ...((await orig()) as object), provisionPerson: async () => undefined }));
const { handle } = await import('./hooks.server.ts');

const HANDLE = 'd'.repeat(43);
const ROW = { userId: 'u1', sessionId: 's1', name: 'Dee', image: null, expiresAt: '2030-01-01T00:00:00.000Z' };
const SUFFIX = '/__data.json';
const TX = { execute: async (q: any) => ({ rows: [JSON.stringify(q).includes('my_locked_count') ? { my_locked_count: 0 } : { r: m.required }] }) };

/** What a browser sends for a page's data request, turned into the event Kit hands the handle. `page` is the route; `slash` is a trailing-slash page. */
function dataRequest(page: string, opts: { signedIn?: boolean; slash?: boolean; query?: string } = {}) {
  const sent = new URL(`https://app.qa.test${page === '/' ? '' : page}${SUFFIX}?${opts.slash ? 'x-sveltekit-trailing-slash=1&' : ''}x-sveltekit-invalidated=01${opts.query ?? ''}`);
  const url = new URL(sent);
  url.pathname = (url.pathname.slice(0, -SUFFIX.length) + (url.searchParams.get('x-sveltekit-trailing-slash') === '1' ? '/' : '')) || '/';
  url.searchParams.delete('x-sveltekit-trailing-slash');
  url.searchParams.delete('x-sveltekit-invalidated');
  const jar: Record<string, string> = opts.signedIn ? { '__Host-poly_handle': HANDLE } : {};
  const event = { url, request: new Request(sent), isDataRequest: true, route: { id: null }, locals: {} as Record<string, unknown>, cookies: { get: (n: string) => jar[n], set: vi.fn(), delete: vi.fn() } };
  const resolve = vi.fn(async () => new Response('{"type":"data"}', { headers: { 'content-type': 'application/json' } }));
  return { event, resolve, res: (handle as any)({ event, resolve }) as Promise<Response> };
}
const signInNext = (r: Response) => new URL(r.headers.get('location') ?? '', 'http://x').searchParams.get('next');

beforeEach(() => {
  m.required = false;
  m.withSession.mockReset().mockImplementation(async (h: string, fn: (tx: unknown, row: unknown) => unknown) => {
    if (h !== HANDLE) throw new m.NoLiveSession();
    return fn(TX, ROW);
  });
});

describe('what Kit hands the hook for a data request', () => {
  it('the pathname has no suffix and isDataRequest is true; the raw request URL keeps the suffix [red if: this helper drifts from respond.js]', () => {
    const { event } = dataRequest('/entities');
    expect(event.url.pathname).toBe('/entities');
    expect(event.url.search).toBe('');
    expect(event.isDataRequest).toBe(true);
    expect(new URL(event.request.url).pathname).toBe('/entities/__data.json');
    expect(dataRequest('/').event.url.pathname).toBe('/');
    expect(dataRequest('/entities', { slash: true }).event.url.pathname).toBe('/entities/');
  });
});

describe('signed out: every gated path stays gated for its data request [red if: a data request skips the sign-in guard]', () => {
  for (const page of ['/', '/dashboard', '/entities', '/settings', '/settings/second-step', '/settings/sessions', '/transactions', '/sign-in/anything', '/sign-up/x'])
    it(`${page}${SUFFIX}`, async () => {
      const { res, resolve } = dataRequest(page);
      const r = await res;
      expect(r.status).toBe(303);
      expect(r.headers.get('location')).toMatch(/^\/sign-in\?next=/);
      expect(signInNext(r)).toBe(page);
      expect(resolve).not.toHaveBeenCalled();
      expect(m.withSession).not.toHaveBeenCalled();
    });
  it('a trailing-slash spelling of a public page is not the public page [red if: isPublic ignores the slash Kit put back]', async () => {
    for (const page of ['/sign-in', '/sign-up', '/sign-in/forgot']) {
      const { res, resolve } = dataRequest(page, { slash: true });
      expect((await res).status, page).toBe(303);
      expect(resolve).not.toHaveBeenCalled();
    }
  });
});

it('signed out: an /api/v1 data request is a 401 and never reaches the page [red if: an API route is reachable through its data request]', async () => {
  const { res, resolve } = dataRequest('/api/v1/entities');
  expect((await res).status).toBe(401);
  expect(resolve).not.toHaveBeenCalled();
  expect(m.withSession).not.toHaveBeenCalled();
});

describe('signed out: the public set is exactly what it is today, data request included', () => {
  const optional = [...OPTIONAL_SESSION_ROUTES];
  const pages = [...PUBLIC_ROUTES].filter((p) => !OPTIONAL_SESSION_ROUTES.has(p) && p !== '/api/v1/health');
  it('the set read from source is non-empty [red if: the lists are emptied]', () => {
    expect(pages.length).toBeGreaterThan(0);
    expect(optional.length).toBeGreaterThan(0);
  });
  for (const page of pages)
    it(`${page}${SUFFIX} is served without entering a session  [red if: a public page's data request is gated, or a session is entered]`, async () => {
      const { res, resolve } = dataRequest(page);
      expect((await res).status).toBe(200);
      expect(resolve).toHaveBeenCalledTimes(1);
      expect(m.withSession).not.toHaveBeenCalled();
    });
  for (const page of optional)
    it(`${page}${SUFFIX} (optional session) is served signed out, never stored, no referrer  [red if: its data request is gated, storable or leaks a referrer]`, async () => {
      const { res, resolve } = dataRequest(page, { query: '&token=abc' });
      const r = await res;
      expect(r.status).toBe(200);
      expect(resolve).toHaveBeenCalledTimes(1);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.headers.get('referrer-policy')).toBe('no-referrer');
    });
  it('an optional-session data request with a live handle enters it, and a held user is sent to set-up with no query kept [red if: the optional route skips the gate]', async () => {
    m.required = true;
    for (const page of optional) {
      const { res, resolve } = dataRequest(page, { signedIn: true, query: '&token=abc' });
      const r = await res;
      expect(r.status, page).toBe(303);
      expect(new URL(r.headers.get('location') ?? '', 'http://x').pathname).toBe('/settings/second-step');
      expect(new URL(r.headers.get('location') ?? '', 'http://x').searchParams.get('next')).toBe(page);
      expect(resolve).not.toHaveBeenCalled();
    }
  });
});

describe('signed in: a page and its data request are never storable [red if: the no-store header is dropped from a data request]', () => {
  for (const page of ['/dashboard', '/entities', '/settings/second-step', '/'])
    it(`${page}${SUFFIX}`, async () => {
      const { res, resolve, event } = dataRequest(page, { signedIn: true });
      const r = await res;
      expect(r.status).toBe(200);
      expect(resolve).toHaveBeenCalledTimes(1);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(event.locals.session).toBeTruthy();
    });
});

describe('held (second step required): exactly one page and its data request are exempt [red if: the exemption is a prefix, or the data request of another page gets through]', () => {
  it('the set-up page data request is served', async () => {
    m.required = true;
    const { res, resolve } = dataRequest('/settings/second-step', { signedIn: true });
    const r = await res;
    expect(r.status).toBe(200);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
  for (const page of ['/', '/dashboard', '/entities', '/settings', '/settings/sessions', '/settings/second-step/x', '/settings/second-stepper'])
    it(`${page}${SUFFIX} is sent to set-up and never resolved`, async () => {
      m.required = true;
      const { res, resolve } = dataRequest(page, { signedIn: true });
      const r = await res;
      expect(r.status).toBe(303);
      const u = new URL(r.headers.get('location') ?? '', 'http://x');
      expect(u.pathname).toBe('/settings/second-step');
      expect(u.searchParams.get('setup')).toBe('1');
      expect(resolve).not.toHaveBeenCalled();
    });
  it('the trailing-slash spelling of the set-up page is not the set-up page', async () => {
    m.required = true;
    const { res, resolve } = dataRequest('/settings/second-step', { signedIn: true, slash: true });
    expect((await res).status).toBe(303);
    expect(resolve).not.toHaveBeenCalled();
  });
});
