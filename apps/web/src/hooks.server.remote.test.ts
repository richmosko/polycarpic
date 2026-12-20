// POLY-185 (seceng A1): Kit builds event.url.pathname of a /_app/remote/ request from the client's x-sveltekit-pathname header, so a caller can make the
// hook see a public path. No remote function exists, so the hook refuses every remote request before it reads the path. The first remote function
// must replace this refusal with a real decision, and this file with its own pins. Titles end [red if: <mutation>].
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ withSession: vi.fn() }));
vi.mock('@poly/db', async (orig) => ({ ...((await orig()) as object), withSession: m.withSession }));
vi.mock('@poly/tenancy', async (orig) => ({ ...((await orig()) as object), provisionPerson: async () => undefined }));
const { handle } = await import('./hooks.server.ts');

function remote(pathname: string, method = 'GET', signedIn = false) {
  const url = new URL(`https://app.qa.test${pathname}`);
  const event = {
    url,
    request: new Request('https://app.qa.test/_app/remote/abc/fn', { method, headers: { 'x-sveltekit-pathname': pathname, origin: url.origin } }),
    isDataRequest: false,
    isRemoteRequest: true,
    route: { id: null },
    locals: {} as Record<string, unknown>,
    cookies: { get: (n: string) => (signedIn && n === '__Host-poly_handle' ? 'd'.repeat(43) : undefined), set: vi.fn(), delete: vi.fn() },
  };
  const resolve = vi.fn(async () => new Response('reached'));
  return { resolve, res: (handle as any)({ event, resolve }) as Promise<Response> };
}

beforeEach(() => m.withSession.mockReset());

describe('a remote-function request is refused whatever path it names', () => {
  for (const path of ['/sign-in', '/sign-up', '/api/v1/health', '/dashboard', '/'])
    it(`names ${path}: 401, nothing resolved [red if: the public-path check runs before the remote refusal]`, async () => {
      const { res, resolve } = remote(path);
      const r = await res;
      expect(r.status).toBe(401);
      expect(r.headers.get('location')).toBeNull();
      expect(resolve).not.toHaveBeenCalled();
      expect(m.withSession).not.toHaveBeenCalled();
    });
  it('signed in, naming a public path: still refused, and no session is read [red if: the refusal comes after the session read]', async () => {
    const { res, resolve } = remote('/sign-in', 'GET', true);
    expect((await res).status).toBe(401);
    expect(resolve).not.toHaveBeenCalled();
    expect(m.withSession).not.toHaveBeenCalled();
  });
  // POLY-187 row 30: on a public path a refusal placed after the session read still fails the public-path pin above, so this case names a
  // gated path: there only the session-read assertion catches the move.
  it('signed in, naming a gated path: still refused, and no session is read [red if: the refusal comes after the session read]', async () => {
    const { res, resolve } = remote('/dashboard', 'GET', true);
    expect((await res).status).toBe(401);
    expect(resolve).not.toHaveBeenCalled();
    expect(m.withSession).not.toHaveBeenCalled();
  });
  it('a changing remote request is refused too [red if: only GET is refused]', async () => {
    const { res, resolve } = remote('/sign-in', 'POST');
    expect((await res).status).toBe(401);
    expect(resolve).not.toHaveBeenCalled();
  });
});
