// handleAuthRequest (POLY-86 ruling R4; seceng S1, S14): runs BetterAuth for one /api/auth/* request inside the right
// transaction of ours, and commits only when BetterAuth's answer is a success.
import { isIP } from 'node:net';
import { clientAddressKey, type Ipv6Subnet } from './web/client-ip.ts';
import { withAuthSession, withContextFreeTx, withSignInTx, type ClientMeta } from '@poly/db/auth';
import { BUSY_HEADER, busyResponse, processHashLimiter, type HashLimiter } from './hash-limit.ts';
import type { createAuth } from './index.ts';
import { invitationLive, noteNewAccountCap } from '@poly/tenancy';
import { matchAuthPath, parseStateRecord, stateIdentifier, USER_INSERTING, type OAuthStateRecord } from './route-policy.ts';
import { runWithDeadline } from './provider-deadline.ts';
import { cappedOut } from './recent-auth.ts';
import { COMMIT_HEADER } from './anchor.ts';
import { HANDLE_COOKIE } from './session-handle.ts';
import { capScope } from './user-hooks.ts';

export type AnyAuth = Awaited<ReturnType<typeof createAuth>>;
type ProviderName = 'google' | 'github';

let app: Promise<AnyAuth> | AnyAuth | undefined;
/** The app's own instance, set once at startup by apps/web. */
export function setDefaultAuth(auth: Promise<AnyAuth> | AnyAuth): void {
  app = auth;
}
export function defaultAuth(): Promise<AnyAuth> | AnyAuth {
  if (!app) throw new Error('auth: no default instance; call setDefaultAuth at startup');
  return app;
}

class RollbackWith extends Error {
  readonly response: Response;
  constructor(response: Response) {
    super('rollback');
    this.response = response;
  }
}

/** A failure BetterAuth reports as a Response: status >= 400, or a redirect to its error page / an ?error= query. */
function isFailure(res: Response): boolean {
  if (res.status >= 400) return true;
  if (res.status >= 300) {
    const loc = res.headers.get('location');
    if (loc) {
      const u = new URL(loc, 'http://x');
      return u.pathname.endsWith('/error') || u.searchParams.has('error');
    }
  }
  return false;
}

