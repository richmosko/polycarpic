import { createLogger } from '@poly/config/log';
import { NoLiveSession, sql, withSession } from '@poly/db';
import { provisionPerson } from '@poly/tenancy';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { refuse } from './lib/api/respond';
import { OPTIONAL_SESSION_ROUTES, PUBLIC_ROUTES } from './lib/public-routes';
import { safeNext } from './lib/safe-next';

// POLY-153 R7.2: web enters a transaction only by the handle cookie. BetterAuth's cookies are scoped to /api/auth and never reach it.
const HANDLE_COOKIE = '__Host-poly_handle';
const log = createLogger({ service: 'web' });

const isSelfUniqueRace = (e: unknown): boolean => {
  for (let cur: unknown = e, n = 0; cur && typeof cur === 'object' && n < 5; cur = (cur as { cause?: unknown }).cause, n++) {
    const p = cur as { code?: unknown; constraint?: unknown };
    if (typeof p.code === 'string') return p.code === '23505' && p.constraint === 'entity_self_user_id_unique';
  }
  return false;
};

/**
 * One transaction under a `session` marker: the user's own Person on first load (named from the row enter_session returned, so web's
 * SQL names no BetterAuth table), then the sign-in gate. A NoLiveSession (a dead handle) is thrown as is.
 */
async function enter(handle: string) {
  const once = () =>
    withSession(handle, async (tx, row) => {
      const name = typeof row.name === 'string' && row.name.trim() !== '' ? row.name : 'Person';
      await provisionPerson(tx, name);
      const gate = await tx.execute<{ r: boolean }>(sql`SELECT app.second_step_required() AS r`);
      const secondStepRequired = gate.rows[0]?.r === true;
      // POLY-166: how many entities the database is leaving out for want of MFA, and nothing else about them. The definer answers only a
      // statement of its own, so this one is written exactly, with no alias. A held user's page loads no entity data, so none is read.
      const locked = secondStepRequired ? null : await tx.execute<{ my_locked_count: number }>(sql`SELECT app.my_locked_count()`);
      return {
        shell: { user: { id: row.userId, name, image: row.image ?? null }, expiresAt: new Date(row.expiresAt).toISOString() },
        secondStepRequired,
        lockedCount: locked?.rows[0]?.my_locked_count ?? 0,
      };
    });
  try {
    return await once();
  } catch (e) {
    if (!isSelfUniqueRace(e)) throw e;
    try {
      return await once(); // the whole transaction again, fresh; it finds the winner's Person
    } catch (again) {
      log.error('session.provision_failed', { outcome: 'error', err: again });
      throw again;
    }
  }
}

