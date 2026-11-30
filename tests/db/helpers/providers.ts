// POLY-88 (ruling @ f353842c R2-R4, R12): driving a provider flow through handleAuthRequest against the stand-ins in helpers/idp.ts.
// A test file calls installIdp() at its top level BEFORE boot() (the R8 harness rule).
import { createHash, randomBytes } from 'node:crypto';
import { get, jar, post, type Env } from './auth';
import { codeFor, installIdp, type Identity } from './idp.ts';
import { must } from './sql.ts';

export { installIdp, accountIdFor, codeFor, tokensOf, type Identity } from './idp.ts';

export type Provider = 'google' | 'github';
export const PROVIDERS: Provider[] = ['google', 'github'];
export const NAMES: Record<Provider, string> = { google: 'Google', github: 'GitHub' };

/** Fake client secrets, built at run time (no literal for the secret scanner) and unique per run, so a log scan can look for them. */
export const SECRETS: Record<Provider, string> = { google: ['qa', 'g', randomBytes(16).toString('hex')].join('-'), github: ['qa', 'h', randomBytes(16).toString('hex')].join('-') };
export const PROVIDER_INPUT = { google: { clientId: 'qa-google', clientSecret: SECRETS.google }, github: { clientId: 'qa-github', clientSecret: SECRETS.github } };

/** The options of an instance with BOTH providers on and the limiter off (S6: off in the test's options, never in authOptions' defaults). */
export const providerOptions = (e: Env, extra: Record<string, unknown> = {}): any => ({ ...e.optionsOf('real-domain', { ...PROVIDER_INPUT, ...extra }), rateLimit: { enabled: false } });
export const providerAuth = (e: Env, patch: (o: any) => any = (o) => o, extra: Record<string, unknown> = {}) => e.mk('real-domain', () => patch(providerOptions(e, extra)));

/** R3: the redirect targets the SERVER sets. The client sends none of them. */
export const NEW_USER_TARGET = '/passkey-offer'; // POLY-169 ruling A5: a new account lands on the offer too
export const LOGIN_TARGET = '/passkey-offer'; // POLY-169 R1.3: a provider sign-in used no passkey, so it lands on the offer
export const LINK_OK = '/settings?link=ok';
export const LINK_REFUSED = '/settings?link=refused';
/** R4's four answers. `<p>` is the route's provider id. */
export const loc = {
  inviteOnly: (p: Provider) => `/sign-up?error=invite_only&provider=${p}`,
  address: (p: Provider) => `/sign-up?error=address&provider=${p}`,
  loginError: (p: Provider, kind: 'provider' | 'timeout' = 'provider') => `/sign-in?error=${kind}&provider=${p}`,
  signUpError: (p: Provider, kind: 'provider' | 'timeout' = 'provider') => `/sign-up?error=${kind}&provider=${p}`,
};

export const newIp = (() => { let n = 0; return () => `198.51.100.${(n++ % 250) + 1}`; })();

export type Started = { res: Response; body: any; url: URL | null; state: string; cookie: string };
/**
 * POST /sign-in/social (or /link-social). The body is exactly { provider, invitationToken? } unless `body` replaces it. `cookie` is the
 * browser's jar before the call; the returned jar adds what the answer set (the state cookie).
 */
export async function start(e: Env, auth: any, provider: Provider, o: { token?: string; cookie?: string; path?: '/sign-in/social' | '/link-social'; body?: unknown; headers?: Record<string, string> } = {}): Promise<Started> {
  const body = o.body ?? { provider, ...(o.token === undefined ? {} : { invitationToken: o.token }) };
  const res: Response = await e.handle(post(o.path ?? '/sign-in/social', body, o.cookie ?? '', { 'x-forwarded-for': newIp(), ...(o.headers ?? {}) }), auth);
  const parsed: any = await res.clone().json().catch(() => null);
  const url = typeof parsed?.url === 'string' ? new URL(parsed.url) : null;
  return { res, body: parsed, url, state: url?.searchParams.get('state') ?? '', cookie: jar(o.cookie ?? '', res) };
}

/** The provider sending the browser back: a GET navigation with the code for `identity` (or the given raw query). */
export const callback = (e: Env, auth: any, provider: Provider, state: string, cookie: string, identity: Identity | { query: Record<string, string> }): Promise<Response> => {
  const q = new URLSearchParams('query' in identity ? identity.query : { code: codeFor(identity), state });
  return e.handle(get(`/callback/${provider}?${q}`, cookie), auth);
};

/** The whole round trip. Fails loudly if the start did not give an authorize URL, so a refusal at the START never reads as a callback refusal. */
export async function flow(e: Env, auth: any, provider: Provider, identity: Identity, o: Parameters<typeof start>[3] = {}) {
  const s = await start(e, auth, provider, o);
  if (!s.url || !s.state) throw new Error(`start ${provider} gave no authorize URL: ${s.res.status} ${await s.res.clone().text()}`);
  const res = await callback(e, auth, provider, s.state, s.cookie, identity);
  return { ...s, start: s.res, res, cookie: jar(s.cookie, res) };
}

export const stateCookieName = (res: Response): string | undefined => res.headers.getSetCookie().map((c) => c.split('=')[0]!).find((n) => /\.state$/.test(n));
/** The Set-Cookie lines that set a value (a clearing line is not one). */
export const setCookies = (res: Response): string[] => res.headers.getSetCookie().filter((c) => { const kv = c.split(';')[0]!; return kv.slice(kv.indexOf('=') + 1) !== '' && !/max-age=0/i.test(c); });

/** The verification row that holds this flow's state (the identifier is hashed; the value is plain JSON). */
export function stateRow(db: string, state: string): Record<string, any> | null {
  const rows = must(`SELECT value FROM public.verification WHERE position('${state.replace(/'/g, "''")}' in value) > 0`, db).rows;
  if (rows.length > 1) throw new Error(`more than one verification row holds the state`);
  return rows.length ? JSON.parse(rows[0]![0]!) : null;
}
export const hashHex = (token: string): string => createHash('sha256').update(Buffer.from(token, 'base64url')).digest('hex');

export const userIds = (db: string, email: string): string[] => must(`SELECT id FROM public."user" WHERE lower(email) = lower('${email}')`, db).rows.map((r) => r[0]!);
/** The account rows of a user: [provider_id, access_token, refresh_token, id_token] with 'NULL' for a null. */
export const accountsOf = (db: string, userId: string): string[][] =>
  must(`SELECT provider_id, coalesce(access_token, 'NULL'), coalesce(refresh_token, 'NULL'), coalesce(id_token, 'NULL') FROM public.account WHERE user_id = '${userId}' ORDER BY provider_id`, db).rows as string[][];
/** What a refused callback must leave unchanged. */
export const authCounts = (db: string): Record<string, number> => {
  const r = must(`SELECT (SELECT count(*) FROM public."user"), (SELECT count(*) FROM public.account), (SELECT count(*) FROM public.session), (SELECT count(*) FROM public.membership), (SELECT count(*) FROM public.entity), (SELECT count(*) FROM public.invitation WHERE claimed_at IS NOT NULL), (SELECT count(*) FROM app.mail_outbox), (SELECT count(*) FROM public.audit_event)`, db).rows[0]!;
  const [users, accounts, sessions, memberships, entities, claimed, outbox, audit] = r.map(Number);
  return { users: users!, accounts: accounts!, sessions: sessions!, memberships: memberships!, entities: entities!, claimed: claimed!, outbox: outbox!, audit: audit! };
};

export const identity = (email: string, extra: Partial<Identity> = {}): Identity => ({ email, ...extra });