function withoutCookies(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.delete('set-cookie');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** Drops the internal header from every answer; it never leaves the process. */
function withoutCommitHeader(res: Response): Response {
  if (!res.headers.has(COMMIT_HEADER)) return res;
  const headers = new Headers(res.headers);
  headers.delete(COMMIT_HEADER);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** The paths that create a session on a single factor and have no handle yet: one transaction for every row (R9). */
export const SIGN_IN_TX: ReadonlySet<string> = new Set(['/sign-in/email', '/passkey/verify-authentication', '/two-factor/verify-totp', '/two-factor/verify-backup-code']);
/**
 * R3.7: the cancel link's POST runs with no identity marker, even when the request carries a session. A signed-in other user in the same
 * browser must not turn the cancel into sync_second_step's "belongs to its own user" refusal. Checked before the session branch.
 */
const NO_MARKER: ReadonlySet<string> = new Set(['/second-step/cancel-hold']);
/** R7: a GET here that answers a held sign-in (twoFactorRedirect) is rewritten to a 302 to the second-step page. */
const HELD_REDIRECT_GET: ReadonlySet<string> = new Set(['/magic-link/verify', '/callback/:id']);
/** The requests that start or finish a provider flow: each runs under one provider deadline (POLY-88 R8). */
const PROVIDER_REQUESTS: ReadonlySet<string> = new Set(['/callback/:id', '/sign-in/social', '/link-social']);
/** The second-step paths also commit a refusal below 500: the wrong-code count and the lockout survive a refused code (R9). */
const COMMITS_REFUSAL = new Set(['/two-factor/verify-totp', '/two-factor/verify-backup-code', '/second-step/reauth', '/second-step/reauth/passkey']);

/** The two code entries whose wrong-code 403 commits, by its header: the database counted the attempt (POLY-89, POLY-169 R4). */
const COMMITS_COUNTED = new Set(['/second-step/confirm-code', '/second-step/confirm-reset-code']);

/**
 * POLY-169 B3 (ruling A4): a rolled-back passkey sign-in keeps no cookie of the library's, and clears the WebAuthn challenge cookie
 * (the plugin's default name, with the prefix and attributes the instance gives it). It adds no other cookie: no session, no handle.
 */
async function withClearedChallenge(res: Response, auth: AnyAuth): Promise<Response> {
  const ctx = await auth.$context;
  const headers = new Headers(res.headers);
  headers.append('set-cookie', clearingCookie(ctx.createAuthCookie('better-auth-passkey')));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function inTransaction(request: Request, auth: AnyAuth, run: <T>(fn: () => Promise<T>) => Promise<T>, contextFree = false): Promise<Response> {
  // The header commits only a counted wrong code, a 403 (it records the attempt). Anywhere else it is ignored: a failure rolls back
  // as before.
  const template = matchAuthPath(new URL(request.url).pathname)?.template;
  const keeps = (res: Response): boolean =>
    (res.headers.has(COMMIT_HEADER) && res.status === 403 && template !== undefined && COMMITS_COUNTED.has(template)) ||
    (template !== undefined && COMMITS_REFUSAL.has(template) && res.status >= 400 && res.status < 500);
  try {
    const res = await run(async () => {
      const res = await auth.handler(request);
      if (isFailure(res) && !keeps(res)) throw new RollbackWith(res);
      return res;
    });
    return withoutCommitHeader(res);
  } catch (e) {
    if (e instanceof RollbackWith) {
      const bare = withoutCommitHeader(withoutCookies(e.response));
      return template === '/passkey/verify-authentication' ? withClearedChallenge(bare, auth) : bare;
    }
    // R5.2: a session that would commit without its handle is refused by the database at COMMIT. Nothing of the answer survives: a 5xx, no cookie.
    if ((e as { code?: string }).code === '23514') {
      console.error(JSON.stringify({ event: 'session_handle_missing', path: template }));
      return new Response(JSON.stringify({ message: 'Internal server error' }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
    // A refusal the database raises at COMMIT (the stamp check, C32) surfaces after BetterAuth answered 200: the same 403.
    // A provider callback answers no JSON: the throw reaches callbackRequest, and a commit refusal is never "the hook's" (POLY-88 R4).
    if (contextFree && template !== '/callback/:id' && (e as { code?: string }).code === '42501') {
      return new Response(JSON.stringify({ code: 'invitation_required', message: 'invitation_required' }), { status: 403, headers: { 'content-type': 'application/json' } });
    }
    throw e;
  }
}

/** S19: exactly one X-Forwarded-For entry and it is an IP; anything else never reaches the limiter's shared bucket. */
const clientIpResolved = (request: Request): boolean => {
  const v = request.headers.get('x-forwarded-for');
  // BetterAuth's check is zod's; node's isIP also takes a zone id (fe80::1%eth0). Only address characters pass, so ours is never looser.
  return v !== null && /^[0-9a-fA-F:.]+$/.test(v.trim()) && isIP(v.trim()) !== 0;
};

/** The key a request's place is counted under (H15): the rate limiter's own reading of the address, with one bucket for none. */
function addressKey(request: Request, ipv6Subnet: Ipv6Subnet | undefined): string {
  return clientAddressKey(request.headers.get('x-forwarded-for'), ipv6Subnet);
}

/** The address (the single forwarded entry, when it is an address) and browser the sign-in service passes to the database (POLY-149 R3). */
const clientMeta = (request: Request): ClientMeta => ({
  ip: clientIpResolved(request) ? request.headers.get('x-forwarded-for')!.trim() : null,
  userAgent: request.headers.get('user-agent'),
});

const notFound = () => new Response(JSON.stringify({ message: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } });

/** The cap's clearing cookie carries the path, Secure, SameSite and HttpOnly BetterAuth set the cookie with, never a literal Path=/ (C7). */
function clearingCookie(c: { name: string; attributes: { path?: string; domain?: string; secure?: boolean; httpOnly?: boolean; sameSite?: string } }): string {
  const a = c.attributes;
  const same = a.sameSite ? a.sameSite[0]!.toUpperCase() + a.sameSite.slice(1).toLowerCase() : 'Lax';
  const parts = [`${c.name}=`, `Path=${a.path ?? '/'}`, ...(a.domain ? [`Domain=${a.domain}`] : []), 'Max-Age=0', ...(a.httpOnly === false ? [] : ['HttpOnly']), `SameSite=${same}`, ...(a.secure ? ['Secure'] : [])];
  return parts.join('; ');
}

/**
 * The codes that mean the provider, or the flow's state, failed (POLY-88 R4): the four measured on 1.7.18, plus our own provider
 * mismatch. Any other code is invite-only (fail closed). An `error=` the provider sent is classed from the request, not from this list:
 * the library copies it into its own error redirect, so its value could name any code.
 */
const PROVIDER_ERROR_CODES: ReadonlySet<string> = new Set(['state_not_found', 'state_mismatch', 'no_code', 'invalid_code', 'provider_mismatch']);
/**
 * The refusals that a live code turns into "use the invited address": our claim's, an address the provider did not confirm, and one that
 * already has an account here. Every refusal that depends on the address is among them, so a code holder learns nothing about which
 * addresses have accounts (seceng limit A, V2).
 */
const ADDRESS_CODES: ReadonlySet<string> = new Set(['invitation_required', 'unable_to_get_user_info', 'account_not_linked']);

const HASH_HEX = /^[0-9a-f]{64}$/;

/** The code of a failed callback: the library's `?error=`, or the code of a refusal from our hook. */
async function failureCode(res: Response): Promise<string> {
  const location = res.headers.get('location');
  const fromQuery = location ? new URL(location, 'http://x').searchParams.get('error') : null;
  if (fromQuery) return fromQuery;
  const body = (await res.clone().json().catch(() => null)) as { code?: unknown } | null;
  return typeof body?.code === 'string' ? body.code : 'unknown';
}

/** R4 reads this only after the rollback; a failure to read or to answer is "not live", which is the general refusal. */
async function liveInvitation(hashHex: string): Promise<boolean> {
  try {
    return await withContextFreeTx((tx) => invitationLive(tx, Buffer.from(hashHex, 'hex')));
  } catch {
    console.error(JSON.stringify({ event: 'live_check_failed' }));
    return false;
  }
}

/**
 * One answer per outcome of a failed GET /callback/:id (POLY-88 R4, A2): a 302 with no body, `no-store`, and no cookie but the one that
 * expires the state cookie. It never says which account, address or invitation state caused it: `address` is shown only when the code the
 * flow carried is live. The state row, restored by the rollback, is read for the answer and then deleted.
 */
async function callbackFailure(o: { request: Request; auth: AnyAuth; provider: ProviderName; code: string; timedOut: boolean; hasSession: boolean }): Promise<Response> {
  const ctx = await o.auth.$context;
  const query = new URL(o.request.url).searchParams;
  const state = query.get('state');
  let record: OAuthStateRecord | null = null;
  if (state) {
    try {
      record = parseStateRecord((await ctx.internalAdapter.findVerificationValue(stateIdentifier(state)))?.value);
    } catch {
      console.error(JSON.stringify({ event: 'oauth_state_read_failed' }));
    }
  }
  const raw = record?.serverContext?.invitation;
  const invitation = typeof raw === 'string' && HASH_HEX.test(raw) ? raw : null;
  const link = o.hasSession || Boolean(record?.link);

  let kind: 'invite_only' | 'address' | 'provider' | 'timeout' | 'cap' = 'invite_only'; // any code not named here (fail closed)
  if (o.timedOut) kind = 'timeout';
  // Our own claim refused the sign-up at the cap: the token and the verified address matched a live invitation.
  else if (!link && o.code !== 'session_present' && capScope.getStore()?.refusal) kind = 'cap';
  else if (o.code !== 'session_present' && (query.has('error') || PROVIDER_ERROR_CODES.has(o.code))) kind = 'provider';
  else if (!link && invitation && ADDRESS_CODES.has(o.code) && (await liveInvitation(invitation))) kind = 'address';

  const outage = kind === 'provider' || kind === 'timeout';
  const location = link
    ? `/settings?link=${outage ? kind : 'refused'}`
    : `${outage && !invitation ? '/sign-in' : '/sign-up'}?error=${kind}&provider=${o.provider}`;

  if (state && record) {
    try {
      await ctx.internalAdapter.deleteVerificationByIdentifier(stateIdentifier(state));
    } catch {
      console.error(JSON.stringify({ event: 'oauth_state_delete_failed' }));
    }
  }
  return new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store', 'set-cookie': clearingCookie(ctx.createAuthCookie('state')) } });
}

/**
 * The owner's row is marked "Couldn't join" and the owner told once, after the refused sign-up's rollback. The database writes only
 * when the cap is reached; a failure here changes nothing of the answer.
 */
async function recordCapRefusal(refusal: { email: string; tokenHash: Buffer }): Promise<void> {
  try {
    await withContextFreeTx((tx) => noteNewAccountCap(tx, refusal));
  } catch {
    console.error(JSON.stringify({ event: 'cap_note_failed' }));
  }
}

/** The provider a callback path names, when that provider is on; null otherwise. */
function callbackProvider(request: Request, on: readonly string[]): ProviderName | null {
  const id = new URL(request.url).pathname.split('/').filter(Boolean).pop() ?? '';
  return (id === 'google' || id === 'github') && on.includes(id) ? id : null;
}

/**
 * GET /callback/:id, in its transaction and under its deadline. A success passes as it is. A failure is rolled back and answered by
 * callbackFailure. The limiter's 429 and a 404 pass unchanged, and leave the state row alone: the delete stays behind the limit.
 */
async function callbackRequest(o: { request: Request; auth: AnyAuth; provider: ProviderName; hasSession: boolean; signal: AbortSignal }, run: () => Promise<Response>): Promise<Response> {
  const failure = (code: string) => callbackFailure({ request: o.request, auth: o.auth, provider: o.provider, code, timedOut: o.signal.aborted, hasSession: o.hasSession });
  let res: Response;
  try {
    res = await run();
  } catch (e) {
    // Nothing on this route is ever answered as JSON. A refusal the database raises at COMMIT lands here, as does any fault.
    const code = (e as { code?: unknown }).code;
    console.error(JSON.stringify({ event: 'callback_failed', code: typeof code === 'string' ? code : null }));
    return failure('unknown');
  }
  if (!isFailure(res) || res.status === 429 || res.status === 404) return res;
  return failure(await failureCode(res));
}

/**
 * R7.1: on the final Response, after commit. A GET to /magic-link/verify that answers 200 with twoFactorRedirect === true becomes
 * 302 /sign-in/second-step?with=code. Every Set-Cookie is kept (the signed two-factor hold cookie must reach the browser); the body is dropped.
 */
async function heldRedirect(request: Request, res: Response, given: Promise<AnyAuth> | AnyAuth): Promise<Response> {
  if (request.method !== 'GET') return res;
  const template = matchAuthPath(new URL(request.url).pathname)?.template;
  if (!template || !HELD_REDIRECT_GET.has(template)) return res;
  // Measured on 1.7.18: the plugin answers a held sign-in with a redirect to the callback URL that carries the two-factor cookie and no session
  // cookie (a JSON `twoFactorRedirect: true` body is the other shape the library can give). Both are rewritten.
  const ctx = await (await given).$context;
  const cookies = res.headers.getSetCookie();
  const setWithValue = (name: string): boolean => cookies.some((c) => c.startsWith(`${name}=`) && c.slice(name.length + 1).split(';')[0] !== '');
  const holdCookie = setWithValue(ctx.createAuthCookie('two_factor').name);
  const sessionCookie = setWithValue(ctx.authCookies.sessionToken.name);
  let held = res.status >= 300 && res.status < 400 && holdCookie && !sessionCookie;
  if (!held && res.status === 200) {
    const body = (await res.clone().json().catch(() => null)) as { twoFactorRedirect?: unknown } | null;
    held = body?.twoFactorRedirect === true;
  }
  if (!held) return res;
  const headers = new Headers(res.headers);
  headers.delete('content-type');
  headers.delete('content-length');
  headers.set('location', '/sign-in/second-step?with=code');
  return new Response(null, { status: 302, headers });
}

/** Every /api/auth answer is `no-store` whatever BetterAuth sent: enable returns the key and the codes, and a refusal is not for a cache either (POLY-150 R10). */
export async function handleAuthRequest(request: Request, given: Promise<AnyAuth> | AnyAuth = defaultAuth()): Promise<Response> {
  const scope: { refusal?: { email: string; tokenHash: Buffer } } = {};
  let answered = await capScope.run(scope, () => handleAuthRequestInner(request, given));
  if (scope.refusal) await recordCapRefusal(scope.refusal);
  // A refusal at the hash comes back through the library, after the transaction's rollback: it is answered by the one builder (H9).
  if (answered.headers.has(BUSY_HEADER)) answered = busyResponse();
  const res = await heldRedirect(request, answered, given);
  if (res.headers.get('cache-control')?.toLowerCase() === 'no-store') return res;
  const headers = new Headers(res.headers);
  headers.set('cache-control', 'no-store');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function handleAuthRequestInner(request: Request, given: Promise<AnyAuth> | AnyAuth): Promise<Response> {
  const route = matchAuthPath(new URL(request.url).pathname);
  if (!route || route.rule.class === 'blocked') return notFound(); // the same answer for an unlisted and a blocked path
  const auth = await given;
  const ctx = await auth.$context;
  if ((ctx.options as { requireClientIp?: boolean }).requireClientIp && !clientIpResolved(request)) {
    console.error(JSON.stringify({ event: 'client_ip_unresolved', path: route.template }));
    return new Response(JSON.stringify({ message: 'Service unavailable' }), { status: 503, headers: { 'content-type': 'application/json' } });
  }
  let provider: ProviderName | null = null;
  if (route.template === '/callback/:id') {
    // A provider that is off has no callback (POLY-88 R3, O15): the same 404 as an unlisted path.
    provider = callbackProvider(request, ctx.socialProviders.map((p) => p.id));
    if (!provider) return notFound();
  }
  if (route.rule.hashes) {
    // POLY-170 R2: the place is taken before the session lookup and before any transaction takes a pool connection.
    const options = ctx.options as { hashLimiter?: HashLimiter; advanced?: { ipAddress?: { ipv6Subnet?: 128 | 64 | 48 | 32 } } };
    const limiter = options.hashLimiter ?? processHashLimiter;
    const ticket = limiter.admit(addressKey(request, options.advanced?.ipAddress?.ipv6Subnet), request.signal);
    if (!ticket) return busyResponse();
    try {
      return await limiter.withTicket(ticket, () => dispatch(request, auth, route.template, null));
    } finally {
      ticket.release();
    }
  }
  if (!PROVIDER_REQUESTS.has(route.template)) return dispatch(request, auth, route.template, null);
  const callback = provider && request.method === 'GET' ? provider : null;
  return runWithDeadline((signal) => dispatch(request, auth, route.template, callback ? { provider: callback, signal } : null));
}

/** Runs BetterAuth for the request inside the transaction its route and session call for. */
async function dispatch(request: Request, auth: AnyAuth, template: string, callback: { provider: ProviderName; signal: AbortSignal } | null): Promise<Response> {
  const ctx = await auth.$context;
  const got = await auth.api.getSession({ headers: request.headers });
  let session = got as null | { session: { id: string; token: string; createdAt: Date }; user: { id: string } };
  if (session && cappedOut(session.session.createdAt)) {
    await ctx.internalAdapter.deleteSession(session.session.token);
    session = null;
    // The session cookie and the handle cookie are cleared together; the session row's delete took the handle row by cascade.
    const headers = new Headers({ 'content-type': 'application/json' });
    headers.append('set-cookie', clearingCookie(ctx.authCookies.sessionToken));
    headers.append('set-cookie', `${HANDLE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    return new Response(JSON.stringify({ message: 'Unauthorized' }), {
      status: 401,
      headers,
    });
  }
  if (NO_MARKER.has(template)) return inTransaction(request, auth, (fn) => withSignInTx(fn, clientMeta(request)));
  const run = (): Promise<Response> => {
    if (session) {
      const token = session.session.token;
      return inTransaction(request, auth, (fn) => withAuthSession(token, fn, clientMeta(request)));
    }
    if (USER_INSERTING.has(template)) return inTransaction(request, auth, (fn) => withContextFreeTx(fn, clientMeta(request)), true);
    if (SIGN_IN_TX.has(template)) return inTransaction(request, auth, (fn) => withSignInTx(fn, clientMeta(request)));
    return auth.handler(request);
  };
  if (!callback) return run();
  return callbackRequest({ request, auth, ...callback, hasSession: session !== null }, run);
}