const notFound = () => new Response(JSON.stringify({ message: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
const isAuthTree = (p: string) => p === '/api/auth' || p.startsWith('/api/auth/');
// An exact set (POLY-161 R6), never a prefix. Kit strips `/__data.json` before the handle runs, so a page's data request arrives here as the page's own path and is as public as the page.
const isPublic = (p: string) => PUBLIC_ROUTES.has(p);

/** The optional-session route a path names, its data request included (Kit has stripped the suffix); null for any other. */
const optionalRoute = (p: string): string | null => (OPTIONAL_SESSION_ROUTES.has(p) ? p : null);

const SETUP_PATH = '/settings/second-step';

// POLY-129 R3, seceng S7: every /api/v1 route but health answers in JSON, and a changing request comes from this origin as JSON.
// The route id counts as well as the path: Kit routes on the decoded path, so an encoded spelling reaches a route too.
const isApi = (p: string) => p === '/api/v1' || p.startsWith('/api/v1/');
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

/** The refusal of a changing request before any session is read; null when it may go on. */
function refuseChange(request: Request, origin: string): Response | null {
  if (SAFE_METHODS.has(request.method)) return null;
  // No API token exists, so every legitimate caller is a browser, which sends Origin: a missing one is refused like a foreign one.
  if (request.headers.get('origin') !== origin) return refuse(403, 'cross_origin');
  if (!BODY_METHODS.has(request.method) && request.body === null) return null;
  const type = (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  return type === 'application/json' ? null : refuse(415, 'unsupported_media_type');
}

export const handle: Handle = async ({ event, resolve }) => {
  const { pathname, search } = event.url;

  // The look follows the poly-theme cookie; only dark or auto ever reach the page.
  const stored = event.cookies.get('poly-theme');
  const look = stored === 'dark' ? 'dark' : stored === 'auto' ? 'auto' : '';
  // shadcn's `sidebar:state` cookie holds the open state: exactly "false" means collapsed.
  const sidebar = event.cookies.get('sidebar:state') === 'false' ? 'collapsed' : 'expanded';
  const render = () =>
    resolve(event, {
      transformPageChunk: ({ html }) => html.replace('%poly.theme%', look).replace('%poly.sidebar%', sidebar),
    });
  const page = () => render();
  // R10: a signed-in page or its data request is never storable, so a page that mounts the set-up dialog cannot come back from a cache.
  const signedInPage = async () => {
    const res = await render();
    res.headers.set('cache-control', 'no-store');
    return res;
  };

  // Kit sets event.url.pathname of a request under /_app/remote/ from the caller's x-sveltekit-pathname header, so the path below could be any
  // public one. No remote function exists, so every such request is refused before the path is read. The first remote function must replace
  // this refusal with a real decision (POLY-185, seceng A1).
  if (event.isRemoteRequest) return refuse(401, 'unauthenticated');

  // The /api/auth tree belongs to the sign-in service; Caddy routes it there and web refuses it, listed or not (POLY-152 R1.6).
  if (isAuthTree(pathname)) return notFound();
  const optional = optionalRoute(pathname);
  // Every answer on an optional-session route sends no referrer and is never stored, signed in or out.
  const guarded = (res: Response): Response => {
    res.headers.set('referrer-policy', 'no-referrer');
    res.headers.set('cache-control', 'no-store');
    return res;
  };
  if (!optional && isPublic(pathname)) return page();

  const api = isApi(pathname) || isApi(event.route?.id ?? '');
  if (api) {
    const refused = refuseChange(event.request, event.url.origin);
    if (refused) return refused;
  }

  // A bare Response is not stamped with event.cookies, so the clearing header of a dead handle is written on the 303 itself.
  // `ended` is a dead or expired handle: Sign in then says the session ran out (DESIGN 5.16). A display hint, which grants nothing.
  const signIn = (ended: boolean) =>
    new Response(null, { status: 303, headers: { location: `/sign-in?${new URLSearchParams({ ...(ended ? { ended: '1' } : {}), next: safeNext(pathname + search) })}` } });
  const clearDead = (res: Response): Response => {
    res.headers.append('set-cookie', `${HANDLE_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`);
    return res;
  };
  // An API caller gets a status and a code where a page gets a redirect; a dead handle's cookie is cleared on either.
  const unauthenticated = (ended = false) => {
    const res = api ? refuse(401, 'unauthenticated') : signIn(ended);
    return ended ? clearDead(res) : res;
  };
  const handleValue = event.cookies.get(HANDLE_COOKIE);
  if (!handleValue) return optional ? guarded(await page()) : unauthenticated();
  let entered;
  try {
    entered = await enter(handleValue);
  } catch (e) {
    if (e instanceof NoLiveSession) {
      // A dead handle: clear the cookie so the browser does not look signed in, and go to sign-in.
      return optional ? clearDead(guarded(await page())) : unauthenticated(true);
    }
    throw e;
  }
  // The sign-in gate (POLY-89 R5, POLY-150 R1.3): while the database says a second step is required, every page redirects to the Settings panel
  // (where the set-up dialog opens, and returns to `next` after Finish, P2) except exactly that page (its data request arrives as the same path). Never a prefix: the rest of /settings stays gated.
  if (entered.secondStepRequired && api) return refuse(403, 'second_step_required');
  if (entered.secondStepRequired && pathname !== SETUP_PATH) {
    const next = optional ?? safeNext(pathname + search);
    const res = new Response(null, { status: 303, headers: { location: `${SETUP_PATH}?${new URLSearchParams({ setup: '1', next })}` } });
    return optional ? guarded(res) : res;
  }
  event.locals.session = entered.shell;
  event.locals.handle = handleValue;
  event.locals.secondStepRequired = entered.secondStepRequired;
  event.locals.lockedCount = entered.lockedCount;
  return optional ? guarded(await signedInPage()) : signedInPage();
};

// A 500 logs the route id and the error's type and code, never a URL or a message; the browser gets Kit's fixed text (R5, C-33).
export const handleError: HandleServerError = (input) => {
  const { error, event, kind } = input;
  // Kit 3 names the origin of the error instead of passing a status: an unknown error is a 500; the others carry their own.
  const status = kind === 'unknown' ? 500 : ((error as { status?: unknown }).status as number | undefined) ?? 500;
  if (status >= 500) log.error('web.error', { outcome: 'error', err: error, status, ...(event.route.id ? { route: event.route.id } : {}) });
  return kind === 'unknown' ? { message: 'Internal Error' } : {};
};
