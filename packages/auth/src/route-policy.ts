// The allowlist over /api/auth/* (ARCH §3.1c, SECURITY A-34, A-38; POLY-86 ruling R3). Every HTTP route better-auth 1.7.18 and
// @better-auth/passkey 1.7.18 expose with core, twoFactor, magicLink and passkey is in exactly one class. A path not in the map
// answers 404, the same answer a blocked path gives. The hook is built from the map; the SvelteKit handle uses the same matcher.
import { addOAuthServerContext, APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { currentClient, currentTx } from '@poly/db/auth';
import { claimInvitation, decodeInvitationToken, hashInvitationToken, InvitationRequired } from '@poly/tenancy';
import { enrolmentGrantLive } from './anchor.ts';
import { requireRecentAuth, requireRecentOrFreshSignIn } from './recent-auth.ts';
import { invitationRequired } from './user-hooks.ts';

export type RouteClass = 'open' | 'enrolment' | 'step-up' | 'anchor' | 'reauth' | 'blocked';
/** `hashes`: the route can run scrypt, so the handler takes a place for it before anything else (POLY-170 R2; hash-limit.ts). */
export type Rule = { class: RouteClass; insertsUser?: true; realDomainOnly?: true; whenSession?: RouteClass | 'refused'; setsPassword?: true; hashes?: true };
export type TlsMode = 'real-domain' | 'private-ca';

const open = (extra: Omit<Rule, 'class'> = {}): Rule => ({ class: 'open', ...extra });
const enrolment: Rule = { class: 'enrolment' };
const stepUp = (extra: Omit<Rule, 'class'> = {}): Rule => ({ class: 'step-up', ...extra });
const anchor: Rule = { class: 'anchor' };
const reauth: Rule = { class: 'reauth' };
const blocked: Rule = { class: 'blocked' };

export const AUTH_ROUTES: Readonly<Record<string, Rule>> = {
  '/ok': open(),
  '/error': open(),
  '/sign-in/email': open({ hashes: true }),
  '/sign-in/social': open({ realDomainOnly: true }),
  '/callback/:id': open({ insertsUser: true, realDomainOnly: true }),
  '/sign-in/magic-link': open(),
  '/magic-link/verify': open({ insertsUser: true }),
  '/sign-up/email': open({ insertsUser: true, setsPassword: true, hashes: true }),
  '/sign-out': open(),
  '/two-factor/verify-totp': open({ whenSession: 'enrolment' }),
  '/two-factor/verify-backup-code': open({ whenSession: 'refused' }),
  '/passkey/generate-authenticate-options': open(),
  '/passkey/verify-authentication': open(),
  '/verify-email': open(),
  '/send-verification-email': open(),
  '/request-password-reset': open(),
  '/reset-password/:token': blocked, // R2.1: the token travels in a fragment, never in a path; the GET redirect is never reached
  '/reset-password': open({ setsPassword: true, hashes: true }),
  '/change-password': open({ setsPassword: true, hashes: true }),
  '/update-user': open(),
  '/revoke-sessions': open(),
  '/list-accounts': open(),
  '/passkey/list-user-passkeys': open(),
  '/passkey/update-passkey': open(),
  '/second-step/send-code': { ...anchor, hashes: true },
  '/second-step/confirm-code': anchor,
  '/second-step/confirm-reset-code': anchor, // POLY-169 R4
  '/second-step/cancel-hold': open(), // R3.7: the mailed cancel link's POST; no session, no marker (handler NO_MARKER)
  '/second-step/reauth/begin': reauth,
  '/second-step/reauth': { ...reauth, hashes: true },
  '/second-step/reauth/passkey': reauth,
  '/two-factor/enable': { ...enrolment, hashes: true },
  '/passkey/generate-register-options': enrolment,
  '/passkey/verify-registration': enrolment,
  '/passkey/delete-passkey': stepUp(),
  '/two-factor/disable': stepUp({ hashes: true }),
  '/two-factor/generate-backup-codes': stepUp({ hashes: true }),
  '/unlink-account': stepUp(),
  '/link-social': stepUp({ realDomainOnly: true }),
  '/change-email': stepUp(),
  '/revoke-other-sessions': stepUp(),
  '/list-sessions': blocked,
  '/revoke-session': blocked,
  '/get-session': blocked,
  '/two-factor/get-totp-uri': blocked,
  '/two-factor/send-otp': blocked,
  '/two-factor/verify-otp': blocked,
  '/delete-user': blocked,
  '/delete-user/callback': blocked,
  '/update-session': blocked,
  '/get-access-token': blocked,
  '/refresh-token': blocked,
  '/account-info': blocked,
  '/verify-password': blocked,
};

/** Every path that can insert a `user` row; the handler wraps these in withContextFreeTx (criterion 11). */
export const USER_INSERTING: ReadonlySet<string> = new Set(
  Object.entries(AUTH_ROUTES).filter(([, r]) => r.insertsUser).map(([p]) => p),
);

/** The credential paths that create a session on a single factor; the second-step hold covers exactly these (M1). */
export const SIGN_IN_PATHS: ReadonlySet<string> = new Set(['/sign-in/email', '/magic-link/verify', '/callback/:id']);

const TEMPLATES = Object.keys(AUTH_ROUTES).map((t) => ({ t, re: new RegExp('^' + t.replace(/:[A-Za-z]+/g, '[^/]+') + '$') }));

/** The listed template a request path (relative to /api/auth, as the router sees it) matches, or null. */
export function templateOf(path: string): string | null {
  return TEMPLATES.find(({ re }) => re.test(path))?.t ?? null;
}

/**
 * The template the router would dispatch a pathname to: percent-decoded, repeated '/' collapsed, trailing '/' dropped,
 * lower-cased (S7). Used by the SvelteKit handle to answer 404 before BetterAuth is reached. A path that decodes to
 * something with '..' or an encoded slash is refused outright.
 */
export function matchAuthPath(pathname: string): { template: string; rule: Rule } | null {
  if (pathname !== '/api/auth' && !pathname.startsWith('/api/auth/')) return null;
  let rest = pathname.slice('/api/auth'.length);
  try {
    rest = decodeURIComponent(rest);
  } catch {
    return null;
  }
  rest = rest.replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase();
  if (rest === '' || rest.split('/').includes('..')) return null;
  const hit = templateOf(rest);
  return hit ? { template: hit, rule: AUTH_ROUTES[hit]! } : null;
}

/** Blocked and unlisted paths are 404 from the handle (HTTP only); private-CA mode also 404s the OAuth routes. */
export function refusedByHandle(pathname: string, tlsMode: TlsMode): boolean {
  const hit = matchAuthPath(pathname);
  if (!hit) return true;
  if (hit.rule.class === 'blocked') return true;
  return hit.rule.realDomainOnly === true && tlsMode === 'private-ca';
}

const notFound = () => new APIError('NOT_FOUND', { message: 'Not found' });
const forbidden = (code: string) => new APIError('FORBIDDEN', { code, message: code });

const REDIRECT_KEYS = ['callbackURL', 'newUserCallbackURL', 'errorCallbackURL', 'redirectTo'] as const;

/**
 * A redirect target is a path on our origin or a URL whose origin is ours (S12; POLY-88 R3, seceng O3). It is resolved the way a browser
 * resolves it, as written and decoded once, and both must be our origin: the URL parser drops tab and newline, so no check of the first
 * characters is enough, and a value that does not decode is refused. It must also be written as a path or as our `scheme://host`, so
 * `https:evil.example` (a relative path to the parser) is refused. Nothing downstream may decode a target a second time.
 */
export function ourOrigin(value: unknown, origin: string): boolean {
  if (typeof value !== 'string') return false;
  if (!value.startsWith('/') && value !== origin && !value.startsWith(`${origin}/`)) return false;
  try {
    return new URL(value, origin).origin === origin && new URL(decodeURIComponent(value), origin).origin === origin;
  } catch {
    return false;
  }
}

/**
 * The routes that start a sign-in or link flow (POLY-88 R3; seceng O3; POLY-169 ruling A3). Each body is closed, and the service sets
 * the redirect targets itself: the library's own targets, client data in the state, extra authorize parameters and scopes are all
 * unreachable. `provider`: the flow goes to an identity provider.
 */
const FLOW_STARTS: Readonly<Record<string, { keys: readonly string[]; targets: Record<string, string>; provider?: true }>> = {
  // POLY-169 R1.3, ruling A5: a provider sign-in used no passkey, so it lands on the offer, a new account's included. The offer is
  // gated like every page, so a user who must set up a method still meets the set-up page.
  '/sign-in/social': { keys: ['provider', 'invitationToken'], targets: { callbackURL: '/passkey-offer', newUserCallbackURL: '/passkey-offer' }, provider: true },
  '/link-social': { keys: ['provider'], targets: { callbackURL: '/settings?link=ok' }, provider: true },
  // The mailed link carries these (it is the library's own URL). It used no passkey either.
  '/sign-in/magic-link': { keys: ['email'], targets: { callbackURL: '/passkey-offer', errorCallbackURL: '/sign-in' } },
};

/** The identifier BetterAuth 1.7.18 stores an OAuth state under (dist/state.mjs; stored hashed). */
export const stateIdentifier = (state: string): string => `auth-state:${state}`;

export interface OAuthStateRecord {
  link?: unknown;
  serverContext?: { provider?: unknown; invitation?: unknown };
}
export function parseStateRecord(value: unknown): OAuthStateRecord | null {
  if (typeof value !== 'string') return null;
  try {
    const v: unknown = JSON.parse(value);
    return typeof v === 'object' && v !== null ? (v as OAuthStateRecord) : null;
  } catch {
    return null;
  }
}

/**
 * A callback's two refusals that the library does not make (POLY-88 R3 O4, A2.5). They run here, inside the library, so they stay
 * behind its rate limiter: a flow started for one provider is not finished at another's callback, and a browser that holds a session
 * does not finish a sign-in (only a link).
 */
async function checkCallback(raw: unknown, ctx: Ctx): Promise<void> {
  const state = ctx.query?.state;
  if (!ctx.request || ctx.request.method !== 'GET' || typeof state !== 'string' || state === '') return;
  const adapter = (ctx.context as { internalAdapter: { findVerificationValue(id: string): Promise<{ value: string } | null> } }).internalAdapter;
  const record = parseStateRecord((await adapter.findVerificationValue(stateIdentifier(state)))?.value);
  if (!record) return; // no such state: the library refuses it
  if (record.serverContext?.provider !== (ctx.params as { id?: unknown } | undefined)?.id) throw forbidden('provider_mismatch');
  if (!record.link && (await getSessionFromCtx(raw as never, { disableRefresh: true }))) throw forbidden('session_present');
}

interface Ctx {
  path: string;
  params?: unknown;
  query?: Record<string, unknown>;
  context?: unknown;
  request?: Request;
  body?: Record<string, unknown>;
  [k: string]: unknown;
}

/** The one global hooks.before, built from AUTH_ROUTES. */
export function routePolicyHook(tlsMode: TlsMode) {
  return createAuthMiddleware(async (raw) => {
    const ctx = raw as unknown as Ctx;
    const rule = AUTH_ROUTES[ctx.path];
    if (!rule) throw notFound();
    const body = (ctx.body ?? {}) as Record<string, unknown>;
    if (ctx.path === '/sign-in/social' && body.idToken !== undefined) throw new APIError('BAD_REQUEST', { message: 'idToken sign-in is not available' });
    if (rule.realDomainOnly && tlsMode === 'private-ca') throw notFound();
    if (rule.class === 'blocked') {
      if (ctx.request) throw notFound();
      return;
    }

    const origin = new URL((ctx.context as { options: { baseURL: string } }).options.baseURL).origin;
    // BetterAuth's own origin check only runs when cookies are present; a cross-origin state-changing request never passes (S12)
    const sent = ctx.request?.headers.get('origin');
    if (ctx.request && sent && !['GET', 'HEAD', 'OPTIONS'].includes(ctx.request.method) && sent !== origin) throw forbidden('invalid_origin');
    const start = FLOW_STARTS[ctx.path];
    if (start && Object.keys(body).some((k) => !start.keys.includes(k))) throw new APIError('BAD_REQUEST', { code: 'body_refused', message: 'body_refused' });
    // POLY-169 K4: the service labels the credential; the library would take a caller's `name` (and a `context`). One key passes.
    if (ctx.path === '/passkey/generate-register-options' && Object.keys(ctx.query ?? {}).some((k) => k !== 'authenticatorAttachment')) throw new APIError('BAD_REQUEST', { code: 'body_refused', message: 'body_refused' });
    for (const src of [body, (ctx.query ?? {}) as Record<string, unknown>])
      for (const key of REDIRECT_KEYS) if (src[key] !== undefined && !ourOrigin(src[key], origin)) throw forbidden('invalid_redirect');
    if (ctx.path === '/sign-up/email') {
      // The same refusal for every cause (S8): a token that is not canonical, no transaction, no live row for token + email.
      const token = body.invitationToken;
      if (typeof token !== 'string' || decodeInvitationToken(token) === null) throw invitationRequired();
      const tx = currentClient()?.kind === 'withContextFreeTx' ? currentTx() : null;
      if (!tx) throw invitationRequired();
      try {
        await claimInvitation(tx, { email: String(body.email ?? ''), tokenHash: hashInvitationToken(token) });
      } catch (e) {
        if (e instanceof InvitationRequired) throw invitationRequired();
        throw e;
      }
    }
    if (ctx.path === '/update-user') {
      const extra = Object.keys(body).filter((k) => k !== 'name' && k !== 'image');
      if (extra.length > 0 || (body.image !== undefined && body.image !== null)) throw new APIError('BAD_REQUEST', { message: 'update-user accepts a name and a null image only' });
    }

    // POLY-137 R8: another session of the user never survives a password change; the caller does not get to decide.
    if (ctx.path === '/change-password' && body.revokeOtherSessions !== true) throw new APIError('BAD_REQUEST', { code: 'revoke_other_sessions_required', message: 'revoke_other_sessions_required' });
    // POLY-150 R7: trustDevice would skip the second step in this browser for 30 days; the held sign-in asks every time.
    if ((ctx.path === '/two-factor/verify-totp' || ctx.path === '/two-factor/verify-backup-code') && body.trustDevice) throw new APIError('BAD_REQUEST', { code: 'trust_device_refused', message: 'trust_device_refused' });
    // S16, S17: a registration never mints a session, and the only second factor BetterAuth may enable is totp.
    if (ctx.path === '/passkey/verify-registration' && body.createSession) throw new APIError('BAD_REQUEST', { code: 'create_session_refused', message: 'create_session_refused' });
    if (ctx.path === '/two-factor/enable' && body.method !== undefined && body.method !== 'totp') throw new APIError('BAD_REQUEST', { code: 'method_refused', message: 'method_refused' });

    if (ctx.path === '/callback/:id') await checkCallback(raw, ctx);
    let provider: string | undefined;
    let invitation: string | undefined;
    if (start?.provider) {
      // R3's order: a provider that is off is the 404 of an unlisted path, then the token's shape. No database is read here.
      const on = (ctx.context as { socialProviders: { id: string }[] }).socialProviders.map((p) => p.id);
      if (typeof body.provider !== 'string' || !on.includes(body.provider)) throw notFound();
      provider = body.provider;
      if (body.invitationToken !== undefined) {
        const token = body.invitationToken;
        if (typeof token !== 'string' || decodeInvitationToken(token) === null) throw invitationRequired();
        invitation = hashInvitationToken(token).toString('hex'); // only the hash goes on (seceng S4)
      }
      await addOAuthServerContext({ provider, ...(invitation ? { invitation } : {}) });
    }

    await checkClass(raw, ctx.path, rule);
    // The hook's body values replace the client's (measured on 1.7.18): the redirect targets are never the caller's.
    if (start) return { context: { body: { ...body, ...start.targets } } };
    return;
  });
}

/** The two step-up routes where a user with no second step may use a fresh sign-in instead; every other one keeps requireRecentAuth. */
const FRESH_SIGN_IN_STEPS_UP: ReadonlySet<string> = new Set(['/link-social', '/unlink-account']);

/** The route class's session rules. */
async function checkClass(raw: unknown, path: string, rule: Rule): Promise<void> {
  let cls: RouteClass | 'refused' = rule.class;
  if (rule.whenSession) {
    const s = await getSessionFromCtx(raw as never, { disableRefresh: true });
    if (s) cls = rule.whenSession;
  }
  if (cls === 'refused') throw forbidden('session_present');
  if (cls !== 'enrolment' && cls !== 'step-up' && cls !== 'anchor' && cls !== 'reauth') return;

  const session = await getSessionFromCtx(raw as never, { disableRefresh: true });
  if (!session) return; // BetterAuth's own session middleware answers 401
  const secondStepAt = (session.user as { secondStepAt?: Date | null }).secondStepAt;
  if (cls === 'reauth') {
    // POLY-150 A1: a re-check is for a user who has a second step to re-check.
    if (!secondStepAt) throw forbidden('no_second_step');
    return;
  }
  if (cls === 'anchor') {
    // The anchor is for a first enrolment only (R2).
    if (secondStepAt) throw forbidden('second_step_already_set');
    return;
  }
  // A first factor needs a live grant: the emailed code, confirmed for this session (R5). Any later factor needs a fresh step-up.
  if (cls === 'enrolment' && !secondStepAt) {
    if (!(await enrolmentGrantLive())) throw forbidden('email_confirmation_required');
    return;
  }
  if (FRESH_SIGN_IN_STEPS_UP.has(path)) return requireRecentOrFreshSignIn();
  await requireRecentAuth(session.session.id);
}
